#!/usr/bin/env bash
# Run the same checks locally and on GitHub Actions.
set -euo pipefail
cd "$(dirname "$0")/../.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export AGENTREMINDER_HOME="$work/home"
mkdir "$AGENTREMINDER_HOME"

case "${1:-}" in
  mac)
    xcrun clang -Wall -Werror -Wno-deprecated-declarations tools/device-lab/reconnect.c \
      -framework IOKit -framework CoreFoundation -o "$work/reconnect-check"
    node --test --test-concurrency=2 host/test/*.test.js
    node --test host/test/{antigravity,agent}-upgrade.js
    xcrun swiftc -parse-as-library host/menu-bar/PortableKey.swift host/test/portable-key.swift -o "$work/portable-key"
    "$work/portable-key"
    bash host/test/menu-bar.sh
    xcrun swiftc -parse-as-library host/menu-bar/WiFiSettings.swift host/test/wifi-setup-presentation.swift -o "$work/wifi-setup"
    "$work/wifi-setup" --appkit
    cat host/menu-bar/WiFiSettings.swift host/test/wifi-sync-form.swift > "$work/WifiSyncForm.swift"
    xcrun swiftc -parse-as-library "$work/WifiSyncForm.swift" -o "$work/wifi-sync-form"
    python3 host/test/wifi-sync-form.py "$work/wifi-sync-form"
    for test in device-setup update-check; do
      xcrun swiftc -parse-as-library host/menu-bar/{DeviceSetup,UpdateCheck}.swift "host/test/$test.swift" -o "$work/$test"
      "$work/$test" --appkit
    done
    bash host/test/migration.sh
    ;;
  linux)
    [[ "$(uname -s)" == Linux ]] || { echo 'Run the Linux suite on Linux.' >&2; exit 1; }
    bash install.sh --check-env --no-pair
    node --test --test-concurrency=2 host/test/{linux-service,launchers,mac-helper,smartreminder,flow,bluetooth,device-pairing,passport-pairing,codex-hooks,wifi,wifi-setup,workbuddy,antigravity,antigravity-contract,event-model,agent-adapters,agent-notices,antigravity-progress}.test.js
    ;;
  firmware)
    umask 077
    # Keep each run separate, even on failure. Never upload a shared lab
    # cache, private browser session or an earlier suite as current evidence.
    checks="$PWD/.runtime/device-lab/checks"
    if [[ -n "${GITHUB_OUTPUT:-}" && -n "${RUNNER_TEMP:-}" ]]; then
      checks="$RUNNER_TEMP"
    fi
    mkdir -p "$checks"
    evidence=$(mktemp -d "$checks/firmware-XXXXXXXX")
    echo "Firmware evidence  $evidence"
    if [[ -n "${GITHUB_OUTPUT:-}" ]]; then
      printf 'evidence=%s\n' "$evidence" >> "$GITHUB_OUTPUT"
    fi
    git rev-parse HEAD > "$evidence/commit.txt"
    lab=tools/device-lab/lab.py
    python3 "$lab" setup
    .runtime/device-lab/venv/bin/python -m unittest discover -s tools/device-lab -v 2>&1 | tee "$evidence/unit.log"
    node --test tools/device-lab/*.test.js 2>&1 | tee "$evidence/browser.log"
    # A failure on one transport must not hide failures on the other. Finish
    # all suites and keep the failing status even if a later one passes.
    failed=0
    completed=()
    for profile in boards streams radios; do
      if python3 "$lab" test "$profile" --output "$evidence/$profile" 2>&1 | tee "$evidence/$profile.log"; then
        completed+=("$profile")
      else
        failed=1
      fi
    done
    # Recheck all outputs against the final checkout before use.
    if [[ ${#completed[@]} -gt 0 ]]; then
      for profile in "${completed[@]}"; do
        python3 "$lab" verify "--require-$profile" "$evidence/$profile/suite.json" 2>&1 | tee -a "$evidence/verify.log" || failed=1
      done
    fi
    if [[ $failed -ne 0 ]]; then
      echo "Firmware acceptance failed. See $evidence" >&2
      exit 1
    fi
    # Exercise the serial screen checks with emulated I2C sensors only.
    .runtime/device-lab/venv/bin/python tools/device-lab/probe_power.py --output "$evidence/power" 2>&1 | tee "$evidence/power.log"
    for file in firmware/test/*.cpp; do
      "${CXX:-c++}" -std=c++17 -O2 "$file" -o "$work/test"
      "$work/test"
    done
    "${CXX:-c++}" -std=c++17 -O2 -Ifirmware/.pio/libdeps/esp32s3/ArduinoJson/src \
      firmware/test/wifi_profile.cc -o "$work/wifi-profile"
    "$work/wifi-profile"
    "${CXX:-c++}" -std=c++17 -O2 -DAGENTREMINDER_PASSPORT -Ifirmware/.pio/libdeps/folotoy-passport/ArduinoJson/src \
      firmware/test/wifi_profile.cc -o "$work/wifi-passport-profile"
    "$work/wifi-passport-profile"
    grep -qxF 'static constexpr const uint8_t *passportCell = nullptr;' firmware/.pio/build/folotoy-passport/generated/passport_cell.inc
    for board in folotoy-passport esp32s3; do
      python3 firmware/test/passport_font.py "$board"
    done
    sh firmware/test/passport_sizes.sh
    sh firmware/test/waveshare_font.sh
    echo 'Both firmware builds, simulator acceptance, evidence and native checks passed.'
    ;;
  installs)
    python3 host/test/install-parity.py "${2:-dist/candidate}"
    ;;
  package)
    git ls-files --error-unmatch host/help.{en,zh}.md README{,.zh}.md
    for model in folotoy-passport waveshare-amoled-2.16; do
      bash flash.sh --check --board "$model"
    done
    python3 host/tools/release-assets.py "${2:-dist/candidate}"
    ;;
  *) echo "Usage: bash host/tools/verify.sh mac|linux|firmware|package|installs [output]" >&2; exit 2;;
esac
