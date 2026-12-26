# SmartReminder

**Put your AI coding agents in your pocket.**

SmartReminder is an open-source ESP32 companion for Claude Code and OpenAI Codex. Receive task notifications, review permission requests, approve or deny actions using physical buttons, and send voice replies to supported Codex conversations.

Works with a nearby Mac over Bluetooth LE or USB, with optional Wi-Fi connectivity. A standalone macOS menu bar app is included.

**macOS 13+ | ESP32-S3 | Apache-2.0**

[**Install on Mac (no hardware needed)**](#quick-start) | [Supported hardware](#supported-hardware) | [Latest release](https://github.com/Teneva-ai/smartreminder/releases/latest) | [简体中文](README.zh.md)

![SmartReminder illustrative walkthrough](docs/assets/demo.gif)

## Your agents work. You get on with your day.

Go for a swim, hit the gym, have lunch, or make yourself a cup of tea.

Keep SmartReminder on your desk, hang it on the wall, or carry it in your pocket. Glance at it to see which agents have finished and which are waiting for your input. Review and respond to requests without switching back to your coding window.

## What you can do

- **Receive notifications:** See completed tasks, permission requests, and supported questions, organized by Mac, project, and conversation.
- **Approve or deny:** Read the request on your device and respond using physical controls.
- **Reply by voice:** Send voice replies to eligible local Codex conversations (preview).
- **Keep approvals in sync:** Respond to a supported Codex Desktop request on one surface and its corresponding prompts clear on the others.
- **Connect without Wi-Fi:** Use Bluetooth LE or USB for a direct connection to your Mac.
- **Switch between Macs:** Move between work, home, and travel without re-pairing — store up to four independent Mac pairings and four verified Wi-Fi profiles on one board.

## How it works

```text
Claude Code ─┐
Codex       ─┼── Mac companion ── BLE / USB / Wi-Fi ── ESP32
Other agents─┘         │
                       └── macOS menu bar
```

SmartReminder collects events from supported coding agents and displays them on your Mac and paired device. Supported responses are sent back to the original agent session.

Your coding agents continue running on their original host. The ESP32 is the notification and interaction device, not the machine running the AI model.

## Supported hardware

| Board | Firmware | Controls |
| --- | --- | --- |
| Waveshare ESP32-S3-Touch-AMOLED-2.16 | v0.3.48 | Touchscreen, physical buttons, microphone |
| FoloToy AI Passport | v0.3.64 | Physical buttons, microphone, speaker |

Both support Bluetooth LE, Wi-Fi, and USB. Firmware flashing and pairing are managed through the Mac app, so you do not need to set up PlatformIO for these supported boards.

Other ESP32-S3 boards require a compatible firmware port.

## Quick start

Requires macOS 13+, Node.js 18+, and Xcode Command Line Tools. Flashing firmware also requires Python 3.

### 1. Install the Mac companion

```bash
git clone --depth 1 https://github.com/Teneva-ai/smartreminder.git
cd smartreminder
bash install.sh --check-env --lang en
bash install.sh --lang en
```

<details>
<summary>Or install directly without cloning</summary>

```bash
repo=Teneva-ai/smartreminder
{ revision="$(curl -q -fsSL --max-redirs 0 -H 'Accept: application/vnd.github.sha' "https://api.github.com/repos/$repo/commits/main")" || { echo "Download failed for api.github.com" >&2; false; }; } &&
[[ $revision =~ ^[a-f0-9]{40}$ ]] &&
{ curl -q -fsSL --max-redirs 0 "https://raw.githubusercontent.com/$repo/$revision/install.sh" -o smartreminder-install.sh || { echo "Download failed for raw.githubusercontent.com" >&2; false; }; } &&
  bash smartreminder-install.sh --ref "$revision"
```

</details>

### 2. Connect your agent

Enable the integrations you use from the Mac app. For Codex Desktop, enable the local Desktop approvals integration and restart the app. For Claude Code CLI, start a new session after setup.

If you installed the Claude Code or Codex plugin separately, its new ID is `smartreminder`. Disable the previous plugin before enabling the new one to avoid duplicate notifications. Existing hooks installed by the Mac app can stay in place.

### 3. Pair your device

Connect a supported board via USB, choose **Add Device** from the menu bar, and follow the firmware and pairing instructions. Back up the device's original firmware before flashing it for the first time.

[Hardware setup and controls](docs/hardware-and-buttons.md)

### 4. Try it

Send a test notification from Settings to verify the connection. Test notifications are read-only; try a real permission request from a supported agent to verify approvals.

## No hardware? Use the Mac menu bar

SmartReminder also works without an ESP32. The Mac app provides a unified inbox for agent notifications and supported approvals.

Choose **Set up later** during installation. You can pair a board whenever you want.

## Supported agent integrations

| Agent | Supported interaction |
| --- | --- |
| Claude Code CLI | Completion alerts, permission requests, and supported questions |
| OpenAI Codex CLI & Desktop | Completion alerts, permission requests, synchronized Desktop approvals |
| DeepSeek dsh | Claude Code-compatible hooks bridge |
| WorkBuddy (macOS) | Completion and approval reminders; approve in WorkBuddy |

## Connectivity and privacy

| Scenario | Connection |
| --- | --- |
| Nearby Mac, no Wi-Fi | Bluetooth LE or USB |
| Configured local network | Wi-Fi |
| Remote Linux or GPU server | SSH forwarding |
| Multiple Macs | Optional Teneva Hub |

Local notifications and approvals do not require a Teneva account. The device-to-Mac link can work without internet access, but your coding agent still needs the connectivity required by its own AI service. Remote approvals are disabled by default and require explicit authorization.

## Documentation

- [Latest release](https://github.com/Teneva-ai/smartreminder/releases)
- [Release notes v0.6.18](docs/release-0.6.18.md)
- [Hardware and controls](docs/hardware-and-buttons.md)
- [Menu bar and updates](docs/menu-and-updates.md)
- [SSH and protocol](docs/protocol.md)
- [Troubleshooting](docs/troubleshooting.md)

## Contributing

New agent integrations, ESP32-S3 board ports, and bug reports are welcome.

Built your own SmartReminder? Share your setup with the community.

## License

[Apache-2.0](LICENSE). Built by Teneva.
