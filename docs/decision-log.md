# Decision Log

## 2027-01-01 · Separate Action runtimes from host compatibility

Pin official Actions by full commit and record the release next to the pin. Check their declared runtime independently of the Node.js versions under test. Keep automatic npm caching disabled and exercise the artifact transfer on a small plan in the same read-only PR job. Release jobs continue to use fresh candidates from main.

## 2027-01-01 · Reuse acceptance for unchanged behavior

Base regression scope on the difference from a successful baseline and all affected consumers. Trace reuse to CI runs or recorded acceptance. Include both models for shared firmware paths and expand coverage when the impact is unclear. A matching PR integration tree can cover a merge. A release draft still needs fresh assets built from accepted main, explicit acceptance and digest checks. Keep real upgrades for changed images or upgrade paths and verify public delivery on every release. See the [checklist](release-checklist.md).

## 2027-01-01 · Keep hardware acceptance quiet

Clearing isolated test storage selects the factory volume even when the original device was muted. Suppress playback in the staged stream worker before it can initialize the speaker. Reject older audible stream images. Keep profile changes out of the physical volume and language menus and retain their full simulator coverage. Check the original volume on authenticated USB after recovery where available. The shipping hello does not report language. For real Codex requests require an observed contact before the corresponding read or decision within the injected tap. A manual press can otherwise race an automated check.

## 2027-01-01 · Verify live replies in the owning Codex conversation

Run [real conversations](device-lab-codex.md) separately from deterministic CI. Bind each device result to the original Hub card and native request, verify the visible choice or command, then read back the same thread. A device read changes inbox state. Only an explicit lab reply exercises the Desktop continuation path. Allow only fixed read-only test commands and one-time decisions. Never enable global hooks, flash from the live runner or fall back to another conversation.

## 2027-01-01 · Preserve local detail and existing hook trust

Keep the existing v1 launchers usable across the CLI rename. Switch modes only for an exact managed command from this installation and preserve its original suffix. Decline a possibly truncated 400-unit preview before dispatch. The original command can then submit long text and image references to the authenticated desktop inbox once. The device and peer paths keep the bounded preview. A text answer requires the current question writer and the original conversation.

## 2026-12-31 · Keep the minimum recording buffer available on a muted Passport

On a muted C3, the first recording previously needed a contiguous ring allocation followed by a new worker stack. A fragmented heap could block either one before the first sample. Reserve the worker early and reuse the playback cache for the first 8 KiB of both voice formats. The C3 build uses 4,352 additional bytes of static RAM and allocates its worker at boot. Only request an extension when the heap allows it. Wipe both areas after use and rebuild the entire cue before playback. Tests cover a muted first recording, the split between the two areas, ring wrap, a slow receiver, allocation failure and the following notification sound. The original on-device error did not identify which startup check failed.

## 2026-12-31 · Filter microphone input before reducing the sample rate

Keep capture timing and slot width specific to each codec. Share the 16 kHz to 8 kHz conversion across both boards and both voice formats. A two-sample average attenuated 6 kHz by just 8.34 dB before it folded onto 2 kHz. A fixed-point half-band filter reduces that tone by 57.5 dB in the native test. Symmetry and alternate zero taps keep the filter to 13 multiplications per output sample. A per-recording check measures phase concentration before the filter can spread a sparse sample into its neighbours. The transport, ring buffer and Mac decoder stay compatible.

## 2026-12-29 · Accelerate read-only notices on macOS

Reuse the progress launcher's byte-preserving fallback and private socket handling with a separate [notice channel](menu-and-updates.md#fast-notices). Allow only four managed Stop hooks and two Notification hooks. Keep metadata lookup in the calling profile, including Codex thread names and bounded transcript reads. Retain filtering, localization, notification grouping and device routing in the host. Keep all native responders outside this channel.

Opt in per agent. Preserve standard commands on new installs, leave plugins alone and change only the exact managed command strings on a mode switch. Never update Codex trust records. A missing launcher or explicit decline can use the original Node command. A missing reply after a complete send cannot safely distinguish a lost acknowledgement from a lost event, so never replay it. Keep Antigravity's installed prefix, token scope and timer behavior separate.

## 2026-12-28 · Share events across built-in agents

Use one [host registry](event-architecture.md) for Codex, Claude Code, DeepSeek dsh, WorkBuddy and Antigravity. Hook installation, detection and runtime conversion share the native event names. Keep Codex trust and Antigravity ownership checks in their existing installers. A registered channel limits which requests an adapter can create. Only the original invocation, RPC or active question writer can translate the first valid answer. Keep indices, legacy binary choices, voice and command decisions distinct. Ignore late answers. A mixed reply or unsupported action leaves the original client in control.

Send ordinary read-only command notices directly to the existing notification endpoint. Retry only after connection refusal and the normal startup checks. Interactive requests keep the original readiness and authorization steps. Load only the parsers a hook needs and overlap the Mac name lookup with startup. Preserve the exact host identity and avoid caching it across invocations. The Swift progress path remains opt-in for Antigravity. General OS notification ingestion is outside this change.

## 2026-12-28 · Pilot local progress with Antigravity

Keep native source semantics. OS notifications alone cannot identify a pending native command or securely answer it. Start the [private event model](event-architecture.md) with Antigravity, retaining existing HTTP routes, Hook ownership, the original command responder, Hub and both board protocols. Keep the standard command as the default. Lazy module loading and one direct POST remove a status query, but process startup still exceeds the target.

Offer an explicit macOS experiment for ordinary progress. Build a small Swift launcher on opt-in using the existing Mac toolchain. Exclude command starts, ambiguous calls, errors and interactive operations. Reuse the local daemon, preserve input bytes for fallback, and avoid a retry after an uncertain write. Measure user-visible command review separately. Keep the pilot opt-in pending real client and device acceptance. See [measurements and limits](antigravity-performance.md).

## 2026-12-31 · Verify Bluetooth while USB observes the device

Keep the [combined bench](device-lab-radio.md) separate from ordinary builds and radio-free USB tests. Stage one additional application per board. CI drives it over virtual GATT before a separately authorized physical session on macOS. Share the screen, input, caller and replay assertions. Apply the S3 idle-stack adjustment in simulator memory only.

Enroll an isolated host on USB. Change the test radio address and service UUID, keep Wi-Fi off and prevent USB application delivery during each BLE session. Require matching device receipts and, on hardware, the native helper's discovery, connection, authentication, data and disconnect events. To exercise automatic recovery, pause advertising after a real GATT disconnect and leave the original reconnect timer running. Collect offline and post-restart replay evidence before accepting results.

Accept a development application for rollback only with explicit authorization, matching board artifacts and digest, and a complete comparison with the device before writing. Restore the affected sectors, check the original pairing set and verify both USB and BLE on the same installed service. Neither a virtual result nor this temporary application trial satisfies the release upgrade checks.

Bind the viewer to the programmer's target and recheck ownership after backup. Stop if the current application cannot be attributed to this trial. Keep automatic results pending until restoration and reconnection are linked to the same trial. Standalone sessions only attest to interaction with the running application.

## 2026-12-30 · Separate hardware access from USB test actions

Run the same [USB scenarios](device-lab-usb.md) on ESP-EMU and an explicitly selected ESP32. Require the USB hardware identity, board model, complete ELF digest and a fresh boot identifier before control. Drive both through the firmware input sampler and verify replies in the isolated Hub. Use the same test-namespace reset in both runs so an empty virtual disk cannot hide a broken reset.

On the physical bench keep the clock running. Match each PNG to the received RGB565 frame and panel power. Preserve independent SPI/QSPI checks on the simulator. Only an explicitly invoked trial utility may replace an authorized application. Require the original application's backup, readback and renewed pairing. Keep all lab images and reports out of the product and never attach a programmer to CI.

Bind a serial run to the checkout and four build artifacts before opening a device. Confirm the empty test enrollment after cleanup. Compare dynamic power readings with the firmware's reported values using the same shape references for both boards. Exercise those references through virtual I2C in CI and record them separately from physical evidence. Align the first virtual USB frame using complete display scans so a moving title cannot establish a false offset.

Keep the one-device service handoff as the default. For two paired boards on USB and Bluetooth, offer a separate opt-in macOS handoff. With new scans suspended under the firmware lock, re-enumerate only the named device. Check that the same service still owns the other board and no process holds the target. Verify both pairings after restoration. This leaves the production updater and its single-device safety checks unchanged.

Accept the exact original Passport factory layout without widening the 3 MiB application limit. Its longer factory slot can also contain device data. Recheck the full partition sector before restoring. Bound Passport USB lines by the transmit buffer and wait for enough space. Publish a frame only after recording it. On both boards require a sampled Details gesture, the corresponding screen and a matching receipt before automatic read. Keep the control identity stable only while an unenrolled, empty home screen scrolls its title. Allow one viewer action to wait for a heartbeat and recheck its target after waiting. Reject other actions until it completes.

## 2026-12-30 · Require fresh dual-board acceptance for firmware changes

Use [one firmware command](device-lab.md#firmware-check) locally, on firmware branch pushes and in the existing PR and main checks. Run PlatformIO for each ordinary target and each isolated USB test image. The ordinary outputs feed the native and font checks. Both BLE profiles and both serial profiles are required. Keep the unassisted S3 failure probe as a diagnostic.

The [independent review](device-lab.md#review) found that screen RAM could look correct with a disabled panel, virtual discovery could succeed without the service the Mac scans for, and a visible decision could disagree with its action. Check display configuration, discovery, controls and evidence from the same operation. Compare the current sources, ELF, flash components and logs with the run. Keep failed evidence separate from retries and from release artifacts.

Assign diagnosis, code changes and rechecks to the active coding agent. CI has read access to the checkout, runs deterministic checks and retains evidence. It receives no model key, device access or permission to push repairs. Physical upgrades and their explicit acceptance remain separate.

## 2026-12-30 · Share the inbox window with Codex settings

Settings and Agents open one Codex page in the existing Mac window so a draft survives switching pages. The voice shortcut uses the same confirmation and preference as the page. Reopening restores the current page first. With no window, a hidden bell and Dock persistence off, show the shortcut menu at the pointer to keep recovery commands accessible without starting Wi-Fi setup.

The bundled Codex login agent uses the SmartReminder executable. Only the default installation manages that agent. Keep existing hook commands working through the legacy entry point, including Antigravity. Keep live command approvals out of desktop history.

## 2026-12-29 · Keep the ESP-EMU S3 BLE workaround in the simulator

A [standalone Arduino control and callback traces](device-lab-ble.md) reproduce the IDLE0 write watchpoint independently of SmartReminder. Keep the SDK defaults, stack protection, ordinary firmware and bundles unchanged. Run Passport normally and Waveshare with an explicit `sim-hci` profile in `test boards`. For the pinned layout only, the virtual loader sets both idle stacks to 1536 bytes in instruction RAM. It starts at the app and reloads the adjustment on each virtual power cycle. Preserve and check the private flash so BLE-only recovery must authenticate with the existing pairing.

Record the assist on each boot. Keep a separate ordinary-boot control, a failing BLE probe and the minimal reproducer. The assisted run excludes ROM, bootloader and unadjusted stack headroom. Reassess at simulator or SDK changes and retire the workaround once the unassisted boot passes the same BLE scenarios. Continue to require separate physical release checks.

## 2026-12-29 · Exercise the actual firmware and isolate optional USB controls

Drive the [device lab](device-lab.md) at display, input and transport boundaries. The [bench probes](device-lab-research.md) showed that ESP-EMU can run both applications. Share a small set of actions between the browser, CLI and deterministic tests. Keep the real host's message handling behind a private test adapter with synthetic callers. This leaves the product protocol and future Hub integration independent of the tooling.

Build USB instrumentation and the separate S3 idle-stack experiment in disposable PlatformIO projects. Keep ordinary binaries and the release catalog free of injection code. Record the application hash, profile and any virtual NVS overrides so a test build cannot stand in for an ordinary build. Keep the stock S3 BLE blocker visible until the stock probe passes. Physical acceptance remains a separate requirement.

## 2026-12-29 · Longer Mac notification history

Extend the earlier one-week limit to 90 days. Keep 30 days by default so users can find older work across projects. Honor saved periods, including each of the original seven choices. The daemon supplies the choices to every Mac control. Older services continue to offer 1–7 days. Retention applies only to the private Mac history, with no extension of device replay, live approvals or voice reply eligibility.

## 2026-12-29 · Scope inbox shortcuts to the focused view

Route keyboard commands through the shared window and its current page. Use the same visible order and action checks for keyboard and pointer selections. A window-wide Send shortcut could submit a draft while searching. Require the current message's active reply editor and matching text for ⌘Return. Keep options and permission decisions separate. Preserve drafts when leaving the editor.

## 2026-12-28 · Multiple inbox selections

Use the visible notification order for range selection. Exclude approvals, live questions, filtered rows and collapsed projects. Modified clicks preserve read state. Show a selection summary in place of the reply editor and keep each draft with its original notification. A context action on an unselected row stays local to that row. Confirm deletion once for the captured IDs and mention any affected drafts.

## 2026-12-28 · Individual desktop notifications

Use a single newest-first list by default. Keep explicit grouping preferences, including the earlier date view. A row action targets a notification UUID, even if a newer turn arrives in the same conversation while the menu is open. The existing group clear command retains its broader scope. Only offer the new commands when the local service advertises support. Keep a manual unread mark local to the Mac so reconnecting devices cannot announce an old notification again.

## 2026-12-27 · One app and one service entry point

Install `SmartReminder.app` with the `SmartReminder` executable. Point the Mac login helper at that same executable. Keep the bundle and login item identifiers, pairing directory, device protocols and update catalog stable. On an upgrade, retain a relative link at the old app path. A failed launch restores the previous bundle and runtime.

The terminal command `smartreminder` and the menu both call `host/smartreminder.js`. Hooks that already refer to the old path enter the same code in-process. Keep a valid previously approved Codex command unchanged. The service uses the process name `smartreminderd`. Concurrent starters coordinate in the state directory before launching a daemon or asking systemd to start the existing unit. Only a matching local service may restart, after checking active requests and firmware operations. New services save the inbox on shutdown for restart. Preserve the earlier handoff for old versions.

Use one signed Mac helper for idle sleep prevention and all paired Bluetooth links. Give each connection a distinct channel, including after reconnect. The helper accepts the earlier single-device invocation while a previous daemon is running. No firmware, pairing or Bluetooth message format changes are needed. If activation fails after an installer hook change, restore the prior settings only where no one has edited the new contents.

## 2026-12-27 · Use desktop categories in the menu bar icon and Dock

Keep common inbox actions, grouped notifications, approvals, settings and help directly accessible. Show time-sensitive reviews, pairing, retry and updates when relevant. Group other commands under the same names as the desktop app, reusing targets and availability. Preserve the scope of each bulk action at menu opening. Let the Dock supply its standard Quit item and keep the application's termination checks for both paths.

## 2026-12-27 · Use the macOS menu bar and title bar for commands

This supersedes the earlier choice of a complete command list inside the desktop window. Keep the full shortcut menu available from the status item and Dock. Place settings and Mac updates in the app menu, view controls in View, notifications in Inbox, firmware in Devices and integrations directly in Agents. The toolbar contains common actions and navigation. Settings reuses the same commands as the status item so confirmation, eligibility and service checks remain consistent.

## 2026-12-27 · Use one Mac desktop window

Keep the inbox and unsent drafts alive while switching between modeless tools. Reuse each controller’s view and normal close callback so leaving a page and closing it have distinct meanings. Attach explicit decisions and file pickers as sheets. A minimized desktop reopens from the application icon without creating a separate window tile. Background probes remain accessory processes. A side-by-side preview yields the Dock icon to a visible primary installation.

Build window shortcuts and native menus from the same live commands used by the menu bar icon. Name menus by task and use Main Menu for the complete command list.

## 2026-12-27 · Keep desktop media and drafts local

The inbox can read local images only for authenticated local notices. During an upgrade an older Codex completion can regain local previews and reply eligibility when its notification, thread, host, time, sequence and conversation metadata match a separate owner-only local reply record. Never use the handoff alone as authority.

Mac dictation fills an editable draft using on-device recognition and requires explicit submission. The device audio path remains independent. Hiding the inbox preserves drafts and stops microphone capture. Closing discards drafts. Keep Dock visibility and grouping preferences per installation.

## 2026-12-27 · Separate the Mac inbox from board replay

Keep each Mac notification for a rolling 1–7 days, initially 3, so consecutive updates in a conversation remain searchable across restarts. The bell keeps its grouped view and boards retain their ten-card replay budget. Store notifications as private per-user files. Keep drafts in the window and live requests in memory to avoid replaying decisions. Expiration and reducing retention do not dismiss cards on other devices.

Address a text reply by notification UUID. Only the local daemon can resolve the original Codex thread from a verified completion. Never trust a destination supplied by the window, a peer or a legacy handoff. Reuse the original-thread checks and read-only delivery path, independent of voice opt-in. If a submission might have reached the original chat, report uncertainty and leave retry to the user.

## 2026-12-27 · Prepare Codex desktop sync at GUI login

macOS can reopen ChatGPT before it launches the bell. The desktop inherits its CLI path at launch. With both launch at login and desktop sync enabled, register a one-shot agent inside the signed application using Service Management. It prepares only the existing SmartReminder launcher. This supplements the menu restore in ADR-0008 and keeps the old shell login item retired.

macOS controls launch order. If the selected app already started its own unbridged server, show a passive reminder and keep the session running. Only the existing restart confirmation may quit the app. Leave third-party CLI paths and hook trust untouched.

## 2026-12-27 · Share one Codex settings window

Settings and Local agent integrations open the same modeless window. The local hook preference, desktop connection and device voice consent have different owners and can change independently. Keep each choice separate and show unknown values without selecting Off. A single trust check shows the results and recovery steps. Only Codex can grant trust. Keep the bell reminder, manual recheck, desktop app picker, restart confirmation and voice consent.

## 2026-12-27 · Separate Antigravity reminders from command decisions

Use the [native hook contract](https://antigravity.google/docs/hooks/) shared by the app, CLI and IDE. A slow call does not prove that permission is pending. The daemon sends a tentative reminder and never authorizes a tool from that signal. Keep pre-execution command review opt-in because PreToolUse also runs for already allowed commands. Only an explicit decision bound to that request may return `auto_approve` or `deny`. The hook cannot submit a native question answer. Keep questions in their original conversation and do not synthesize replies through another client.

## 2026-12-25 · Run the same host under a Linux user manager

Keep the existing Node daemon, loopback API and hook paths. Make systemd supervision opt-in so SSH forwarding, containers and manually supervised installations keep their current port ownership. Only manage the marked user unit for the default state directory. Use the installed Node path and compare the responding PID with the service manager before accepting activation. Leave the macOS bridge, menu and Keychain components on macOS.

## 2026-12-19 · Store one automatic scroll speed per board

Store Fast in the board’s `ar/fastScroll` preference. An absent value means Slow. Scale horizontal motion and its duration limits together so even the longest names take half or a quarter of the 0.6.16 time. Scale vertical travel by the same factor. Keep the reading pauses, manual page size and touch gestures independent of speed.

## 2026-12-19 · Keep About focused on the installed release

About uses the installed public summary, with one bullet per sentence. Keep the firmware shortcut in the post-upgrade notice and the main menu. Opening About no longer offers a firmware action.

## 2026-12-19 · Preserve volume preferences and reserve space for notification names

Both boards share the same sound control. Append Quiet as NVS value 3 so Mute (0), High (1) and Low (2) keep their meanings. Halve the Low samples again for Quiet, including previews. Older hosts can still use the boolean sound flag.

Keep the Mac and project outside the scrolling notification preview. Use fixed name sizes independent of the body size so long messages cannot push the project off screen. Details retain the full reading area and share the approval scroll timing. Manual input takes priority.

## 2026-12-19 · Keep the two update checks side by side

The main bell menu always groups the offline firmware comparison with the online package check. The online row changes its title in place when a version is available. About stays beside Help and opens the same public summary as the upgrade notice. The automatic check preference stays in Settings. Both bell buttons present the same menu.

## 2026-12-19 · Handle repeated USB discovery during startup

A starting board can receive several copies of the same discovery hello before the first authenticated reply. For up to six seconds from the initial probe, repeat the outstanding challenge for an identical nonce on the unverified USB connection. Consume it on every proof attempt. Keep the bounded Mac retry for previously installed firmware.

## 2026-12-18 · Verify new Hub accounts on the registering Mac

Keep local use independent of account registration. Open the system browser for Cloudflare Turnstile and email delivery through Resend. Link the page to a commitment derived from the login credential, device token and approval choice. The browser receives none of these credentials. Enter a six-digit code in SmartReminder. Only after successful verification does the bell stage the new keys in Keychain and use the existing idempotent enrollment path. Preserve existing sign-ins, the separate new-Mac approval flow and all hardware pairing. Email does not grant sign-in or recovery.

Derive the Keychain account name from the existing state directory and the marker filename. On macOS, standardizing the full path can produce a different name once the marker exists under `/private/tmp`. Keep the name used by existing installations so that staging, recovery and sign-out address one item.

钥匙串账户名由已存在的状态目录和标记文件名组成。在 macOS 的 `/private/tmp` 下，直接标准化完整路径可能因标记文件是否存在而得到两个名称。沿用现有安装的名称，确保暂存、恢复和退出操作同一条记录。

A Mac with an open verification window keeps the same candidate identity until cancellation or completion. Disable key sign-in from both the Hub menu and the setup guide for that interval. After verification, manual and USB sign-in use the same join approval flow.

## 2026-12-18 · Keep release summaries independent of local hardware

Use the release’s signed service summary in the update preview and the same installed text in What’s new and About. Check firmware separately from the bell or the shortcut in the information window. Only the firmware check may combine per-model changes with real device information or open a flash confirmation. A failed online check still offers the local firmware check.

## 2026-12-18 · Retry one fresh USB challenge during startup

A board starting after an upgrade can receive the same discovery packet twice. The second packet rotates its challenge before the first host proof arrives. Retry once on the same USB connection with a distinct challenge and a fresh host nonce. Discard older replies, keep delivery and key transfer disabled until the correct board proves the shared key and close the link on a changed identity, repeated challenge or second retry.

## 2026-12-18 · Share explicit Codex permission decisions

Use the existing approval card on both boards for one-time tool consent and turn-scoped network or file requests. Preserve the desktop prompt and its automatic reviewer. Only the first explicit human decision can answer. Hand back authentication, ambiguous scopes, unsupported forms and permission lists that cannot fit in the bell. Keep the Hub join flow, macOS permission dialogs and hook trust in their original clients. Give the Wi-Fi window a second entry to the same bell menu so a crowded menu bar cannot hide firmware checks or approval controls.

## 2026-12-18 · Keep board pairings, networks and Hub access separate

Allocate four independent local Mac slots on both boards. Preserve the former pairing as slot one and keep verified Wi-Fi profiles at board scope. A fifth Mac requires explicit removal of a slot. A verified wired attachment can select a Mac in Auto. Only an idle board can change Macs over a radio. Support one active Mac so the board can always identify the recipient of approvals, read receipts and voice replies. Keep the v1 radio protocol and try eligible pairing keys only on the first frame. Use the same selection for USB, BLE and Wi-Fi and retire old sessions on switch.

The six digits on the board and Mac help compare the physical pairing request. They have too little entropy to protect a portable Hub key. Require a separate passphrase and encrypt in the Mac menu because the boards use ordinary flash for pairing records. Require a verified USB attachment, a signed operation and physical approval for every save, replacement, read or erase. Keep the account key out of the device transport in plaintext. A second Mac uses normal Hub login, its own device token and the account’s existing join policy. Local unpair, board removal, erasing the encrypted copy and revoking Hub access remain independent actions.

## 2026-12-18 · Confirm a new Wi-Fi network on USB reconnect

Connecting USB for power or maintenance should leave the current radio and saved networks alone. On a changed Mac network, show a single optional sync window for the verified board if it needs a Wi-Fi service link. Require Sync before transferring a new profile or requesting interactive Keychain access. Skip keeps the old profile. The next physical attachment can offer the network again. Preserve the existing explicit pairing and board-initiated sync paths.

## 2026-12-18 · Verify credentials on the board and check the local service separately

A sleeping Mac or a LAN that isolates clients can prevent delivery on a valid Wi-Fi network. Require the requested SSID and a stable local address before replacing credentials. Show the authenticated Mac heartbeat separately. Keep one pending profile only in RAM while Wi-Fi is off. Time out bad candidates and resume saved networks without touching Bluetooth or pairing.

Store at most four distinct SSIDs on each board. Keep each generation with its credentials in one NVS write. Replace an existing SSID in place or use the oldest written slot if full. Avoid writes on normal roaming and identical credentials. Retain legacy keys for upgrades and rollback. Large enterprise certificates can exhaust the shared NVS partition earlier. Keep the previous credentials on storage errors. A bounded search followed by a rest period limits radio activity while a paired Mac is asleep.

## 2026-12-18 · Restore the Hub account separately from local startup

A Keychain lookup in the app launch callback blocked the entire bell when a different signing identity needed consent. Restore on a background task and keep account changes disabled until the read finishes. Offer an explicit retry on failure, keep the existing account marker and never automate a system permission decision.

## 2026-12-18 · Keep the public firmware local

Ship independent radios, paired Wi-Fi sync and retry on both boards. The public Waveshare build omits MicroLink enrollment and the experimental transport. The experimental build remains a separate PlatformIO environment. Publishing a full device session on a board is unsafe until the Hub can limit that session and revoke it on unpair. The release checks reject experimental firmware in a public package.

An explicit board sync can use an exact, security-compatible 2.4 GHz match for the current Mac network. Discard a consent result after an association change. Ordinary USB reconnects stay noninteractive. Saving an identical network while connected must leave the radio and authenticated session running.

## 2026-12-18 · Wi-Fi selection and Keychain consent

The setup window can preselect a 2.4 GHz access point for a Mac on 5 or 6 GHz only when the scanned SSID matches byte for byte and authentication is compatible. This refines the previous manual choice rule for the visible form. A paired board’s explicit sync request can ask macOS for the current personal network password once in that window. Leave enterprise trust, manual pairing and silent reattachment policies unchanged. A declined or unavailable password leaves manual entry available. Treat the value after `--wifi-target` as network data even when the name matches an option. Only explicit helper flags control the probe mode and Keychain consent.

## Independent radios and a paired Waveshare Tailnet experiment

Each board owns its Wi-Fi and Bluetooth switches. Legacy Auto and Always mean Wi-Fi on, and Off stays off. The Mac keeps a single preferred local delivery path. Older firmware that sleeps its radio with BLE keeps the old dialing policy. Wi-Fi can stay active while Bluetooth is connected, at a possible battery cost.

Keep pairing, account authorization and Wi-Fi entry on the Mac. The paired Waveshare can use a sealed, revocable test session and reconnect on its own. Hub traffic is limited to membership and control. The board authenticates a paired Mac over the private network and polls for notifications with delivery and read receipts. Approval decisions and voice remain on their existing paths. The read action includes the existing automatic timer. Hardware enrollment is test-only until the Hub offers restricted credentials and automatic revocation on unpair.

The ESP32-S3 has PSRAM. Use it for large TLS allocations on MicroLink tasks and reduce the internal display buffer to 16 rows. Passport retains its native transport and screen buffer. Its application uses about 98% of its 3 MiB partition and the board lacks the S3 memory budget. Keep MicroLink out of the C3 build.

[Upstream ESP32-C3 tests](https://github.com/CamM2325/microlink/pull/43) demonstrate a small standalone client. Our isolated C3 build retained the full UI, BLE, Wi-Fi and voice, used the internal TLS allocator, two peers, 16 KiB H2 and JSON buffers and 32 filter entries. PlatformIO rejected the linked program at 3,325,012 bytes. Offline ELF conversion produced a 3,377,088-byte image for a 3,145,728-byte slot. The next region begins at 0x310000 and contains existing assets. Do not install that test image or expand into the next region. The normal C3 firmware keeps both independent switches and local networking.

## 2026-12-18 · Keep Hub session addresses within the macOS socket limit

Keep the existing teneva/session.sock address whenever it fits in 103 UTF-8 bytes plus the terminating NUL. On longer paths the daemon uses a private directory under /tmp scoped to the user, filesystem device and inode of the installation’s teneva directory. This avoids relying on the same TMPDIR or spelling of accented characters in both processes. The bell checks for the old socket, including a canonically composed spelling, before trying the short address. Reject links, foreign owners and unsafe fallback permissions. Keep peer UID checks and generation matching. No Keychain account, state file or credential moves. Both components must support the fallback for long paths.

## Open Codex settings without automating trust

Use the same desktop app for navigation and hook checks. A successful link handoff cannot confirm which settings section opened or whether the user approved a hook. Show the manual navigation path, keep CLI instructions available and read trust again on request. Do not require accessibility permissions or simulate clicks.

## Keep background notices out of modal event loops

A hidden Codex trust alert on a locked Mac delayed the upgrade summary and manual update feedback. Use a passive in-app banner with a persistent bell entry for trust and incoming Hub requests. This needs no new system notification permission. Keep summaries and informational results modeless. Require a deliberate choice for approvals, installation, firmware writes and account changes. A manual update check can join a running automatic query and must receive its result.

## Unpair from this Mac

A menu-authorized local request revokes one board by ID, even when offline. Persist the registry and legacy mirror before dropping wireless sessions and USB trust. Keep the USB link for a fresh hardware confirmation. The last removal must disable anonymous legacy delivery. Retain other pairings and never resolve a shared approval on the removed board's behalf. Unpairing cannot erase offline hardware, other Macs or past notifications.

## Resuming signed updates and switching sources

This supersedes the single-domain restriction in the 2026-12-15 signed updates decision. Reuse verified bytes across retries of the same signed archive. Treat the Pages default hostname and the custom domain as two paths to one publisher. Neither a cached object nor a GitHub response can select a version or replace signed metadata. Permit the official release archive only when both Pages paths exhaust retries on a chunk. Verify all hashes before replacing installed files.

## System proxy for updates

The graphical installer uses an ephemeral URLSession for each transfer, including signed chunks and GitHub assets. A prior bell downloads only the verified installer script, so it must contain the downloader. Explicit HTTPS or all-protocol proxy environment variables select curl. Headless installs keep curl without requiring Swift. Never switch to direct access after a proxy failure. Keep redirect controls, size limits, signatures, digests and domain-only error reporting.

## 2026-12-17 · Release names and keyboard actions

**Accepted.** Publish a SmartReminder service tar and two SmartReminder firmware ZIPs. Clients through 0.6.2 validate an exact AgentReminder tar name in `release-package.sha256`. Keep that catalog record and a byte-identical GitHub alias. Verify both digests. Keep the bundle ID, installed path, hook commands, update protocol and repair filenames stable.

Return selects the update or setup action and Escape defers it. The last firmware write confirmation and device-side pairing confirmation stay separate. Approval decisions never inherit these keyboard shortcuts.

> Purpose: preserve why consequential choices were made so future contributors do not repeatedly reopen settled questions. ChatGPT should help compare options and draft entries. Codex should read relevant entries before changing architecture or contracts and append an entry when a new durable decision is accepted. Never rewrite history; mark superseded entries and link to the replacement.

## Status vocabulary

- **Proposed**: under discussion; not yet authoritative.
- **Accepted**: current direction.
- **Superseded**: replaced by a newer linked decision.
- **Rejected**: considered and intentionally not chosen.

## Entry template

Copy this section for each decision. Use IDs such as `ADR-0001`.

### ADR-XXXX: [Decision title]

- Date: YYYY-MM-DD
- Status: Proposed
- Owners: [Names or roles]
- Related: [Issue, PR, document, or replacing ADR]

#### Context

[What forces, constraints, or problem require a decision?]

#### Decision

[State the chosen direction clearly.]

#### Options considered

1. **[Option]** — [Key advantages and disadvantages]
2. **[Option]** — [Key advantages and disadvantages]

#### Consequences

- Positive: [Expected benefit]
- Negative: [Accepted cost or limitation]
- Follow-up: [Required work or validation]

---

## Decisions

### ADR-0001: Install the host from GitHub and enroll over USB

- Date: 2026-11-25
- Status: Accepted

The installer copies the host runtime from one GitHub commit or a local checkout.
A physical confirmation on the single attached device enrolls its ID on the host.
The enrolled host sends approval cards and notifications over that USB connection.
This works with the existing firmware and keeps setup independent of the firmware toolchain.

### ADR-0002: Mirror native Codex approvals through the App Server

- Date: 2026-11-25
- Status: Accepted

Codex's desktop launcher mirrors the App Server's native command and file
requests over USB. The first decision wins. The pre-prompt SmartReminder
permission hook yields inside this launch mode so the native prompt can open.

### ADR-0003: Version the firmware and host together

- Date: 2026-11-25
- Status: Accepted

The host installer can flash the bundled Waveshare firmware when explicitly
invoked with `--flash`. A remote install resolves a Git commit first and takes
both its runtime and firmware from that commit. Firmware integrity is verified
before flashing. The HTTP listener owns the USB and Bluetooth transports so
concurrent hook startup cannot attach duplicate device clients. Uninstall keeps
pairing data and removes only the installer-managed files and hooks.

### ADR-0004: Timestamp cards at receipt and group completed conversations

- Date: 2026-11-25
- Status: Accepted

The daemon stamps cards in its local time when it first receives the event.
The device can display that time without maintaining a wall clock, and a
pending card keeps the same timestamp across transport replays. The device
keeps the latest completion per source host, project, and conversation.
A session ID distinguishes conversations with the same title. Firmware can
still display cards from an older daemon that sends no formatted timestamp.

### ADR-0005: Build AI Passport as an independent community play

- Date: 2026-11-25
- Status: Accepted on the FoloToy branch

Use the same SmartReminder host and authenticated USB-enrolled Bluetooth link
for both boards. Build the Passport application for ESP32-C3 and package it
as a community-play image. Also provide an application-only image for devices
with a compatible factory partition, so an installation can keep the existing
partition table, identity data and assets. The full image is bounded by the
start of the asset partitions observed on the test board.

The installation and flash scripts require an explicit Passport board selection.
The script verifies the existing partition table before writing only the factory
application. The full image remains available for the community-play installer.

### ADR-0006: Share cards across enrolled devices

- Date: 2026-11-25
- Status: Accepted on the FoloToy branch

Keep one host daemon with a per-board enrollment key. Accept legacy single-board
settings so existing enrollments survive an upgrade. Send each request ID to
all eligible links and broadcast its first resolution to the connected devices.

### ADR-0007: Mirror cards directly between selected Tailnet peers

- Date: 2026-11-25
- Status: Accepted

Every participating computer runs the same daemon and connects directly to its
peer list, discovered through Tailscale by default. Both peers prove possession
of the shared key before any card is sent. The source daemon owns the response
to its agent. Receivers serve cards locally without forwarding them. A separate
Tailnet listener keeps hook administration and pairing on loopback. The macOS
Tailnet service menu exposes initialization, joining, and key viewing as
separate actions. The optional installer flag opens initialization. The
daemon activates the mesh in place and retains its inbox and pending
approvals. Group keys stay in private local configuration and can be
copied during initialization or from the key dialog.

Notification dismissals carry only card UUIDs. The host clears those IDs
locally and sends them directly to authenticated Tailnet peers. The initiating
host keeps a bounded retry history, so clearing one card leaves its newer
conversation replacement visible.

### ADR-0008: Show SmartReminder in the macOS menu bar

- Date: 2026-11-26
- Status: Accepted

The macOS installer installs a signed application bundle in the user's
Applications folder and launches it through Launch Services. The menu can
run after the installing terminal closes. Upgrades replace the old bell
without restarting the same-version daemon. The app starts or connects to
the host daemon on loopback. Headless installations can use
`--no-menu-bar`. Pairing, firmware and the local delivery test are in
the bell menu. The installer registers the macOS login item by default.
The menu checks the published application version and revision on GitHub.
Installing from the menu downloads the installer from that exact revision
and preserves existing pairings, login preferences and agent hook files.
Agent integrations shows Codex Dock configuration alongside the Claude Code,
dsh and WorkBuddy hooks. Hook switches gate local forwarding at runtime and
preserve existing third-party settings. Codex applies its configuration the
next time ChatGPT opens. Codex CLI has its own row. The menu confirms that
hooks were installed and Codex handles trust review through `/hooks`.
The local service remembers custom CLI configuration directories and the Claude
executable found at install, since login services may lack the shell's PATH.
The menu locates Codex Desktop through running apps and Launch Services, with
an explicit bundle selection when needed. Login restores the enabled bridge
using the current bundle location.
The daemon owns unread counts and retains the latest notification in each
host, project, and conversation group, up to 100 groups. The app shows the
latest notification and its reception time. The app uses the existing USB pairing endpoint and the
same device confirmation as the command-line flow.

The macOS daemon uses the system `caffeinate` utility to hold an idle system
sleep assertion. The utility watches the daemon's PID and releases the
assertion on daemon exit, including crashes. Initially opt-in, the setting
defaults to on in the 0.5.13 release and preserves an explicitly saved off preference.

The authenticated menu process can hold and settle approvals independently of
board availability. The daemon uses its process lifetime so throttling of GUI
polling during screen lock does not interrupt a pending request. The desktop
bridge still cancels the shared request when Codex resolves it.
The Bluetooth handshake reuses the daemon's grouped inbox for reconnect
delivery. Replay keeps each notification ID and respects the firmware's
20-card capacity. Each send checks the inbox again for reads or dismissals.

The SmartReminder login item also restores opt-in Codex Dock configuration.
Launch migrates the older SmartReminder-owned Codex LaunchAgent, which
macOS displayed as `sh`, into the menu app's startup.

### ADR-0009: Share the ES8311 notification player across boards

- Date: 2026-11-26
- Status: Accepted

Both firmware targets use one background playback task and trigger it after
the card queue accepts a new approval, question, or notification. Each board
provides its own I2S pins. Waveshare shares its existing I2C bus with the
touch controller and PMIC, and enables the speaker amplifier just for playback.

### ADR-0010: Share screen behavior across Waveshare and Passport

- Date: 2026-11-26
- Status: Accepted

Waveshare uses the same idle status layout, notification paging and reading
behavior. Touch targets follow the edge with the physical keys. Waveshare
keeps its left, center and right approval actions. Sound uses the shared
preference, and the square panel uses LVGL rotation and matching touch input
when the controls move to the right edge.

### ADR-0011: Remind users to confirm WorkBuddy command approvals on the Mac

- Date: 2026-11-26
- Status: Accepted

WorkBuddy Desktop forwards task completion through its `Stop` hook.
WorkBuddy 5.11.3 emits a command safety audit event when its native approval
appears. The existing SmartReminder daemon reads that event from the live
spool or daily audit file and sends a notification. It deduplicates both
sources and omits shell commands and arguments. The user makes the approval
decision in WorkBuddy. One menu switch controls both WorkBuddy paths.

### ADR-0012: Preserve Codex hook positions and report trust from Codex

- Date: 2026-11-26
- Status: Accepted

The menu asks Codex App Server for the managed Stop and PermissionRequest
hooks' trust. Hook entries retain their order and definitions across routine
upgrades. An update checks previously configured Codex hooks and prompts
for review when Codex reports a new or changed definition. Codex stores the
review decision.

### ADR-0013: Use Wi-Fi and USB on AI Passport

- Date: 2026-12-14
- Status: Accepted

USB confirmation syncs current macOS Wi-Fi and Keychain credentials. Passport
omits BLE: Wi-Fi plus BLE and the existing font exceeded the preserved 3 MiB
app partition (3,389,852 bytes). Wi-Fi plus USB fits at about 2.7 MB, closes
Bluetooth and retains the partition layout. Waveshare keeps Bluetooth.
Battery-life improvements require measurement.

Use the USB enrollment key for authenticated AES-GCM TCP with a Wi-Fi-specific
key derivation label and unique hostname per device. Prefer Wi-Fi for cards,
keep USB for setup/recovery, and persist credentials only on the device.
Failed reads do not undo USB pairing. macOS uses normal Location and Keychain
permission flows. See [protocol](protocol.md) and the Passport release guide.

### ADR-0014: Reuse the Mac-accepted PEAP server certificate and pin its leaf

- Date: 2026-12-14
- Status: Accepted

The target company network uses PEAP with MSCHAPv2 and server-certificate
trust. Support that observed method first. The Mac's current authenticated
session supplies a trusted CA and leaf fingerprint; Keychain supplies the
network-specific account, with a native secure-input fallback. Send the
configuration only over USB and retain credentials only in device NVS.

Require both normal CA-chain verification and a matching server leaf pin.
The IDF 4.4 adapter needs a narrowly scoped link wrapper to install that
verification callback. Retain date checks using a host-provided clock anchor.
Do not export client private keys, guess EAP methods or disable trust checks.
Document cold-boot clock limitations and require USB resync after a legitimate
certificate rotation. See the enterprise provisioning section in protocol.md.

### ADR-0015: Provide an owner-authenticated Wi-Fi settings window

- Date: 2026-12-14
- Status: Accepted

The bell exposes Wi-Fi settings as a fallback when automatic setup cannot read
credentials or the board needs a different 2.4 GHz access point. Target a selected
registered USB device and preserve ordinary approval handling during setup.
Use a native secure password field; retain only the target SSID as a UI preference.
Keep CA and server-pin requirements for enterprise networks. Show association
and authenticated service connectivity separately.

Prefer an IP learned over enrolled USB and persist it only after the encrypted
peer identity is verified. Bound DNS/handshake attempts and isolate socket
callbacks so old errors cannot tear down a replacement connection.

## 2026-12-14: Connected devices finish Wi-Fi setup

Authenticated device-to-service connectivity is the completion signal. A missing
Mac login session must not restart setup for a working device. After completion,
stop credential discovery and retain a reconnecting state across temporary loss;
only explicit configuration editing restarts discovery. During new enterprise
setup, obtain trust from the Mac's authenticated session after the user confirms
system login/trust. Keep credential caching bounded and in memory, with public
network/trust metadata stored separately.

## 2026-12-14: Automatic network discovery follows current association

Saved device settings are metadata for the same explicitly selected SSID, not
an automatic target. Observe SSID/band changes through the native menu timer,
clear stale form credentials, and reject responses from the previous network
generation. Check band compatibility before reading secrets. Keep background
Keychain reads noninteractive and bound all native reads independently of the
main run loop; show unsupported-band and timeout separately from permissions.

## 2026-12-14: USB attachment is the setup trigger

An enrolled device should not require another enrollment ceremony after a network
change. Treat each USB Link as one fresh network setup attempt; keep unknown-device
consent and a manual retry path. A 2.4 GHz Mac association allows automatic sync;
other bands require a single explicit network choice before attempting to sync.
Deduplicate attempts on one attachment and reject stale results after unplugging.
Do not share a pending read across different USB attachment generations.

## 2026-12-15: Verify open networks and recover existing USB sessions

A missing password and a previously saved empty password do not establish that
a network is open. Require a current scan and keep Keychain prompts out of
background polling. Record USB acknowledgement separately from Wi-Fi readiness.
Refresh the device's USB host label through the existing hello handshake. On a
missed deadline, allow one probe before discarding an otherwise intact port.

## 2026-12-15: Keep a healthy Passport session through USB discovery

The board already listens on TCP 47322. Reprovisioning restarts its Wi-Fi
interface. Check the current network and a recent authenticated session
before requesting Keychain access again. Keep manual provisioning available.
Show Done only after service authentication. During recovery, Close has no
Return shortcut and the daemon keeps retrying independently of the window.

## 2026-12-15: Prefer Bluetooth LE on dual-radio Passport

Firmware 0.3.24 and host 0.5.27 supersede the Wi-Fi-only decision for
Passport. Reuse the USB enrollment key and retain the distinct BLE and Wi-Fi
session derivations. Always authenticate the board before moving cards off
USB. Select one transport per Passport, in order of BLE, Wi-Fi, USB.
Waveshare retains its existing delivery policy.

Allow eight seconds for BLE before starting backup Wi-Fi. Allow two seconds
of authenticated BLE before stopping an active Wi-Fi interface. Suppress
TCP retries while BLE is ready. A missing Wi-Fi password is optional during
BLE setup, so automatic discovery remains silent and the bell offers backup
configuration. Use the board's USB capabilities to migrate old enrollments.

Keep the 3 MiB factory partition and the entire 24 px glyph set. Compress
byte-aligned glyph rows in independent blocks of 32 and decode using the
ESP32-C3 ROM inflater. Keeping one decoded block bounds the RAM requirement.

## 2026-12-15: Offer backup Wi-Fi during Passport pairing

Use the first USB confirmation or a manual pairing request to offer one
skippable Wi-Fi step if automatic discovery cannot finish. Keep subsequent
USB discovery silent for Bluetooth-capable Passports. Bind the optional
form to the paired device so another attached board cannot receive its
settings. Bluetooth can connect while the user completes or skips the form.

## 2026-12-15: Keep consent scoped to explicit pairing and signing identity

The macOS Location service logged different stored and incoming designated
requirements during the 0.5.26 to 0.5.28 upgrade. Both builds used ad hoc
signatures. Local developers can explicitly select a signing certificate
fingerprint. Verify the previous app against the selected certificate before
reuse and fail the upgrade if signing fails. Never choose a developer's
identity just because it is present in the keychain.

Manual pairing can join the existing USB confirmation, initiate Bluetooth
and Location consent and retry a missing Keychain credential once per SSID.
Automatic reattachment stays noninteractive for dual-radio Passports.

## 2026-12-15: Enable Done only after the service confirms setup

Use the default Done button for an authenticated Wi-Fi connection or
an authenticated Bluetooth connection with a saved Wi-Fi backup.
Keep Done disabled while saving, awaiting confirmation or reconnecting.
Opening the same window again requires a fresh status response. Skip is
available during optional enrollment before saving. The title bar close
control remains available and does not interrupt background retries.

## 2026-12-15: Keep BLE discovery and authentication responsive

The previous firmware requested a 60–90 ms interval with peripheral latency
at connection time. Its six-second timeout included discovery, even though
the Mac allowed ten seconds to subscribe. Defer that request until after
authentication. Use a short burst of fast advertising, then switch to a
longer interval from [Apple QA1931](https://developer.apple.com/library/archive/qa/qa1931/_index.html).
Keep the existing Wi-Fi fallback timer independent of untrusted connections.

An interrupted, previously authenticated Mac helper waited 15 seconds
before restarting. Retry it on the next poll. Retain backoff if the next
launch fails so a broken helper cannot create a tight restart loop.

## 2026-12-15: Keep the approved Passport beep at both volume levels

Use one waveform for alerts and manual previews. Loud preserves the
0.3.28 PCM samples. Soft divides each signed sample by two. A long
press advances one level and previews audible settings independently
of the notification cooldown. Reuse the existing NVS sound byte so
0 stays muted, 1 stays loud and 2 selects soft. Waveshare retains
its two-state control.

## 2026-12-15 — Verify Passport pairing before USB sync

A Passport holds one enrollment key. A Mac can retain the right board ID
and a stale key after the user pairs on another Mac. Verify the current
key with a fresh USB challenge before reusing a pairing. A mismatch needs
one device confirmation per attachment. Allow manual retries. Verify the
newly saved key before updating the Mac and starting Wi-Fi setup. Discard
the previous local network cache and address for this board only. Keep the
device's saved access point available until the owner supplies a replacement.
See [Passport USB pairing verification](protocol.md#passport-usb-pairing-verification).

## 2026-12-15 — Share authenticated wireless transport across both boards

Waveshare 0.3.31 adopts the same USB key check, encrypted Wi-Fi session,
enterprise certificate checks and BLE-first radio timing as Passport. Keep
the Waveshare pins, amplifier power sequence, touch controls and existing
NVS layout. Read a legacy personal network only when the atomic Wi-Fi
profile is absent. The menu distinguishes both boards even when offline
using the Waveshare identifier saved after verification.

The first S3 build exceeded the 6 MiB application slot. Compress the
existing 24 px metadata glyphs in independently decodable blocks, as
Passport does for its body font. Preserve the 35 px body font and the
original partition table. Compare all decoded glyphs to the source.

## 2026-12-15 — Pack the Waveshare 35 px font without changing the display

The 0.3.31 image left 52,384 bytes in the application slot. Its 35 px
bitmap and glyph descriptors alone used 4,204,802 bytes. Keep the 6 MiB
slot and full 2 bpp character set. Repack the font at build time, sharing
the existing S3 ROM inflater with the metadata font. Blocks of eight
glyphs keep a cache miss below 2.5 KiB of output. Larger blocks saved
less than 100 KiB extra at 16 glyphs while nearly doubling that buffer.
Compare both fonts with LVGL before packaging a new image.

## 2026-12-15 — Cache rendered characters on Waveshare

The single decompressed block works for small labels but thrashes when
the same CJK lines are drawn in consecutive strips. On S3, reuse up to
128 expanded glyphs in a 204 KiB PSRAM ring. Key entries by descriptor
address to distinguish the two fonts. Retain the uncached path for
allocation failures and oversized glyphs. The C3 has no such cache.

## 2026-12-15 — Separate charge direction from USB host presence

Waveshare reads AXP2101 STATUS2 and shows a bolt only while the PMIC
reports charging. Passport shows a USB symbol for an attached USB host.
The Passport BSP exposes no equivalent charging signal. A standalone
charger may have no host. Percentage and voltage alone cannot prove
the direction of current.

Wake a sleeping CW2017 and wait for valid voltage and SOC. Preserve
populated profiles. For a device with a blank gauge and a confirmed
choice of the [FoloToy Wanli 500 mAh profile](https://github.com/FoloToy/ai-passport/blob/main/assets/battery/wanli-500mah-profile2-xil40x-20261020.txt),
set `PASSPORT_WANLI_500_PROFILE` to the local vendor text file for that
build only. The build checks its SHA-256. The firmware verifies all 80
bytes before setting the update flag and restarting the gauge. A
conflicting nonzero byte prevents initialization. Normal builds supply
no profile. Follow [FoloToy's hardware guide](https://github.com/FoloToy/ai-passport/blob/main/docs/hardware-design/AI_HARDWARE_DEVELOPMENT_GUIDE.md)
when selecting a cell model. Do not infer it from voltage or capacity.

The public Passport packaging script rejects a profile override and
checks the generated header before copying binaries. Use a separate
PlatformIO build for a confirmed cell-specific setup.

## 2026-12-15 — First-run device setup

Use a per-installation marker so the guide opens once on an unpaired
Mac and stays accessible from the bell. Check the native USB inventory
only while the guide is open. Both models share an Espressif USB ID.
Prefer a SmartReminder handshake and leave model selection to the user
if it does not arrive. Require a separate confirmation before flashing.

Use bundled firmware first. Copy both release manifests into the signed
app so missing or damaged packages can be recovered from the installed
GitHub revision and verified before replacement. An unversioned local
build uses the matching v0.5.35 firmware assets. Keep the existing flash
script's own verification, chip selection and Passport layout checks.

## 2026-12-15 — Silent update checks

Check the Mac version on GitHub main using the existing revision-pinned
metadata flow. Only a higher version triggers a passive hint. Recheck
before a user-initiated installation. Keep the last successful result
when offline and retry after one hour. Successful checks are valid for
24 hours, including across relaunches. Use the existing menu refresh
timer so the schedule resumes after sleep.

Compare online board versions with the firmware installed alongside the
Mac app. No board identifiers or versions go to GitHub. Flashing still
requires explicit confirmation and a USB connection.

## 2026-12-15 — Keep common actions visible and scope bulk actions to displayed cards

Keep device status, pending work and the local test action in the main
menu. Show setup there when pairing needs attention. Group USB operations
under Manage devices and service preferences under Settings. Promote a
new Mac version to the main menu only while available.

Keep the list stable during menu tracking. Update battery readings and
withdraw resolved cards in place. Capture card IDs when building bulk
actions so later arrivals stay unread and cannot be cleared accidentally.
Confirm before returning approvals to the originating agents.

## 2026-12-15 — Organize actions by paired device

This revises the previous menu placement. Each device row opens its own
actions. Add device opens setup, the online count is in the bell tooltip,
and Send test notification is under Settings. Keep local display names in
Mac preferences keyed by installation state directory and full board ID.
An alias never replaces a protocol identity.

Device-specific actions must not fall back to a different board. Confirm
the selected model and ID in the menu and recheck the authenticated USB
link, model and port just before releasing it to the flasher. Keep first
installation separate for boards that cannot yet respond to a handshake.

## 2026-12-15 — Separate local integrations and group membership

Local agent integrations controls hooks and desktop approval mirroring
on this Mac. Place Tailnet service alongside it and keep local test
notifications in Settings. Count the listening host and services that
prove possession of the same group key. Tailscale presence alone does
not establish membership. Use the existing challenge exchange on menu
demand, cache results briefly and send no cards during status checks.

## 2026-12-15 — Allow for relayed Tailnet connections in the local build

A verified peer took up to three seconds to authenticate over a relay.
The one-second probe and two-second delivery deadline could hide a
member and drop its notifications. Allow time for both requests and
start menu refresh earlier within the existing cache lifetime. Let
hooks return after local acceptance while the daemon continues sending.
Keep synchronous delivery counts for callers that need them. Preserve
per-card authentication, one-use challenges and approval cancellation.

## 2026-12-15 — Unified Mac and firmware update checks in 0.5.41

Extend the silent check above with per-model versions in the same
revision-pinned Info.plist. This allows a firmware package update even
when the Mac version is unchanged and avoids per-device network requests.
When changing firmware, update AgentReminderFirmwareVersions, the
standalone Swift defaults and the corresponding release images and hashes.
A GitHub release attachment alone does not update the menu catalog.

Keep the Mac installer responsible for acquiring and verifying packages.
It installs from the freshly checked commit. Flashing remains a separate,
explicit USB operation. Recheck the target and signed checksum manifest
before starting the flasher. A failed check retains passive hints but can
only offer local firmware in its results.

## 2026-12-15 — Separate Wi-Fi completion from changing the network

A saved backup and a live Bluetooth connection are a successful outcome.
Show the active transport, keep Done as the default action and require a
separate choice to replace the network. Mention unplugging only when the
selected device has a USB connection. During a requested change, wait for
that device, allow Escape to cancel and keep the saved connection intact.

## 2026-12-15 — Read firmware on USB attachment

Use the USB handshake for the matching board ID and model while keeping
notification delivery on the preferred transport. A missing or invalid
USB version cannot authorize a device update. Refresh the version on
subsequent accepted handshakes in case a restart preserves the port.

Compare locally on every menu refresh. A newly attached supported board
can trigger the existing silent catalog check after a one-hour cooldown
shared across boards. Respect the automatic check preference and failure
backoff. Never send board details or start a flash on attachment.

For updates to a paired board, carry the confirmed running version
through the menu and flash script. The daemon must match it against
the current handshake before releasing USB and acknowledge the version
to the script. First-time installation without a handshake remains a
separate, explicit setup action.

## 2026-12-15 — Trusted repository transition in 0.5.44

Keep the old menu's SHA-only installer entry point bound to the publisher
of the bridge. The installer writes a signed, ordered source policy. The
menu restricts executable updates to reviewed GitHub repositories and
resolves branch heads. A fresh check carries the selected repository,
commit, plist digest and script together through confirmation. Only the
check may fall back. The same Mac version requires newer firmware to
justify installation. Keep the bundle identity and CLI paths independent
of the display name.

This supersedes the fixed main repository and v0.5.35 recovery fallback.
An unversioned checkout cannot safely select a remote repair package.
Keep its local images usable. See the [handoff](smartreminder-migration.md).

## 2026-12-15 — Verified Release packages in 0.5.45

A public menu update previously used one REST request per installed file
and could exhaust a shared IP's anonymous quota mid-install. Keep the
branch and immutable commit as the trust anchor. Fetch committed files
through raw.githubusercontent.com. Before offering an upgrade, check
the published tag's asset name, state and digest against the commit.
Only the Release attachment may redirect to GitHub's asset CDN.

Publish a deterministic USTAR of the installer inputs. A separate
tracked checksum covers the whole archive, including install.sh, without
a self-referential hash. The digest suffix allows firmware-only updates
under the same host tag without replacing an older archive. This adds a
release preparation step and downloads both firmware packages even for
remote headless installs. Local checkout installs remain offline.

Preserve protocol 1 and both legacy argument sets. A missing or invalid
package stops before extraction or activation. Never fall back to a
per-file download or prompt for GitHub login. See the [release steps](smartreminder-migration.md).

## 2026-12-15 · Upgrade AgentReminder in place

SmartReminder 0.6.0 changes the display name and restricts future downloads to
Teneva-ai/smartreminder. Only the transition client needs the legacy repository.
Keep the bundle ID, executable, app path, state, hooks, firmware and archive
prefix compatible with AgentReminder so the existing updater can replace the
installed app and reuse pairings. Preserve both repositories' histories with
a merge commit. See the [migration guide](smartreminder-migration.md).

## 2026-12-15 — Optional Teneva Hub account in the macOS menu

Users opt in through Settings → Teneva Hub. The first Mac generates a 256-bit account key. Additional Macs use this key to sign in. Each installation generates an independent device credential for heartbeats. The menu keeps these values in a private state file and sends only the device credential during presence checks. A pending enrollment can be retried with the same credentials after a connection failure. Users must save their account key before signing out of their last Mac.

The Hub counts online accounts across devices. Existing Tailnet configuration still controls card and approval delivery.

## 2026-12-15 — Require Teneva enrollment only for multi-Mac operation

This supersedes ADR-0007's manual setup and the earlier menu heartbeat design. Preserve local workflows and old configuration on disk. Activate networking only after Teneva registration or login. The daemon manages a separate ephemeral tsnet process. Short-lived Headscale grants remove the need for a Tailscale account. The Tokyo Hub coordinates enrollment and carries the control handshake through its outbound Cloudflare Tunnel. Cards stay on authenticated tailnet links. Build the bundled Apple Silicon and Intel helpers with `bash host/tsnet/build.sh` using the Go version in go.mod.

## 2026-12-15 — First installation and late USB handshakes

Allow model selection during the initial detection window. Bind the choice
to the current USB registry entry and clear it on replacement or ambiguity.
Require explicit confirmation and reject first-install requests if a USB
handshake arrives during tool preparation. A slow restart after a successful
write should lead to reconnection guidance, never an automatic second write.

Keep model recognition, Wi-Fi support and USB update verification separate.
Legacy firmware can report a version without supporting direct menu updates.

## 2026-12-15 — Keychain-backed Teneva enrollment

Move the account key and device token to a Keychain item per installation. The menu replaces legacy plaintext with a non-secret marker after the Keychain write succeeds. Only the derived HMAC key and device token cross the local private socket. A restarted daemon waits for the menu to hand off a matching session. The Tokyo Hub expires the grant and removes its nodes at logout before confirming success.

## 2026-12-15 — Approve additional Macs

Require approval from one signed-in Mac before admitting another computer. Count offline enrolled devices as trusted devices. Keep registration and recovery after all devices sign out available with the account key. Show an eight-character code because the requesting computer supplies its own display name. This does not change local hardware pairing.

## 2026-12-15 — Optional new Mac approval

The account chooses whether adding a Mac requires confirmation. Offer the choice at registration and in the Teneva Hub menu. New accounts start with the option off. Preserve the previous protection on existing accounts. Any enrolled Mac can change the setting. Disabling it discards pending requests without approving them.

## 2026-12-15 — Device management and approval authority

Use enrollment order to identify one manager. Manager logout transfers management to the oldest remaining enrollment. Store directional approval grants by device ID, defaulting to none. Keep display names volatile. Verify authorization at the originating Mac before sending and accepting a remote decision. Key rotation clears other enrollments and all grants. Old builds cannot enforce the new client-side approval checks.

## 2026-12-15 — Ship embedded networking in 0.6.1

The public 0.6.0 catalog and firmware versions are already installed on some Macs. Increment the host version to 0.6.1 and bundle build to 48 so existing clients can discover the networking release without a firmware change. Preserve the existing app identity, distribution filename prefix and installer entry point.

## 2026-12-15 — Signed updates on Cloudflare Pages

Keep the GitHub installer for bootstrap and older menus. Future menus use only updates.teneva.ai for update checks, packages and firmware repair. Publish a static Ed25519-signed manifest with content-addressed 8 MiB chunks. This fits the Pages 25 MiB file limit, bounds slow-link retries and separates release signing from site access. Preserve the original tar digest and downgrade checks. No Hub account or runtime proxy is required.

## 2026-12-16 — Separate reading from notification dismissal

Use the existing notify detail field. Open and return with the same short press, center on Waveshare and bottom on Passport. Reserve dismissal for an explicit Clear button on Waveshare or holding bottom inside Passport details. Keep the reader on its notification ID across unrelated arrivals. Approvals retain priority.

## 2026-12-16 — Confirm native Codex audio on the board

Keep device voice input off until enabled locally. Limit the preview to paired devices and local Codex completions. Require explicit confirmation on the board and use the desktop app-server model list to check audio capability. Schema support alone was insufficient in the standalone CLI test. Never choose a recent thread, change models or relay recordings through the Hub. Use a read-only turn while desktop concurrency and hardware behavior are under evaluation.

## 2026-12-16 — Dedicated Passport voice mode

A short press on Reply opens a preparation screen with the conversation name. It leaves the microphone off. Use the middle key to record, stop and confirm in separate states. The bottom key cancels before upload. Re-record from review with the top key. The captions and actions share one mapping. Keep ordinary detail scrolling unchanged and use cyclic paging on reply-capable cards.

## 2026-12-16 — Consistent Passport notification controls

The earlier layout made the same key scroll on ordinary cards and reply on eligible cards. Starting with 0.3.36, reserve the top key for Reply on all notification details. Mark eligible cards in the list and explain unavailable replies on tap. The middle key cycles through pages and the bottom key returns. Approval controls remain separate.

## 2026-12-16 — Guided upgrade for pre-Wi-Fi Passports

Accepted. A paired Passport on 0.3.0–0.3.21 can lack the USB challenge protocol. Keep ordinary USB updates and pairing checks intact. A separate user-confirmed migration requires matching live authenticated BLE and USB reports, then compares the ESP32-C3 base MAC with the paired ID in the same serial session used for the partition check and application write. This limits accidental targeting without treating a serial hello as proof of pairing. Exclude devices with a USB challenge protocol, Wi-Fi enrollment or conflicting identities. The ROM ID check is not cryptographic attestation. Never fall back to a full-image write.

## 2026-12-16 — Visible Passport settings and recoverable replies

Passport 0.3.38 supersedes the detail mapping in 0.3.36. With notifications present, Settings must be accessible without clearing a card or guessing a long press. The top key opens Settings on the list and read-only details. Only an eligible detail offers Reply in its place. Middle cycles through cards or pages. Bottom opens details or returns. Settings uses short presses for volume, rotation and return.

Keep the original card through a USB outage. After a fresh pairing proof, the host may re-enable a previous offer on the same device for an eligible local completion. Interrupting a recording discards it. Never replay an upload on reconnection.

## 2026-12-16 — Stable physical controls on Passport

Supersedes the read-only detail mapping from 0.3.38. On 0.3.39, the top key on a notification detail always shows Reply. Blue opens preparation and gray explains availability in place. Settings stays on the list. The middle key steps through cards, pages and recording actions. Bottom opens a card and returns or cancels within a flow. Holding bottom on a detail requires a separate confirmation to clear the selected notification. Hidden volume and rotation shortcuts are removed. Prompts and button dispatch use the same mapping in each mode, including approvals and questions.

## 2026-12-16 — Passport hold hints and text sizes

Keep the top key for Settings in the list and Reply in details. On idle and Settings, tap top for volume and hold top for body size. Preserve the previous ar/largeFont preference and the default of 24 px. Body text can switch to 21 px. Short-press key captions stay at 24 px and secondary hints at 18 px. Name the physical left and right keys in landscape. Keep hold hints outside the scroll area and only show the scroll hint on overflowing prompts.

## 2026-12-16 — One Passport control for details and replies

Passport 0.3.43 replaces the Settings tap mapping above with Adjust, Next and Back. The five persistent items are Volume, Font, Orientation, Show Details and Screen Timeout. Keep the idle shortcuts and the text size hold in Settings. Default to visible details and a 30-second timeout to preserve the existing experience.

With details disabled, use the bottom list key for a confirmation to clear the selected card. Bind confirmation to that notification ID so a replacement cannot be cleared by mistake. Hide voice indicators and block replies and voice recovery. Approvals remain available. Enabling details preserves the Mac's separate authorization requirement.

Only an explicit, confirmed reply can append a turn to the original Codex thread. Notification handling and reply failure paths must never create or fork a conversation. Use a simulated app server to check these paths without creating real test conversations.

## 2026-12-16 — Passport navigation and settings

Preview 0.3.44 supersedes the 0.3.43 shortcuts. From Idle and Notifications, middle opens Settings. Change preferences only there. In landscape, left opens a card and closes it again. Left also returns or cancels in nested screens. Right moves to the next card, page or setting. Portrait maps these to top and bottom. Holding left has no action.

Keep recording, stopping and re-recording on the right. Only a separate middle press at review sends a clip. Holding right in Details opens the clear prompt. With details disabled, left opens that prompt directly from the list. Left cancels and middle confirms so repeating the opening gesture cannot clear a card. Preserve approval and pairing taps to match the Mac guide. Move manual scrolling on long prompts to a right hold.

## 2026-12-16 — Home, recent notifications and read state on Passport

Preview 0.3.45 supersedes the list and dismissal controls in 0.3.44. Home offers Settings on middle and Notifications on right. The list uses left to return home, middle for Details and right for Next. Holding right in Details marks the card read. When details are disabled, the list offers Mark Read directly on middle. Advance to the next unread card or return home when all are read.

Keep the ten most recent grouped cards, including read ones, in device memory. Do not delete a notification on reading it or when it falls outside the window. Explicit clearing remains available on the Mac. Negotiate history per paired Passport so older firmware and Waveshare retain their existing behavior. Read state syncs only with the attached Mac. A read card remains eligible for an original-thread voice reply only within the ten-card window and under the existing local, single-use authorization checks.

## 2026-12-16 — Passport live arrivals and unopened notifications

Switch to a new live card from Home, Settings, the list or another detail page. During approval, pairing or a voice reply, preserve the active interaction and show the latest pending card afterward if it still exists. Automatic previews and silent restores never count as user opens.

The Notifications button shows a small pale blue number without a separate background. Count unopened, unread cards among the ten recent groups. Hide zero. Opening Details or manually selecting a summary when details are disabled counts as opening. Preserve explicit Mark Read and Mac read synchronization. The local open flag resets when a card is replaced or the device restarts.

## 2026-12-16 — Passport message history and automatic read

Passport 0.3.48 supersedes the earlier manual read action and separate open count. Count unread messages on Home. Enter at the newest unread card, falling back to the latest one. Opening Details or continuously displaying a summary for two seconds marks that message read without changing cards. The interval includes live previews and resets on interruption. Remove the read shortcut and its hint. With Details off, the middle button on a summary has no action.

Keep ten distinct notification UUIDs in RAM, including successive turns in one conversation. Grouping at the device or before history replay had hidden those turns. Preserve the grouped Mac menu and negotiate per-message replay with paired Passports. Restrict voice to the latest eligible original completion in each conversation. Earlier cards never retarget a reply to a newer turn.

## 2026-12-16 — Continue the original Codex conversation from Passport history

Supersedes the single-use and newest-card restrictions for negotiated Passport 0.3.49 session replies. Older clients retain the original protocol. A confirmed message appends at the current end of its original thread. The board shows the destination computer and conversation, gives a reason for an unavailable action and never redirects to another card. The issuer checks thread identity, current turn, model and availability. An unavailable original thread ends the attempt.

Keep minimal mappings for eligible notifications in the existing ten-card window only while voice is enabled. Do not restore authority from a generic inbox handoff or a display name. Confirmations carry independent attempt IDs. A lost network receipt allows one status request without another recording upload.

Require explicit cross-computer opt-in at both ends, a matching network scope and original recipient, and an active grant under the existing approver policy. Audio goes through the authenticated Tailnet transport to the issuing computer. The Hub provides policy only. Use a short-lived preflight ticket and recheck authorization before submitting to Codex.

## 2026-12-16 — Hold to record and release to send on Passport

Supersede the separate review step only for negotiated streaming replies. Show the destination before recording. A deliberate hold streams audio into the paired Mac’s memory. A debounced release commits a valid clip. A time limit, lost key state, approval interruption, missing signal or failed transport must never independently submit a message. Legacy links keep the existing review step.

Use a 30-second ceiling and IMA ADPCM to bound bandwidth and device memory. Preserve the original thread’s native audio input. No speech-to-text API, alternate model, separate transcript or automatic resend is added. The [comparison of device approaches](passport-voice.md) explains the choice.

## 2026-12-16 — Local Codex voice replies for 0.6.3

Defer cross-computer voice to the following release while remote model compatibility and physical end-to-end acceptance remain unverified. Keep the protocol under isolated tests. Omit the peer control and enforce the restriction in the service so saved preview consent and older menus cannot activate it. Preserve existing notification delivery and approval grants.

## 2026-12-16 — Versioned changes and upgrade confirmation

Keep bilingual service and board summaries in the release plist. The signed feed and installed bundle share the same text and version checks. This allows offline firmware checks and avoids showing one board’s changes for another. The installer supplies the missing pre-install summary for older menus. Announce a service upgrade once the running service reports the expected version.

Keep firmware installation separate from the Mac upgrade. Allow inspection of multiple boards, require one target for a write, and verify an existing pairing by ID, model and exact USB version after restart. A successful write alone cannot establish which firmware booted. The original plan to bundle Passport 0.3.50 and retain Waveshare 0.3.34 is superseded by [Shared controls on both boards](#2026-12-16--shared-controls-on-both-boards).

## 2026-12-16 — Preserve the AgentReminder 0.5.46 update path

AgentReminder 0.5.46 already consumes the signed Pages feed and requests firmware repair from SmartReminder 0.6.1. Build the six pinned images from that commit even on a new publishing machine. Keep GitHub assets available for SmartReminder through 0.6.2. Check the archive against the publishing commit and require a chunk-capable installer before signing. Integration tests use ephemeral keys and an isolated site.

## 2026-12-16 — Offline operating guides and release review

Keep the Chinese and English manuals in Git as host/help.zh.md and host/help.en.md. The app bundles copies in its signed resources. The CLI reads the same files beside its entry point. Help remains available without a daemon, network or paired device. The setup guide opens the pairing topic directly.

For each release, compare both manuals, READMEs and version notes with the shipping software and firmware using the [release checklist](release-checklist.md). The package builder checks version headers, numbered sections and nonempty content. Actual control labels, defaults, failure handling and feature availability still require review.

## 2026-12-16 — Shared controls on both boards

The 0.6.3 candidate now includes Waveshare 0.3.36 and Passport 0.3.51. Both use the same menu, notification and voice actions. Use the middle button for acceptance and the right button for handoff so switching boards does not change which action grants approval. The setup guide checks the reported version because Waveshare through 0.3.35 accepted on the right. If the version is unknown, follow the device label.

Keep the native body size on each board. Show “进入详情可回复” only on eligible local cards with details enabled. Keep the entire phrase on one line, placing it below read status on the narrow Passport screen. Waveshare touch buttons share the physical actions. Sliding away or losing a touch report during recording cancels the attempt. Restore history and voice permission only for a known model on a paired link advertising the required capabilities. Remote voice remains deferred.

## 2026-12-16 — Firmware acceptance through SmartReminder

Use the candidate service and its menu to update paired devices during hardware acceptance. This exercises the bundled image, version notes, USB identity checks, user confirmation and post-restart verification together. Use the setup guide for first installation. Direct flashing cannot establish that the service update flow works. Record the results in the sprint log and follow the [release checklist](release-checklist.md).

## 2026-12-16 · Language preferences and release checks

Accepted. Use English as the default for new installations and unqualified document paths. Preserve Chinese documentation and independent settings per Mac and board. Keep the Mac preference in app/language outside the signed bundle. Use the prior installation language for migration. Boards with a prior pairing or saved display settings retain Chinese. Persist a new board’s initial language before pairing.

PR checks run with read access. Only an explicit main-branch run after recorded acceptance may stage a draft. Keep signing keys and Cloudflare deployment on the publisher’s Mac. Verify public assets anonymously after publication. Manual upgrades on real hardware remain required before merge.

## 2026-12-17 · Give Codex automatic review the first decision

The pre-prompt hook must yield to Codex automatic review. Mirror supported native requests through the desktop bridge and keep native decisions available during device delivery. A missing bridge must not hold up a desktop configured for mirroring. Preserve the user's reviewer policy. Only an explicit approval grants permission.

## 2026-12-17 · Approval input belongs to one visible request

A highlighted middle control indicates a press only. Require a short release on the same visible card before approval. Discard ambiguous input, long holds and presses carried over from another card. Preserve the independent voice, scrolling and wake gestures.

## 2026-12-17 · Public installation parity

Compare the release artifact with the checkout in isolated homes before staging a draft. Require Python with venv at firmware write time. Keep installation and offline image verification independent of Python. Preserve revision-pinned repairs and publish identical firmware bytes by SHA-256 for installations without Git metadata. Only the signed app’s own manifest can authorize repaired files. Client updates keep their existing signatures and downgrade checks.

Keep tsnet self-contained in the Mac installer. Verify both architectures against the pinned SDK and exercise the installed helper with a loopback proxy that rejects the Hub connection. Report the failing host and a short fault category. Keep raw helper output, credentials and signed download URLs out of user messages. Only show session handoff failures when enrollment is confirmed.

## 2026-12-24 — Keep replies in their original conversations

All replies must target the exact original conversation. Never create, fork or substitute a conversation for a reply. When a separate Codex process cannot resume a completed thread because Desktop owns it, use the local desktop bridge only after confirming the original thread, model, idle state and last turn. Fail closed when ownership or readiness cannot be confirmed. Never resend after a possible submission.

## 2026-12-24 — Bind live question answers to their originating turn

Only a local paired board advertising the picker can submit an option index.
Resolve the index against the labels held by the originating bridge. Keep desktop
approval IDs separate. A synchronous tool request accepts strings. A live
asynchronous question uses the original writer and a turn/steer precondition
for its exact turn. Voice uses the same route with an audio input and the
question identity. Never start, resume or fork a thread to deliver a question
answer. On cancellation or a changed turn, leave the conversation on the Mac.

## 2026-12-24 — Separate question preview from answer confirmation

Opening a live question must never submit the first option. Keep the preview
and current selection on the pending card, independent of notification history
settings. Show one numbered answer at a time with fixed key hints. Back returns
to the question without handing it off or losing the selection. Only a separate
confirmation in Details can submit an index or open voice input. Ordinary
approvals and legacy two-button questions keep their existing actions.

Keep the device’s existing Show Details preference as a local voice opt-out.
A host offer alone cannot enable voice for a question on a board that hides
notification details. Numbered answers remain available without a microphone.

## 2026-12-25 — SmartReminder product and plugin names

Use SmartReminder for the product and `smartreminder` for the Claude Code marketplace and both plugin IDs. Existing installations can keep their hook commands. When switching plugin IDs, avoid enabling two copies of the same hooks. Keep the Dock ownership marker readable by older installers. The Bluetooth display name can change because the Mac discovers boards by service UUID. The [migration contract](smartreminder-migration.md#compatibility-contract) still applies to installed paths, pairing and update identifiers.
