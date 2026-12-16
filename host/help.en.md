# SmartReminder 0.6.3 · AI Passport 0.3.50 · Waveshare 0.3.34

## 01 · First install and local use

1. Install from a signed-in Mac desktop. You need macOS 13 or later, Node.js 18 or later, Python 3 and Xcode Command Line Tools. Open the bell in the menu bar.
2. Local use requires no Teneva account. You can read notifications and handle approvals without a board. Choose Set up later and return through Add device.
3. Choose Settings → Send test notification. Then enable your client under Local agent integrations, reopen its session and finish a real task.
4. If the bell is missing, open ~/Applications/AgentReminder.app in Finder. Upgrades keep this filename. If the local service is unavailable, choose Retry connection. For a port conflict, finish any device operation and quit the previous bell before reopening the app.

## 02 · New devices, USB pairing and switching Macs

1. Choose Add device or Continue pairing. Connect one board using a USB data cable. If only the screen lights up, try another cable or a direct Mac port. For an unresponsive Waveshare, hold BOOT/− while connecting, then release.
2. Wait about nine seconds. Existing firmware should proceed to pairing. If the board worked before, reconnect and check again. A first flash replaces the existing application. Back it up and check the physical model first. Both boards share a USB identifier. Cancel if the model looks wrong.
3. Check the Mac name on the board. Press middle on AI Passport or right on Waveshare. Pairing with another Mac replaces the old pairing. Reconnecting to the paired Mac normally needs no confirmation.
4. Leave USB connected and send a test notification from the guide. You can use both boards together after setup. Identify them by the last four ID characters. Pair or flash one at a time.

## 03 · Bluetooth, backup Wi-Fi and offline boards

Bluetooth LE takes priority. Once connected, a board with its own power can be unplugged. Allow Bluetooth when prompted. If you declined, open System Settings → Privacy & Security → Bluetooth. Check the Bluetooth switch and battery.

Wi-Fi is optional. Connect USB, open Backup Wi-Fi settings for the right board and choose a 2.4 GHz network. Reading network names needs Location permission. Enter passwords only in the setup window. Verify the server certificate on an enterprise network.

After about eight seconds without Bluetooth, the board tries saved Wi-Fi. If both fail, reconnect paired USB. A live firmware check requires a connected device. Sync again after a network or certificate change.

## 04 · Agent integrations, approvals and missing notifications

If even a test is missing, check the service, connection and pairing. If the bell receives it but the board does not, reconnect USB and send a targeted test from the setup guide. Press once to wake a dark screen.

If tests work but real tasks are silent, check Local agent integrations. Review AgentReminder’s PermissionRequest and Stop in Codex Settings → Hooks or CLI /hooks. Reopen ChatGPT after configuring desktop approvals. Reopen Claude Code or WorkBuddy after setup. WorkBuddy command approvals stay on the Mac. dsh also needs the hooks bridge.

Previously granted operations may proceed directly. Read each request before deciding. When unsure, continue on the computer. The first valid decision wins. Reading a card never grants permission.

## 05 · AI Passport controls and notification history

For 0.3.50, left, middle and right in landscape correspond to top, middle and bottom in portrait. The first press wakes a dark screen.

Home. Press middle for Settings or right to open the newest unread message among the last ten. New cards appear automatically. An active approval or reply takes priority.

Notifications. Left returns, middle opens details and right advances. Opening details or viewing for two seconds marks a card read. A quick skip leaves it unread. The blue count on Home shows unread cards. The Mac groups by conversation while Passport keeps separate messages.

Details. Left returns, middle opens Reply and right turns the page. In Settings, left returns, middle adjusts and right selects the next item. Set volume, font (24 by default or 21), orientation, Show Details and screen timeout (15, 30 or 60 seconds). Turning off details hides replies.

Approvals. Left denies, middle approves and right returns to the Mac. For a two-choice question, left selects the first option and middle the second. Follow the labels on screen.

## 06 · Codex voice replies and recording problems

1. You need AI Passport 0.3.50, an audio-capable model and the Codex runtime bundled with ChatGPT on this Mac. Enable Show Details on Passport and Settings → Codex voice replies (preview) on the Mac. Voice is off by default.
2. Open a local Codex completion, press middle for Reply and verify the destination. Left cancels before recording. Hold right, or bottom in portrait. Speak once recording starts. Release to send. Capture stops at 30 seconds. Release promptly when full. Later speech will be lost.
3. Audio is appended to the original conversation and may stay in its history. The turn runs read-only. No new thread is created. If the older Record and Stop controls appear, follow the confirmation prompt.

Press middle on a gray Reply to see why it is unavailable. Test notifications, remote messages and older cards with no trusted destination are read-only. Try a fresh local Codex completion.

If no voice is detected, speak a full sentence near the microphone and watch the level meter. Short or silent clips are discarded. If resuming fails, check the original conversation, model and voice setting. Check the conversation before resending after an uncertain result.

## 07 · Waveshare 2.16-inch controls

For bundled firmware 0.3.34, hold the board with USB facing down. Tap or press once to wake. On notifications, left goes back one card, middle clears and right advances. The touch buttons work too. Clearing syncs to connected devices.

On idle and notification screens, hold left to rotate. Hold right or tap the volume icon for Loud, Soft or Mute. During approval, press left to deny, middle to return to the Mac or right to approve. Hold left to scroll or right to rotate.

Passport details and voice controls are unavailable on this version. Keep a newer board version installed.

## 08 · Service updates and device firmware

1. Check for updates from the bell and review changes. On older clients the installer shows the summary. Choose Later to defer. After restart, reopen Settings → What’s new. Service upgrades preserve pairing and leave board firmware untouched.
2. Settings → Check device firmware compares boards against local packages offline. Keep any newer firmware. Install the Mac update first for new firmware packages. On legacy Passport, keep Bluetooth connected and follow Upgrade legacy firmware.
3. Finish approvals. Connect only the target and check the model, ID suffix, version and changes. Leave USB connected throughout writing and restart. Once the version is verified, send a test notification. If unconfirmed, reconnect and check the version before considering another flash.
4. Retry failed online checks later. For missing or damaged firmware packages, follow Add device to download and verify them or reinstall the same service version. Keep your existing configuration and pairings.

## 09 · Multiple Macs and account safety

Local use requires no sign-in. To sync Macs, register through Teneva Hub and save your account key. Sign in on other Macs using that key. No Tailscale installation or account is required. If join approval is enabled, approve a new Mac from a signed-in computer. Keep keys out of chat and logs.

Check both Macs in Account devices. Remote approvals are off by default. Grant access to a specific Mac from the originating computer. Remote messages are readable. Voice replies are local only. Offline computers can miss events.

Save the account key before signing out of the last Mac. If exposed, have the manager rotate it. Other Macs must sign in again and renew approval grants.

## 10 · Command line and uninstall

For one topic, run node ~/.agentreminder/app/host/agentreminder.js help 06 --lang en.

For a default installation, run node ~/.agentreminder/app/host/agentreminder.js help --lang en in Terminal. Replace help --lang en with version, status or log to check the version, service or recent logs. Redact sensitive data before sharing diagnostics.

Use start and stop to manage the service, pair to start USB pairing or test for a notification and a simulated approval. Use install codex, install claude, install dsh or install workbuddy to set up an integration. Prefer the bell when using the menu app.

Finish active work before running bash ~/.agentreminder/app/uninstall.sh --lang en. Uninstall keeps pairings and logs. Use your own directory if you set AGENTREMINDER_HOME.
