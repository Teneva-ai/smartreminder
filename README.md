# SmartReminder

**Put your AI coding agents in your pocket.**

SmartReminder is an open-source ESP32 companion for Claude Code and OpenAI Codex. Receive task notifications, review permission requests, approve or deny actions using physical buttons, and send voice replies to supported Codex conversations.

Works with a nearby Mac over Bluetooth LE or USB, with optional Wi-Fi connectivity. A standalone macOS menu bar app is included.

**macOS 13+ | Linux | ESP32-S3 | Apache-2.0**

[**Install on Mac (no hardware needed)**](#quick-start) | [Linux service](#linux) | [Supported hardware](#supported-hardware) | [Latest release](https://github.com/Teneva-ai/smartreminder/releases/latest) | [简体中文](README.zh.md)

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
| Waveshare ESP32-S3-Touch-AMOLED-2.16 | v0.3.50 | Touchscreen, physical buttons, microphone |
| FoloToy AI Passport | v0.3.67 | Physical buttons, microphone, speaker |

Both support Bluetooth LE, Wi-Fi, and USB. Firmware flashing and pairing are managed through the Mac app, so you do not need to set up PlatformIO for these supported boards.

Other ESP32-S3 boards require a compatible firmware port.

## Quick start

These steps are for Mac. For a headless host, see [Linux](#linux).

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

In the Mac bell menu, open **Agents** (**Local agent integrations** in 0.6.18) and choose your agent.

- **Codex** also opens from **Settings → Codex**. [Choose the features you need](docs/menu-and-updates.md#codex). Review hooks in Codex for task notifications and CLI approvals. To sync desktop approvals and questions, turn on desktop sync and reopen the app. With **Launch at login** on, SmartReminder prepares sync early at sign-in. If the app opens first, the bell reminds you to reopen it when ready. Device voice replies are off by default.
- **Claude Code CLI** needs a new session after setup.

If you installed the Claude Code or Codex plugin separately, its new ID is `smartreminder`. Disable the previous plugin before enabling the new one to avoid duplicate notifications. Existing hooks installed by the Mac app can stay in place.

### 3. Pair your device

Connect a supported board via USB, choose **Devices → Add device…** (**Add device…** in 0.6.18), and follow the firmware and pairing instructions. Back up the device's original firmware before flashing it for the first time.

[Hardware setup and controls](docs/hardware-and-buttons.md)

### 4. Try it

Send a test notification from Settings to verify the connection. Test notifications are read-only; try a real permission request from a supported agent to verify approvals.

**Step-by-step guides for [v0.6.18](https://github.com/Teneva-ai/smartreminder/releases/tag/v0.6.18)**

- [Get Claude Code notifications on macOS](https://www.teneva.ai/smartreminder/claude-code-notifications-macos/)
- [Review Codex approvals from the Mac menu bar or pager](https://www.teneva.ai/smartreminder/codex-approvals/)
- [Build and pair an ESP32 pager for Claude Code and Codex](https://www.teneva.ai/smartreminder/esp32-pager/)

For 0.6.20, see [the current menu guide](docs/menu-and-updates.md) for the latest settings.

## No hardware? Use the Mac menu bar

SmartReminder also works without an ESP32. The Mac app provides a unified inbox for agent notifications and supported approvals.

Click the menu bar icon or right-click the Dock icon to open or hide the inbox, find or refresh notifications, review requests and mark unread groups as read. **SmartReminder** includes Mac updates and quick settings. **Devices** includes firmware and Teneva Hub. **Agents** lists the integrations.

Open SmartReminder in Finder, the Dock or **File → Open Inbox** (⌘O). The inbox, settings, setup, help and reports share one window. Use **View** to group and filter messages, **Devices** for Wi-Fi and firmware, and **Agents** for integrations. Choose **Back to Inbox** to resume a draft. Above the search field, choose **All**, **Read** or **Unread** and a host. **Pending** beside Inbox shows open requests.

The inbox starts with the newest messages first, without groups. Choose **View → Group by Project** or **Group by Date**, or return to **Ungrouped**. The app remembers your choice. Each project shows its agent and host beside its name, or on each row if sources differ. Both panes show local time in 24-hour format. Command-click to add or remove individual notifications. Shift-click to select a range. Right-click a selected notification to mark the selection read or unread, or delete it after one confirmation.

Use **↑/↓** to move through the list, **⇧↑/⇧↓** to select a range and **⌘A** to select all visible notifications. **⌘T** marks the selection read, **⇧⌘T** marks it unread and **Delete** asks for confirmation. **Return** focuses the reply field. **⌘Return** sends only while you edit that reply. [Inbox keyboard shortcuts](docs/menu-and-updates.md#inbox-keyboard-shortcuts)

Select a message to view details and local image previews, review a request or type or dictate a reply. Replies to verified local Codex notifications stay in the original conversation. **Window → Hide Inbox** preserves drafts. The Mac keeps each notification for **30 days** by default. Press **⌘,** to open **SmartReminder → Settings…** and choose 1–7, 14, 30, 60 or 90 days. Updates keep your saved choice. [Desktop inbox and privacy](docs/menu-and-updates.md#desktop-inbox)

Choose **Set up later** during installation. You can pair a board whenever you want.

## App and command line

Open `~/Applications/SmartReminder.app` or run `smartreminder open` on macOS. Installation adds `~/.local/bin/smartreminder` without changing your shell profile. Use that full path if the command is missing from `PATH`. Private installations use `$AGENTREMINDER_HOME/bin/smartreminder` and keep the default command unchanged. If a name is already taken, use the fallback shown by the installer.

| Command | Action |
|---|---|
| `smartreminder start` | Start the background service or reuse the running instance. |
| `smartreminder status` · `smartreminder inbox` | Check connections or read notifications and pending requests. |
| `smartreminder restart` | Restart the local service and keep inbox notifications. Finish pending requests and firmware updates first. |
| `smartreminder stop` | Stop the local service. Quit the Mac app first to keep it stopped. New hooks can start it again. |
| `smartreminder help` · `smartreminder uninstall` | Read the offline guide or remove the installation while retaining settings, pairings and logs. |

The background process is `smartreminderd`. Upgrades retain `~/.agentreminder` and compatible hook commands. Older packages that lack this CLI still use `node ~/.agentreminder/app/host/agentreminder.js status` and `~/Applications/AgentReminder.app`.

## Linux

From the repository root, install as the user who runs your agents. Targets include Ubuntu 22.04 and 24.04, Debian 12, Rocky Linux 9 and compatible distributions on x86-64 and ARM64. Use Bash, Node.js 18 or newer and standard command-line utilities. Prefer a maintained Node.js LTS release.

```bash
bash install.sh --check-env --systemd
bash install.sh --systemd --no-pair
~/.local/bin/smartreminder status
~/.local/bin/smartreminder inbox
```

- Setup configures hooks for detected agents. Select one with `--agent codex`, `--agent claude` or `--agent antigravity`, or defer with `--skip-hooks`. Reopen the session and review and trust the hooks in Codex using `/hooks`. Finish a task and check `inbox`. When no device is available, approve in the original terminal.
- `--systemd` uses the default directory and your systemd user session. It starts the service now and at login. Check `systemctl --user status smartreminder`. For boot startup and continued operation after logout, ask the administrator to enable lingering for your user. To upgrade, rerun setup and use `smartreminder restart` after pending work finishes. A direct systemd restart can clear in-memory notifications.
- **Without a systemd user session**, omit `--systemd` from both commands and run `smartreminder daemon` in the foreground or under another supervisor. Use `start` and `stop` for a detached process. Finish pending work and stop that process before switching to systemd.
- For either board, check for `stty` and read/write access to `/dev/ttyACM*` (often the `dialout` group). Connect one board with firmware installed. Run `smartreminder pair`, compare the name and pairing code, confirm on the board, then run `smartreminder test`. A saved Wi-Fi network can work if the host resolves the board’s .local name or can reach its remembered address. The menu bar, Bluetooth, automatic Wi-Fi password lookup and embedded Hub sign-in require a Mac.
- The default service listens on `127.0.0.1:47321`. Other local users may have access to notifications. Use a trusted host and keep this port private. If the board stays with your Mac, [SSH forwarding](docs/protocol.md) is still available. Leave the forwarded port free of local services.
- Check `smartreminder log` for diagnostics. Run `smartreminder uninstall` to uninstall while keeping settings, pairings and logs.

## Supported agent integrations

| Agent | Supported interaction |
| --- | --- |
| Claude Code CLI | Completion alerts, permission requests, and supported questions |
| OpenAI Codex CLI & Desktop | Completion alerts, permission requests, synchronized Desktop approvals |
| DeepSeek dsh | Claude Code-compatible hooks bridge |
| Google Antigravity App, CLI and IDE | [Setup](docs/menu-and-updates.md#antigravity) for completions, questions, reviews, errors, possible stalls, optional command approvals and the opt-in macOS progress pilot |
| WorkBuddy (macOS) | Completion and approval reminders; approve in WorkBuddy |

On macOS, [fast notices](docs/menu-and-updates.md#fast-notices) can reduce startup time for completion hooks in Codex, Claude Code, dsh and WorkBuddy, and for Claude Code and dsh notifications. Enable it per agent. Standard commands remain the default. Switching Codex Stop may require reviewing its trust again.

## Connectivity and privacy

| Scenario | Connection |
| --- | --- |
| Nearby Mac, no Wi-Fi | Bluetooth LE or USB |
| Configured local network | Wi-Fi |
| Linux host | Native USB or Wi-Fi service, or SSH forwarding to a Mac with a board |
| Multiple Macs | Optional Teneva Hub |

Local notifications and approvals do not require a Teneva account. The device-to-Mac link can work without internet access, but your coding agent still needs the connectivity required by its own AI service. Remote approvals are disabled by default and require explicit authorization.

## Documentation

- [Latest release](https://github.com/Teneva-ai/smartreminder/releases)
- [Release notes v0.6.20](docs/release-0.6.20.md)
- [Hardware and controls](docs/hardware-and-buttons.md)
- [Menu bar and updates](docs/menu-and-updates.md)
- [SSH and protocol](docs/protocol.md)
- [Troubleshooting](docs/troubleshooting.md)

## Contributing

New agent integrations, ESP32-S3 board ports, and bug reports are welcome.

Built your own SmartReminder? Share your setup with the community.

## License

[Apache-2.0](LICENSE). Built by Teneva.
