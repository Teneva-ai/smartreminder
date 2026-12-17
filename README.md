# SmartReminder

**English** | [简体中文](README.zh.md)

`v0.6.5` · `macOS 13+` · `Node.js 18+` · [LICENSE](LICENSE)

Monitor notifications and approve pending actions from AI coding agents (Codex, Claude Code, dsh, WorkBuddy) directly from your macOS menu bar—one click to approve, deny, or answer two-choice prompts.

> **No hardware required**: Start right away with the **macOS menu bar bell** alone. Optionally pair a Waveshare ESP32-S3-Touch-AMOLED-2.16 or FoloToy AI Passport anytime for physical desk approvals and voice replies.

![SmartReminder Demo](docs/assets/demo.gif)

## Key Features

- **Zero-Hardware Ready**: Lives in your macOS menu bar, grouping notifications by session and surfacing pending approvals even when no hardware is paired.
- **Synced Multi-Endpoint Dismissal**: Handle a Codex Desktop approval in the app, the menu bar bell, or a paired device—every other surface dismisses automatically.
- **Optional Desk Hardware**: Pair a Waveshare ESP32-S3 AMOLED 2.16" or FoloToy AI Passport over BLE (primary) with backup 2.4 GHz Wi-Fi and USB support.
- **Local Codex Voice Reply (Beta)**: Hold a button on your paired device to follow up on a local Codex completion card by voice, appended directly to the original session.

## Supported Agents & Optional Hardware

| Category | Supported | Notes |
| --- | --- | --- |
| **AI Agents** | Codex CLI / Codex Desktop | PermissionRequest & Stop hooks, dual-endpoint desktop sync, local voice reply |
| **AI Agents** | Claude Code CLI | Approvals, `AskUserQuestion`, and `Elicitation` (v2.1.76+) |
| **AI Agents** | dsh / WorkBuddy (macOS) | Task completion alerts and local security approval reminders |
| **Hardware (Optional)** | Waveshare ESP32-S3-Touch-AMOLED-2.16 | Touch + 3 physical buttons, BLE-first, battery & charging indicator (`v0.3.38`) |
| **Hardware (Optional)** | FoloToy AI Passport | 3 physical buttons, BLE-first, enterprise PEAP Wi-Fi & voice reply (`v0.3.53`) |

## macOS Quick Start

Requires **macOS 13+**, **Node.js 18+**, and **Xcode Command Line Tools** (Python 3 is only needed when flashing device firmware).

### 1. Install the Menu Bar App

From a cloned repo or extracted Release archive:

```bash
bash install.sh --check-env --lang en
bash install.sh --lang en
```

Or install directly from GitHub with SHA-256 verification (no login required):

```bash
repo=Teneva-ai/smartreminder
{ revision="$(curl -q -fsSL --max-redirs 0 -H 'Accept: application/vnd.github.sha' "https://api.github.com/repos/$repo/commits/main")" || { echo "Download failed. Check api.github.com" >&2; false; }; } &&
[[ $revision =~ ^[a-f0-9]{40}$ ]] &&
{ curl -q -fsSL --max-redirs 0 "https://raw.githubusercontent.com/$repo/$revision/install.sh" -o smartreminder-install.sh || { echo "Download failed. Check raw.githubusercontent.com" >&2; false; }; } &&
  bash smartreminder-install.sh --ref "$revision" --lang en
```

Click the SmartReminder bell in your menu bar when done. If you do not have hardware yet, choose **Set up later** in the wizard. The app is installed at `~/Applications/AgentReminder.app` (kept for backward-compatible upgrades).

### 2. Connect Your Agent

The installer auto-detects and merges hooks for supported agents:

| Agent | Post-Install Step |
| --- | --- |
| **Codex Hooks** | Review and trust AgentReminder's `PermissionRequest` and `Stop` hooks in Desktop **Settings → Hooks** or CLI `/hooks` |
| **Codex Desktop** | In the bell menu, open **Local Agent Integration → Codex Dual-Endpoint Approval (Desktop) → Enable** and restart |
| **Claude Code CLI** | Start a new `claude` session |
| **dsh** | Install the Claude Code hooks bridge pointing to `~/.agentreminder/dsh-hooks.json` ([Cordis example](integrations/dsh/cordis.patch.yml)) |
| **WorkBuddy** | Restart WorkBuddy to receive completion and approval alerts |

For custom config paths, pass `CODEX_HOME` or `CLAUDE_CONFIG_DIR` when running `install.sh`. See official [Codex hooks](https://learn.chatgpt.com/docs/hooks) and [Claude Code hooks](https://code.claude.com/docs/en/hooks) docs.

### 3. Test Notifications & Approvals

1. Choose **Settings → Send Test Notification** from the bell menu (or run `node ~/.agentreminder/app/host/agentreminder.js test`).
2. Start a real session (e.g. `claude --permission-mode default` or `codex --sandbox read-only --ask-for-approval on-request`) and ask the agent to run a harmless action requiring confirmation.

### 4. Optional: Pair Desk Hardware

Plug in a Waveshare ESP32-S3 or FoloToy AI Passport over USB and choose **Add Device…** from the bell menu. The wizard detects existing firmware, flashes if needed, and guides BLE + backup Wi-Fi pairing. See the [Hardware, Buttons & Voice Guide](docs/hardware-and-buttons.md), [Waveshare firmware](firmware/release/waveshare-amoled-2.16/README.md), and [AI Passport guide](firmware/release/folotoy-ai-passport/README.md).

## Privacy & Security

- **Local-first, no account required**: Local notifications, approvals, and voice replies work completely offline from Teneva Hub. Multi-Mac sync is strictly opt-in.
- **Verified installs & updates**: Both the GitHub installer and auto-updater verify SHA-256 digests and signed manifests; app updates never auto-flash hardware.
- **Credentials stay local**: Backup Wi-Fi passwords are written over USB directly to the device and never stored in host configs or logs. Account keys live in macOS Keychain.

## Documentation

| Guide | Topics |
| --- | --- |
| [Release Notes (0.6.5)](docs/release-0.6.5.md) | What changed in Mac host `0.6.5` and matching firmware builds |
| [Offline Help (English)](host/help.en.md) | Built-in offline reference ([简体中文](host/help.zh.md)) |
| [Troubleshooting](docs/troubleshooting.md) | Common issues, USB/BLE checks, and CLI help commands |
| [Hardware, Buttons & Voice](docs/hardware-and-buttons.md) | Pairing, backup Wi-Fi, button map, and local Codex voice reply |
| [Menu, Updates & Multi-Mac](docs/menu-and-updates.md) | Full bell menu reference, migration from AgentReminder, Linux/SSH, and Teneva Hub |
| [Protocol & Remote Access](docs/protocol.md) | Wire protocol, SSH forwarding, and enterprise PEAP Wi-Fi details |
| [Voice Recording Scope](docs/passport-voice.md) | Recording modes and supported Codex audio models |

## Development & Uninstall

```bash
# Run host unit tests & verify bilingual menu bar
node --test host/test/*.test.js
bash host/test/menu-bar.sh

# Uninstall (keeps pairing records and logs)
bash ~/.agentreminder/app/uninstall.sh
```
