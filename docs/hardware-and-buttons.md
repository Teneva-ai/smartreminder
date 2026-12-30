# Pair a board, use the buttons and reply by voice

[SmartReminder home](../README.md) · [简体中文](hardware-and-buttons.zh.md) · [0.6.18 release notes](release-0.6.18.md) · [Offline help](../host/help.en.md)

[Pairing](#pairing) · [Buttons](#board-controls) · [Wireless connections](#wi-fi-and-bluetooth) · [Voice replies](#codex-voice-replies)

Use SmartReminder **0.6.18** with [AI Passport **0.3.64**](../firmware/release/folotoy-ai-passport/README.md) or [Waveshare ESP32-S3-Touch-AMOLED-2.16 **0.3.48**](../firmware/release/waveshare-amoled-2.16/README.md). For paired devices, [update the Mac first](menu-and-updates.md#update-or-uninstall), then check each board through the bell.

## Pairing

**Device setup** opens once on first launch if no devices are paired. Choose **Set up later** to skip it and reopen it from **Devices → Add device…** in the development build or **Add device…** in 0.6.18. Macs with existing pairings skip automatic setup. If the local service is unavailable, open **Add device…** to see the issue and retry. Setup resumes when the service connects. Local pairing works without signing in to Teneva Hub.

1. Connect one board with a USB data cable. Choose your model during the nine-second check. Both boards share a USB identifier, so check the actual board. If existing firmware responds, setup goes straight to pairing. Back up the original firmware before the first write. Setup uses the bundled firmware or offers **Download and verify** if files are missing or damaged. Confirm the write and keep USB connected through restart.
2. Check the Mac name and any pairing code before confirming on the board. If pairing times out, choose **Retry pairing** in the guide or **Continue pairing…** from the bell menu, then confirm on the board. Press middle on both current builds. On Waveshare 0.3.34 or 0.3.35 press right. Check the labels on screen.
3. After pairing, choose **Send test notification** in the guide to test just that device. Check its screen. To test all local devices, choose **Inbox → Send test notification** or use **Settings → Send test notification** in 0.6.18. Check **Notifications** in the bell menu and look for the same card on the board. This test goes to the local service and its connected devices.

**Pairing includes optional backup Wi-Fi.** When you confirm a pairing or start one manually, the service tries to sync the current 2.4 GHz network. If you need to choose a network or fill in missing details, one window opens. Choose Skip to use Bluetooth alone.

**Waveshare and AI Passport prefer Bluetooth LE** with Waveshare 0.3.48, Passport 0.3.64 and host 0.6.18. Allow Bluetooth when macOS asks. Reconnect USB once after upgrading to reuse an existing enrollment. The bell menu shows the active transport and USB attachment separately. You can unplug when Bluetooth LE or backup Wi-Fi is active and the board has power.

Both boards display battery status to the right of the computer name. A green bolt on Waveshare indicates charging. The USB symbol on Passport indicates a USB host connection and does not confirm charging. When a reading is unavailable, Passport shows “--%” and retains its USB indicator. Waveshare hides the battery.

**Add another Mac.** Use SmartReminder 0.6.18 with AI Passport 0.3.64 or Waveshare 0.3.48. Connect one board over USB. Compare the Mac name and six digits with the bell, setup guide or `pair` command. If they match, press the middle button or tap Allow on Waveshare within 60 seconds. Decline a mismatch. Choose Continue pairing to retry. Upgrading retains the original Mac. The board remembers up to four Macs, each with its own key. Older single-Mac firmware replaces its previous pairing on approval. Update it before adding another Mac.

**Switch computers.** On the board, use Settings → Mac → Switch. The header shows the Mac name. The number identifies its slot even for duplicate names. Each press selects the next Mac, then returns to Auto after one pass. Manual selection survives restart. In Auto, a verified USB connection can select a Mac. With no active link, the first authenticated Bluetooth or Wi-Fi connection selects one. Finish approvals, replies and network tests before switching. Both radios serve the same Mac. Bluetooth connects to one Mac at a time and can be off during USB pairing. A Mac can still use multiple boards.

**Free a slot.** Select the Mac on the board, open Forget Mac → Review and confirm its name and number. This removes that pairing and its local cards, returns to Auto and keeps other Macs, saved networks and the encrypted Hub key. No computer is evicted automatically. The bell’s Unpair action removes only this Mac’s copy. To remove both copies, use both controls. If a legacy USB service requests access with several Macs saved, check the selected Mac before allowing it. Update the service for automatic verification.

**Unpairing.** In **Devices**, select the board and choose **Unpair…**, check the ID suffix and confirm. This works even offline. The Mac forgets this pairing and its local name. The board keeps its history and Wi-Fi settings. To pair again, connect USB and confirm on the board. If the cable is already attached, choose **Continue pairing… → Retry pairing**.

## Board controls

**Codex permissions.** Reopen ChatGPT after updating the Mac service. With **Sync desktop approvals and questions** enabled under **Settings → Codex**, check the tool or file and network access on the card. Press middle to allow, left to deny or right to hand back to the Mac. Tool consent is for one call. Listed file and network permissions apply only to this turn.

On both devices, top, middle and bottom correspond to left, middle and right in landscape. The first press wakes a dark screen.

| Screen | Left / top | Middle | Right / bottom |
| --- | --- | --- | --- |
| Home | — | Settings | Alerts |
| Alert | Back | Details if enabled | Next |
| Details | Back | Reply or explanation | Page |
| Settings | Back | Adjust, Sync or Retry when available | Next |
| Approval | Deny | Allow | To Mac, hold to scroll |
| Question preview | To Mac | Details | Page through long questions |
| Question details | Back to question | Confirm or open voice reply | Next, hold to scroll |
| Card labeled First and Second | First | Second | To Mac |

Read the question, then press the middle button (Details) to see the options without submitting. Details shows one option at a time. Its number stays visible as the text scrolls. Returning to the same question keeps your choice. Press right (bottom in portrait) to cycle and middle to confirm. Press left to reread the question, then left again to answer on the Mac. For questions asked while Codex keeps working, enable voice replies and select Write your own reply. Press middle, hold right to speak and release to send to the original conversation. A pending approval stays in front. For older firmware or read-only prompts, answer in the original conversation.

**Check the request before approving.** A blue outline shows which action you pressed. Release the middle button promptly on the same card to approve. A long press or a card change cancels the press. **To Mac** leaves the decision with the original agent. On Waveshare, briefly tap and release inside **Allow**. Sliding off the button or combining touch and a key cancels the tap.

On Waveshare with USB facing down, the keys are BOOT/−, PWR and + from left to right. Tap the on-screen controls or swipe the text. Hold the on-screen recording button, release in place to send or slide off to cancel. On both current builds, left denies, middle approves and right returns an approval to the Mac. Hold right to scroll. Waveshare 0.3.34 and 0.3.35 used right for approval. Volume and rotation are now in Settings on Home. [Waveshare firmware guide](../firmware/release/waveshare-amoled-2.16/README.md) · [Passport controls](../firmware/release/folotoy-ai-passport/README.md)

### Read and revisit messages

On Home, the light blue number beside Alerts counts unread cards and hides at zero. Press right to open the newest unread notification, or the latest card when all are read. Right cycles through the ten latest messages from newest to oldest, including multiple messages from the same conversation.

A live arrival wakes the display and shows the new card. During pairing, an approval or a voice reply, the latest arrival waits until the interaction ends. Press left to return from Details to the list and again to return home. After an ordinary browsing timeout, waking returns to Home.

Opening Details marks a card read immediately. Otherwise the card must remain visible for two continuous seconds, including automatic previews and cards with Show Details off. A quick skip leaves it unread. The current card stays on screen. The Mac service syncs read status and keeps grouping its menu by conversation. The board keeps history in memory. With voice enabled, the Mac saves eligible Codex records from the last ten notifications, including source, conversation name, IDs, time and read status. These records exclude audio and notification bodies. Turning off voice deletes the records. Older cards without a trusted origin stay read-only.

### Settings

Use **Next** to move through Volume, Font, Layout, Details, Scroll speed, Sleep, Language, Wi-Fi, Wi-Fi sync, Status, Bluetooth, Mac and Forget Mac. Press **Adjust** to change a value. Wi-Fi sync and Status have their own actions.

**Volume.** In Settings → Volume, press Adjust to cycle through High → Low → Quiet → Mute. Each audible level plays a preview. The board remembers the volume after a restart. Quiet uses half the digital amplitude of Low.

**Scroll speed.** From Volume, press Next four times, then press Adjust to switch between Slow (default, 2× the 0.6.16 speed) and Fast (4×). Each board remembers its choice. Long Mac and project names scroll sideways on separate lines. Long previews, details and requests scroll vertically. Turning a page or swiping on Waveshare pauses automatic scrolling for 5.5 seconds. Text starts moving after 2.6 seconds and pauses for 3 seconds at the end before returning to the top.

From Volume, press **Next** until **Mac** is selected. With at least two Macs paired, **Switch** selects the next Mac. Press **Next** once more for **Forget Mac**. With a Mac paired, **Review** shows its name and slot number for confirmation. You can decline to keep the pairing.

Passport defaults to 24 px with 21 px available. Waveshare defaults to 35 px with 40 px available. The screen sleeps after 15, 30 (default) or 60 seconds. Pending approvals keep it awake.

Show Details defaults to on. Turning it off hides voice indicators and disables replies on this device. Approvals and numbered answers still work. Turning it back on still requires Mac authorization. Tap a gray Reply to see why it is unavailable.

Each board remembers its own language. On Home press **Settings** (middle), then **Next** until **Language** is selected, then **Adjust** (middle) to switch. In Chinese use **设置 → 下一条 → 语言 → 调整**. Waveshare also accepts touch. New boards start in English. Previously paired boards keep Chinese on first upgrade. Notification content stays in its original language.

## Wi-Fi and Bluetooth

One Mac can manage several boards. For each one, it uses Bluetooth LE first, then Wi-Fi, then paired USB. Both radios reconnect independently. The board still needs its paired Mac for notifications and replies.

### Sync from the board

**On the board**, open Settings and press Next until Wi-Fi is selected. Use the middle key or tap the matching Waveshare control. For verified networks, use AI Passport 0.3.55 or Waveshare 0.3.41 and SmartReminder 0.6.10 or later.

- **Wi-Fi** switches On or Off independently of Bluetooth and USB. On automatically tries saved 2.4 GHz networks. Off keeps the saved settings. Previous Auto and Always settings both become On. Keeping both radios on can shorten battery life.
- **Wi-Fi sync** copies the Mac’s network settings over paired Bluetooth or USB. On 5 or 6 GHz, the Mac checks for a compatible 2.4 GHz network with the exact same name. If you see Check Mac, review the preselected network or pick another 2.4 GHz network. When you request sync on the board, macOS may ask once to autofill the current personal network’s password from Keychain. If you decline or no password is available, enter it in the Mac window. Update Mac means the service needs updating.
- **Testing** means the board is joining the selected network and checking that its IP address stays stable. **Saved** confirms storage. **Not saved** leaves the old networks available. Check the password, signal and router, then sync again. **Turn on** means the board holds the latest request in memory. Enable Wi-Fi before restarting to test and save it.
- **Status** shows **Wi-Fi only** after joining the network and **Linked** after the paired Mac authenticates over Wi-Fi. If it stays on Wi-Fi only, wake the Mac, open the bell and check that both devices can reach each other on the LAN. With Wi-Fi on and a saved network, press **Retry** while disconnected to reconnect immediately. When connected, the middle action disappears. For **Sync first**, choose Wi-Fi sync. For **Pair first**, confirm the Mac over USB.
- **Bluetooth** toggles independently. Both switches survive a restart. With both off, use paired USB or turn a radio back on. Notifications and replies still go through the paired Mac.

### Switch networks

**After changing networks**, connect the paired board by USB with Wi-Fi on. If the Mac detects a different network and the board has no Wi-Fi link to the service, the bell offers to sync once per USB connection. Check the board ID and network, then choose **Sync** or **Skip**. Skip keeps your saved networks. If the name or security differs, choose a 2.4 GHz network manually. Bluetooth can stay connected.

**Home and office.** Sync once at each location from the same or a different paired Mac. Networks belong to the board and are shared across its paired Macs. The board keeps up to four distinct network names, including the existing one after an upgrade. A verified password change updates the same slot. A fifth network replaces the oldest written entry after verification. Large enterprise certificates can fill storage sooner. If the Mac is unavailable for about 45 seconds, the board tries other saved networks, then waits before repeating. Bluetooth stays independent.

On the Mac, open the correct device row and choose **Backup Wi-Fi settings…** or **Wi-Fi settings…**. Check the last four characters of the device ID. Choose **Change backup network…** or **Change network…** and connect over paired Bluetooth or USB. Esc cancels while waiting for USB. When you see **Backup Wi-Fi saved**, choose **Done** or press Return. You can close the window and keep receiving alerts.

### Permissions and enterprise networks

Allow Bluetooth for wireless delivery and Location to read nearby network names. If previously denied, check **System Settings → Privacy & Security**. During pairing, macOS may request Keychain access once for the network if credentials are missing. Enter missing details only in the Mac setup window. Wi-Fi passwords travel to the paired board over USB or encrypted Bluetooth. SmartReminder keeps them out of host settings and logs.

Both boards accept personal networks and PEAP/MSCHAPv2 enterprise networks. Verify the server certificate before first use. Captive portals and guest isolation can prevent delivery.

Enterprise setup reuses the current Mac’s authenticated PEAP/MSCHAPv2 session and network-specific Keychain account, with a local secure-input fallback. The board validates the CA chain and pins the accepted server certificate. After a server certificate rotation, verify the new certificate and sync again over paired USB or supported encrypted Bluetooth. EAP-TLS, TTLS and MFA are not implemented. See the [protocol](protocol.md).

## Codex voice replies

1. On the paired Mac, choose **Settings → Codex → Device voice replies (preview)**. This is off by default. You need the Codex runtime bundled with ChatGPT, a model that accepts audio and **Details** enabled on the board. No Teneva account is needed.
2. Find a local Codex completion marked **Reply in details**. Press middle for **Details**, then middle for **Reply**. Verify the computer and conversation. A gray Reply explains why a card is read-only. Test cards, remote notifications and cards without a trusted destination cannot take a voice reply.
3. To cancel before recording, press left. To record, hold right (bottom in portrait). Speak after **Recording** appears and watch the green level meter. **Release to send**. Capture stops at 30 seconds, so release promptly when full. On Waveshare, hold the on-screen control and release in place to send or slide off to cancel.
4. The board streams audio to the paired Mac’s memory. Releasing submits a read-only turn at the end of the original conversation. The audio can remain in its history. Read cards and earlier cards among the last ten can still be eligible. If Codex is busy or delivery is interrupted, [check the original conversation](troubleshooting.md#voice-replies) before retrying.

In the development firmware, **Sent to original chat** appears in Details for three seconds. You can use Back, Reply and Page immediately. If a new card is waiting, it can appear right away.

Older builds may present **Record** and **Stop** for clips up to six seconds. Press middle to send or choose **Cancel** at confirmation. [Recording and conversation history](passport-voice.md)
