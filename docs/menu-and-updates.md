# The bell menu, updates and multiple Macs

[SmartReminder home](../README.md) · [简体中文](menu-and-updates.zh.md) · [0.6.18 release notes](release-0.6.18.md) · [Offline help](../host/help.en.md)

[Bell menu](#use-the-bell-menu) · [Agents](#agent-setup) · [Updates](#update-or-uninstall) · [Teneva Hub](#multiple-computers-and-devices) · [Command line](#linux-ssh-and-command-line)

New installs start in English. Close the setup guide and choose **Settings → Language → English / 简体中文** in the bell menu. CLI help follows the Mac setting. Pass `--lang zh` or `--lang en` for a specific language.

## Use the bell menu

Only the bell appears when idle. It shows unread groups as a number and flags pending approvals and updates separately. Hover over the bell for the online count. Open a device row to rename it, configure Wi-Fi or update firmware. **Add device…** opens the guide and changes to **Continue pairing…** when pairing is pending.

If the menu bar is crowded, reopen `~/Applications/AgentReminder.app` in Finder. If SmartReminder is already running, reopening it brings an existing window forward or shows the bell menu at the pointer. You can also open the same menu with the bell in the upper right of Wi-Fi settings.

The bell groups approvals and notifications first, followed by devices, agent integrations and Teneva Hub, the two update checks, then Settings, Help and About. Quit sits at the bottom. In older versions, open Settings for the two checks and About.

| Item | What it does |
| --- | --- |
| **Pending approvals** | Shows approvals and questions even when the board is offline. Open a card to approve, deny, answer a two-choice question, or hand it back to its agent. With Codex desktop sync enabled, settling a request in Codex, the menu, or on a board clears the other copies. **Hand back all approvals and clear notifications…** asks for confirmation before returning approvals to the originating clients and clearing notifications locally and on connected boards. |
| **Notifications** | Keeps the latest notice per host, project, and conversation with its receipt time. Opening a notice marks it read, and the bell counts unread groups. The boards keep cards after marking them read. Use the submenu to mark all as read or clear notifications. On older boards with a Clear action, clearing a card also removes it from the bell and other devices. Bulk actions apply to cards listed when you opened the menu. Clearing a current group also removes older turns from local device history. Later arrivals stay unread. |
| **Device status** | Shows each paired device, ID suffix, active connection, USB attachment and available battery percentage. A bolt and Charging indicate charge on Waveshare. Passport reports USB host presence only. Sleeping boards keep their last reading. Offline rows hide battery data. |
| **Add device…** | Detects USB boards, guides firmware download, verification and installation when needed, and shows pairing progress. |
| **Device → Unpair…** | Choose **Unpair…** on a device row in the bell, check the ID and confirm. This works online or offline. Only this Mac forgets the pairing and local name. Other devices stay paired. The board keeps its history and Wi-Fi settings. To reconnect, use USB and confirm a new pairing. If the cable is still attached, choose **Continue pairing… → Retry pairing**. |
| **Device → Rename…** | Set a local name of up to 24 characters. Clear it to restore the default. The ID suffix helps distinguish devices with identical names. |
| **Device → Pair device and sync Wi-Fi…** | Appears when this device is detected over USB. Pair again or sync its backup network. |
| **Device → Backup Wi-Fi settings…** | Review the selected network, the saved count and the service link. The item can also read **Wi-Fi settings…**. [Sync over paired Bluetooth or USB](hardware-and-buttons.md#wi-fi-and-bluetooth). |
| **Device → Update firmware…** | Connecting USB automatically shows the firmware version reported over USB, even when notifications use Bluetooth. The device row shows “installed → available” for updates. Reconnect USB if the version is unknown. On a paired pre-Wi-Fi AI Passport (0.3.0–0.3.21) without USB verification, select **Upgrade legacy firmware…**. Enable Bluetooth, leave just this board connected by USB and confirm the upgrade in the guide. Only the application partition is written. Confirm pairing after restart if prompted. Other unverified devices cannot update directly. Connect only that device over USB and confirm before flashing. You can reinstall the same version. Downgrades are disabled. Keep USB connected during the update. |
| **Local agent integrations** | Manage Codex, Claude Code CLI, dsh, WorkBuddy and Antigravity on this Mac. **Codex…** opens the same window as **Settings → Codex…**. |
| **Teneva Hub** | Register or sign in for multi-Mac sync, view online nodes, copy the account key or sign out. |
| **Check device firmware…** | Compare devices with the firmware on this Mac without an online catalog request. More than one board can be checked. Flash only one at a time. |
| **Check for updates…** | Check online for Mac and firmware packages. When available, the version number or **Firmware update available…** appears in this same row. Review the summary before installation. Installing a package reopens the bell and keeps pairings and network settings. Flashing a board requires separate confirmation. |
| **Settings → Language** | Switch between English and Simplified Chinese for the bell and offline Help. Board settings stay independent. |
| **Settings → Codex…** | [Choose what to receive](#codex), check hook trust, connect the desktop app or allow voice replies from paired devices. |
| **Settings → Launch at login** | Appears as SmartReminder in macOS Login Items & Extensions. It starts the bell and local service, and restores the Codex Dock configuration when enabled. |
| **Settings → Prevent idle sleep** | Defaults to on when the macOS service starts and keeps the system awake while the Mac is locked or the display is off. Turning it off is remembered across restarts. |
| **Settings → Automatically check for updates** | Enabled by default. Checks the Mac service and both firmware packages at first launch and 24 hours after success. Failures retry after one hour. Connecting a supported USB board also refreshes the catalog if the last check was at least an hour ago. Turning this off still allows local comparisons against bundled and cached versions. An ↑ beside the bell indicates an update. No device information is uploaded. |
| **Settings → Send test notification** | Checks delivery to the menu and local devices. |
| **Help…** | Search offline instructions for setup, both boards, connectivity, voice replies, upgrades and troubleshooting. |
| **About** | See the installed SmartReminder version, teneva.ai and one bullet per improvement. Use **Check device firmware** in the bell menu for device updates. |
| **Quit menu bar app** | Close the bell. This action appears on its own at the bottom. |

### Approvals and recent cards

The board shows one approval at a time with a five-minute default deadline. For a question with two preset answers, use the indicated buttons. Return to the original conversation for extra choices, text input, or authentication. Press right (bottom in portrait) on either current build to hand a question back.

**Codex permission requests.** Under Settings → Codex, turn on Sync desktop approvals and questions. Reopen ChatGPT after updating SmartReminder. Review the request on the active Mac’s board. Press middle to allow, left to deny or right to return to Codex. Waveshare also accepts a tap on the matching button. Tool consent applies once. Network and listed file permissions last only for the current turn. Use the computer for sign-in, typed input, unclear requests or permissions that do not fit on the card. Automatic review still runs first when enabled.

Synced dismissal requires host 0.5.11, Waveshare firmware 0.3.17, and Passport firmware 0.3.21 or later. It also works across hosts with the Tailnet service enabled.

Starting with host 0.5.13, Bluetooth reconnection restores pending approvals and up to 20 unread notifications. With the matching Mac service, Passport 0.3.45 through 0.3.47 silently restore ten recent conversation groups. Passport 0.3.48+ and Waveshare 0.3.36+ restore the latest ten individual messages, including read cards. Replays preserve receipt times and skip cleared notifications.

### Lock the Mac and keep the service running

Turning off **Prevent idle sleep** or stopping the host service releases the sleep assertion. macOS still manages lid closure, manual sleep, and low battery. To turn it off on a headless Mac, set `"preventIdleSleep": false` in `~/.agentreminder/config.json` and restart the service.

Press **Control–Command–Q** to lock the screen while keeping the menu and agents in your signed-in session. **Shift–Command–Q** signs you out and closes the menu bar app. **Prevent idle sleep** only controls idle sleep. At the next login, **Launch at login** reopens the bell if macOS has granted permission. If the receiving host was offline when an approval was sent, check the originating agent for it. [Apple keyboard shortcuts](https://support.apple.com/102650)

## Agent setup

The installer detects Codex CLI, Claude Code CLI, dsh, Antigravity, and WorkBuddy and merges the required hooks. For a CLI installed in a custom location, run the installer from a terminal that can run the command. If you use an alias, add the executable's directory to `PATH`, or use `--agent codex`, `--agent claude`, or `--agent dsh` to write the hooks explicitly. The installer remembers the Claude executable it finds so the menu bar service can check its version after login.

Codex CLI defaults to `~/.codex/hooks.json` and Claude Code to `~/.claude/settings.json`. For custom paths, set only the variables you need. In [Quick start](../README.md#quick-start), expand **Or install directly without cloning** and replace the last line with the command below.

```bash
CODEX_HOME="$HOME/custom settings/codex" \
CLAUDE_CONFIG_DIR="$HOME/custom settings/claude" \
bash smartreminder-install.sh --ref "$revision"
```

When installing from a checkout, keep the same environment variables and use `bash install.sh` as the final line. Use **Local agent integrations** to enable agents installed later.

### Codex

Open **Settings → Codex…** or **Local agent integrations → Codex…**. The three settings work independently. Opening the window keeps your current choices.

| Setting | When to use it |
| --- | --- |
| **Task notifications and CLI approvals** | Receive task completions and handle terminal requests. Choose **On** to install missing hooks. **Off** keeps existing hooks. A connected desktop app can still send task notifications through trusted hooks. |
| **Sync desktop approvals and questions** | Respond in Codex, the bell or on a paired board. Choose **On**, then **Restart Now** or **Reopen Later**. A change takes effect when the desktop app reopens. |
| **Device voice replies (preview)** | Allow AI Passport and Waveshare to reply to the original chat on this Mac. Off by default. Confirm separately, enable Show Details on the board and use an audio-capable model with the Codex runtime bundled with ChatGPT. [Voice instructions](passport-voice.md) |

**Review hooks.** Choose **Check hook trust…** for the status of task notifications (`Stop`) and approvals (`PermissionRequest`), the source of the check and next steps. Choose **Install missing hooks** if offered. For a pending review, choose **Review in Codex…** in the window or report. Search Codex Settings for **Hooks → User config** or **钩子 → 用户配置** in Simplified Chinese. Without the desktop app, enter `/hooks` in the Codex CLI. Expand each event and trust only the `agentreminder.js` commands you recognize. Re-enable disabled hooks in Codex. Choose **Recheck** in the report. It shows unchanged results and errors too. The local setting, desktop connection and checks never grant trust.

**Connect the desktop app.** SmartReminder looks for running apps and apps registered with macOS. If the app moved or you have multiple copies, use **Choose Desktop App…** to select the right `.app`. When you see **Configured, waiting for the desktop app**, open Codex in the selected app.

**At login.** With **Launch at login** and **Sync desktop approvals and questions** on, a helper prepares sync before the bell window is needed. Turning either off removes the helper from startup. If macOS requests approval, allow SmartReminder to run in the background under **System Settings → Login Items & Extensions**.

If the desktop app opens too early, the bell shows **Reopen the desktop app to connect Codex**. SmartReminder never quits the app automatically. When you’re ready, save your work and choose **Settings → Codex → Reconnect… → Restart Now**. You can also quit the app completely and reopen it from the Dock. Use the same steps after an update if prompted. Handle requests in Codex until connected.

With automatic review, Codex decides first. Only a supported request that still needs your input appears in Codex Desktop, the bell and all connected, authorized boards. One decision clears the other copies. **To Mac** leaves the choice with Codex.

### Other agents

After relocating WorkBuddy, open it once and enable it from **Local agent integrations**. Configure the dsh profile you actually use.

| Agent | After installation |
| --- | --- |
| Claude Code CLI | Start a new `claude` session. SmartReminder supports `AskUserQuestion` and, on version 2.1.76 or later, `Elicitation`. |
| dsh | Install the Claude Code hooks bridge in your profile, merge the Cordis example, and set `configPath` to the absolute path of `~/.agentreminder/dsh-hooks.json`. [Cordis configuration](../integrations/dsh/cordis.patch.yml) |
| [Antigravity](#antigravity) | Reopen the app, CLI or IDE for reminders. Enable command review separately. |
| WorkBuddy (macOS) | Reopen WorkBuddy. Task completions are forwarded automatically. When a command triggers WorkBuddy's local security approval, the device prompts you to return to WorkBuddy to confirm. Approval reminders appear under **Notifications**. |

### Antigravity

Enable **Local agent integrations → Antigravity** or run `node ~/.agentreminder/app/host/agentreminder.js install antigravity`, then reopen the client. The installer also accepts `--agent antigravity`. The app, CLI and IDE share the `smartreminder` entry in `~/.gemini/config/hooks.json`. If alerts are missing, check that it is loaded in CLI `/hooks` or the client’s Hooks settings. Disabling the integration clears pending timers and keeps the configuration.

- Alerts cover completions, ongoing background work, questions and options, review requests, tool failures, sign-in, permissions, quotas and execution limits. Canceling a turn sends no completion. Answer questions, review files and handle native prompts in the original conversation.
- [Antigravity hooks](https://antigravity.google/docs/hooks/) do not signal when a native approval dialog appears. A tool still outstanding about 15 seconds beyond its expected wait may trigger a reminder. A gap of about two minutes during a model call or 30 seconds after it also triggers a reminder. Long tasks can still be progressing. Prompts outside the hook lifecycle can go undetected.
- **Review commands before execution** is off by default. Enable it in the same menu to pause short, fully displayable single-line `run_command` calls, even those that would normally proceed immediately. Check the directory, command and sandbox warning. Press middle to allow once, left to deny or right to return to Antigravity. Timeouts, no available reviewer, long commands and detected sensitive fields leave the native policy in control. Explicit permission rules still apply. Without the menu, set `"antigravityApprovals": true` in `~/.agentreminder/config.json` and restart the service. Command review needs a local service.
- Alerts can include questions, options and a short preview of the latest visible response in this conversation. Approval cards also show the directory and command. These can be sensitive. Check paired devices and forwarding settings before enabling.

### Test a real request

1. Choose **Settings → Send test notification** from the bell. To send a sample approval to the bell and any connected boards, run `node ~/.agentreminder/app/host/agentreminder.js test`.
2. Start a new session in your project. To test with Codex CLI, run `codex --sandbox read-only --ask-for-approval on-request` and complete the trust review in `/hooks`. For Claude Code, run `claude --permission-mode default`. Ask the agent to perform a harmless operation that requires permission, such as creating a temporary test file. Operations already allowed by the active policy run directly.
3. Approve or deny from the bell or a board. If you hand the request back to the agent or the wait expires, handle it in the original terminal. With manual review, the CLI waits for the approval hook before showing its own prompt. Turn on **Sync desktop approvals and questions** to keep the prompt available in Codex Desktop at the same time.
4. After the task finishes, look for its completion in the bell's **Notifications**. If Codex cannot start or has no `/hooks` command, check `codex --version` and install a version that supports hooks.

[Codex hooks documentation](https://learn.chatgpt.com/docs/hooks) · [Claude Code hooks documentation](https://code.claude.com/docs/en/hooks)

## Update or uninstall

| Component | What you get | What to do |
| --- | --- | --- |
| Mac service 0.6.18 | New question alerts during pending approvals and voice replies in the original chat | Reopen ChatGPT and choose Check device firmware. |
| AI Passport 0.3.64 | Numbered answers in Details, with a fixed counter during scrolling | Press middle for Details, right to switch, middle to confirm. |
| Waveshare 0.3.48 | Answers by touch or physical buttons | Tap Details, Next and Confirm. |

Press Return to install the Mac update or advance the pairing guide. Press Esc to defer. Confirm pairing on the device. Review the target before clicking Start flashing. Service updates leave the board firmware untouched.

1. **Review the Mac changes.** Choose **Bell → Check for updates…** or open the new version in the main menu. Check the version and short feature summary. Use **Check device firmware** separately for device details. Choose **Later** to defer. If a check is already running, the bell shows its result without starting another download.
2. **Verify the restart.** Once the new service responds and approvals are clear, the bell shows the changes once. You can keep that window open while using the menu. **Bell → About** reopens the summary. Review any hook trust prompts.
3. **Check the actual board.** Open **Bell → Check device firmware**. Match the ID suffix and version on each row. If the version is unknown, reconnect with a data cable. A newer device is left alone. For an upgrade, connect just the target, review the features, and confirm. Keep USB connected through restart.
4. **Check the result.** For an existing paired board the bell waits for the same ID, model and target version over USB. If verification times out, reconnect the board, finish pairing if prompted and check again before considering another flash. Choose **Settings → Send test notification** to check delivery. Test notifications are read-only. Test voice with a real local Codex completion.

**Older clients.** SmartReminder 0.6.1 and 0.6.2 discover updates through GitHub. AgentReminder 0.5.46 and SmartReminder from 0.6.3 use the signed update feed. On older clients the installer presents the change summary before replacement.

### Resuming a download

If a Mac update stops, choose Bell → Check for updates again and confirm the same version. The installer rechecks saved chunks and resumes interrupted ones where supported. If the server ignores the requested range, only that chunk restarts. The installer clears the download cache after verification.

The bell checks updates.teneva.ai first and tries smartreminder-updates.pages.dev on network errors. Only if neither host supplies a verified chunk can the installer download the complete matching archive from the official GitHub Release. A trusted signed manifest and installer are required. The updater verifies every chunk and the archive before installation.

### Migration, manual installation and removal

- **Moving from AgentReminder.** Versions 0.5.44 and 0.5.45 can upgrade directly via **Check for updates**. Versions through 0.5.43 first need the original transition release, then another update check. Keep `AgentReminder.app`, the hooks and `~/.agentreminder` in place. No board flash is required.
- **Updating manually.** Rerun the installer. Upgrades preserve pairings, network settings, saved sleep preferences and trust for unchanged Codex hooks. Review changed hook definitions in **Settings → Hooks** or `/hooks`. Reopen other agents after their hooks change. Add `--skip-hooks --no-pair` to update only the app and host components, or `--no-autostart` to skip login registration.
- **Firmware offline.** When the image is already on the Mac, use the check results or device menu to open the flash confirmation. Leave only the target connected by USB.
- **Uninstalling.** Finish active work, then run `bash ~/.agentreminder/app/uninstall.sh --lang en`. This removes the app, host software and installer-managed hooks. Pairings, logs and unrelated hooks stay in place.

Local builds use ad hoc signing by default, so macOS may ask for Location access again after updates. To opt into stable signing, set `AGENTREMINDER_SIGN_IDENTITY` to the full 40-digit SHA-1 fingerprint of a code signing certificate when installing. The installer verifies and reuses that identity for subsequent updates and stops if signing fails. Changing identities may require fresh consent.

## Multiple computers and devices

Local use requires no account. To sync Macs, register with Teneva.

The Mac installer includes tsnet in `smart-mesh`. No Go toolchain, Tailscale app, CLI or Tailscale account is needed. Open **Teneva Hub** for diagnostics. One node means only this Mac is online. For connection failures, check sign-in and HTTPS and WebSocket access to `hub.teneva.ai`. If the component is missing or damaged, reinstall SmartReminder from a complete package.

1. On the first Mac, choose **Teneva Hub → Register → Open verification page**. Enter your email at `hub.teneva.ai`, complete Cloudflare Turnstile, then select **Send code**. In SmartReminder on that Mac, enter the latest six digits within ten minutes and click **Register**. Reopen the input from **Teneva Hub → Enter email code**. Save the generated account key. Email verification cannot replace the key.
2. On each additional Mac, choose **Teneva Hub → Sign in with key** or use a paired USB board as described below. Each account supports up to eight Macs.
3. Choose **Require approval for new Macs** at registration or change it in **Teneva Hub**. New accounts default to off. Existing accounts keep their previous choice. Turning it off cancels outstanding requests and allows new sign-ins with the account key alone.
4. If enabled, a banner and a bell badge announce new requests. On a signed-in Mac, open **Teneva Hub → Review join request** and compare the eight-character code on both computers before choosing **Allow**. **Later** leaves the request pending. Requests expire after ten minutes. Use the Teneva Hub menu to withdraw. An offline enrolled Mac still requires confirmation. After all Macs sign out, the account key alone restores access.
5. Open the bell to check connected peers. Use **View account key** to copy the key again. Save it before signing out on your last Mac.

Only new registrations use email. Resend processes the recipient address and sends the code from `noreply@notify.teneva.ai`. The Hub stores a masked address, the verification time and short-lived rate-limit records. The browser receives no account key or device token. If you exit before verification, start again from the bell. See [email troubleshooting](troubleshooting.md#registration-email). To use an existing key, close the email code window first. Then paste the key or import it from a paired USB device.

The menu stores the account key and device token in the macOS Keychain and restores the network session after a daemon restart. If a Keychain prompt remains open, the bell still handles local notifications and approvals. If the read fails, select **Teneva Hub → Retry account access**. Retry sign-out if the control service is unavailable.

Older network settings stay on disk. Sign in with Teneva after upgrading to enable sync. The installer flag `--init-tailnet` opens registration or displays the saved account key. Enrollment uses the menu. The daemon then maintains the connection independently. Hub coordinates registration and discovery. Cards travel over the embedded encrypted network, with DERP relaying when direct connections fail.

Open **Teneva Hub → Account devices** to see names, identifiers and presence. The earliest remaining Mac manages the account and can remove other Macs. A removed computer could sign back in with the key. If the key may have leaked, choose **Rotate account key** and save the new key. Other Macs sign out, and all remote permissions and pending requests are cleared.

Remote approvals are off by default. On the originating Mac, choose **Account devices → target Mac → Allow approvals for this Mac**. Grants apply in one direction. Update all originating Macs. The service verifies the grant before sending a request and before accepting a reply. Local decisions remain available when verification fails. Ordinary notifications still sync to online members. Each Mac's bell and its paired boards can receive them, and the originating computer can have no device. The first valid response to reach the origin wins and clears the other copies. **Continue on computer** hands the request back to the original conversation. Bluetooth reconnect can replay cards already received by the local host. Events missed while a Tailnet host is offline are skipped. Each computer can pair with multiple boards.

**Carry your Hub key on a board**

1. On a signed-in Mac, connect a paired board by USB. Open the bell → Teneva Hub → Save encrypted key on the target board. Check the ID, set a separate passphrase of at least 12 characters twice and confirm on the board. Keep a separate backup of the account key.
2. On the new Mac, install SmartReminder and pair over USB first. After pairing and Wi-Fi setup, choose Sign in to Teneva Hub from this board in the guide or Sign in from the board in the Teneva Hub menu. Enter the passphrase and confirm on the board within 60 seconds. The Mac creates its own session. If join approval is enabled, compare the separate eight-character Hub code on a signed-in Mac and approve within ten minutes. Signing in leaves remote approval permissions unchanged.
3. Each board holds one encrypted copy. Save, replace, sign in and erase require verified USB and board confirmation. Bluetooth and Wi-Fi cannot retrieve it. A signed-in Mac can replace the copy after key rotation or a forgotten passphrase. Erase the copy before handing over the board. Erasing it leaves existing sessions, pairings and networks intact. If you lose a board, remove local pairings and rotate the account key if it may have been exposed. The passphrase protects only the Hub copy. The board’s Wi-Fi and local pairing records remain in ordinary flash.

## Linux, SSH, and command line

On Linux, run the same installer and connect by USB. Use `--no-menu-bar` for a headless macOS installation. For a remote host that only forwards hooks, use `--no-menu-bar --no-pair`. [SSH setup](protocol.md#ssh-远程-agent)

- Use `node ~/.agentreminder/app/host/agentreminder.js pair` to pair manually over USB.
- Use `node ~/.agentreminder/app/host/agentreminder.js status` to check connections. To change the approval wait, set `approvalTimeoutSec` in `~/.agentreminder/config.json`, rerun the installer for your agent, and reopen it.
- From a checkout, run `bash flash.sh` for Waveshare or `bash flash.sh --board folotoy-passport` for Passport. Use `--check` to verify the images or `--port DEVICE` to select a specific serial port.

## Development

Run `node --test host/test/*.test.js`. On a logged-in Mac, run `bash host/test/menu-bar.sh` to check both menu languages. Build Waveshare firmware with `pio run -d firmware` and regenerate Passport binaries and checksums with `bash firmware/build-passport.sh`. [Protocol and remote integration](protocol.md)

[Release checklist](release-checklist.md) · [GitHub Actions and publishing](smartreminder-migration.md)
