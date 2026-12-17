# Menu Bar Reference, Updates & Multi-Mac Sync

> Back to [SmartReminder README](../README.md) · [简体中文](menu-and-updates.zh.md)

## Language & What's New in 0.6.5

New installs default to English. Switch anytime via **Settings → Language**. CLI help follows the Mac setting or accepts `--lang en` / `--lang zh`.

| Component | Highlights | How to Use |
| --- | --- | --- |
| **Mac Host `0.6.5`** | Codex auto-review runs first; human approvals dismiss across all endpoints; improved reconnect & download errors | Check window connection in the bell menu; review changes in **Settings → About** |
| **AI Passport `0.3.53`** | Blue highlight frame on press; faster release response | Short-press middle button, release to approve |
| **Waveshare `0.3.38`** | Same press feedback to prevent accidental long-press or touch approvals | Short-press middle `PWR` or tap **Approve** |

See full [0.6.5 Release Notes](release-0.6.5.md), [Release Checklist](release-checklist.zh.md), and [Migration & CI Flow](smartreminder-migration.zh.md).

## Bell Menu Reference

When idle, only the bell icon is shown. A number indicates unread notification groups; pending approvals and updates show dedicated indicators. Hover over the bell to check online device count.

| Menu Entry | Function |
| --- | --- |
| **Notifications** | Grouped by host, project, and conversation (latest card per group). Opening marks read; devices supporting **Clear** remove the card across menu bar and paired boards. |
| **Pending Approvals** | Works even when hardware is offline. Approve, deny, answer two-choice prompts, or return to the original agent. Default device timeout is 5 minutes. |
| **Device Rows** | Shows name/model, last 4 digits of ID, active channel, USB status, and battery. Expand to **Rename…** (max 24 chars), **Pair & Sync Wi-Fi…**, or **Update Firmware…**. |
| **Add Device…** | Auto-detects USB, downloads/verifies firmware if needed, and walks through pairing. Changes to **Continue Pairing…** when a board is awaiting confirmation. |
| **Local Agent Integration** | Manages hooks on this Mac only: Codex Hooks trust status, Codex Desktop dual-endpoint approval, Claude Code CLI, dsh, and WorkBuddy. |
| **Teneva Hub** | Optional multi-Mac sync: register/sign in with account key, inspect online nodes, or manage remote approval permissions. |
| **Settings → Launch at Login** | Registered as `SmartReminder` in macOS Login Items. Restores bell, background service, and enabled Codex Dock integration. |
| **Settings → Prevent Idle Sleep** | On by default while the host service runs so your Mac stays awake when locked (`Control–Command–Q`). Respects lid close, manual sleep, and low battery. Headless Macs can set `"preventIdleSleep": false` in `~/.agentreminder/config.json`. |
| **Settings → Auto-Check Updates** | Checks host and firmware manifests every 24h (or after 1h when plugging in a USB device). Never auto-flashes hardware. |
| **Settings → Check Device Firmware…** | Compares connected USB boards against local firmware packages offline. |
| **Settings → Check for Updates…** | Inspects host and device versions together. Installing a new firmware package updates the Mac app and keeps all pairings intact. |

## Updating, Migrating & Uninstalling

- **In-app update**: Use **Settings → Check for Updates…** or re-run `install.sh` (pass `--skip-hooks --no-pair` to update host/app only, or `--no-autostart` to skip login registration).
- **Migrating from AgentReminder**: Versions `0.5.44` and `0.5.45` upgrade directly to SmartReminder via **Check for Updates…** (`0.5.43` and earlier should install the transition release first). Existing `AgentReminder.app`, hooks, and `~/.agentreminder` are preserved without reflashing hardware.
- **Custom code signing**: Local builds use ad-hoc signing by default. To keep macOS permissions across updates, set `AGENTREMINDER_SIGN_IDENTITY` to your 40-char certificate SHA-1 fingerprint during install.
- **Uninstall**: Run `bash ~/.agentreminder/app/uninstall.sh` to remove the app, host daemon, and installer-managed hooks while keeping pairing records and logs.

## Multi-Mac Sync (Teneva Hub — Optional)

Standalone single-Mac mode requires no account. To sync notifications and approvals across up to 8 Macs:

1. On your first Mac, open **Teneva Hub → Register Account** and save the generated account key (stored in macOS Keychain).
2. On additional Macs, choose **Teneva Hub → Sign In with Account Key** and paste the same key. `smart-mesh` embeds `tsnet`, requiring no separate Tailscale app or account.
3. Optional security: enable **Confirm New Computer Joins** (8-digit verification code valid for 10 minutes) or rotate keys via **Rotate Account Key** if compromised.
4. **Remote approval is off by default**: On the Mac originating approvals, explicitly authorize each target Mac under **Account Devices → Target Mac → Allow Handling Approvals**. First valid reply wins and dismisses all other endpoints.

## Linux, SSH & Development

- **Linux & headless macOS**: Run the same `install.sh` over USB; pass `--no-menu-bar` (or `--no-menu-bar --no-pair` for remote hook forwarding over SSH). See [Protocol & SSH Forwarding](protocol.md#ssh-远程-agent).
- **CLI utilities**:
  - `node ~/.agentreminder/app/host/agentreminder.js pair` — manual USB pairing
  - `node ~/.agentreminder/app/host/agentreminder.js status` — connection & config check (`approvalTimeoutSec` lives in `~/.agentreminder/config.json`)
  - `bash flash.sh` (Waveshare) or `bash flash.sh --board folotoy-passport` (AI Passport); add `--check` to verify only or `--port DEVICE` to target a serial port
- **Tests & firmware builds**:
  - `node --test host/test/*.test.js` — host unit tests
  - `bash host/test/menu-bar.sh` — bilingual menu bar verification
  - `pio run -d firmware` (Waveshare) / `bash firmware/build-passport.sh` (AI Passport)
