# SmartReminder product requirements

SmartReminder lets people follow agent work from the Mac menu bar or a paired desk device. The bell works on its own. A device adds a glanceable display and physical controls. [0.6.10 release notes](release-0.6.10.md) describe the update and how to review pending requests.

## In development · Account registration

Only new Teneva Hub accounts need email verification. In the browser, request a code after the security check. Enter it in the initiating bell, save the account key and use that key on additional Macs. Ensure cancellation, invalid codes, timeouts and retries preserve local notifications, existing sessions and all device pairings. The optional eight-character approval for joining Macs remains independent of the six-digit email code.

## What to verify in 0.6.10

On both boards, enable Wi-Fi and Bluetooth independently. A paired device can request sync over BLE or verified USB. On a dual-band network, prefer a compatible 2.4 GHz access point with the same name. Test an unavailable network, manual entry, Keychain consent and cancellation. A pending network must not turn Wi-Fi on. With Wi-Fi off, keep it only in memory until the user enables Wi-Fi. Verify association and a stable local address before saving. Preserve existing networks on failure. Check four distinct names across restarts, updating a password and replacing the oldest entry with a fifth verified network. Distinguish a local IP address from a live authenticated Mac. Recover automatically after moving between networks or waking the Mac. An unchanged connected profile must not interrupt current delivery. Verify the service picks only one path and Retry disappears when connected.

On a verified USB reconnect after the Mac changes networks, offer Sync and Skip once, even with Bluetooth connected. Suppress offers during approvals, firmware updates and setup, and when Wi-Fi is off, testing or already linked. Reject stale windows and verify that selecting a network or skipping never sends credentials. Test both boards attached and each board alone.

Verify that the bell hands off a signed-in Hub session for both standard and long data paths. Keep account storage, pairing and the previous short address intact. A local-only installation should never prompt for a Hub account.

Leave the upgrade summary open while checking for updates. Review Codex hook trust, recheck without changing trust and verify the reminder clears after review. Confirm that deferring a Hub join request leaves it pending.

Unpair either board online or offline. Confirm re-enrollment over USB. Interrupt a download and verify that a retry reuses verified chunks. Check the primary, Pages mirror and pinned archive fallback.

The update preview offers the install action on Return and defers on Escape. The setup guide activates its available primary action. Pairing still requires the board and choosing a firmware package still opens a separate flash confirmation. The connected Codex window, bell and boards share one decision. [Release notes](release-0.6.10.md) describe compatibility with older updaters.

New installations use English. The bell’s Settings → Language changes menu and help language. AI Passport 0.3.55 and Waveshare 0.3.41 offer the same independent setting. Existing paired Chinese-only firmware migrates to Chinese. Switching languages preserves original messages and existing controls.

| User task | Expected result | Limits and recovery |
| --- | --- | --- |
| Find instructions | Bell → Help searches bundled topics offline even if the daemon is unavailable. The guide’s question mark opens pairing. The CLI reads the same language files. | With no paired board, Settings → Check device firmware offers the setup guide. |
| Review service notices | A brief banner and a bell entry flag Codex hook trust or a new Mac requesting access. Informational windows leave the menu usable. | Review in Codex opens the selected app’s settings. Search in the language used by Codex and open Hooks → User config (钩子 → 用户配置 in Simplified Chinese). The bell explains both hook roles and reports every manual recheck, including unchanged results and errors. The local switch and desktop connection are separate from trust. Open Teneva Hub to compare codes and decide on each request. Dismissing a notice never grants trust or access. |
| Receive notifications locally | The bell groups updates by origin, project and conversation. Local use requires no Teneva account. | Keep the Mac service running. Use a test notification to check delivery. |
| Pair a board | Connect one board by USB, check the Mac name on the board and confirm. The menu shows the active transport. | Bluetooth LE takes priority. Saved Wi-Fi and paired USB are fallback paths. Follow the guide if an old Passport needs Bluetooth verification. |
| Unpair a board | Choose Unpair from the device row and verify the ID. This works while offline. | Only this Mac revokes access. Pair over USB again to reconnect. Device history and Wi-Fi remain on the board. |
| Respond to an approval | The first valid decision resolves the pending request. Returning it to the computer keeps the originating client in control. | Reading a notification cannot grant approval. The device keeps approvals available when details are off. |
| Review device history | A new notification opens a card. Home opens the newest unread item among the last ten messages. Opening details or viewing for two seconds marks it read. | Quickly skipping a card leaves it unread. Separate messages from one conversation stay separate on Passport. |
| Adjust device controls | Home opens settings with the middle button. Adjust volume, body text size, orientation, details and timeout. | Hiding details disables replies on that device. Turning details back on still respects Mac consent. |
| Reply to a local Codex completion | Enable voice on the Mac, open details, choose Reply and check the destination. Hold to record, then release to append one audio turn to that conversation. | Requires audio-capable Codex and Passport 0.3.50+ or Waveshare 0.3.36+. Capture stops at 30 seconds. Missing destinations, remote notifications and tests stay read-only. Check uncertain delivery in the original conversation before retrying. |
| Upgrade a Waveshare device | Use the same actions as Passport via keys or touch. Middle accepts pairing and approvals. Right returns approvals to the Mac. Slide off the recording control to cancel. | Up to 0.3.35, right accepts. The guide uses the reported version. Default body sizes stay 35 px on Waveshare and 24 px on Passport. |
| Connect Macs | Enroll through Teneva without a separate Tailscale account or installation. The Hub coordinates enrollment and discovery. The embedded network carries cards. | Remote approvals require a grant from the originating Mac. Remote voice remains disabled. |
| Update the Mac service | Review changes before replacement. Deferring leaves the installed version in place. Once the new service responds, see the changes once and revisit them in Settings. | Keep pairings and network configuration. Updating the app alone leaves board firmware unchanged. |
| Check and update firmware | Compare devices with this Mac’s packages offline. Confirm the model, version and changes before writing. A paired update succeeds when the same board reports the target version over USB. | Connect only the target to flash. Finish pending approvals first. If verification times out, reconnect and check the reported version before retrying. |

## Privacy and acceptance

Voice is off by default. Opening a notification never starts a recording or a new conversation. Eligible audio goes to the original Codex conversation and may remain in its history. The local reply index excludes audio and notification bodies. Disabling voice clears that index. See [voice behavior](passport-voice.md) and [protocol](protocol.md).

For current test evidence and remaining hardware checks, see [current sprint](current-sprint.md). The [migration guide](smartreminder-migration.md) covers installer and release checks.
