# Contributing to SmartReminder

Thanks for your interest in contributing to **SmartReminder** (by Teneva). Contributions of all kinds are welcome — new ESP32-S3 board ports, AI coding agent integrations, macOS companion improvements, bug fixes, and documentation updates.

## Good places to contribute

- **New ESP32-S3 board ports** (e.g., M5Stack, LilyGO, Seeed, or custom boards): board-specific pinouts and drivers (`firmware/src/board_config.h`, `firmware/src/board_passport.h`) are separated from the shared BLE, Wi-Fi roaming, multi-Mac session encryption, and UI core (`ble_transport.cpp`, `wifi_roaming.h`, `radio_session.cpp`, `ui.cpp`).
- **New AI coding agent integrations**: see `hooks/`, `integrations/dsh/`, and `docs/protocol.md` for how agent events and approvals map to the local host.
- **macOS menu bar & host improvements**: Node.js host (`host/`) and Swift menu bar UI (`host/menu-bar/`).
- **Bug reports & hardware feedback**: open an issue using the templates in `.github/ISSUE_TEMPLATE/`.

## Local setup & verification

Requires macOS 13+, Node.js 18+, and Xcode Command Line Tools. For the [firmware check](docs/device-lab.md#firmware-check) use Python 3.11 or 3.12, Node.js 20+ and a C++17 compiler. The check installs PlatformIO and the simulator locally.

Run `bash host/tools/verify.sh plan` in a full clone. Review shared dependencies and run only the affected [checks](docs/smartreminder-migration.md#github-actions). For example, use `bash host/tools/verify.sh firmware wave` for Waveshare-only input code. Shared firmware needs both boards. Link valid previous results for unchanged areas in the [release checklist](docs/release-checklist.md).

## Pull request guidelines

1. **Branch from `main`** and keep each PR focused on a single change.
2. **Test before pushing** using the relevant `host/tools/verify.sh` target(s).
3. **Keep bilingual docs in sync** when changing user-facing features, CLI flags, or setup steps (`README.md`, `README.zh.md`, and `docs/`).
4. **Never commit secrets or personal data** — no Wi-Fi credentials, pairing keys, local paths, or private logs.
5. **Respect approval safety boundaries**: waking the screen or reading a notification must never trigger an approval, and remote approvals must stay opt-in.

## License

By contributing to SmartReminder, you agree that your contributions will be licensed under the [Apache-2.0 License](LICENSE).
