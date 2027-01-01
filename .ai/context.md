# AI Context Map

> Purpose: give ChatGPT, Codex, and other AI collaborators a fast route into the repository without duplicating every document. Keep this concise and factual. Link to canonical sources; do not turn it into a second product specification.

## Project snapshot

- Project: SmartReminder
- Purpose: Route coding agent notifications and approvals to a Mac menu and paired devices.
- Lifecycle stage: In-place migration from AgentReminder
- Primary stack: Node.js, Swift/AppKit, Bash, Python and ESP32 firmware
- Default branch: `main`

## Source-of-truth map

| Question | Read first |
| --- | --- |
| Why does this exist? | `docs/vision.md` |
| What should it do? | `docs/product.md` |
| How is it designed? | `docs/architecture.md` |
| Why was a choice made? | `docs/decision-log.md` |
| What direction comes next? | `docs/roadmap.md` |
| What is active now? | `docs/current-sprint.md` |
| How should code be changed? | `docs/coding-guidelines.md` and `.ai/conventions.md` |

## Repository map

- Linux shares the Node host. See [Linux setup](../README.md#linux) and `host/linux-service.js` for opt-in systemd user supervision. Run `bash host/tools/verify.sh linux` on Linux.

- `host/smartreminder.js` runs the `smartreminder` CLI and `smartreminderd` service. `host/agentreminder.js` forwards existing hooks in-process. `host/launchers.js` checks Mac app ownership and manages the CLI link. `host/mac-helper.js` manages the shared Swift Bluetooth and power helper.
- `host/desktop-inbox.js` stores individual notifications on macOS for 1–7, 14, 30, 60 or 90 days (default 30). `host/menu-bar/DesktopInbox.swift` presents the inbox and live actions. Keep the grouped bell, board replay and Linux CLI independent of the desktop history.
- `host/antigravity.js` handles native Antigravity hooks, wait reminders and optional command review. See [setup](../docs/menu-and-updates.md#antigravity).
- `host/event-model.js` defines private activity, notice, request and close events. [Agent adapters](../docs/event-architecture.md) in `host/agent-adapters.js` declare the five integrations and limit native answers by channel. `host/command-hooks.js` converts shared CLI inputs. The Codex desktop bridge, WorkBuddy audit monitor and Antigravity use their own parsers. Optional macOS [fast notices](../docs/menu-and-updates.md#fast-notices) and [Antigravity progress](../docs/antigravity-performance.md) share launcher code in `host/HookLauncher.swift` and `host/hook-launcher.js`. Keep their sockets, tokens and frame types separate.
- `host/codex-voice.js` submits confirmed replies. `host/voice-desktop.js` handles idle original threads still owned by the desktop bridge. `host/voice-history.js` manages the bounded reply records and `host/tailnet.js` routes peer requests.
- `host/menu-bar/` contains the macOS app and update checker. `CodexSettings.swift` presents the [shared Codex settings](../docs/menu-and-updates.md#codex). `PortableKey.swift` encrypts the optional Hub copy. `host/device-pairing.js` handles USB proofs and transfer consent.
- `firmware/src/mac_pairing.cpp`, `radio_session.cpp` and `portable_key.cpp` implement shared enrollment, radio sessions and opaque key storage for both models.
- `install.sh` stages the host and app. `host/tools/release-package.py` builds the archive.
- `firmware/release/` contains both device bundles.
- `host/test/` contains Node, Swift and isolated migration tests.

## Current facts

SmartReminder 0.6.13 adds verification for new Teneva Hub accounts. The browser handles email delivery and Turnstile. The initiating bell verifies the six-digit code and stores the resulting credentials in Keychain. Existing accounts keep their sign-in and join approval preferences. Check [the account flow](../docs/menu-and-updates.md#multiple-computers-and-devices) before changing registration or USB key sign-in.

Read [the migration guide](../docs/smartreminder-migration.md) before changing update or installation behavior.
SmartReminder through 0.6.2 checks GitHub. Versions from 0.6.3 use signed metadata. The new bell retries transport errors on smartreminder-updates.pages.dev. The installer can use a pinned official GitHub tar only after both Cloudflare hosts fail to supply a valid chunk. The 0.6.20 branch bundles Passport 0.3.67 and Waveshare 0.3.50. Live Codex single-choice cards open Details before answering. Both support four independent Mac pairings, one active Mac and an optional passphrase-protected Hub key over verified USB. Both boards request Wi-Fi sync over paired USB or Bluetooth, test before saving up to four Wi-Fi profiles and track the authenticated Mac separately from association. When the Mac changes networks, a verified USB attachment can offer one optional sync while the Wi-Fi link to the service is down. See firmware/src/wifi_roaming.h and docs/protocol.md. MicroLink is a separate experimental build, excluded from published firmware. English is the default for new installs. The menu and each board store separate language preferences. Both use middle to approve. Waveshare through 0.3.35 used right. Test both pairing instructions and both hardware targets. See host/tools/update-site.mjs for the Pages build.
Preserve the existing bundle identifier, legacy launch and hook paths, state directory and firmware protocol. Use the SmartReminder executable for new installs and the bundled Codex login agent.

The app and CLI share Git-tracked host/help.zh.md and host/help.en.md. Follow docs/release-checklist.md before every service or firmware release. Package checks cover version headers and topic IDs. Compare instructions with real controls and defaults separately.

## Verification on macOS

Start with `bash host/tools/verify.sh plan` and review actual dependencies using [AGENTS.md](../AGENTS.md). For the [device lab](../docs/device-lab.md#firmware-check), select `lab`, `firmware passport`, `firmware wave` or `firmware` for shared changes. Reuse valid results for unaffected behavior. Use `serve passport` or `serve wave --backend sim-hci` for exploration. Read the [S3 virtual stack adjustment and controls](../docs/device-lab-ble.md) before interpreting BLE results. The separate `test all` includes the unassisted S3 control. Exit 2 means partial acceptance. Keep physical upgrade results separate.

For an authorized [USB bench](../docs/device-lab-usb.md), the `serial` backend drives one matching physical test image at a time. For an authorized [BLE and USB bench](../docs/device-lab-radio.md), first check the `radios` simulations. Use `serial-ble` and verify the CoreBluetooth and USB traces separately for each board. Only the separate `trial.py` tool can temporarily flash and restore the device. The simulator suites and CI never select a physical port.

GitHub Actions selects checks with `tools/ci/plan.py` and `tools/ci/impact.py`. Run `bash host/tools/verify.sh ci` for changes to the rules and runners. The installs job consumes the exact candidate from package. See [publishing](../docs/smartreminder-migration.md). CI cannot replace required physical checks when an upgrade path or shipped firmware changes.

```sh
node --test host/test/*.test.js
bash host/test/menu-bar.sh
bash host/test/migration.sh
python3 host/tools/release-package.py
```

The migration test requires full Git history. It compiles and signs real apps while simulating GitHub responses, installer dialogs, network transport and app launch. It generates a test Pages site with an ephemeral Ed25519 key and exercises signed metadata, chunk retry and both board repair packages.
Regenerate the tracked checksum with `python3 host/tools/release-package.py --update` after changing packaged files.

## Maintenance

Update this file when the stack, repository map, standard commands, or cross-session constraints change. Put decisions in `docs/decision-log.md` and temporary execution detail in `docs/current-sprint.md` instead.
