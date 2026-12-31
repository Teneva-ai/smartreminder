# SmartReminder product requirements

SmartReminder lets people follow agent work from the Mac menu bar or a paired desk device. The bell works on its own. A device adds a glanceable display and physical controls. [0.6.20 release notes](release-0.6.20.md) describe the update and how to review pending requests.

## Opening and managing the service

Open `SmartReminder.app` or use `smartreminder open` on the Mac. Reopening the app and repeated starts reuse the current service. The same terminal command manages the service on macOS and Linux. Restart preserves notifications and leaves pending requests, firmware upgrades and SSH-forwarded services alone. See [commands](../README.md#app-and-command-line).

## Desktop inbox on Mac · 0.6.19

Open one two-pane window from Finder, the Dock or the menu bar icon without a board. Offer a native Mac toolbar and menu bar. Use the app menu for Settings (⌘,) and Mac updates, View for grouping and filters, Inbox for messages, Devices for setup, firmware and Teneva Hub, and Agents for integrations. Offer the same shortcuts from the menu bar icon and Dock. Put inbox visibility, search, refresh, approvals, grouped notifications, settings and help first. Offer bulk read only for the listed unread groups. Surface connection recovery, pairing, reviews and updates when relevant. Use desktop categories for the remaining commands and let macOS provide Quit in the Dock. Show settings, help, device setup, Wi-Fi, registration and reports as pages. Attach confirmations and file pickers to the same window. Login stays in the background. Showing the Dock icon with no windows is optional. Switching pages, hiding and minimizing preserve selection and drafts. Closing the window discards drafts and leaves the service and menu bar app running.

Show the newest items first without groups by default. Remember a choice of ungrouped, project or date view. Right-align the shared agent and host in the project header. For mixed sources, date groups or an ungrouped list, show them on each row. Use the message text of automation heartbeat reports for previews, details and search. Preserve the original record and permission prompts. Place All, Read and Unread beside the host picker. Keep Pending beside the inbox title. Combine each filter with the chosen host and search term. Align the list and reading pane below their headers. Clicking one notification opens it and marks it read. Command-click toggles individual notifications and Shift-click selects a visible range without sending read receipts. Show the selected notifications and read counts in the right pane. Offer read, unread and confirmed deletion on a selected row’s context menu and in the selection summary. A right-click outside the selection acts on one notification. Keep other turns and live requests intact. Marking a notification unread must never trigger a fresh device alert. Show the conversation, title, source, time, details, local image previews and supported actions on the right. Preserve drafts on new arrivals. Allow typing or on-device dictation with explicit submission.

Support keyboard navigation, range selection and confirmed batch operations on visible notifications. Keep search, filters, project folding, detail paging, text size and reply focus accessible from the keyboard. Copy selected notifications in display order without their drafts. Preserve native text editing. Only accept ⌘Return for a text reply while editing that same message. Choices and permission decisions require their own controls.

Keep individual Mac notifications for a rolling 1–7, 14, 30, 60 or 90 days. Use 30 days unless a period was explicitly saved. Confirm any reduction or full clear. Keep separate limits for the grouped bell and the ten newest messages on a board. Live requests can be answered once and are never restored as actionable history. Typed replies to verified local Codex completions must continue only the original conversation. Explain unavailable targets and uncertain delivery without resending.

## Optional macOS notice acceleration

Users can switch existing Codex, Claude Code, dsh and WorkBuddy completion hooks [individually](menu-and-updates.md#fast-notices). Claude Code and dsh can also speed up notifications. Keep the original language, title, project, conversation, preview and pause settings. Preserve the native path for all approvals, questions and answers. Leave plugin definitions and unrelated settings intact. Codex users review any changed Stop command in Codex. Switching back must restore the original commands without a firmware change.

## Antigravity integration

The optional macOS progress mode should reduce overhead during repeated tool calls. Switching modes keeps approval preferences, Stop, existing timeouts and client-owned settings intact. Users can restore the standard commands without reinstalling the service or updating a board.

Receive questions, review reminders, errors, prolonged waits and task results while working in the app, CLI or IDE. Verify a silent fast tool, two parallel calls and cancellation. With optional command review on, test approval, denial and return to the original client on both boards. Keep questions read-only. See [setup and limits](menu-and-updates.md#antigravity).

## What to verify in 0.6.20

Upgrade from 0.6.19. Check standard and optional fast hooks for all five agents, including old command paths, trust, approvals, choices, typed replies and long messages with images. Test an unavailable local service and a lost acknowledgement. Keep the original conversation as the only reply target. Check recording from a muted startup, capture quality and Bluetooth upload on both boards.

## What to verify in 0.6.19

Upgrade from 0.6.18 in place. Check Inbox, Settings, Help and device setup under one Dock icon. Preserve history, pairing, hook trust and existing language. Check the reply target and keyboard focus before sending. Keep the following device checks for the unchanged firmware.

## What to verify in 0.6.18

A new Codex question can alert while an approval is pending. For a supported single-choice question, Details opens the numbered options without submitting. Check the counter, Next during scrolling, Back and reopening the question on both boards. A separate confirmation submits only to the original question. Keep ordinary approvals and older binary prompts unchanged.

Voice replies are optional. Turning off Show Details on one board hides its voice entry points, including custom answers, without affecting numbered choices or other boards. Verify that an idle chat still open in ChatGPT accepts a reply without starting another conversation. After a successful send, page or return immediately. On an uncertain result check the original chat before retrying.

## Checks carried over from 0.6.17

Both boards start at Slow when upgrading from 0.6.16. Check long Mac names, project names, previews, details and requests at both speeds. Restart each board to check persistence. Short text stays still. Manual paging or swiping pauses automatic reading for 5.5 seconds at either speed.

## Checks carried over from 0.6.16

Check all four volume levels on each board, including retained mute and previews. Verify that both name rows stay visible as long previews scroll, manual paging or swiping pauses automatic scrolling in Details and short text stays still. About lists the installed summary as bullets. The Devices menu, menu bar icon and upgrade notice still offer the firmware check.

## Checks carried over from 0.6.15

On both boards, check a second computer over USB, compare the six digits, switch the active Mac, restart and reconnect. Verify that each computer keeps its own pairing and that verified networks follow the board. Test optional encrypted Hub key storage with a separate passphrase and preserve the account's join settings. Review tool and file access in Codex, the bell and both boards. A single decision clears the other copies. Check both update commands, About and Quit from the menu bar icon. On the Wi-Fi page, the app menu includes About, Mac updates and Quit, and Devices includes the firmware check. Automatic update preferences stay in Settings.

Only new Teneva Hub accounts need email verification. In the browser, request a code after the security check. Enter it in the initiating bell, save the account key and use that key on additional Macs. Ensure cancellation, invalid codes, timeouts and retries preserve local notifications, existing sessions and all device pairings. The optional eight-character approval for joining Macs remains independent of the six-digit email code.

## Checks carried over from 0.6.10

On both boards, enable Wi-Fi and Bluetooth independently. A paired device can request sync over BLE or verified USB. On a dual-band network, prefer a compatible 2.4 GHz access point with the same name. Test an unavailable network, manual entry, Keychain consent and cancellation. A pending network must not turn Wi-Fi on. With Wi-Fi off, keep it only in memory until the user enables Wi-Fi. Verify association and a stable local address before saving. Preserve existing networks on failure. Check four distinct names across restarts, updating a password and replacing the oldest entry with a fifth verified network. Distinguish a local IP address from a live authenticated Mac. Recover automatically after moving between networks or waking the Mac. An unchanged connected profile must not interrupt current delivery. Verify the service picks only one path and Retry disappears when connected.

On a verified USB reconnect after the Mac changes networks, offer Sync and Skip once, even with Bluetooth connected. Suppress offers during approvals, firmware updates and setup, and when Wi-Fi is off, testing or already linked. Reject stale windows and verify that selecting a network or skipping never sends credentials. Test both boards attached and each board alone.

Verify that the bell hands off a signed-in Hub session for both standard and long data paths. Keep account storage, pairing and the previous short address intact. A local-only installation should never prompt for a Hub account.

Leave the upgrade summary open while checking for updates. Review Codex hook trust, recheck without changing trust and verify the reminder clears after review. Confirm that deferring a Hub join request leaves it pending.

Unpair either board online or offline. Confirm re-enrollment over USB. Interrupt a download and verify that a retry reuses verified chunks. Check the primary, Pages mirror and pinned archive fallback.

The update preview offers the install action on Return and defers on Escape. The setup guide activates its available primary action. Pairing still requires the board and choosing a firmware package still opens a separate flash confirmation. The connected Codex window, bell and boards share one decision. [Release notes](release-0.6.10.md) describe compatibility with older updaters.

New installations use English. The menu bar icon’s SmartReminder → Language changes menu and help language. AI Passport 0.3.55 and Waveshare 0.3.41 offer the same independent setting. Existing paired Chinese-only firmware migrates to Chinese. Switching languages preserves original messages and existing controls.

| User task | Expected result | Limits and recovery |
| --- | --- | --- |
| Find instructions | Bell → Help searches bundled topics offline even if the daemon is unavailable. The guide’s question mark opens pairing. The CLI reads the same language files. | With no paired board, Bell → Check device firmware offers the setup guide. |
| Configure Codex | Settings → Codex and Agents → Codex open [the same page in the desktop window](menu-and-updates.md#codex). Choose task notifications and CLI approvals, desktop sync and voice replies independently. | Check hook trust shows both results and next steps. With launch at login enabled, prepare desktop sync early. If the desktop starts first, prompt to reopen it and require confirmation before restarting. Voice requires separate consent and stays unavailable when the service cannot provide it. |
| Review service notices | A brief banner and a bell entry flag Codex hook trust or a new Mac requesting access. Informational pages leave the menu usable. | Review in Codex opens the selected app’s settings. Search in the language used by Codex and open Hooks → User config (钩子 → 用户配置 in Simplified Chinese). The bell explains both hook roles and reports every manual recheck, including unchanged results and errors. The local switch and desktop connection are separate from trust. Open Teneva Hub to compare codes and decide on each request. Dismissing a notice never grants trust or access. |
| Receive notifications locally | The bell groups updates by origin, project and conversation. Local use requires no Teneva account. | Keep the Mac service running. Use a test notification to check delivery. |
| Pair a board | Connect one board by USB, compare the Mac name and any six-digit code, then confirm on the board. The menu shows the active transport. | Bluetooth LE takes priority. Saved Wi-Fi and paired USB are fallback paths. Follow the guide if an old Passport needs Bluetooth verification. |
| Share a board between Macs | Remember four Macs independently. Use Settings → Mac to choose one or return to Auto. Keep up to four verified networks on the board across changes. | A wireless reconnect cannot displace the current Mac. Switch after requests and voice work finish. Confirm Forget Mac on the board to free a slot. |
| Carry a Hub key | Save an encrypted copy over verified USB. Pair a new Mac first, then sign in from setup or Teneva Hub. | Require local confirmation and a separate passphrase to retrieve the key. Keep join approvals, independent sessions and separate erase and replace controls. |
| Unpair a board | Choose Unpair from the device row and verify the ID. This works while offline. | Only this Mac revokes access. Pair over USB again to reconnect. Device history and Wi-Fi remain on the board. |
| Respond to an approval | The first valid decision resolves the pending request. Returning it to the computer keeps the originating client in control. | Reading a notification cannot grant approval. The device keeps approvals available when details are off. |
| Review device history | A new notification opens a card. Home opens the newest unread item among the last ten messages. Opening details or viewing for two seconds marks it read. | Quickly skipping a card leaves it unread. Separate messages from one conversation stay separate on Passport. |
| Adjust device controls | Home opens settings with the middle button. Adjust volume, body text size, orientation, details, scroll speed and timeout. Each board remembers Slow (default, 2× the 0.6.16 speed) or Fast (4×) for long names and text. | Hiding details disables replies on that device. Turning details back on still respects Mac consent. |
| Reply to a local Codex completion | Enable voice on the Mac, open details, choose Reply and check the destination. Hold to record, then release to append one audio turn to that conversation. | Requires audio-capable Codex and Passport 0.3.50+ or Waveshare 0.3.36+. Capture stops at 30 seconds. Missing destinations, remote notifications and tests stay read-only. Check uncertain delivery in the original conversation before retrying. |
| Upgrade a Waveshare device | Use the same actions as Passport via keys or touch. Middle accepts pairing and approvals. Right returns approvals to the Mac. Slide off the recording control to cancel. | Up to 0.3.35, right accepts. The guide uses the reported version. Default body sizes stay 35 px on Waveshare and 24 px on Passport. |
| Connect Macs | Enroll through Teneva without a separate Tailscale account or installation. The Hub coordinates enrollment and discovery. The embedded network carries cards. | Remote approvals require a grant from the originating Mac. Remote voice remains disabled. |
| Update the Mac service | Review changes before replacement. Deferring leaves the installed version in place. Once the new service responds, see the changes once and revisit them in Settings. | Keep pairings and network configuration. Updating the app alone leaves board firmware unchanged. |
| Check and update firmware | Compare devices with this Mac’s packages offline. Confirm the model, version and changes before writing. A paired update succeeds when the same board reports the target version over USB. | Connect only the target to flash. Finish pending approvals first. If verification times out, reconnect and check the reported version before retrying. |

## Privacy and acceptance

Voice is off by default. Opening a notification never starts a recording or a new conversation. Eligible audio goes to the original Codex conversation and may remain in its history. The local reply index excludes audio and notification bodies. Disabling voice clears that index. See [voice behavior](passport-voice.md) and [protocol](protocol.md).

For current test evidence and remaining hardware checks, see [current sprint](current-sprint.md). The [migration guide](smartreminder-migration.md) covers installer and release checks.
