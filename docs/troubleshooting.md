# Troubleshooting and offline help

[SmartReminder home](../README.md) · [简体中文](troubleshooting.zh.md) · [0.6.19 release notes](release-0.6.19.md) · [Offline help](../host/help.en.md)

Open **Bell → Help** for offline instructions. Search by topic or message, then clear the search to restore all ten topics. The **?** button in Device setup opens the pairing instructions. Help works even when the local service is disconnected.

## Setup and pairing

| Symptom | First step |
| --- | --- |
| No board or account | Choose Set up later and try Settings → Send test notification. Local use needs no sign-in. |
| Bell missing after installation | Open `~/Applications/SmartReminder.app` in Finder. This restores the current page or opens the inbox. If the shortcut menu appears at the pointer, choose **Open Inbox**. Finish active device operations before quitting an older bell and retrying. |
| A message is missing from the desktop inbox | Select **All** and clear the search. Check **Settings → Keep notifications**. The default is 30 days. A saved choice overrides the default. Select up to 90 days. A longer period cannot restore expired or cleared messages. If a storage warning appears, check free space and whether only your user can read and write `~/.agentreminder/desktop-inbox/`. |
| No reply box or no confirmation | Test and forwarded notifications are read-only. A pending question may accept only a choice. Update the local service and reopen ChatGPT after updating its bridge. For a busy or missing original chat, check that conversation in Codex. If delivery is uncertain, check it before sending again. |
| New board only lights up, or a known board shows First firmware installation | Connect one board directly using a data cable. Wait about nine seconds. Reconnect known boards first. A first flash overwrites the existing program. Back it up and verify the model. |
| Two boards attached | Compare versions together. Use the last four characters of the device ID and leave only the target attached for pairing or flashing. With no pairings, Check device firmware links to setup. |
| Firmware version unconfirmed | Keep the board powered, reconnect the original device, complete pairing and check its version before considering another flash. |

Connect only one board when flashing. When the Waveshare USB port is missing, hold **BOOT/−** while plugging in USB, then release it. Back up your Passport before its first flash. The flasher checks the existing partition layout and installs esptool when needed. [Waveshare flashing guide](https://docs.waveshare.com/ESP32-S3-Touch-AMOLED-2.16/Instructions-For-Use) · [Passport backup and recovery](../firmware/release/folotoy-ai-passport/README.md#安装与恢复)

If the bell cannot reach the local service, choose **Devices → Add device…** to see the problem and retry. If the board missed a local test, wake it and reconnect paired USB. In setup, send a test to just that board. A Mac update and a firmware write are separate steps. For this version check **SmartReminder 0.6.19**, **AI Passport 0.3.64** and **Waveshare 0.3.48**.

**Codex works but desktop sync is disconnected after login.** Check **Launch at login** and **Sync desktop approvals and questions**. Allow SmartReminder in the background in **System Settings → Login Items & Extensions** if requested. If the desktop app started before sync was ready, save your work and choose [Settings → Codex → Reconnect… → Restart Now](menu-and-updates.md#codex). The bell leaves the running app open until you confirm.

**Question missing or read-only.** Open **Settings → Codex** and check the connection under **Sync desktop approvals and questions**. Save your work and reopen ChatGPT after a service update. Handle any earlier approval first. Middle opens Details. Check the option number before pressing middle again. If you see Continue on Mac, answer in the original chat. Check that chat before retrying an uncertain submission.

### Switching Macs and signing in from a board

- **Paired, waiting to switch.** Finish approvals, voice replies and network tests. On the board select this Mac or Auto under Settings → Mac. A manual choice survives restart. Only one Mac can use the board over Bluetooth at a time.
- **Four Macs already paired.** Select an unused Mac on the board, use Forget Mac → Review, verify the slot and confirm. Retry on the new Mac. Unpair in the bell only removes the local record.
- **Sign-in action missing.** Check both versions, use a data cable and finish pairing and Wi-Fi setup. Save the encrypted copy on a signed-in Mac first. The new Mac must be signed out. Resolve any pending Keychain or join request. Bluetooth cannot transfer a Hub key.
- **Wrong passphrase or outdated copy.** Existing accounts are preserved. Use a backup key to sign in manually or replace the copy from a signed-in Mac. The six-digit pairing code, passphrase and eight-character join code serve different purposes. Sign in again after a denied or expired request.

## Wi-Fi and Bluetooth

| What you see | What to check |
| --- | --- |
| **Bluetooth offline** | Confirm the board’s Bluetooth switch, power and **System Settings → Privacy & Security → Bluetooth** on the Mac. Reconnect USB after an upgrade. |
| No sync prompt after changing networks | Use a data cable and a paired board with Wi-Fi on. The prompt appears once per attachment when the Mac detects a change and the board lacks a Wi-Fi link to the service. Finish setup, an approval or an update first. You can always request **Settings → Wi-Fi sync → Sync** over paired USB or Bluetooth. |
| **Check Mac** or an empty password | Grant Location access to read network names. Check for a compatible 2.4 GHz network with the exact same name. Review the selected network and fill any missing details in the Mac window. You may skip Wi-Fi and continue over Bluetooth. |
| **Turn on** or **Not saved** | For **Turn on**, enable Wi-Fi before restarting or sync again later. For **Not saved**, check the password, signal and router, then retry. A failed test preserves saved networks. |
| **Wi-Fi only** | The board joined the LAN. Wake the paired Mac, open the bell and check for guest isolation or a login portal. **Linked** confirms the service connection. Bluetooth can still carry notifications. |
| No **Retry** | Retry appears with Wi-Fi on, a saved network and a disconnected radio. **Sync first** means there is no saved network. **Update Mac** means the service needs an upgrade. |

[Pair, unpair or switch networks](hardware-and-buttons.md#wi-fi-and-bluetooth)

## Missing notifications or approvals

- If a test arrives but tasks do not, check **Agents** and reopen the agent. For Codex, use **Settings → Codex → Check hook trust…**. [Review hooks and reconnect the desktop app](menu-and-updates.md#codex).
- Codex may handle an action automatically. Desktop sync must be connected for simultaneous prompts. In the CLI, hand the request back to see the native prompt. WorkBuddy confirms its own commands.
- **Antigravity** shows native prompts in the original client. Check the `smartreminder` entry in `~/.gemini/config/hooks.json`, reopen the client and check CLI `/hooks` if applicable. For actionable command cards, enable [Review commands before execution](menu-and-updates.md#antigravity). Long waits can trigger reminders even during normal work.
- For a second Mac, check **Teneva Hub → Account devices** on both Macs and the grant on the originating Mac. After a Keychain failure choose **Retry account access**. Keep your account and data folder in place. [Hub setup and connection checks](menu-and-updates.md#multiple-computers-and-devices)

## Registration email

- To create an account, update SmartReminder first. Existing users can still choose **Sign in with key**. Offline use requires no registration.
- Open the verification page from the bell. A refreshed or bookmarked page lacks the link to the Mac. Choose **Devices → Teneva Hub → Enter email code → Reopen email page**. Allow JavaScript and access to `hub.teneva.ai` and `challenges.cloudflare.com`. Closing the Mac window before verification cancels this attempt.
- Check spam for `noreply@notify.teneva.ai` and check the address you entered. Choose **Resend or change email**. Wait one minute between requests. An hourly or daily limit can require a longer wait. A message about `api.resend.com` means the Hub could not confirm sending. Try again later.
- Enter the latest six digits on the same Mac within ten minutes. A replacement code, five mistakes or a Hub restart invalidates the old code. A new Mac's eight-character join code is separate. Never send either code to support. Preserve the account key for future sign-ins.

## Voice replies

Press middle on a gray **Reply** for the reason. Use a new completion from the paired Mac’s Codex. Enable Details on the board and voice replies in the bell. For **No voice heard**, wait for **Recording**, speak a full sentence near the microphone and watch the level meter. If the conversation is busy, let the task finish. If delivery is uncertain, check the original conversation before trying again. [Recording and cancellation](hardware-and-buttons.md#codex-voice-replies)

## Downloads

Check the exact hostname shown in the error. If an update stops, choose **SmartReminder → Check for updates…** and confirm the same version to reuse verified chunks. If verification fails, obtain a fresh verified copy. For missing or damaged firmware, use **Devices → Add device…** to download and verify the files or reinstall the same service version. [Download sources and integrity checks](menu-and-updates.md#resuming-a-download)

The graphical Mac installer and bell updates use macOS network settings, including the system proxy and automatic proxy configuration. If you set `HTTPS_PROXY` or `ALL_PROXY` in the installer environment, package downloads use curl with those settings. The initial [GitHub installation commands](../README.md#quick-start) and headless installs use curl. If your network requires a proxy, set it in the terminal first or use a browser to download the Release archive.

From a checkout or an extracted release, run `bash install.sh --check-env`. Add `--flash` to include the firmware prerequisites or `--ref main` to check download tools. Keep `--check-env` for a check without installation. Older 0.6.4 installers require Python, lack this check and need `--skip-hooks` when no agent is installed.

## CLI help

The default installation uses the path below. The CLI follows the menu language unless you specify `--lang en` or `--lang zh`. Use 02 for pairing, 03 for connectivity, 06 for voice and 08 for updates. Adjust the path for a custom install.

```bash
~/.local/bin/smartreminder help --lang en
~/.local/bin/smartreminder help 06 --lang en
```
