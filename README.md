# SmartReminder

[简体中文](README.zh.md)

**SmartReminder lets you know when a coding agent finishes a task, asks a question or needs approval.** Read updates and handle requests from the bell in your Mac menu bar, or add an ESP32 display to your desk. Local use requires no Teneva account.

[Quick start](#macos-quick-start) · [Connect an agent](#3-connect-your-agent) · [Board controls](#board-controls) · [Sync Macs](#multiple-computers-and-devices)

## What you can do

While Codex fixes a failing test, you switch projects to review a pull request. A command needs approval, so you check it on your desk display and press a button to approve it. When the task finishes, you open the notification and ask by voice, “Which tests did you run?” The recording goes back to the original Codex conversation.

- **Follow several agents from one bell.** See updates from Codex, Claude Code, dsh and WorkBuddy grouped by Mac, project and conversation. Answer supported two-choice questions. WorkBuddy handles its own command approvals.
- **Handle approvals across devices.** Codex runs automatic review first when enabled. With desktop approvals connected, handle supported requests in Codex, from the bell or on an authorized device. One decision clears the other prompts.
- **Catch up on the last 10 messages.** The bell guides you through USB pairing and firmware updates for FoloToy AI Passport and Waveshare ESP32-S3-Touch-AMOLED-2.16. Both use Bluetooth with Wi-Fi as a backup. Browse from the newest unread message using buttons on either board or the Waveshare touchscreen.
- **Reply by voice (preview).** Hold to record for up to 30 seconds and release to send. Voice is off by default and works only with eligible Codex conversations on the paired Mac. The model must support audio input.
- **Sync across Macs.** Register with Teneva Hub to receive notifications from other online Macs. Remote approvals require a separate grant from the originating Mac. Built-in encrypted networking works without a Tailscale app or account.

## Language and updates

New installs start in English. Close the setup guide and choose **Settings → Language → English / 简体中文** in the bell menu. CLI help follows the Mac setting. Pass `--lang zh` or `--lang en` for a specific language.

Each board remembers its own language. On Home press **Settings** (middle), then **Next** five times to reach **Language**, then **Adjust** (middle) to switch. In Chinese use **设置 → 下一条 → 语言 → 调整**. Waveshare also accepts touch. New boards start in English. Previously paired boards keep Chinese on first upgrade. Notification content stays in its original language.

[Release checklist](docs/release-checklist.md) · [GitHub Actions and publishing](docs/smartreminder-migration.md)

## Wi-Fi and Bluetooth

Update the Mac first, then connect one board at a time and choose **Settings → Check device firmware**. Pair by USB and confirm the Mac on the board. The service tries to save the current network. You can skip Wi-Fi without losing the pairing.

**On the board**, open Settings and press Next six times from Volume. Use the middle key or tap the matching Waveshare control. For verified networks, use AI Passport 0.3.55 or Waveshare 0.3.41 and SmartReminder 0.6.10 or later.

- **Wi-Fi** switches On or Off independently of Bluetooth and USB. On automatically tries saved 2.4 GHz networks. Off keeps the saved settings. Previous Auto and Always settings both become On. Keeping both radios on can shorten battery life.
- **Wi-Fi sync** copies the Mac’s network settings over paired Bluetooth or USB. On 5 or 6 GHz, the Mac checks for a compatible 2.4 GHz network with the exact same name. If you see Check Mac, review the preselected network or pick another 2.4 GHz network. When you request sync on the board, macOS may ask once to autofill the current personal network’s password from Keychain. If you decline or no password is available, enter it in the Mac window. Update Mac means the service needs updating.
- **Testing** means the board is joining the selected network and checking that its IP address stays stable. **Saved** confirms storage. **Not saved** leaves the old networks available. Check the password, signal and router, then sync again. **Turn on** means the board holds the latest request in memory. Enable Wi-Fi before restarting to test and save it.
- **Status** shows **Wi-Fi only** after joining the network and **Linked** after the paired Mac authenticates over Wi-Fi. If it stays on Wi-Fi only, wake the Mac, open the bell and check that both devices can reach each other on the LAN. With Wi-Fi on and a saved network, press **Retry** while disconnected to reconnect immediately. When connected, the middle button is hidden. If you see Sync first, choose Wi-Fi sync.
- **Bluetooth** toggles independently. Both switches survive a restart. With both off, use paired USB or turn a radio back on. Notifications and replies still go through the paired Mac.

**After changing networks**, connect the paired board by USB with Wi-Fi on. If the Mac detects a different network and the board has no Wi-Fi link to the service, the bell offers to sync once per USB connection. Check the board ID and network, then choose **Sync** or **Skip**. Skip keeps your saved networks. If the name or security differs, choose a 2.4 GHz network manually. Bluetooth can stay connected.

**Adding another network.** Pair once, then sync at each location. The board keeps up to four distinct network names, including the existing one after an upgrade. A verified password change updates the same slot. A fifth network replaces the oldest written entry after verification. Large enterprise certificates can fill storage sooner. If the Mac is unavailable for about 45 seconds, the board tries other saved networks, then waits before repeating. Bluetooth stays independent.

## What’s new in 0.6.10
[Bilingual release notes](docs/release-0.6.10.md) · [Operating guide](host/help.en.md) · [中文帮助](host/help.zh.md)

| Component | What you get | What to do |
| --- | --- | --- |
| Mac service 0.6.10 | Shows saved network count and whether the paired service is reachable over Wi-Fi | Check the selected network when prompted. Manual entry remains available. |
| AI Passport 0.3.55 | Verifies each network before saving and switches automatically | Use the middle button to adjust and the right button to advance. |
| Waveshare 0.3.41 | The same verification and switching via touch or buttons | Tap Sync to request a network. Status offers Retry only while disconnected. |

Press Return to install the Mac update or advance the pairing guide. Press Esc to defer. Confirm pairing on the device. Review the target before clicking Start flashing. Service updates leave the board firmware untouched.

For manual installation, choose `SmartReminder-0.6.10-<hash>.tar`. The identically hashed AgentReminder file supports older updaters. Install only one copy.

## Help and troubleshooting

Open **Bell → Help** for offline instructions. Search by topic or message, then clear the search to restore all ten topics. The **?** button in Device setup opens the pairing instructions. Help works even when the local service is disconnected.

| Symptom | First step |
| --- | --- |
| No board or account | Choose Set up later and try Settings → Send test notification. Local use needs no sign-in. |
| Bell missing after installation | Open `~/Applications/AgentReminder.app` in Finder. Finish active device operations before quitting an older bell and retrying. |
| New board only lights up, or a known board shows First firmware installation | Connect one board directly using a data cable. Wait about nine seconds. Reconnect known boards first. A first flash overwrites the existing program. Back it up and verify the model. |
| Two boards attached | Compare versions together. Use the last four characters of the device ID and leave only the target attached for pairing or flashing. With no pairings, Check device firmware links to setup. |
| Test arrives, real task does not | Check Local agent integrations and hook trust, then reopen the client. Test cards are read-only. |
| Reply is gray or the microphone seems silent | Press middle to see the reason. Try a fresh local Codex completion. Wait for recording to start. If delivery is uncertain, check the original conversation first. |
| Firmware version unconfirmed | Keep the board powered, reconnect the original device, complete pairing and check its version before considering another flash. |

In Terminal, run `node ~/.agentreminder/app/host/agentreminder.js help --lang en`. Add `02` for pairing, `06` for voice or `08` for updates. Adjust the path for a custom installation.

## macOS quick start

### 1. Run the installer

You need macOS 13 or later, Node.js 18 or later and Xcode Command Line Tools. The bell compiles locally during installation and updates. Writing firmware requires Python 3 with venv. The first write may download esptool 4.9.0 using pip. Sign in to the Mac desktop, open Terminal, and run this command from the repository root:

```bash
bash install.sh --check-env
bash install.sh
```

The same commands work inside an extracted Release tar. The first command checks prerequisites without installing. Add `--flash` to the check to include Python or `--ref main` to check download tools. Keep `--check-env` when running a check only. No agent or developer signing identity is required for the bell. The published 0.6.4 installer still requires Python and lacks this check. On 0.6.4, use `--skip-hooks` if you have no agent.

You can also install from GitHub without signing in. The installer reads the SHA-256 from the selected commit and verifies one Release archive containing the host, menu sources and both firmware bundles before extraction. If the asset is unavailable, retry later.

The graphical Mac installer and bell updates use macOS network settings, including the system proxy and automatic proxy configuration. If you set `HTTPS_PROXY` or `ALL_PROXY` in the installer environment, package downloads use curl with those settings. The two initial terminal commands below and headless installs use curl. If your network requires a proxy, set it in the terminal first or use a browser to download the Release archive.

```bash
repo=Teneva-ai/smartreminder
{ revision="$(curl -q -fsSL --max-redirs 0 -H 'Accept: application/vnd.github.sha' "https://api.github.com/repos/$repo/commits/main")" || { echo "Download failed for api.github.com" >&2; false; }; } &&
[[ $revision =~ ^[a-f0-9]{40}$ ]] &&
{ curl -q -fsSL --max-redirs 0 "https://raw.githubusercontent.com/$repo/$revision/install.sh" -o smartreminder-install.sh || { echo "Download failed for raw.githubusercontent.com" >&2; false; }; } &&
  bash smartreminder-install.sh --ref "$revision"
```

After setup, click the **SmartReminder bell** in the menu bar. The installer puts a complete `AgentReminder.app` in your user Applications folder (`~/Applications`) and launches it through macOS. You can close Terminal. Setup registers the app to open when you sign in. Manage it under **Settings → Launch at login**. After quitting the app, choose Go → Go to Folder in Finder, enter `~/Applications`, and double-click **SmartReminder**.

### 2. Pair from the bell

**Device setup** opens once on first launch if no devices are paired. Choose **Set up later** to skip it and reopen it from **Add device…** in the bell menu. Macs with existing pairings skip automatic setup. If the local service is unavailable, open **Add device…** to see the issue and retry. Setup resumes when the service connects. Local pairing works without signing in to Teneva Hub.

1. Connect one board with a USB data cable. Choose your model during the nine-second check. Both boards share a USB identifier, so check the actual board. If existing firmware responds, setup goes straight to pairing. Back up the original firmware before the first write. Setup uses the bundled firmware or offers **Download and verify** if files are missing or damaged. Confirm the write and keep USB connected through restart.
2. If the pairing prompt is already on the device screen, confirm it there. If pairing times out, choose **Retry pairing** in the guide or **Continue pairing…** from the bell menu, then confirm on the board. Press middle on both current builds. On Waveshare 0.3.34 or 0.3.35 press right. Check the labels on screen.
3. After pairing, choose **Send test notification** in the guide to test just that device. Check its screen. To test all local devices, choose **Settings → Send test notification**. Check **Notifications** in the bell menu and look for the same card on the board. This test goes to the local service and its connected devices.
4. For wireless use on Waveshare, allow Bluetooth access when macOS asks and wait for the board to show a Bluetooth connection. Keep the board powered with a battery or USB power supply. You can reconnect the data cable at any time.

Local builds use ad hoc signing by default, so macOS may ask for Location access again after updates. To opt into stable signing, set `AGENTREMINDER_SIGN_IDENTITY` to the full 40-digit SHA-1 fingerprint of a code signing certificate when installing. The installer verifies and reuses that identity for subsequent updates and stops if signing fails. Changing identities may require fresh consent.

**Waveshare and AI Passport prefer Bluetooth LE** with Waveshare 0.3.41, Passport 0.3.55 and host 0.6.10. Allow Bluetooth when macOS asks. Reconnect USB once after upgrading to reuse an existing enrollment. The bell menu shows the active transport and USB attachment separately. You can unplug when Bluetooth LE or backup Wi-Fi is active and the board has power.

Both boards display battery status to the right of the computer name. A green bolt on Waveshare indicates charging. The USB symbol on Passport indicates a USB host connection and does not confirm charging. When a reading is unavailable, Passport shows “--%” and retains its USB indicator. Waveshare hides the battery.

**Switching computers** — Connect the board to the new Mac over USB. Check the computer name on the device. To replace the previous pairing, press the middle button on either current firmware. Switching back also requires confirmation. Decline or wait 60 seconds to keep the current pairing. To retry on the same connection, use **Continue pairing…** in the bell menu. Reconnecting to the paired Mac needs no confirmation.

**Pair once and grant access as needed.** Choose Pair device and sync Wi-Fi… and respond to the separate macOS Bluetooth and Location prompts. If credentials are missing, pairing can request Keychain access once per network. Restore denied permissions in System Settings. First-time enterprise login still requires you to confirm server trust. When only the bell is visible, the app stays out of the Dock.

**Pairing includes optional backup Wi-Fi.** On first confirmation or manual pairing, the service tries to sync the current 2.4 GHz network. If you need to choose a network or fill in missing details, one window opens. Choose Skip to use Bluetooth alone.

Wi-Fi and Bluetooth reconnect independently. The Mac selects one local delivery path per board, preferring Bluetooth over Wi-Fi and USB. USB carries cards while both wireless links are unavailable. After a network change, reconnect USB to review the sync prompt. Use backup Wi-Fi settings in the bell menu to choose another access point or fill in missing details.

You can connect both boards to one Mac. Check the model and last four digits of the board ID in the bell menu before setting up backup Wi-Fi. Both boards support personal networks and PEAP/MSCHAPv2 enterprise networks.

### 3. Connect your agent

The installer detects Codex CLI, Claude Code CLI, dsh, and WorkBuddy and merges the required hooks. For a CLI installed in a custom location, run the installer from a terminal that can run the command. If you use an alias, add the executable's directory to `PATH`, or use `--agent codex`, `--agent claude`, or `--agent dsh` to write the hooks explicitly. The installer remembers the Claude executable it finds so the menu bar service can check its version after login.

Codex CLI defaults to `~/.codex/hooks.json` and Claude Code to `~/.claude/settings.json`. If either client uses a custom configuration directory, follow the GitHub download steps above and replace the final line with the command below. The menu service remembers the directories you pass. Set only the variable for each directory you customized.

```bash
CODEX_HOME="$HOME/custom settings/codex" \
CLAUDE_CONFIG_DIR="$HOME/custom settings/claude" \
bash smartreminder-install.sh --ref "$revision"
```

When installing from a checkout, keep the same environment variables and use `bash install.sh` as the final line. Use **Local agent integrations** to enable agents installed later.

For a relocated Codex Desktop app, the bell looks through running apps and apps registered with macOS. If there are multiple copies or none is detected, use **Local agent integrations → Codex Desktop approvals → Choose Desktop App…** and select the `.app` you use. After relocating WorkBuddy, open it once and enable its integration from the bell. Configure the dsh profile you actually use as shown below.

| Agent | After installation |
| --- | --- |
| Codex Hooks | If the bell flags pending review after installation or an update, choose **Local agent integrations → Codex Hooks → Review in Codex**. The same shortcut appears under **View status and next steps**. In Codex Settings, search for **Hooks**, open **Hooks → User config** and expand each event’s hook entries. In Simplified Chinese, search for **钩子** and open **钩子 → 用户配置**. The local switch and a connected desktop approval channel do not grant trust. In Codex **Settings → Hooks** or CLI `/hooks`, inspect pending `agentreminder.js` commands for task notifications (`Stop`) and approval requests (`PermissionRequest`). Trust only commands you recognize. Choose **Recheck** in the result window. The check reports unchanged results and errors without blocking the bell or granting trust. |
| Codex Desktop | Choose **Local agent integrations → Codex Desktop approvals → Enable** from the bell, then choose **Restart Now** or **Reopen Later**. |
| Claude Code CLI | Start a new `claude` session. SmartReminder supports `AskUserQuestion` and, on version 2.1.76 or later, `Elicitation`. |
| dsh | Install the Claude Code hooks bridge in your profile, merge the Cordis example, and set `configPath` to the absolute path of `~/.agentreminder/dsh-hooks.json`. [Cordis configuration](integrations/dsh/cordis.patch.yml) |
| WorkBuddy (macOS) | Reopen WorkBuddy. Task completions are forwarded automatically. When a command triggers WorkBuddy's local security approval, the device prompts you to return to WorkBuddy to confirm. Approval reminders appear under **Notifications**. |

With automatic review, Codex decides first. Only a supported request that still needs your input appears in Codex Desktop, the bell and all connected, authorized boards. One decision clears the other copies. To Mac leaves the choice with Codex. If the bell shows Configured, disconnected, save your work, choose Enable again and select Restart Now. Until the bridge connects, handle desktop requests in Codex.

### 4. Handle approvals in the CLI

1. Choose **Settings → Send test notification** from the bell. To send a sample approval to the bell and any connected boards, run `node ~/.agentreminder/app/host/agentreminder.js test`.
2. Start a new session in your project. To test with Codex CLI, run `codex --sandbox read-only --ask-for-approval on-request` and complete the trust review in `/hooks`. For Claude Code, run `claude --permission-mode default`. Ask the agent to perform a harmless operation that requires permission, such as creating a temporary test file. Operations already allowed by the active policy run directly.
3. Approve or deny from the bell or a board. If you hand the request back to the agent or the wait expires, handle it in the original terminal. With manual review, the CLI waits for the approval hook before showing its own prompt. Simultaneous prompts are available through Codex Desktop approvals.
4. After the task finishes, look for its completion in the bell's **Notifications**. If Codex cannot start or has no `/hooks` command, check `codex --version` and install a version that supports hooks.

[Codex hooks documentation](https://learn.chatgpt.com/docs/hooks) · [Claude Code hooks documentation](https://code.claude.com/docs/en/hooks)

## Use the bell menu

Only the bell appears when idle. It shows unread groups as a number and flags pending approvals and updates separately. Hover over the bell for the online count. Open a device row to rename it, configure Wi-Fi or update firmware. **Add device…** opens the guide and changes to **Continue pairing…** when pairing is pending.

| Item | What it does |
| --- | --- |
| **Notifications** | Keeps the latest notice per host, project, and conversation with its receipt time. Opening a notice marks it read, and the bell counts unread groups. Both devices keep cards after marking them read automatically. Dismissal on supported boards removes the card from the bell and other boards. Bulk actions apply to cards listed when you opened the menu. Clearing a current group also removes older turns from local device history. Later arrivals stay unread. |
| **Pending approvals** | Shows approvals and questions even when the board is offline. Open a card to approve, deny, answer a two-choice question, or hand it back to its agent. With Codex Desktop approvals enabled, settling a request in Codex, the menu, or on a board clears the other copies. **Hand back all approvals and clear notifications…** asks for confirmation before returning approvals to the originating clients and clearing notifications locally and on connected boards. |
| **Device status** | Shows each paired device, ID suffix, active connection, USB attachment and available battery percentage. A bolt and Charging indicate charge on Waveshare. Passport reports USB host presence only. Sleeping boards keep their last reading. Offline rows hide battery data. |
| **Add device…** | Detects USB boards, guides firmware download, verification and installation when needed, and shows pairing progress. |
| **Device → Unpair…** | Choose **Unpair…** on a device row in the bell, check the ID and confirm. This works online or offline. Only this Mac forgets the pairing and local name. Other devices stay paired. The board keeps its history and Wi-Fi settings. To reconnect, use USB and confirm a new pairing. If the cable is still attached, choose **Continue pairing… → Retry pairing**. |
| **Device → Rename…** | Set a local name of up to 24 characters. Clear it to restore the default. The ID suffix helps distinguish devices with identical names. |
| **Device → Pair device and sync Wi-Fi…** | Appears when this device is detected over USB. Pair again or sync its backup network. |
| **Device → Update firmware…** | Connecting USB automatically shows the firmware version reported over USB, even when notifications use Bluetooth. The device row shows “installed → available” for updates. Reconnect USB if the version is unknown. On a paired pre-Wi-Fi AI Passport (0.3.0–0.3.21) without USB verification, select **Upgrade legacy firmware…**. Enable Bluetooth, leave just this board connected by USB and confirm the upgrade in the guide. Only the application partition is written. Confirm pairing after restart if prompted. Other unverified devices cannot update directly. Connect only that device over USB and confirm before flashing. You can reinstall the same version. Downgrades are disabled. Keep USB connected during the update. |
| **Local agent integrations** | Manages integrations on this Mac only. Shows Codex hook trust and provides independent controls for Codex Hooks, Codex Desktop approvals, Claude Code CLI, dsh, and WorkBuddy. Codex Desktop changes apply after reopening ChatGPT. |
| **Teneva Hub** | Register or sign in for multi-Mac sync, view online nodes, copy the account key or sign out. |
| **Settings → Send test notification** | Checks delivery to the menu and local devices. |
| **Settings → Launch at login** | Appears as SmartReminder in macOS Login Items & Extensions. It starts the bell and local service, and restores the Codex Dock configuration when enabled. |
| **Settings → Prevent idle sleep** | Defaults to on when the macOS service starts and keeps the system awake while the Mac is locked or the display is off. Turning it off is remembered across restarts. |
| **Settings → Automatically check for updates** | Enabled by default. Checks the Mac service and both firmware packages at first launch and 24 hours after success. Failures retry after one hour. Connecting a supported USB board also refreshes the catalog if the last check was at least an hour ago. Turning this off still allows local comparisons against bundled and cached versions. An ↑ beside the bell indicates an update. No device information is uploaded. |
| **Help…** | Search offline instructions for setup, both boards, connectivity, voice replies, upgrades and troubleshooting. |
| **Settings → Check device firmware…** | Compare devices with the firmware on this Mac without an online catalog request. More than one board can be checked. Flash only one at a time. |
| **Settings → Codex voice replies (preview)** | Allow local replies on AI Passport and Waveshare. Off by default. Requires the Codex runtime bundled with ChatGPT and a model that accepts audio. |
| **Settings → Check for updates…** | Shows the Mac service and each device together. Reconnect offline boards to check them. New firmware packages on the update service are detected even at the same Mac version. **Install firmware package** installs the Mac service with the new images and reopens the bell, preserving pairings and Tailnet settings. It never flashes a board automatically. |
| **Settings → About** | The last item in Settings shows the installed version, release notes and firmware requirements. |

The board shows one approval at a time with a five-minute default deadline. For a question with two preset answers, use the indicated buttons. Return to the original conversation for extra choices, text input, or authentication. Press right (bottom in portrait) on either current build to hand a question back.

Synced dismissal requires host 0.5.11, Waveshare firmware 0.3.17, and Passport firmware 0.3.21 or later. It also works across hosts with the Tailnet service enabled.

Starting with host 0.5.13, Bluetooth reconnection restores pending approvals and up to 20 unread notifications. With the matching Mac service, Passport 0.3.45 through 0.3.47 silently restore ten recent conversation groups. Passport 0.3.48+ and Waveshare 0.3.36+ restore the latest ten individual messages, including read cards. Replays preserve receipt times and skip cleared notifications.

Turning off **Prevent idle sleep** or stopping the host service releases the sleep assertion. macOS still manages lid closure, manual sleep, and low battery. To turn it off on a headless Mac, set `"preventIdleSleep": false` in `~/.agentreminder/config.json` and restart the service.

Press **Control–Command–Q** to lock the screen while keeping the menu and agents in your signed-in session. **Shift–Command–Q** signs you out and closes the menu bar app. **Prevent idle sleep** only controls idle sleep. At the next login, **Launch at login** reopens the bell if macOS has granted permission. If the receiving host was offline when an approval was sent, check the originating agent for it. [Apple keyboard shortcuts](https://support.apple.com/102650)

Connect only one board when flashing. When the Waveshare USB port is missing, hold **BOOT/−** while plugging in USB, then release it. Back up your Passport before its first flash. The flasher checks the existing partition layout and installs esptool when needed. [Waveshare flashing guide](https://docs.waveshare.com/ESP32-S3-Touch-AMOLED-2.16/Instructions-For-Use) · [Passport backup and recovery](firmware/release/folotoy-ai-passport/README.md#安装与恢复)

## Board controls

### Codex voice replies (local preview)

Enable **Settings → Codex voice replies (preview)** in SmartReminder 0.6.3 with the matching firmware. The public 0.6.1 and 0.6.2 clients lack this switch. With Passport 0.3.51 or Waveshare 0.3.36 and the matching service, open any eligible Codex completion in the latest ten cards. Read cards, earlier messages in a conversation and previously used cards can all accept a fresh reply at the end of the original conversation.

When the card shows “Reply in details”, press middle for details, then middle again for Reply and check the destination computer and conversation. Hold right (bottom in portrait) to record for up to 30 seconds. **Release to send.** Audio streams to the paired Mac’s memory while held. Release commits the recording. Cancel before recording with the left key. If the board shows Record and Stop, use the six-second compatibility flow and press middle to confirm.

Voice replies are available for Codex conversations on the paired Mac. Local use requires no account registration. Notifications from other computers remain readable. Cross-computer approvals keep their existing permissions.

The board shows a green input meter and prompts you to retry if the recording is silent. Notifications never start a Codex conversation. Confirming adds an audio attachment to the original conversation and its history. If that conversation cannot be resumed, sending stops. This requires an audio-capable model in the Codex runtime bundled with ChatGPT. The voice turn runs read-only. A sent receipt means Codex accepted the turn. A busy thread may still be open for writing in another Codex process. Wait for the task to finish or continue in the original window. Check the original thread after an interrupted upload.

### Other controls

On both devices, top, middle and bottom correspond to left, middle and right in landscape. The first press wakes a dark screen.

| Screen | Left (top in portrait) | Middle | Right (bottom in portrait) |
| --- | --- | --- | --- |
| Home | — | Settings | Notifications |
| Notifications | Back | Details, blank when Show Details is off | Next card |
| Settings | Back | Adjust | Next item |
| Details | Back | Reply | Next page |

On Home, the light blue number beside Notifications counts unread cards and hides at zero. Press right to open the newest unread notification, or the latest card when all are read. Right cycles through the ten latest messages from newest to oldest, including multiple messages from the same conversation.

A live arrival wakes the display and shows the new card. During an approval or voice reply, the latest arrival waits until the interaction ends. Press left to return from Details to the list and again to return home. After an ordinary browsing timeout, waking returns to Home.

Opening Details marks a card read immediately. Otherwise the card must remain visible for two continuous seconds, including automatic previews and cards with Show Details off. A quick skip leaves it unread. The current card stays on screen. The Mac service syncs read status and keeps grouping its menu by conversation. The board keeps history in memory. With voice enabled, the Mac saves eligible Codex records from the last ten notifications, including source, conversation name, IDs, time and read status. These records exclude audio and notification bodies. Turning off voice deletes the records. Older cards without a trusted origin stay read-only.

Press middle on Home to open Settings. Press Next (下一条) to highlight Volume, Font, Layout, Details, Sleep or Language. Adjust (调整) cycles through values. The device remembers all six settings. Passport defaults to 24 px with 21 px available. Waveshare defaults to 35 px with 40 px available. Choose 15, 30 (default) or 60 seconds for the screen timeout. Pending approvals keep the screen on.

Show Details defaults to on. Turning it off hides voice indicators and disables replies on this device. Approvals still work. Turning it back on still requires Mac authorization. Tap a gray Reply to see why it is unavailable.

On Waveshare with USB facing down, the keys are BOOT/−, PWR and + from left to right. Tap the on-screen controls or swipe the text. Hold the on-screen recording button, release in place to send or slide off to cancel. On both current builds, left denies, middle approves and right returns an approval to the Mac. Hold right to scroll. Waveshare 0.3.34 and 0.3.35 used right for approval. Volume and rotation are now in Settings on Home. [Waveshare firmware guide](firmware/release/waveshare-amoled-2.16/README.md) · [Passport controls](firmware/release/folotoy-ai-passport/README.md)

## Update or uninstall

If a Mac update stops, choose Settings → Check for updates again and confirm the same version. The installer rechecks saved chunks and resumes interrupted ones where supported. If the server ignores the requested range, only that chunk restarts. The installer clears the download cache after verification.

The bell checks updates.teneva.ai first and tries smartreminder-updates.pages.dev on network errors. Only if neither host supplies a verified chunk can the installer download the complete matching archive from the official GitHub Release. A trusted signed manifest and installer are required. The updater verifies every chunk and the archive before installation.

1. **Review the Mac changes.** SmartReminder 0.6.1 and 0.6.2 discover this release on GitHub. AgentReminder 0.5.46 and SmartReminder 0.6.3 use the signed feed at updates.teneva.ai. Older menus show the change summary through the installer before replacement. Choose **Later** to cancel. The service update leaves the board untouched.
2. **Verify the restart.** Once the new service responds and approvals are clear, the bell shows the changes once. You can keep that window open while using the menu. If a background check is running, Check for updates shows its result without starting another download. Open **Settings → About** to see them again. Review any hook trust prompts.
3. **Check the actual board.** Open **Settings → Check device firmware**. Match the ID suffix and version on each row. If the version is unknown, reconnect with a data cable. A newer device is left alone. For an upgrade, connect just the target, review the features, and confirm. Keep USB connected through restart.
4. **Check the result.** For an existing paired board the bell waits for the same ID, model and target version over USB. If verification times out, reconnect the board, finish pairing if prompted and check again before considering another flash. Choose **Settings → Send test notification** to check delivery. Test notifications are read-only. Test voice with a real local Codex completion.


- **Moving from AgentReminder**. Use Check for Updates and confirm installation. Once the release package is available, 0.5.44 and 0.5.45 can upgrade directly to SmartReminder. Versions through 0.5.43 need the original transition update first, followed by a second update check. After upgrading, the menu uses the signed update feed. Keep the existing `AgentReminder.app`, hooks and `~/.agentreminder` in place. No firmware flash is required.
- **Update the Mac app and hooks**. Choose **Settings → Check for updates…** or select the new version in the main menu or rerun the installer. Updates retain pairings, Tailnet settings, and an explicitly saved sleep preference. Add `--skip-hooks --no-pair` when running the installer to update just the app and host components. Upgrades keep unchanged Codex hook entries and preserve their trust. When a definition changes, follow the prompt to review it in **Settings → Hooks** or `/hooks`. Reopen other agents after their hooks change. Add `--no-autostart` to skip registering launch at login.
- **Update board firmware**. Connect just the target board over USB. When the newer image is already on this Mac, open the flash confirmation from the check results or device menu. Local firmware comparisons also work when the update service is unavailable.
- **Uninstall**. Run `bash ~/.agentreminder/app/uninstall.sh --lang en` to remove the app, host software, and installer-managed hooks while retaining pairings, logs, and unrelated hooks.

## Linux, SSH, and command line

On Linux, run the same installer and connect by USB. Use `--no-menu-bar` for a headless macOS installation. For a remote host that only forwards hooks, use `--no-menu-bar --no-pair`. [SSH setup](docs/protocol.md#ssh-远程-agent)

- Use `node ~/.agentreminder/app/host/agentreminder.js pair` to pair manually over USB.
- Use `node ~/.agentreminder/app/host/agentreminder.js status` to check connections. To change the approval wait, set `approvalTimeoutSec` in `~/.agentreminder/config.json`, rerun the installer for your agent, and reopen it.
- From a checkout, run `bash flash.sh` for Waveshare or `bash flash.sh --board folotoy-passport` for Passport. Use `--check` to verify the images or `--port DEVICE` to select a specific serial port.

## Multiple computers and devices

Local use requires no account. To sync Macs, register with Teneva.

The Mac installer includes tsnet in `smart-mesh`. No Go toolchain, Tailscale app, CLI or Tailscale account is needed. Open **Teneva Hub** for diagnostics. One node means only this Mac is online. For connection failures, check sign-in and HTTPS and WebSocket access to `hub.teneva.ai`. If the component is missing or damaged, reinstall SmartReminder from a complete package.

1. On the first Mac, choose **Teneva Hub → Register** and save your account key.
2. On each additional Mac, choose **Teneva Hub → Sign in with key**. Each account supports eight devices.
3. Choose **Require approval for new Macs** at registration or change it in **Teneva Hub**. New accounts default to off. Existing accounts keep approval enabled. Turning it off cancels outstanding requests and allows new sign-ins with the account key alone.
4. If enabled, a banner and a bell badge announce new requests. On a signed-in Mac, open **Teneva Hub → Review join request** and compare the eight-character code on both computers before choosing **Allow**. **Later** leaves the request pending. Requests expire after ten minutes. Use the Teneva Hub menu to withdraw. An offline enrolled Mac still requires confirmation. After all Macs sign out, the account key alone restores access.
5. Open the bell to check connected peers. Use **View account key** to copy the key again. Save it before signing out on your last Mac.

The menu stores both credentials in the macOS Keychain and restores the network session after a daemon restart. If a Keychain prompt remains open, the bell still handles local notifications and approvals. If the read fails, select **Teneva Hub → Retry account access**. Retry sign-out if the control service is unavailable.

Older network settings stay on disk. Sign in with Teneva after upgrading to enable sync. The installer flag `--init-tailnet` opens registration or displays the saved account key. Enrollment uses the menu. The daemon then maintains the connection independently. Hub coordinates registration and discovery. Cards travel over the embedded encrypted network, with DERP relaying when direct connections fail.

Open **Teneva Hub → Account devices** to see names, identifiers and presence. The earliest remaining Mac manages the account and can remove other Macs. A removed computer could sign back in with the key. If the key may have leaked, choose **Rotate account key** and save the new key. Other Macs sign out, and all remote permissions and pending requests are cleared.

Remote approvals are off by default. On the originating Mac, choose **Account devices → target Mac → Allow approvals for this Mac**. Grants apply in one direction. Update all originating Macs. The service verifies the grant before sending a request and before accepting a reply. Local decisions remain available when verification fails. Ordinary notifications still sync to online members. Each Mac's bell and its paired boards can receive them, and the originating computer can have no device. The first valid response to reach the origin wins and clears the other copies. **Continue on computer** hands the request back to the original conversation. Bluetooth reconnect can replay cards already received by the local host. Events missed while a Tailnet host is offline are skipped. Each computer can pair with multiple boards.

## Development

Run `node --test host/test/*.test.js`. On a logged-in Mac, run `bash host/test/menu-bar.sh` to check both menu languages. Build Waveshare firmware with `pio run -d firmware` and regenerate Passport binaries and checksums with `bash firmware/build-passport.sh`. [Protocol and remote integration](docs/protocol.md)

Enterprise setup reuses the current Mac’s authenticated PEAP/MSCHAPv2 session and network-specific Keychain account, with a local secure-input fallback. The board validates the CA chain and pins the accepted server certificate. After a server certificate rotation, verify the new certificate and sync again over paired USB or supported encrypted Bluetooth. EAP-TLS, TTLS and MFA are not implemented. See the [protocol](docs/protocol.md).

When you see **Backup Wi-Fi saved**, choose **Done** or press Return. Notifications continue after you close the window. To switch networks, open **Bell menu → Device → Backup Wi-Fi settings…**, choose **Change backup network…** and use paired Bluetooth with compatible firmware or connect that board with a USB data cable. Press Esc to cancel while waiting for USB.

Passwords go to the paired device over USB or encrypted Bluetooth and stay out of host settings and logs. Passport 0.3.23 and later support personal and PEAP/MSCHAPv2 enterprise networks. Captive portals and guest isolation are unsupported. See the [Passport guide](firmware/release/folotoy-ai-passport/README.md).
