# Mac menus, updates and multiple Macs

[SmartReminder home](../README.md) · [简体中文](menu-and-updates.zh.md) · [0.6.20 release notes](release-0.6.20.md) · [Offline help](../host/help.en.md)

[Menu bar icon](#menu-bar-icon) · [Agents](#agent-setup) · [Updates](#update-or-uninstall) · [Teneva Hub](#multiple-computers-and-devices) · [Command line](#linux-ssh-and-command-line)

New installs start in English. Close the setup guide and choose **SmartReminder → Settings… → Language → English / 简体中文**. CLI help follows the Mac setting. Pass `--lang zh` or `--lang en` for a specific language.

## Menu bar icon

The menu bar icon stays available with the window closed. It shows unread groups as a number and flags pending approvals and updates separately. Hover over the icon for the online count. In **Devices**, open a device row to rename it, configure Wi-Fi or update firmware. **Devices → Add device…** opens the guide and changes to **Continue pairing…** when pairing is pending.

Reopen `~/Applications/SmartReminder.app` in Finder to return to the current page. If the window is closed, the inbox opens. When the bell is hidden and **Show in Dock when closed** is off, the shortcut menu opens at the pointer instead. Choose **Open Inbox**. To configure Wi-Fi, choose **Devices → Wi-Fi Settings…** in the menu bar or toolbar.

Click the menu bar icon or right-click the Dock icon. Open or hide the inbox, search, refresh, review approvals and open notification groups directly. Pairing codes, connection retries, hook reviews, Hub join requests and available updates appear as needed. Choose **Settings…** for the full settings page or **SmartReminder** for quick changes. Version 0.6.18 lists devices and update checks directly and calls **Agents** “Local agent integrations”.

| Item | What it does |
| --- | --- |
| **Open Inbox / Hide Inbox** | Show the [desktop inbox](#desktop-inbox) or hide it with drafts intact. Closing the window leaves the menu bar app running. |
| **Pending approvals** | Shows approvals and questions even when the board is offline. Open a card to approve, deny, answer a two-choice question, or hand it back to its agent. Questions with more options or a text field open in the inbox. With Codex Desktop approvals enabled, settling a request in Codex, the menu, or on a board clears the other copies. **Hand back all approvals and clear notifications…** asks for confirmation before returning approvals to the originating clients and clearing notifications locally and on connected boards. |
| **Notifications** | Keeps the latest notice per host, project, and conversation with its receipt time. Opening a notice marks it read, and the bell counts unread groups. The boards keep cards after marking them read. Use the submenu to mark all as read or clear notifications. On older boards with a Clear action, clearing a card also removes it from the bell and other devices. Bulk actions apply to cards listed when you opened the menu. After confirmation, clearing a group also removes its earlier notifications from this Mac’s inbox and device history. Later arrivals stay unread. |
| **Mark All Groups as Read** | Appears for unread groups. Marks the listed groups across hosts as read. Notifications arriving later are excluded. |
| **View** | Choose Ungrouped, Group by Project or Group by Date and filter by status and host. With the window closed, the host list comes from current cards. |
| **Inbox** | Focus the reply field, mark history read for the current host or clear history for all hosts after confirmation. These actions use the open inbox. Send a test even with the window closed. |
| **Window** | Switch between the inbox and other open pages. Appears when another page is open. |
| **Devices** | Shows each paired device, ID suffix, active connection, USB attachment and available battery percentage. A bolt and Charging indicate charge on Waveshare. Passport reports USB host presence only. Sleeping boards keep their last reading. Offline rows hide battery data. |
| **Devices → Add device…** | Detects USB boards, guides firmware download, verification and installation when needed, and shows pairing progress. |
| **Devices → Board → Unpair…** | Choose **Unpair…** on a device row under Devices, check the ID and confirm. This works online or offline. Only this Mac forgets the pairing and local name. Other devices stay paired. The board keeps its history and Wi-Fi settings. To reconnect, use USB and confirm a new pairing. If the cable is still attached, choose **Continue pairing… → Retry pairing**. |
| **Devices → Board → Rename…** | Set a local name of up to 24 characters. Clear it to restore the default. The ID suffix helps distinguish devices with identical names. |
| **Devices → Board → Pair device and sync Wi-Fi…** | Appears when this device is detected over USB. Pair again or sync its backup network. |
| **Devices → Board → Backup Wi-Fi settings…** | Review the selected network, the saved count and the service link. The item can also read **Wi-Fi settings…**. [Sync over paired Bluetooth or USB](hardware-and-buttons.md#wi-fi-and-bluetooth). |
| **Devices → Board → Update firmware…** | Connecting USB automatically shows the firmware version reported over USB, even when notifications use Bluetooth. The device row shows “installed → available” for updates. Reconnect USB if the version is unknown. On a paired pre-Wi-Fi AI Passport (0.3.0–0.3.21) without USB verification, select **Upgrade legacy firmware…**. Enable Bluetooth, leave just this board connected by USB and confirm the upgrade in the guide. Only the application partition is written. Confirm pairing after restart if prompted. Other unverified devices cannot update directly. Connect only that device over USB and confirm before flashing. You can reinstall the same version. Downgrades are disabled. Keep USB connected during the update. |
| **Agents** | Manage integrations on this Mac. Open **Codex…** for hook trust, desktop sync and device voice replies. Reopen ChatGPT after changing sync. Enable Claude Code CLI, dsh, WorkBuddy and Antigravity individually. Antigravity command review has its own switch. |
| **Devices → Teneva Hub** | Register or sign in for multi-Mac sync, view online nodes, copy the account key or sign out. |
| **Devices → Check device firmware…** | Compare devices with the firmware on this Mac without an online catalog request. More than one board can be checked. Flash only one at a time. |
| **SmartReminder → Check for updates…** | Check online for Mac and firmware packages. When available, the version number or **Firmware update available…** appears in this same row. Review the summary before installation. Installing a package reopens SmartReminder and keeps pairings and network settings. Flashing a board requires separate confirmation. |
| **SmartReminder → Language** | Switch between English and Simplified Chinese for menus, inbox and offline Help. Board settings stay independent. |
| **SmartReminder → Keep notifications** | Keep 1–7, 14, 30, 60 or 90 days of local Mac history. Defaults to 30 days. |
| **SmartReminder → Codex voice replies (preview)** | Allow local replies on AI Passport and Waveshare. Off by default. Requires the Codex runtime bundled with ChatGPT and a model that accepts audio. |
| **SmartReminder → Launch at login** | Starts the bell and local service in the background and restores the Codex Dock configuration when enabled. Look for SmartReminder in macOS Login Items & Extensions. |
| **SmartReminder → Show in Dock when closed** | Keep the icon in the Dock while the menu bar app is running, even after the last window closes. Off by default. |
| **SmartReminder → Prevent idle sleep** | Defaults to on when the macOS service starts and keeps the system awake while the Mac is locked or the display is off. Turning it off is remembered across restarts. |
| **SmartReminder → Automatically check for updates** | Enabled by default. Checks the Mac service and both firmware packages at first launch and 24 hours after success. Failures retry after one hour. Connecting a supported USB board also refreshes the catalog if the last check was at least an hour ago. Turning this off still allows local comparisons against bundled and cached versions. An ↑ beside the bell indicates an update. No device information is uploaded. |
| **Inbox → Send test notification** | Checks delivery to the menu and local devices. |
| **SmartReminder Help** | Search offline instructions for setup, both boards, connectivity, voice replies, upgrades and troubleshooting. |
| **SmartReminder → About SmartReminder** | See the installed SmartReminder version, teneva.ai and one bullet per improvement. Use **Devices → Check device firmware…** for device updates. |
| **Quit SmartReminder** | Appears separately at the bottom of the menu bar icon’s menu. macOS provides Quit in the Dock. |

### Desktop inbox

Open SmartReminder from Finder, the Dock or **File → Open Inbox** (⌘O). The macOS menu bar groups commands by task. The window toolbar provides shortcuts for refresh, reply, devices, agents, settings and help.

| Menu | Actions |
| --- | --- |
| **SmartReminder** | About SmartReminder, Settings… (⌘,), Check for updates… and Quit. |
| **File** and **Edit** | Open the inbox, close a page or window, edit a draft and search notifications (⌘F). |
| **View** | Choose Ungrouped, Group by Project or Group by Date, filter by host or status, resize detail text, show or hide the toolbar (⌥⌘T) and enter full screen. |
| **Inbox** | Refresh (⌘R), focus the reply field, mark the selection read or unread, delete selected notifications, clear history, send a test or open a pending request. |
| **Devices** and **Agents** | Manage boards, Wi-Fi, firmware and Teneva Hub in Devices. Use Agents to configure individual integrations. |
| **Window** and **Help** | Minimize, hide the inbox, switch between open pages, read offline help or choose **Help → Inbox Keyboard Shortcuts**. |

Setup, Wi-Fi, email verification, settings, help and reports open in the same window. Choose **Back to Inbox** to resume a draft. Choose **Window → Open Pages** or use the toolbar to revisit an open page. Press **⌘W** to close the current page or, in the inbox, close the window. Minimize and reopen from the Dock to return to the same page. Confirmations and file pickers attach to this window.

To keep the shortcut after quitting, use **Options → Keep in Dock** in macOS. **Hide Inbox** preserves the current selection and unsent drafts. Closing the window discards drafts.

Above the search field, choose **All**, **Read** or **Unread** on the left and **All hosts** or one computer on the right. Choose **Pending** beside the Inbox title to see only open requests. Choose it again to return to **All**. Search with **⌘F** in any of these views.

By default, the newest messages appear first in one list. In **View** or **…** beside Inbox, choose **Ungrouped**, **Group by Project** or **Group by Date**. The app remembers your choice. Click a project to expand or collapse it. The agent and host appear to the right of the project name. If a project has several sources, each row shows its own agent and host. Live requests come first within a project. Both panes show local time in 24-hour format, such as 09:05 or 14:30. Earlier messages also show their date, either on the row or in the date heading.

Click a notification to open it and mark it read. **Command-click** to add or remove individual notifications, **Shift-click** to select a range and **Command-Shift-click** to add a range. Modified clicks do not mark messages read. The selection follows the visible list order. Filtering or collapsing a project drops any rows it hides. Pending requests are skipped.

Right-click a selected notification to **Copy**, **Mark as Read**, **Mark as Unread** or delete the selection. Right-clicking outside the selection affects only the clicked notification. For several notifications, the right pane lists the selected rows, shows their read counts and offers read, unread and delete actions. Marking a message unread on this Mac does not alert devices again. Deletion requires one confirmation and removes only the selected notifications, their drafts and the matching cards on connected devices. Other turns in the same conversation stay in place.

For automation heartbeat reports, the preview, details and search use the message text without the XML wrapper. New arrivals preserve your selection and draft. **Mark all as read** applies to the selected host. Clearing history covers every host.

Image links in verified local notifications appear inline when the original image is available. Click an image to enlarge it. The app reads up to eight supported local images per message, each up to 32 MiB and 80 megapixels. It skips symlinks, files outside your home and temporary folders, and remote URLs. History stores the reference, so moving or deleting an image can make its preview unavailable.

The right pane shows the conversation, title, source, time and details. Check the requested operation before choosing **Approve**, **Deny** or **Continue in the agent**. For a question, select an option and submit it. If a reply field appears, type your own answer. Click **Send** or press **⌘Return** while editing that reply. Return alone adds a line. Replies can contain up to 4,000 characters. Some emoji use more than one character of the limit. The first valid response closes the other copies. Handle secrets, unsupported forms and multi-select questions in the originating app. When Codex sends a group of supported asynchronous questions including a text field, each appears separately under **Pending**. Both boards receive a single summary.

Type in the reply field or click **Dictate**. The first use asks for microphone and speech recognition permissions. Dictation uses on-device recognition in the app language, and stops when you switch messages or hide the window. Check or edit the draft before sending. If recognition is unavailable, use macOS Dictation or type. This is independent of device voice replies.

A verified local Codex completion can receive a reply at the current end of its original chat in read-only mode. An older notification needs a matching private local reply record. Reopen ChatGPT after updating the desktop bridge. An unavailable conversation never opens a replacement. Check the original chat before resending if delivery is uncertain. Test notifications, forwarded messages and unverified notifications are read-only.

The Mac can save up to 16,000 characters of text from a local notification hook. Boards and peers receive the shorter preview. The Mac stores message text and source metadata under `~/.agentreminder/desktop-inbox/` by default. Files are readable by the owner and are not encrypted by SmartReminder. The archive survives a service restart. Pending permissions and answers are not archived. Select **Keep** at the bottom left or **Settings → Keep notifications** to keep messages for 1–7, 14, 30, 60 or 90 days. Each day is a rolling 24-hour period. The default is 30 days. Updates preserve any period you selected. Shortening the period permanently removes older entries once confirmed. Extending it cannot restore expired or deleted messages. The **…** menu can mark all notifications read or clear history and matching cards on connected boards without deciding pending requests. The bell counts unread groups, the window counts individual notifications, and both boards still show the latest ten cards.

#### Inbox keyboard shortcuts

| Keys | What they do |
| --- | --- |
| ↑ / ↓, ⌘↑ / ⌘↓ | Open the previous or next row, or jump to the first or last visible row. Opening an unread notification marks it read. |
| ⇧↑ / ⇧↓, ⌘A | Extend or shrink a range, or select all visible notifications. Selection skips pending requests and collapsed projects and preserves read status. |
| ⌘T / ⇧⌘T, Delete | Mark the selection read or unread, or review and confirm deletion. |
| ⌘C | Copy the selected notifications in list order, including the source and details. Drafts stay private. |
| ← / → | Collapse or expand the current project in **Group by Project**. |
| ⌘1 / ⌘2 / ⌘3 / ⌘4 | Choose All, Read, Unread or Pending. Keep the host and search text. |
| Space / ⇧Space | Page down or up in the details. |
| ⌘+ / ⌘− / ⌘0 | Increase, decrease or reset the detail text size for this window. |
| Tab / ⇧Tab | Cycle through the list, details and available reply field in either direction. |
| Return / ⌘Return | From the list, focus the reply field. In the field, Return adds a line and ⌘Return sends the draft. |
| Esc | Leave the reply field with the draft intact, clear a search, return from details or reduce a selection to one row. |

Text editing takes priority in the search and reply fields. ⌘Return in search never sends a draft. Use the buttons to confirm a choice or decide a permission request.

### Approvals and recent cards

The board shows one approval at a time with a five-minute default deadline. For a question with two preset answers, use the indicated buttons. Return to the original conversation for extra choices, text input, or authentication. Press right (bottom in portrait) on either current build to hand a question back.

**Codex permission requests.** Under Settings → Codex, turn on Sync desktop approvals and questions. Reopen ChatGPT after updating SmartReminder. Review the request on the active Mac’s board. Press middle to allow, left to deny or right to return to Codex. Waveshare also accepts a tap on the matching button. Tool consent applies once. Network and listed file permissions last only for the current turn. Use the computer for sign-in, typed input, unclear requests or permissions that do not fit on the card. Automatic review still runs first when enabled.

Synced dismissal requires host 0.5.11, Waveshare firmware 0.3.17, and Passport firmware 0.3.21 or later. It also works across hosts with the Tailnet service enabled.

Starting with host 0.5.13, Bluetooth reconnection restores pending approvals and up to 20 unread notifications. With the matching Mac service, Passport 0.3.45 through 0.3.47 silently restore ten recent conversation groups. Passport 0.3.48+ and Waveshare 0.3.36+ restore the latest ten individual messages, including read cards. Replays preserve receipt times and skip cleared notifications.

### Lock the Mac and keep the service running

Turning off **Prevent idle sleep** or stopping the host service releases the sleep assertion. macOS still manages lid closure, manual sleep, and low battery. To turn it off on a headless Mac, set `"preventIdleSleep": false` in `~/.agentreminder/config.json` and restart the service.

Press **Control–Command–Q** to lock the screen while keeping the menu and agents in your signed-in session. **Shift–Command–Q** signs you out and closes the menu bar app. **Prevent idle sleep** only controls idle sleep. At the next login, **Launch at login** reopens SmartReminder if macOS has granted permission. If the receiving host was offline when an approval was sent, check the originating agent for it. [Apple keyboard shortcuts](https://support.apple.com/102650)

## Agent setup

The installer detects Codex CLI, Claude Code CLI, dsh, Antigravity, and WorkBuddy and merges the required hooks. For a CLI installed in a custom location, run the installer from a terminal that can run the command. If you use an alias, add the executable's directory to `PATH`, or use `--agent codex`, `--agent claude`, or `--agent dsh` to write the hooks explicitly. The installer remembers the Claude executable it finds so the menu bar service can check its version after login.

Codex CLI defaults to `~/.codex/hooks.json` and Claude Code to `~/.claude/settings.json`. For custom paths, set only the variables you need. In [Quick start](../README.md#quick-start), expand **Or install directly without cloning** and replace the last line with the command below.

```bash
CODEX_HOME="$HOME/custom settings/codex" \
CLAUDE_CONFIG_DIR="$HOME/custom settings/claude" \
bash smartreminder-install.sh --ref "$revision"
```

When installing from a checkout, keep the same environment variables and use `bash install.sh` as the final line. Use **Agents** to enable agents installed later.

### Codex

Open **Settings → Codex…** or **Agents → Codex…**. Both show the same page in the SmartReminder window. Each setting is independent. Opening the page keeps your current choices.

| Setting | When to use it |
| --- | --- |
| **Task notifications and CLI approvals** | Receive task completions and handle terminal requests. Choose **On** to install missing hooks. **Off** keeps existing hooks. A connected desktop app can still send task notifications through trusted hooks. |
| **Sync desktop approvals and questions** | Respond in Codex, the bell or on a paired board. Choose **On**, then **Restart Now** or **Reopen Later**. A change takes effect when the desktop app reopens. |
| **Device voice replies (preview)** | Allow AI Passport and Waveshare to reply to the original chat on this Mac. Off by default. Confirm separately, enable Show Details on the board and use an audio-capable model with the Codex runtime bundled with ChatGPT. [Voice instructions](passport-voice.md) |

**Review hooks.** Choose **Check hook trust…** for the status of task notifications (`Stop`) and approvals (`PermissionRequest`), the source of the check and next steps. Choose **Install missing hooks** if offered. For a pending review, choose **Review in Codex…** in the window or report. Search Codex Settings for **Hooks → User config** or **钩子 → 用户配置** in Simplified Chinese. Without the desktop app, enter `/hooks` in the Codex CLI. Expand each event and trust only the `smartreminder.js` or legacy `agentreminder.js` commands you recognize. Re-enable disabled hooks in Codex. Choose **Recheck** in the report. It shows unchanged results and errors too. The local setting, desktop connection and checks never grant trust.

**Connect the desktop app.** SmartReminder looks for running apps and apps registered with macOS. If the app moved or you have multiple copies, use **Choose Desktop App…** to select the right `.app`. When you see **Configured, waiting for the desktop app**, open Codex in the selected app.

**At login.** With **Launch at login** and **Sync desktop approvals and questions** on, a helper prepares sync before the bell window is needed. Turning either off removes the helper from startup. If macOS requests approval, allow SmartReminder to run in the background under **System Settings → Login Items & Extensions**.

If the desktop app opens too early, the bell shows **Reopen the desktop app to connect Codex**. SmartReminder never quits the app automatically. When you’re ready, save your work and choose **Settings → Codex → Reconnect… → Restart Now**. You can also quit the app completely and reopen it from the Dock. Use the same steps after an update if prompted. Handle requests in Codex until connected.

With automatic review, Codex decides first. Only a supported request that still needs your input appears in Codex Desktop, the bell and all connected, authorized boards. One decision clears the other copies. **To Mac** leaves the choice with Codex.

### Other agents

After relocating WorkBuddy, open it once and enable it from **Agents**. Configure the dsh profile you actually use.

| Agent | After installation |
| --- | --- |
| Claude Code CLI | Start a new `claude` session. SmartReminder supports `AskUserQuestion` and, on version 2.1.76 or later, `Elicitation`. |
| dsh | Install the Claude Code hooks bridge in your profile, merge the Cordis example, and set `configPath` to the absolute path of `~/.agentreminder/dsh-hooks.json`. [Cordis configuration](../integrations/dsh/cordis.patch.yml) |
| [Antigravity](#antigravity) | Reopen the app, CLI or IDE for reminders. Enable command review separately. |
| WorkBuddy (macOS) | Reopen WorkBuddy. Task completions are forwarded automatically. When a command triggers WorkBuddy's local security approval, the device prompts you to return to WorkBuddy to confirm. Approval reminders appear under **Notifications**. |

<a id="fast-notices"></a>
### Fast notices on macOS

With Xcode Command Line Tools installed, you can speed up existing SmartReminder completion hooks for Codex, Claude Code, DeepSeek dsh and WorkBuddy. The same setting covers Claude Code and dsh `Notification` hooks. It leaves approvals, questions, forms, the Codex desktop bridge and WorkBuddy audit reminders on their original paths. Antigravity uses a [separate progress setting](#antigravity).

Check that **Help → 04** in the installed version lists `--fast-notices`. Configure the integration in **Local agent integrations** or with the installer. Choose one line for each agent to switch. Use the same account and configuration directory as the original installation. Commands here assume the default service location.

```sh
smartreminder install codex --fast-notices
smartreminder install claude --fast-notices
smartreminder install dsh --fast-notices
smartreminder install workbuddy --fast-notices
```

For long messages the original hook supplies the full text to the Mac inbox. Devices still receive a short preview.

Reopen the client after switching. In Codex, check **Settings → Hooks** or `/hooks` and review the changed **Stop** command. SmartReminder does not grant trust. The **PermissionRequest** definition stays intact. If a switch reports a conflict, check for missing, duplicate or edited commands and verify the installation path. Plugin-only commands keep using Node.

An already running service may receive the first notification through the standard command while activating the local socket. To rebuild a missing or outdated launcher, repeat the same enable command. See the [measured speed and fallback costs](event-architecture.md#fast-notices).

Standard commands remain the default. To revert, repeat the selected command with `--standard-notices` and reopen the client. Check Codex trust again after reverting. Revert each enabled agent before downgrading. Linux and forwarded installations keep the standard path. An older local service, a missing launcher or an unsupported input uses the original command. If a service may have accepted a notification but its reply is lost, check the bell before sending another.

### Antigravity

Enable **Agents → Antigravity** or run `smartreminder install antigravity`, then reopen the client. The installer also accepts `--agent antigravity`. The app, CLI and IDE share the `smartreminder` entry in `~/.gemini/config/hooks.json`. If alerts are missing, check that it is loaded in CLI `/hooks` or the client’s Hooks settings. Disabling the integration clears pending timers and keeps the configuration.

- Alerts cover completions, ongoing background work, questions and options, review requests, tool failures, sign-in, permissions, quotas and execution limits. Canceling a turn sends no completion. Answer questions, review files and handle native prompts in the original conversation.
- [Antigravity hooks](https://antigravity.google/docs/hooks/) do not signal when a native approval dialog appears. A tool still outstanding about 15 seconds beyond its expected wait may trigger a reminder. A gap of about two minutes during a model call or 30 seconds after it also triggers a reminder. Long tasks can still be progressing. Prompts outside the hook lifecycle can go undetected.
- **Review commands before execution** is off by default. Enable it in the same menu to pause short, fully displayable single-line `run_command` calls, even those that would normally proceed immediately. Check the directory, command and sandbox warning. Press middle to allow once, left to deny or right to return to Antigravity. Timeouts, no available reviewer, long commands and detected sensitive fields leave the native policy in control. Explicit permission rules still apply. Without the menu, set `"antigravityApprovals": true` in `~/.agentreminder/config.json` and restart the service. Command review needs a local service.
- Alerts can include questions, options and a short preview of the latest visible response in this conversation. Approval cards also show the directory and command. These can be sensitive. Check paired devices and forwarding settings before enabling.

**Optional macOS progress pilot.** With Xcode Command Line Tools and a local SmartReminder service, run `smartreminder install antigravity --fast-progress`. This builds a small launcher and changes the four model and tool hooks. Reopen Antigravity and check the managed entry in `/hooks`. Normal installs keep the standard commands unless you opt in.

The launcher handles model activity and common tools with a call ID. Questions, reviews, errors, unknown tools, large inputs and command starts use the original handler. Stop keeps its original command. If the local service has no progress socket, the original command runs automatically. The pilot does not enable approvals or change device settings.

To revert, run `smartreminder install antigravity --standard-progress` and reopen the client. Do this before installing an older version. A conflicting user hook or a hook installed elsewhere is left alone. Check the shared hooks file if the switch reports a conflict.

### Test a real request

1. Choose **Inbox → Send test notification** from the menu bar icon. To send a sample approval to the bell and any connected boards, run `smartreminder test`.
2. Start a new session in your project. To test with Codex CLI, run `codex --sandbox read-only --ask-for-approval on-request` and complete the trust review in `/hooks`. For Claude Code, run `claude --permission-mode default`. Ask the agent to perform a harmless operation that requires permission, such as creating a temporary test file. Operations already allowed by the active policy run directly.
3. Approve or deny from the bell or a board. If you hand the request back to the agent or the wait expires, handle it in the original terminal. With manual review, the CLI waits for the approval hook before showing its own prompt. Turn on **Sync desktop approvals and questions** to keep the prompt available in Codex Desktop at the same time.
4. After the task finishes, look for its completion in the bell's **Notifications**. If Codex cannot start or has no `/hooks` command, check `codex --version` and install a version that supports hooks.

[Codex hooks documentation](https://learn.chatgpt.com/docs/hooks) · [Claude Code hooks documentation](https://code.claude.com/docs/en/hooks)

## Update or uninstall

| Component | What you get | What to do |
| --- | --- | --- |
| Mac service 0.6.20 | Optional fast notices and progress reporting | Enable per agent, reopen the client and check Codex hook trust. |
| AI Passport 0.3.67 | Fewer gaps and more reliable recording after muted startup | Hold right and wait for Recording before speaking. |
| Waveshare 0.3.50 | Improved microphone capture with fewer gaps | Hold right and wait for Recording before speaking. |

Press Return to install the Mac update or advance the pairing guide. Press Esc to defer. Confirm pairing on the device. Review the target before clicking Start flashing. Service updates leave the board firmware untouched.

1. **Review the Mac changes.** Choose **SmartReminder → Check for updates…** or open the new version under the menu bar icon. Check the version and short feature summary. Use **Check device firmware** separately for device details. Choose **Later** to defer. If a check is already running, the bell shows its result without starting another download.
2. **Verify the restart.** Once the new service responds and approvals are clear, the bell shows the changes once. You can keep that window open while using the menu. **SmartReminder → About SmartReminder** reopens the summary. Review any hook trust prompts.
3. **Check the actual board.** Open **Devices → Check device firmware…**. Match the ID suffix and version on each row. If the version is unknown, reconnect with a data cable. A newer device is left alone. For an upgrade, connect just the target, review the features, and confirm. Keep USB connected through restart.
4. **Check the result.** For an existing paired board the bell waits for the same ID, model and target version over USB. If verification times out, reconnect the board, finish pairing if prompted and check again before considering another flash. Choose **Inbox → Send test notification** to check delivery. Test notifications are read-only. Test voice with a real local Codex completion.

**Older clients.** SmartReminder 0.6.1 and 0.6.2 discover updates through GitHub. AgentReminder 0.5.46 and SmartReminder from 0.6.3 use the signed update feed. On older clients the installer presents the change summary before replacement.

### Resuming a download

If a Mac update stops, choose SmartReminder → Check for updates again and confirm the same version. The installer rechecks saved chunks and resumes interrupted ones where supported. If the server ignores the requested range, only that chunk restarts. The installer clears the download cache after verification.

The bell checks updates.teneva.ai first and tries smartreminder-updates.pages.dev on network errors. Only if neither host supplies a verified chunk can the installer download the complete matching archive from the official GitHub Release. A trusted signed manifest and installer are required. The updater verifies every chunk and the archive before installation.

### Migration, manual installation and removal

- **Moving from AgentReminder.** Versions 0.5.44 and 0.5.45 can upgrade directly via **Check for updates**. Versions through 0.5.43 first need the original transition release, then another update check. The installer moves the app to `SmartReminder.app` and keeps the old path as a compatibility link. Existing valid hooks and `~/.agentreminder` remain in place. No board flash is required.
- **Updating manually.** Rerun the installer. Upgrades preserve pairings, network settings, saved sleep preferences and trust for unchanged Codex hooks. Review changed hook definitions in **Settings → Hooks** or `/hooks`. Reopen other agents after their hooks change. Add `--skip-hooks --no-pair` to update only the app and host components, or `--no-autostart` to skip login registration.
- **Firmware offline.** When the image is already on the Mac, use the check results or device menu to open the flash confirmation. Leave only the target connected by USB.
- **Uninstalling.** Finish active work, then run `smartreminder uninstall --lang en`. This removes the app, host software and installer-managed hooks. Pairings, logs and unrelated hooks stay in place.

Local builds use ad hoc signing by default, so macOS may ask for Location access again after updates. To opt into stable signing, set `AGENTREMINDER_SIGN_IDENTITY` to the full 40-digit SHA-1 fingerprint of a code signing certificate when installing. The installer verifies and reuses that identity for subsequent updates and stops if signing fails. Changing identities may require fresh consent.

## Multiple computers and devices

Local use requires no account. To sync Macs, register with Teneva.

The Mac installer includes tsnet in `smartreminder-mesh`. No Go toolchain, Tailscale app, CLI or Tailscale account is needed. Open **Teneva Hub** for diagnostics. One node means only this Mac is online. For connection failures, check sign-in and HTTPS and WebSocket access to `hub.teneva.ai`. If the component is missing or damaged, reinstall SmartReminder from a complete package.

1. On the first Mac, choose **Devices → Teneva Hub → Register → Open verification page**. Enter your email at `hub.teneva.ai`, complete Cloudflare Turnstile, then select **Send code**. In SmartReminder on that Mac, enter the latest six digits within ten minutes and click **Register**. Reopen the input from **Devices → Teneva Hub → Enter email code**. Save the generated account key. Email verification cannot replace the key.
2. On each additional Mac, choose **Devices → Teneva Hub → Sign in with key** or use a paired USB board as described below. Each account supports up to eight Macs.
3. Choose **Require approval for new Macs** at registration or change it in **Teneva Hub**. New accounts default to off. Existing accounts keep their previous choice. Turning it off cancels outstanding requests and allows new sign-ins with the account key alone.
4. If enabled, a banner and a bell badge announce new requests. On a signed-in Mac, open **Devices → Teneva Hub → Review join request** and compare the eight-character code on both computers before choosing **Allow**. **Later** leaves the request pending. Requests expire after ten minutes. Use the Teneva Hub menu to withdraw. An offline enrolled Mac still requires confirmation. After all Macs sign out, the account key alone restores access.
5. Open the bell to check connected peers. Use **View account key** to copy the key again. Save it before signing out on your last Mac.

Only new registrations use email. Resend processes the recipient address and sends the code from `noreply@notify.teneva.ai`. The Hub stores a masked address, the verification time and short-lived rate-limit records. The browser receives no account key or device token. If you exit before verification, start again from the bell. See [email troubleshooting](troubleshooting.md#registration-email). To use an existing key, close the email code window first. Then paste the key or import it from a paired USB device.

The menu stores the account key and device token in the macOS Keychain and restores the network session after a daemon restart. If a Keychain prompt remains open, the bell still handles local notifications and approvals. If the read fails, select **Devices → Teneva Hub → Retry account access**. Retry sign-out if the control service is unavailable.

Older network settings stay on disk. Sign in with Teneva after upgrading to enable sync. The installer flag `--init-tailnet` opens registration or displays the saved account key. Enrollment uses the menu. The daemon then maintains the connection independently. Hub coordinates registration and discovery. Cards travel over the embedded encrypted network, with DERP relaying when direct connections fail.

Open **Devices → Teneva Hub → Account devices** to see names, identifiers and presence. The earliest remaining Mac manages the account and can remove other Macs. A removed computer could sign back in with the key. If the key may have leaked, choose **Rotate account key** and save the new key. Other Macs sign out, and all remote permissions and pending requests are cleared.

Remote approvals are off by default. On the originating Mac, choose **Account devices → target Mac → Allow approvals for this Mac**. Grants apply in one direction. Update all originating Macs. The service verifies the grant before sending a request and before accepting a reply. Local decisions remain available when verification fails. Ordinary notifications still sync to online members. Each Mac's bell and its paired boards can receive them, and the originating computer can have no device. The first valid response to reach the origin wins and clears the other copies. **Continue on computer** hands the request back to the original conversation. Bluetooth reconnect can replay cards already received by the local host. Events missed while a Tailnet host is offline are skipped. Each computer can pair with multiple boards.

**Carry your Hub key on a board**

1. On a signed-in Mac, connect a paired board by USB. Open Devices → Teneva Hub → Save encrypted key on the target board. Check the ID, set a separate passphrase of at least 12 characters twice and confirm on the board. Keep a separate backup of the account key.
2. On the new Mac, install SmartReminder and pair over USB first. After pairing and Wi-Fi setup, choose Sign in to Teneva Hub from this board in the guide or Sign in from the board in the Teneva Hub menu. Enter the passphrase and confirm on the board within 60 seconds. The Mac creates its own session. If join approval is enabled, compare the separate eight-character Hub code on a signed-in Mac and approve within ten minutes. Signing in leaves remote approval permissions unchanged.
3. Each board holds one encrypted copy. Save, replace, sign in and erase require verified USB and board confirmation. Bluetooth and Wi-Fi cannot retrieve it. A signed-in Mac can replace the copy after key rotation or a forgotten passphrase. Erase the copy before handing over the board. Erasing it leaves existing sessions, pairings and networks intact. If you lose a board, remove local pairings and rotate the account key if it may have been exposed. The passphrase protects only the Hub copy. The board’s Wi-Fi and local pairing records remain in ordinary flash.

## Linux, SSH, and command line

On Linux, run the same installer and connect by USB. Use `--no-menu-bar` for a headless macOS installation. For a remote host that only forwards hooks, use `--no-menu-bar --no-pair`. [SSH setup](protocol.md#ssh-远程-agent)

The default command is `~/.local/bin/smartreminder`. Use `smartreminder` if its directory is in `PATH`. For other installations use the command printed during setup.

- `smartreminder open` opens the Mac app. `start` reuses or launches the background service. After pending work and firmware updates finish, `restart` preserves inbox notifications. To stop, quit the Mac app and run `smartreminder stop`. A new event can start the service again.
- Use `smartreminder pair` to pair manually over USB.
- Use `smartreminder status` to check connections. To change the approval wait, set `approvalTimeoutSec` in `~/.agentreminder/config.json`, rerun the installer for your agent, and reopen it.
- From a checkout, run `bash flash.sh` for Waveshare or `bash flash.sh --board folotoy-passport` for Passport. Use `--check` to verify the images or `--port DEVICE` to select a specific serial port.

## Development

Run `node --test host/test/*.test.js`. On a logged-in Mac, run `bash host/test/menu-bar.sh` to check both menu languages. Build Waveshare firmware with `pio run -d firmware` and regenerate Passport binaries and checksums with `bash firmware/build-passport.sh`. [Protocol and remote integration](protocol.md)

[Release checklist](release-checklist.md) · [GitHub Actions and publishing](smartreminder-migration.md)
