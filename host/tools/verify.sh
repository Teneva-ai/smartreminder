#!/usr/bin/env bash
# Run the same checks locally and on GitHub Actions.
set -euo pipefail
cd "$(dirname "$0")/../.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export AGENTREMINDER_HOME="$work/home"
mkdir "$AGENTREMINDER_HOME"

# Without a scope the original full commands remain available.
selected() {
  [[ "$scope" == all || ",$scope," == *",$1,"* ]]
}

node_tests() {
  if selected node; then
    if [[ "$platform" == mac ]]; then
      node --test --test-concurrency=2 host/test/*.test.js
    else
      node --test --test-concurrency=2 host/test/{linux-service,launchers,mac-helper,smartreminder,flow,bluetooth,device-pairing,passport-pairing,codex-hooks,wifi,wifi-setup,workbuddy,antigravity,antigravity-contract,event-model,agent-adapters,agent-notices,antigravity-progress}.test.js
    fi
  elif (( ${#files[@]} )); then
    node --test --test-concurrency=2 "${files[@]}"
  fi
}

native_test() {
  "${CXX:-c++}" -std=c++17 -O2 "$1" -o "$work/test"
  "$work/test"
}

platform="${1:-}"
case "$platform" in
  plan) shift; python3 -B tools/ci/plan.py "$@" ;;
  ci)
    bash -n host/tools/verify.sh
    python3 -B -m unittest discover -s tools/ci -p 'test_*.py' -v
    ;;
  native)
    scope=${2:-}
    [[ "$scope" =~ ^[a-z0-9_]+(,[a-z0-9_]+)*$ ]] || exit 2
    IFS=, read -ra names <<< "$scope"
    for name in "${names[@]}"; do
      [[ -f "firmware/test/$name.cpp" ]] || exit 2
      native_test "firmware/test/$name.cpp"
    done
    ;;
  mac|linux)
    scope=${2-all}
    [[ -n "$scope" && "$scope" != *,,* && "$scope" != ,* && "$scope" != *, && "$scope" != *$'\n'* ]] || exit 2
    IFS=, read -ra items <<< "$scope"
    files=()
    for item in "${items[@]}"; do
      case "$platform:$item" in
        *:all|*:node|linux:install|mac:menu|mac:upgrades|mac:agent-upgrade|mac:antigravity-upgrade|mac:reconnect|mac:setup|mac:wifi|mac:keys|mac:migration) ;;
        *) [[ "$item" =~ ^[a-z0-9-]+\.test\.js$ && -f "host/test/$item" ]] || {
          echo "Unknown $platform test: $item" >&2; exit 2;
        }
        files+=("host/test/$item") ;;
      esac
    done
    if [[ "$platform" == linux ]]; then
      [[ "$(uname -s)" == Linux ]] || { echo 'Run the Linux suite on Linux.' >&2; exit 1; }
      if selected install; then bash install.sh --check-env --no-pair; fi
      node_tests
      exit 0
    fi
    if selected reconnect; then
      xcrun clang -Wall -Werror -Wno-deprecated-declarations tools/device-lab/reconnect.c \
        -framework IOKit -framework CoreFoundation -o "$work/reconnect-check"
    fi
    node_tests
    if selected upgrades; then
      node --test host/test/{antigravity,agent}-upgrade.js
    else
      for test in agent-upgrade antigravity-upgrade; do
        if selected "$test"; then node --test "host/test/$test.js"; fi
      done
    fi
    if selected keys; then
      xcrun swiftc -parse-as-library host/menu-bar/PortableKey.swift host/test/portable-key.swift -o "$work/portable-key"
      "$work/portable-key"
    fi
    if selected menu; then bash host/test/menu-bar.sh; fi
    if selected wifi; then
      xcrun swiftc -parse-as-library host/menu-bar/WiFiSettings.swift host/test/wifi-setup-presentation.swift -o "$work/wifi-setup"
      "$work/wifi-setup" --appkit
      cat host/menu-bar/WiFiSettings.swift host/test/wifi-sync-form.swift > "$work/WifiSyncForm.swift"
      xcrun swiftc -parse-as-library "$work/WifiSyncForm.swift" -o "$work/wifi-sync-form"
      python3 host/test/wifi-sync-form.py "$work/wifi-sync-form"
    fi
    if selected setup; then
      for test in device-setup update-check; do
        xcrun swiftc -parse-as-library host/menu-bar/{DeviceSetup,UpdateCheck}.swift "host/test/$test.swift" -o "$work/$test"
        "$work/$test" --appkit
      done
    fi
    if selected migration; then bash host/test/migration.sh; fi
    ;;
  lab|firmware)
    target=${2-both}
    case "$target" in
      passport|wave|both) ;;
      *) echo "Unknown board: $target" >&2; exit 2 ;;
    esac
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
    if [[ "$platform" == lab ]]; then exit 0; fi
    # A failure on one transport must not hide failures on the other. Finish
    # all suites and keep the failing status even if a later one passes.
    failed=0
    completed=()
    for profile in boards streams radios; do
      if [[ "$target" == both ]]; then
        args=("$profile")
      else
        case "$target:$profile" in
          passport:boards) backend=emu ;;
          wave:boards) backend=sim-hci ;;
          *:streams) backend=stream ;;
          *:radios) backend=stream-ble ;;
        esac
        args=("$target" --backend "$backend")
      fi
      if python3 "$lab" test "${args[@]}" --output "$evidence/$profile" 2>&1 | tee "$evidence/$profile.log"; then
        completed+=("$profile")
      else
        failed=1
      fi
    done
    # Recheck all outputs against the final checkout before use.
    if [[ ${#completed[@]} -gt 0 ]]; then
      for profile in "${completed[@]}"; do
        args=("--require-$profile")
        if [[ "$target" != both ]]; then args+=(--only "$target"); fi
        python3 "$lab" verify "${args[@]}" "$evidence/$profile/suite.json" 2>&1 | tee -a "$evidence/verify.log" || failed=1
      done
    fi
    if [[ $failed -ne 0 ]]; then
      echo "Firmware acceptance failed. See $evidence" >&2
      exit 1
    fi
    # Exercise the serial screen checks with emulated I2C sensors only.
    .runtime/device-lab/venv/bin/python tools/device-lab/probe_power.py --board "$target" --output "$evidence/power" 2>&1 | tee "$evidence/power.log"
    for file in firmware/test/*.cpp; do
      case "$target:${file##*/}" in
        passport:wave_input.cpp|passport:waveshare_key.cpp|wave:passport_audio.cpp) continue ;;
      esac
      native_test "$file"
    done
    if [[ "$target" != passport ]]; then
      "${CXX:-c++}" -std=c++17 -O2 -Ifirmware/.pio/libdeps/esp32s3/ArduinoJson/src \
        firmware/test/wifi_profile.cc -o "$work/wifi-profile"
      "$work/wifi-profile"
      python3 firmware/test/passport_font.py esp32s3
      sh firmware/test/waveshare_font.sh
    fi
    if [[ "$target" != wave ]]; then
      "${CXX:-c++}" -std=c++17 -O2 -DAGENTREMINDER_PASSPORT -Ifirmware/.pio/libdeps/folotoy-passport/ArduinoJson/src \
        firmware/test/wifi_profile.cc -o "$work/wifi-passport-profile"
      "$work/wifi-passport-profile"
      grep -qxF 'static constexpr const uint8_t *passportCell = nullptr;' firmware/.pio/build/folotoy-passport/generated/passport_cell.inc
      python3 firmware/test/passport_font.py folotoy-passport
      sh firmware/test/passport_sizes.sh
    fi
    echo "Firmware builds, simulator acceptance, evidence and native checks passed for $target."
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
  *) echo "Usage: bash host/tools/verify.sh plan|ci|native|mac|linux|lab|firmware|package|installs [scope or path]" >&2; exit 2;;
esac
