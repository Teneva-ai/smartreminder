# SmartReminder

**English** · [简体中文](README.zh.md) · [0.6.18 release notes](docs/release-0.6.18.md) · [License](LICENSE)

**Follow your coding agents from the Mac menu bar.** The bell groups notifications by Mac, project and conversation. You can review a command, answer a two-choice question or read a completed task without leaving your current project. You can use the bell by itself without signing in.

[Install on macOS](#macos-quick-start) · [Connect an agent](#connect-your-agent) · [Pair a board](docs/hardware-and-buttons.md) · [Troubleshooting](docs/troubleshooting.md)

![An approval appears in the bell and on a desk display. One decision clears both prompts. A voice follow-up goes to Codex.](docs/assets/demo.gif)

*Illustration from an earlier build. It combines a CLI approval with a separate Codex voice example. Only eligible Codex conversations on the paired Mac accept voice replies.*

## macOS quick start

You need **macOS 13 or later**, **Node.js 18 or later** and **Xcode Command Line Tools**. The installer builds the bell locally. You can add an agent later.

### Install from a checkout or release

SmartReminder **0.6.18** lets you answer Codex questions on either board. Press middle for Details, right to change the option and middle to confirm. Reopen ChatGPT after updating. [Button guide](docs/hardware-and-buttons.md#board-controls)

SmartReminder lets you switch between paired Macs, keep your saved Wi-Fi networks and review Codex requests on the device. Open the bell menu for **Check device firmware**, **Check for updates** and **About**. Only new Hub accounts need email verification.

Open Terminal in the repository or extract `SmartReminder-0.6.18-<hash>.tar` from [GitHub Releases](https://github.com/Teneva-ai/smartreminder/releases) and open its folder. The `AgentReminder` archive is identical and exists for older updaters. Use one copy. Check prerequisites first, then install.

```bash
bash install.sh --check-env
bash install.sh
```

Writing firmware also requires Python 3 with `venv`. Run `bash install.sh --check-env --flash` to check those prerequisites without writing to a board. The first write may download esptool 4.9.0.

<details>
<summary>Install directly from GitHub without signing in</summary>

These commands pin the installer to the current main commit. It checks the release archive against that commit’s SHA-256 before extracting it. The initial commands use curl. If you need a proxy, [check your download settings](docs/troubleshooting.md#downloads) first.

```bash
repo=Teneva-ai/smartreminder
{ revision="$(curl -q -fsSL --max-redirs 0 -H 'Accept: application/vnd.github.sha' "https://api.github.com/repos/$repo/commits/main")" || { echo "Download failed for api.github.com" >&2; false; }; } &&
[[ $revision =~ ^[a-f0-9]{40}$ ]] &&
{ curl -q -fsSL --max-redirs 0 "https://raw.githubusercontent.com/$repo/$revision/install.sh" -o smartreminder-install.sh || { echo "Download failed for raw.githubusercontent.com" >&2; false; }; } &&
  bash smartreminder-install.sh --ref "$revision"
```

</details>

### Test the bell

1. Open the **SmartReminder** bell. If you have no board, choose **Set up later**. You can close Terminal.
2. Choose **Settings → Send test notification** and open **Notifications**. This checks the local service and connected boards. Test cards are read-only.
3. New installations default to English. Add `--lang zh` to the installer for Simplified Chinese, or choose **Settings → Language → 简体中文** to change the menu and offline Help. Each board has its own language setting.

The installer keeps `~/Applications/AgentReminder.app` and `~/.agentreminder` for compatibility. Use **Settings → Launch at login** to change startup behavior.

## Connect your agent

The installer detects supported agents. Use **Local agent integrations** in the bell to add or change them later.

| Agent | After installation |
| --- | --- |
| Codex CLI and Desktop | Review the `Stop` and `PermissionRequest` hooks in **Settings → Hooks → User config** or `/hooks`. Trust only commands you recognize. |
| Codex Desktop approvals | Enable **Local agent integrations → Codex Desktop approvals** and restart the selected app. Codex runs automatic review first when enabled. Reopen ChatGPT after updating. Authorize a tool once or allow listed file and network access for this turn. A decision in the window, bell or an authorized board clears the other prompts. Read the question, then press the middle button (Details) to see the options without submitting. Details shows one numbered option at a time. Press right (bottom in portrait) to cycle and middle to confirm. Press left to reread the question, then left again to answer on the Mac. For questions asked while Codex keeps working, enable voice replies and select Write your own reply. Press middle, hold right to speak and release to send to the original conversation. A pending approval stays in front. For older firmware or read-only prompts, answer in the original conversation. |
| Claude Code CLI | Start a new `claude` session. Supports `AskUserQuestion` and, from 2.1.76, `Elicitation`. |
| dsh | Configure the Claude Code hooks bridge with the [Cordis example](integrations/dsh/cordis.patch.yml) and the absolute path to `~/.agentreminder/dsh-hooks.json`. |
| WorkBuddy on macOS | Reopen WorkBuddy. The bell shows completions and approval reminders. Confirm commands in WorkBuddy. |

For CLI approvals, the hook runs before the terminal prompt. [Check hook trust, custom paths and a real task](docs/menu-and-updates.md#agent-setup).

## Optional desk devices

Connect one board with a USB data cable. Choose **Add device…**, verify the model, Mac name and six-digit code, then confirm on the board. Back up the original firmware before a first flash. For an existing device, update the Mac first, then use **Bell → Check device firmware**. Installing the Mac service leaves the board firmware untouched.

| Device | Firmware for 0.6.18 | Controls |
| --- | --- | --- |
| [FoloToy AI Passport](firmware/release/folotoy-ai-passport/README.md) | 0.3.64 | Three buttons, 24 px text by default |
| [Waveshare ESP32-S3-Touch-AMOLED-2.16](firmware/release/waveshare-amoled-2.16/README.md) | 0.3.48 | Three buttons and touch, 35 px text by default |

- **Notifications and approvals.** Open **Alerts** for the latest ten messages, starting with the newest unread one. To approve a request, check the action and briefly press the middle button on current firmware. [Button map](docs/hardware-and-buttons.md#board-controls)
- **Switch Macs.** Pair once by USB on each Mac. The board remembers four Macs and connects to one at a time over Bluetooth. Use Settings → Mac to switch or select Auto. Sync Wi-Fi once each at home and at work. [Add or forget a Mac](docs/hardware-and-buttons.md#pairing)
- **Carry your Hub key.** On a signed-in Mac, use Teneva Hub to save an encrypted copy on the board with a separate passphrase. Connect to the new Mac over USB, compare codes, pair, then sign in from the guide. Join approvals still apply. [Save, sign in and erase](docs/menu-and-updates.md#multiple-computers-and-devices)
- **Wi-Fi and Bluetooth.** Bluetooth takes priority. Both radios have independent switches. The board tests each network before saving it and switches automatically among up to four saved 2.4 GHz networks. On a new network, reconnect USB and choose **Sync** or **Skip** if prompted. [Sync and check the connection](docs/hardware-and-buttons.md#wi-fi-and-bluetooth)
- **Voice replies (preview).** Enable **Settings → Codex voice replies (preview)**, open **Details → Reply**, hold right to record for up to 30 seconds and release to send to the original conversation. This requires an audio-capable model and is off by default. If ChatGPT keeps the original chat open, enable **Local agent integrations → Codex Desktop approvals** and reopen ChatGPT after updating. SmartReminder can then reply through the open chat once it is idle. It never creates a new chat or switches models. [Voice guide](docs/passport-voice.md)

## Guides

| I want to… | Open |
| --- | --- |
| Pair, unpair, change networks or use the buttons | [Hardware and controls](docs/hardware-and-buttons.md) |
| Configure agents, update, migrate or uninstall | [Menu and updates](docs/menu-and-updates.md) |
| Receive notifications from another Mac | [Teneva Hub](docs/menu-and-updates.md#multiple-computers-and-devices) · Verify your email when creating an account. Existing users sign in with their key. Networking is built in. Remote approvals require a separate grant. No Tailscale installation or account required. |
| Fix setup, connection or download problems | [Troubleshooting](docs/troubleshooting.md) · **Help…** in the bell also works offline. |
| Read the bundled instructions | [English](host/help.en.md) · [简体中文](host/help.zh.md) |
| Develop or verify a build | [Protocol and SSH](docs/protocol.md) · [Release checklist](docs/release-checklist.md) · [Build and publishing](docs/smartreminder-migration.md) |
