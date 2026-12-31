# SmartReminder 0.6.20 · AI Passport 0.3.67 · Waveshare 0.3.50

## 01 · First install and local use

1. Install from a signed-in Mac desktop. You need macOS 13 or later, Node.js 18 or later and Xcode Command Line Tools. The app compiles locally during installation and updates. Writing firmware requires Python 3 with venv. The first write may download esptool 4.9.0 using pip. Click the SmartReminder icon in the menu bar.
2. Local use requires no Teneva account. You can read notifications and handle approvals without a board. Choose Set up later and return through Devices → Add device.
3. Choose Inbox → Send test notification. Then enable your client under Agents, reopen its session and finish a real task. The default is English. Close the setup guide before switching languages. Choose SmartReminder → Language → English or 简体中文 under the menu bar icon. CLI help follows this setting. Use --lang zh or --lang en to override it.
4. If the menu bar icon is missing, open ~/Applications/SmartReminder.app in Finder or run smartreminder open. Upgrades keep the old path working. Reopening restores your current page. With the window closed and the bell hidden, the shortcut menu can open at the pointer. Choose Open Inbox. If the local service is unavailable, choose Inbox → Retry connection. For a port conflict, finish any device operation and quit the previous app before reopening SmartReminder.

Open SmartReminder from Finder, the Dock or File → Open Inbox (⌘O). Window → Hide Inbox keeps your drafts. Closing the window discards them and leaves the menu bar app running. Choose SmartReminder → Settings… (⌘,) to change the language, notification history or Show in Dock when closed.

Use View to change grouping, filter by host or show the toolbar. The list and details show local time in 24-hour format. Inbox includes Refresh Inbox (⌘R), Reply, read and clear actions, notifications and approvals. Reply focuses the draft. Click Send or press ⌘Return in the reply field to submit it. Devices includes Wi-Fi settings, firmware and Teneva Hub. Agents lists each integration. Choose SmartReminder → Check for updates… for Mac updates. Click the menu bar icon or right-click the Dock icon for shortcuts.

Open or hide the inbox, find or refresh notifications, review requests and open notification groups directly. Mark All Groups as Read covers the groups listed when the menu opened. For the current host, use Inbox in the open window. Retry, pairing codes, reviews and available updates appear when needed. Use SmartReminder for About, updates and quick settings, Settings… for the full page, and Window to switch between open pages. The Dock provides its own Quit command.

Setup, Wi-Fi, email verification, settings, help and reports open in the same window. Choose Back to Inbox to resume a draft. Use Window → Open Pages to revisit an open page. Press ⌘W to close the current page or, in the inbox, close the window. Minimize and reopen from the Dock to return to the same page. Confirmations and file pickers attach to this window.

Above the search field, choose All, Read or Unread on the left and a host on the right. Choose Pending beside Inbox to see open requests. Choose it again to return to All. The newest messages appear first without groups. Use View or … beside Inbox to choose Ungrouped, Group by Project or Group by Date. The app remembers your choice. Expand a project to see its notifications. The agent and host appear beside the project or on each row if sources differ.

Right-click a notification to copy it, mark it read or unread, or choose Delete Notification… and confirm. Command-click to add or remove individual notifications. Shift-click to select a range. Right-click a selected row or use the buttons on the right to act on the selection. A right-click outside the selection affects just that row.

Only visible notifications can be selected. Marking them unread does not alert devices again. Confirming deletion once removes the selected notifications, their drafts and matching cards on connected devices. Other messages and pending requests stay in place.

Inbox keyboard shortcuts

• ↑ and ↓ open rows. ⌘↑ and ⌘↓ jump to the first and last visible rows. ⇧↑ and ⇧↓ adjust a range. ⌘A selects all visible notifications, skipping requests and collapsed projects.
• ⌘T marks the selection read. ⇧⌘T marks it unread. Delete asks for confirmation. ⌘C copies selected notifications in order, without drafts.
• ⌘1, ⌘2, ⌘3 and ⌘4 show All, Read, Unread and Pending. In project view, ← collapses and → expands the current project.
• Space and ⇧Space page through the details. ⌘+ and ⌘− change the text size. ⌘0 resets it.
• Tab and ⇧Tab move between the list, details and available reply field. Esc leaves a draft intact, clears a search or reduces a selection to one row.
• Return focuses the reply field. In that field, Return adds a line and ⌘Return sends. Text fields keep their editing shortcuts. ⌘Return in search never sends a draft or confirms a choice.

Press ⌘F to search the filtered list. Selecting a message marks it read and shows its details. Click a local image to enlarge it. Remote images never load automatically. Choose and confirm an answer or type a reply if available. Approve, deny or hand back permissions separately.

Dictate requests microphone and speech recognition access on first use. Speech is transcribed on this Mac in the app language. Check the draft and click Send or press ⌘Return in the reply field. If on-device recognition is unavailable, type your reply or use macOS Dictation.

Typed replies to verified local Codex completions continue the original chat in read-only mode. The device voice switch is independent. For a missing or busy conversation or uncertain delivery, check the original chat before retrying. Test notifications and forwarded messages are read-only.

The Mac saves individual notifications and their text locally for 30 days by default. Choose 1–7 days, 14 days, 30 days, 60 days or 90 days at the bottom left of the inbox or in Settings → Keep notifications. Updates keep your saved choice. A longer period cannot recover deleted messages. Shortening the period deletes older messages after confirmation. The … menu marks the selected host’s notifications as read or clears history across all hosts and corresponding cards on connected devices. Requests remain pending. The menu bar icon groups messages by conversation.

## 02 · New devices, USB pairing and switching Macs

1. Choose Devices → Add device or Continue pairing. Connect one board using a USB data cable. If only the screen lights up, try another cable or a direct Mac port. For an unresponsive Waveshare, hold BOOT/− while connecting, then release.
2. Wait about nine seconds. Existing firmware should proceed to pairing. If the board worked before, reconnect and check again. A first flash replaces the existing application. Back it up and check the physical model first. Both boards share a USB identifier. Cancel if the model looks wrong.
3. Check the Mac name and any six-digit pairing code. Press middle on AI Passport and Waveshare 0.3.36 or later. On Waveshare 0.3.34 or 0.3.35 press right. Follow the screen labels. Reconnecting to the paired Mac normally needs no confirmation.
4. Leave USB connected and send a test notification from the guide. You can use both boards together after setup. Identify them by the last four ID characters. Pair or flash one at a time.

Choose Unpair… on a device row under Devices, check the ID and confirm. This works online or offline. Only this Mac forgets the pairing and local name. Other devices stay paired. The board keeps its history and Wi-Fi settings. To reconnect, use USB and confirm a new pairing. If the cable is still attached, choose Continue pairing… → Retry pairing.

**Add another Mac.** Use SmartReminder 0.6.20 with AI Passport 0.3.67 or Waveshare 0.3.50. Connect one board over USB. Compare the Mac name and six digits with the Devices menu, setup guide or `pair` command. If they match, press the middle button or tap Allow on Waveshare within 60 seconds. Decline a mismatch. Choose Continue pairing to retry. Upgrading retains the original Mac. The board remembers up to four Macs, each with its own key. Older single-Mac firmware replaces its previous pairing on approval. Update it before adding another Mac.

**Switch computers.** On the board, use Settings → Mac → Switch. The header shows the Mac name. The number identifies its slot even for duplicate names. Each press selects the next Mac, then returns to Auto after one pass. Manual selection survives restart. In Auto, a verified USB connection can select a Mac. With no active link, the first authenticated Bluetooth or Wi-Fi connection selects one. Finish approvals, replies and network tests before switching. Both radios serve the same Mac. Bluetooth connects to one Mac at a time and can be off during USB pairing. A Mac can still use multiple boards.

**Free a slot.** Select the Mac on the board, open Forget Mac → Review and confirm its name and number. This removes that pairing and its local cards, returns to Auto and keeps other Macs, saved networks and the encrypted Hub key. No computer is evicted automatically. The Devices menu’s Unpair action removes only this Mac’s copy. To remove both copies, use both controls. If a legacy USB service requests access with several Macs saved, check the selected Mac before allowing it. Update the service for automatic verification.

## 03 · Bluetooth, backup Wi-Fi and offline boards

Bluetooth LE takes priority. Once connected, a board with its own power can be unplugged. Allow Bluetooth when prompted. If you declined, open System Settings → Privacy & Security → Bluetooth. Check the Bluetooth switch and battery.

Wi-Fi is optional. Pairing tries to sync once. Connect via paired Bluetooth or USB, open Backup Wi-Fi settings for the right board and choose a 2.4 GHz network. Reading network names needs Location permission. Enter passwords only in the setup window. Verify the server certificate on an enterprise network.

**On the board**, open Settings and press Next until Wi-Fi is selected. Use the middle key or tap the matching Waveshare control. For verified networks, use AI Passport 0.3.55 or Waveshare 0.3.41 and SmartReminder 0.6.10 or later.

- **Wi-Fi** switches On or Off independently of Bluetooth and USB. On automatically tries saved 2.4 GHz networks. Off keeps the saved settings. Previous Auto and Always settings both become On. Keeping both radios on can shorten battery life.
- **Wi-Fi sync** copies the Mac’s network settings over paired Bluetooth or USB. On 5 or 6 GHz, the Mac checks for a compatible 2.4 GHz network with the exact same name. If you see Check Mac, review the preselected network or pick another 2.4 GHz network. When you request sync on the board, macOS may ask once to autofill the current personal network’s password from Keychain. If you decline or no password is available, enter it in the Mac window. Update Mac means the service needs updating.
- **Testing** means the board is joining the selected network and checking that its IP address stays stable. **Saved** confirms storage. **Not saved** leaves the old networks available. Check the password, signal and router, then sync again. **Turn on** means the board holds the latest request in memory. Enable Wi-Fi before restarting to test and save it.
- **Status** shows **Wi-Fi only** after joining the network and **Linked** after the paired Mac authenticates over Wi-Fi. If it stays on Wi-Fi only, wake the Mac, open Devices and check that both devices can reach each other on the LAN. With Wi-Fi on and a saved network, press **Retry** while disconnected to reconnect immediately. When connected, the middle button is hidden. If you see Sync first, choose Wi-Fi sync.
- **Bluetooth** toggles independently. Both switches survive a restart. With both off, use paired USB or turn a radio back on. Notifications and replies still go through the paired Mac.

**After changing networks**, connect the paired board by USB with Wi-Fi on. If the Mac detects a different network and the board has no Wi-Fi link to the service, the app offers to sync once per USB connection. Check the board ID and network, then choose **Sync** or **Skip**. Skip keeps your saved networks. If the name or security differs, choose a 2.4 GHz network manually. Bluetooth can stay connected.

**Adding another network.** Pair once, then sync at each location. The board keeps up to four distinct network names, including the existing one after an upgrade. A verified password change updates the same slot. A fifth network replaces the oldest written entry after verification. Large enterprise certificates can fill storage sooner. If the Mac is unavailable for about 45 seconds, the board tries other saved networks, then waits before repeating. Bluetooth stays independent.

If both wireless links fail, reconnect paired USB. A live firmware check requires a connected device. Sync again after a network or certificate change.

## 04 · Agent integrations, approvals and missing notifications

A blue outline marks a press. Release middle promptly on the same card to approve. Holding or changing cards cancels the press. On Waveshare, tap Allow and release inside it. Sliding off or mixing touch and keys does not approve.

**Fast notices on macOS.** With Xcode Command Line Tools, run smartreminder install claude --fast-notices for existing completion and notification hooks. Replace claude with dsh for the same events, or codex or workbuddy for completions. Use --standard-notices to revert before downgrading. After switching, reopen the client and review any changed Codex Stop command in /hooks. Approvals and answers keep their original paths. For long messages the original hook supplies the full text to the Mac inbox. Devices still receive a short preview.

**Antigravity.** Enable Agents → Antigravity and reopen the client. Check the smartreminder entry in /hooks in the CLI. Questions, reviews, errors and possible stalls appear in Notifications. A long task can still be running. Answer questions and handle native prompts in the original conversation.

Review commands before execution is off by default. It pauses supported commands, even those normally allowed. Cards show the directory and command, which may contain sensitive information. Press middle to allow once, left to deny or right to use Antigravity’s own rules. Timeout and unavailable reviewers also fall back to those rules.

Optional macOS pilot. To reduce the time spent reporting progress to a local service, run smartreminder install antigravity --fast-progress with Xcode Command Line Tools installed. Use --standard-progress instead to restore the original commands before downgrading. Reopen Antigravity after either change. Command review stays separate.

**Codex permission requests.** Under Settings → Codex, turn on Sync desktop approvals and questions. Reopen ChatGPT after updating SmartReminder. Review the request on the active Mac’s board. Press middle to allow, left to deny or right to return to Codex. Waveshare also accepts a tap on the matching button. Tool consent applies once. Network and listed file permissions last only for the current turn. Use the computer for sign-in, typed input, unclear requests or permissions that do not fit on the card. Automatic review still runs first when enabled.

If even a test is missing, check the service, connection and pairing. If the Mac receives it but the board does not, reconnect USB and send a targeted test from the setup guide. Press once to wake a dark screen.

Settings → Codex and Agents → Codex open the same page in the SmartReminder window. Choose task notifications and CLI approvals, desktop sync or device voice replies independently. Voice is off by default (topic 06). The bell flags hooks that need review with a brief banner and a menu entry.

1. Under Task notifications and CLI approvals, choose On to install missing hooks. Off keeps the hook definitions. A connected desktop app can still send task notifications through trusted hooks. Choose Check hook trust for the status of task notifications (Stop) and approval requests (PermissionRequest), the source of the check and next steps. Use Install missing hooks if offered.
2. Choose Review in Codex in the window or report. In Codex Settings, search for Hooks, open Hooks → User config and expand each event. In Simplified Chinese, search for 钩子 and open 钩子 → 用户配置. Without the desktop app, use /hooks in the Codex CLI. Inspect commands containing smartreminder.js or the legacy agentreminder.js and trust only those you recognize. Enable disabled entries in Codex.
3. Choose Recheck in the report. You get a result even when unchanged. If it fails, check that Codex is available and retry. The local setting, desktop connection and checks never grant trust.

If tests arrive but real tasks do not, check Agents. For desktop requests, turn on Sync desktop approvals and questions and reopen ChatGPT. Choose Desktop App lets you select a different copy. Reopen Claude Code or WorkBuddy after setup. WorkBuddy command approvals stay on the Mac. dsh also needs the hooks bridge.

Previously granted operations may proceed directly. Read each request before deciding. When unsure, continue on the computer. The first valid decision wins. Reading a card never grants permission.

With automatic review, Codex decides first. Only a supported request that still needs your input appears in Codex Desktop, the bell and all connected, authorized boards. One decision clears the other copies. To Mac leaves the choice with Codex.

With Launch at login and desktop sync on, SmartReminder prepares sync early at sign-in. Turning either off stops this helper. If prompted, allow SmartReminder to run in the background in System Settings → Login Items & Extensions. If the bell is waiting for the desktop app, open Codex. If the app opened too early, the bell asks you to reopen it. It never quits the app automatically. Save your work first, then choose Settings → Codex → Reconnect → Restart Now. Until connected, handle desktop requests in Codex.

## 05 · Controls and notification history on both boards

On AI Passport 0.3.67 and Waveshare 0.3.50, left, middle and right in landscape correspond to top, middle and bottom in portrait. The first press wakes a dark screen.

Battery status appears to the right of the computer name. A green bolt on Waveshare means charging. Passport shows a USB icon when connected to a USB host and “--%” when the battery reading is unavailable.

Home. Press middle for Settings or right to open the newest unread message among the last ten. New cards appear automatically. An active approval or reply takes priority.

Notifications. Left returns, middle opens details and right advances. Opening details or viewing for two seconds marks a card read. A quick skip leaves it unread. The blue count on Home shows unread cards. The menu bar icon groups by conversation. The desktop inbox and the board keep separate messages.

**Volume.** In Settings → Volume, press Adjust to cycle through High → Low → Quiet → Mute. Each audible level plays a preview.

**Scroll speed.** From Volume, press Next four times, then press Adjust to switch between Slow (default, 2× the 0.6.16 speed) and Fast (4×). Each board remembers its choice. Long Mac and project names scroll sideways on separate lines. Long previews, details and requests scroll vertically. Turning a page or swiping on Waveshare pauses automatic scrolling for 5.5 seconds.

Details. Left returns, middle opens Reply and right (Page) turns the page. In Settings, left returns, middle adjusts and right selects the next item. Set volume, font (Passport defaults to 24 px with 21 available, Waveshare to 35 px with 40 available), orientation (Layout), Show Details (Details), Scroll speed and screen timeout (Sleep) (15, 30 or 60 seconds). Turning off details hides replies. Choose Language with Next, then press Adjust to switch immediately. Each board saves its own choice. Paired boards keep Chinese on the first upgrade. New boards start in English. The Mac setting is independent. Messages retain their original text.

Approvals. Left denies, middle approves and right returns to the Mac. For a card marked First and Second, left selects the first option and middle the second. Follow the labels on screen.

Read the question, then press the middle button (Details) to see the options without submitting. Details shows one numbered option at a time. Press right (bottom in portrait) to cycle and middle to confirm. Press left to reread the question, then left again to answer on the Mac. For questions asked while Codex keeps working, enable voice replies and select Write your own reply. Press middle, hold right to speak and release to send to the original conversation. A pending approval stays in front. For older firmware or read-only prompts, answer in the original conversation.

## 06 · Codex voice replies and recording problems

Recording starts more reliably on AI Passport, including after a muted startup. Both models reduce gaps in speech. If you see Recording unavailable, check the firmware version in Devices → Check device firmware. Wait for alerts to finish, then try again. If the issue persists, reply from the original chat.

1. You need AI Passport 0.3.50+ or Waveshare 0.3.36+, an audio-capable model and the Codex runtime bundled with ChatGPT on this Mac. Enable Show Details on the device and Settings → Codex → Device voice replies (preview) on the Mac. Voice is off by default.
2. When you see “进入详情可回复” (open details to reply), press middle to open the local Codex completion, press middle again for Reply and verify the destination. Left cancels before recording. Hold right, or bottom in portrait. Speak once recording starts. Release to send. Capture stops at 30 seconds. Release promptly when full. Later speech will be lost.
3. Audio is appended to the original conversation and may stay in its history. The turn runs read-only. No new thread is created. If the older Record and Stop controls appear, follow the confirmation prompt.

For a live Codex question, open Details and select **Write your own reply** when offered. Press middle to open the voice screen. Hold right (bottom in portrait) to speak and release to reply in the original turn. To disable voice on one board, turn off **Show Details** on that board. This also hides notification details. You can still choose a numbered answer. After sending a voice reply to a completion, you can turn the page or go back as soon as the receipt appears.

Press middle on a gray Reply to see why it is unavailable. Test notifications, remote messages and older cards with no trusted destination are read-only. Try a fresh local Codex completion.

If no voice is detected, speak a full sentence near the microphone and watch the level meter. Short or silent clips are discarded. If ChatGPT keeps the original chat open, enable Settings → Codex → Sync desktop approvals and questions and reopen ChatGPT after updating. SmartReminder can then reply through the open chat once it is idle. It never creates a new chat or switches models. If the chat stays busy, wait for the task to finish or continue in its original window. If resuming fails, check the original conversation, model and voice setting. Check the conversation before resending after an uncertain result.

## 07 · Waveshare 2.16-inch touch and buttons

For 0.3.36 and later, follow sections 05 and 06. With USB facing down the buttons are BOOT/−, PWR and + from left to right. Tap PWR briefly. After rotation, follow the labels from top to bottom. The first touch wakes a dark display.

Tap a control or swipe on the text to scroll. After choosing Reply, hold the on-screen recording control. Speak when recording starts and release in place to send. Sliding off the control cancels recording.

Before upgrading, note the change from 0.3.34 and 0.3.35. The middle button now accepts pairing and approvals. Right hands approvals back to the Mac. Find volume and rotation in Settings on Home.

## 08 · Service updates and device firmware

Press Return to install the Mac update or advance the pairing guide. Press Esc to defer. Confirm pairing on the device. Review the target before clicking Start flashing. Service updates leave the board firmware untouched. For manual installation, choose `SmartReminder-0.6.20-<hash>.tar`. The second tar file has the same checksum and supports older updaters. Install only one copy.

With the installer on disk, run bash install.sh --check-env to check prerequisites without installing. If a download fails, check the exact domain shown in the alert or terminal, including any GitHub download host, then retry. A checksum failure requires a fresh verified download. Old GitHub updaters and the signed updates.teneva.ai feed use different hosts.

1. Choose SmartReminder → Check for updates… and review the version and feature summary. On older clients the installer shows the summary. Choose Later to defer. The menus remain usable while the upgrade summary is open. SmartReminder → About SmartReminder shows the installed version, teneva.ai and a bulleted list of improvements. Use Check device firmware to see device details after reconnection. Service upgrades preserve pairing and leave board firmware untouched.
2. Devices → Check device firmware… compares boards against local packages offline. Keep any newer firmware. Install the Mac update first for new firmware packages. On legacy Passport, keep Bluetooth connected and follow Upgrade legacy firmware.
3. Finish approvals. Connect only the target and check the model, ID suffix, version and changes. Leave USB connected throughout writing and restart. Once the version is verified, send a test notification. If unconfirmed, reconnect and check the version before considering another flash.
4. Retry failed online checks later. For missing or damaged firmware packages, follow Add device to download and verify them or reinstall the same service version. Keep your existing configuration and pairings.

SmartReminder uses macOS system proxy settings. If downloads stall, check the proxy or automatic configuration in System Settings → Network, then retry. An explicit HTTPS_PROXY or ALL_PROXY in the installer environment takes precedence for package downloads. Terminal bootstrap commands and headless installs use curl.

If a Mac update stops, choose SmartReminder → Check for updates… again and confirm the same version. The installer rechecks saved chunks and resumes interrupted ones where supported. If the server ignores the requested range, only that chunk restarts. The installer clears the download cache after verification.

SmartReminder checks updates.teneva.ai first and tries smartreminder-updates.pages.dev on network errors. Only if neither host supplies a verified chunk can the installer download the complete matching archive from the official GitHub Release. A trusted signed manifest and installer are required. The updater verifies every chunk and the archive before installation.

## 09 · Multiple Macs and account safety

Local use requires no sign-in. For a new account, choose **Devices → Teneva Hub → Register → Open verification page**. Enter your email at hub.teneva.ai, complete the Cloudflare check and select **Send code**. In Devices, choose **Teneva Hub → Enter email code**, enter the latest six digits within 10 minutes and click **Register**. Save your account key. Email cannot recover a lost key.

If no message arrives, check spam for noreply@notify.teneva.ai. Use **Reopen email page** and request another code after a minute. Five mistakes invalidate a code. Closing the code window before verification cancels this attempt. Keep keys and codes out of chat and logs. To use an existing key, close the email code window first. Then paste the key or import it from a paired USB device.

Existing accounts and other Macs use **Sign in with key**. If join approval is enabled, open Devices → Teneva Hub → Review join request on a signed-in Mac. Compare the eight-character codes on both Macs before allowing access. Later keeps the request pending for the rest of its ten-minute lifetime.

The app and service automatically use a shorter local address when the data folder path is long. Keep your data folder and account in place. If the local session still fails, check your Mac user’s permissions on the data and temporary folders and restart SmartReminder.

A Keychain prompt for an existing Hub account can remain open while you use local notifications, approvals and device settings. If access fails, choose **Devices → Teneva Hub → Retry account access**. The existing account is preserved.

The Mac installer includes tsnet in smartreminder-mesh. No Go toolchain, Tailscale app, CLI or Tailscale account is needed. Open Teneva Hub for diagnostics. One node means only this Mac is online. For connection failures, check sign-in and HTTPS and WebSocket access to hub.teneva.ai. If the component is missing or damaged, reinstall SmartReminder from a complete package.

Check both Macs in Account devices. Remote approvals are off by default. Grant access to a specific Mac from the originating computer. Remote messages are readable. Voice replies are local only. Offline computers can miss events.

Save the account key before signing out of the last Mac. If exposed, have the manager rotate it. Other Macs must sign in again and renew approval grants.

**Carry your Hub key on a board**

1. On a signed-in Mac, connect a paired board by USB. Open Devices → Teneva Hub → Save encrypted key on the target board. Check the ID, set a separate passphrase of at least 12 characters twice and confirm on the board. Keep a separate backup of the account key.
2. On the new Mac, install SmartReminder and pair over USB first. After pairing and Wi-Fi setup, choose Sign in to Teneva Hub from this board in the guide or Sign in from the board in the Teneva Hub menu. Enter the passphrase and confirm on the board within 60 seconds. The Mac creates its own session. If join approval is enabled, compare the separate eight-character Hub code on a signed-in Mac and approve within ten minutes. Signing in leaves remote approval permissions unchanged.
3. Each board holds one encrypted copy. Save, replace, sign in and erase require verified USB and board confirmation. Bluetooth and Wi-Fi cannot retrieve it. A signed-in Mac can replace the copy after key rotation or a forgotten passphrase. Erase the copy before handing over the board. Erasing it leaves existing sessions, pairings and networks intact. If you lose a board, remove local pairings and rotate the account key if it may have been exposed. The passphrase protects only the Hub copy. The board’s Wi-Fi and local pairing records remain in ordinary flash.

## 10 · Command line and uninstall

On Linux, use Bash and Node.js 18 or newer. Run `bash install.sh --no-pair --systemd` for a user service. Without a systemd user session, omit `--systemd` and run `smartreminder daemon` in the foreground. Replace `daemon` with `status`, `inbox`, `pair` or `test` in another terminal. Use USB or paired Wi-Fi. The menu bar app, Bluetooth and automatic Wi-Fi credential lookup require macOS.

The default installer adds ~/.local/bin/smartreminder. If this directory is missing from PATH, use the full path. Private installations use $AGENTREMINDER_HOME/bin/smartreminder. If another command uses the same name, use the fallback printed by the installer.

Run smartreminder start, status, restart or stop to manage the local service. Starting again reuses the running service. Restart keeps inbox notifications. Finish pending approvals and firmware updates before restarting. Quit the Mac app first if the service should stay stopped. A new agent event may start it again.

For one topic, run smartreminder help 06 --lang en.

For a default installation, run smartreminder help --lang en in Terminal. Replace help --lang en with version, status or log to check the version, service or recent logs. Redact sensitive data before sharing diagnostics.

Use start and stop to manage the service, pair to start USB pairing or test for a notification and a simulated approval. Use install codex, install claude, install dsh, install antigravity or install workbuddy to set up an integration. On the Mac, you can also use the menus in SmartReminder.

Finish active work and quit SmartReminder before running smartreminder uninstall --lang en. Uninstall keeps pairings and logs. Use your own directory if you set AGENTREMINDER_HOME.
