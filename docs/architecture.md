# Architecture

> Purpose: explain the system shape and its constraints, not every implementation detail. ChatGPT should use it when comparing technical options. Codex should follow its boundaries and interfaces, then update it when an accepted change makes the diagram or contracts inaccurate.

## App and service lifecycle

The Mac executable `SmartReminder` handles application launch and login preparation. It runs `host/smartreminder.js start --menu` with the installed Node runtime. The terminal command, hooks and login path share one service per profile. A short-lived startup marker coordinates competing clients. Only the listener on the configured loopback port opens device transports. Linux can delegate the same service to `smartreminder.service`.

The daemon is named `smartreminderd`. One on-demand `smartreminder-helper` handles idle sleep prevention and all Mac Bluetooth connections. Each board has its own channel, session and retry timer. The helper creates a Bluetooth manager only for a paired board and exits when its owner closes the pipe. If the helper cannot hold the assertion, macOS can still use `caffeinate`. The Codex desktop bridge (`smartreminder-codex`) and Hub transport (`smartreminder-mesh`) run only for their own connections. The installer keeps old paths usable through handoff. [Migration details](smartreminder-migration.md#application-and-command-names)

## Agent events

All five [built-in integrations](event-architecture.md) share the private host model in `host/event-model.js`. The registry in `host/agent-adapters.js` defines the hook names, matchers, required entries and available actions for each source. Installation and repair keep the existing ownership rules for Codex and Antigravity. The CLI entry point, plugin commands, service endpoints and board protocol remain stable.

`host/command-hooks.js` converts a command's input and resolved session into a notice or a pending request. A short-lived hook loads the relevant parser and overlaps Mac name lookup with startup. Built-in read-only command notices can post immediately. Only connection refusal allows startup and a retry. The WorkBuddy audit monitor publishes a reduced notice inside the daemon. The Codex bridge distinguishes synchronous RPCs from asynchronous questions on a live turn. Each interactive adapter keeps its own one-shot responder. Only display fields and existing transport metadata reach the service. Native value mappings, RPC IDs, writers and cancellation handles stay with the origin.

On macOS, [fast notices](menu-and-updates.md#fast-notices) opt existing managed commands into a private local path. `host/AgentNotices.swift` handles completion notices from Codex, Claude Code, dsh and WorkBuddy, plus supported Notification events from Claude Code and dsh. The caller resolves metadata with the originating profile. `host/agent-notices.js` checks the reduced frame and the service derives the host, applies the existing adapter and routes the notice through the same Hub and mesh. Only these six command types are eligible. A missing or incompatible local endpoint retains the standard command.

`host/HookLauncher.swift` and `host/hook-launcher.js` share process fallback, installation and socket lifecycle. The two launchers have independent directories, sockets, tokens and frame validation. Each verifies the same-user service before sending. A complete send with a missing acknowledgement never triggers replay. See the [protocol](protocol.md#hook--daemon-12700147321).

## Antigravity

An Antigravity activity can cancel a timer and a separate notice can deliver the resulting card. The original Hook alone translates a verified command decision into native stdout. Neither the internal envelope nor the handle is sent to boards or peers.

Standard Hooks submit known progress directly over loopback. The [opt-in macOS pilot](menu-and-updates.md#antigravity) also accepts a small progress frame on a private Unix socket. `host/AntigravityProgress.swift` selects eligible input and `host/antigravity-progress.js` configures the progress channel. Both routes use the same adapter and timers. The socket listener runs inside the existing daemon. Linux, forwarded hosts and older services keep HTTP. See the [measurement report](antigravity-performance.md).

`host/antigravity.js` converts native invocation, tool and stop hooks to existing notification cards. The hook reads at most 64 KiB from the current local transcript tail for a fresh completed model response. It excludes prompts, internal reasoning, tool results and raw errors. One-shot timers live in the daemon and are cleared by progress, stop or disable. Optional command review uses the existing approval transport on both boards. See [protocol](protocol.md#hook--daemon-12700147321).

## Context

[Describe where this system sits, who or what calls it, and the external systems it relies on.]

## Quality attributes

Rank the attributes that drive design tradeoffs.

1. [For example: correctness]
2. [For example: maintainability]
3. [For example: latency]

## System overview

```mermaid
flowchart LR
    User["User"] --> App["Application"]
    App --> Store[("Data store")]
    App --> External["External service"]
```

Replace this diagram with the real high-level design.

## Components

| Component | Responsibility | Owns | Must not own |
| --- | --- | --- | --- |
| [Component] | [Single clear responsibility] | [Data or behavior] | [Boundary] |

## Data model

[Document important entities, ownership, retention, and lifecycle. Link to schemas where appropriate.]

## Interfaces and contracts

| Interface | Producer | Consumer | Contract and compatibility policy |
| --- | --- | --- | --- |
| [API/event/function] | [Owner] | [Caller] | [Link or summary] |

## Data and control flows

[Describe important request, event, background-job, and failure flows.]

## Security and privacy

- Trust boundaries: [Describe]
- Authentication and authorization: [Describe]
- Sensitive data: [Classification, storage, and redaction rules]
- Threats and mitigations: [Link to threat model if present]

## Deployment and operations

- Environments: [Local, test, staging, production]
- Configuration: [How configuration is supplied and validated]
- Observability: [Logs, metrics, traces, alerts]
- Recovery: [Backup, rollback, and disaster-recovery approach]

## Known constraints and technical debt

- [Constraint or debt item, impact, and intended resolution]

## Related decisions

- [Link to entries in `decision-log.md`]

## Offline help

The Help command opens a searchable page in the desktop window. The device setup guide can open the pairing topic without interrupting detection. Help retains its own controller while setup and Wi-Fi pages are open. It does not issue service requests. The installer copies the same Git-tracked Markdown into the host directory and the app resources before signing. The CLI accepts a language and optional topic number. Refer to the [release checklist](release-checklist.md) for content verification.

## Update distribution

SmartReminder 0.6.1 and 0.6.2 check GitHub. AgentReminder 0.5.46 and SmartReminder 0.6.3 check a static signed manifest on Cloudflare Pages. The menu pins the origin and Ed25519 key, verifies the installer and passes the signed digest list to it. The installer checks each chunk and the original tar before staging. Firmware repair uses files for the installed revision. The Hub and tailnet are independent of distribution. See [release and migration](smartreminder-migration.md) for the legacy GitHub path and deployment steps.

The release plist carries versioned English and Chinese summaries for the Mac service and each firmware model. They travel inside the verified manifest and the installed app. The old menu hands off to an installer prompt. The new menu shows the summary before installation. After restart, the menu waits for the local service to report the target version and for approvals to clear before showing the summary once. About reopens the same summary. The desktop, menu bar icon and Dock put service updates in SmartReminder and firmware checks in Devices. Settings retains the automatic check preference.

A local firmware check compares each board with the bundled image without downloading anything. The menu refreshes the online catalog separately when automatic checks are enabled. Multiple attachments can be inspected together. A paired upgrade requires a single matching board and confirmation. After a successful write, a subsequent USB report must identify the paired board, model and exact firmware version. If verification times out, the menu asks the user to reconnect and check the version. First installation still uses the pairing guide.

## Shared device controls

Both builds use the same screen actions and labels. On Waveshare 0.3.36 the PWR short press is middle, BOOT/− is left and + is right. The raw touch controls use the same geometry as the rotated LVGL labels. Swiping the text scrolls the body. Sliding away from a held recording control or losing the touch report cancels the attempt. The Waveshare ES7210 and Passport ES8311 supply the same audio stream format.

## Board pairing and Hub membership

The optional Hub registration flow starts in the bell. The Mac generates its key and device token locally. The browser receives a single hash binding the derived login credential, the token and the join approval choice. The registration page checks Turnstile and requests an email through the Hub. The user enters the six-digit code on the originating Mac within ten minutes. The bell verifies it over HTTPS before saving pending enrollment to Keychain. The app rejects redirects for Hub requests. Cancelling before verification leaves the local account and pairing state unchanged.

Manual entry and import from a paired board both use the existing key sign-in flow. Both wait until the registration window closes. A pending join returns HTTP 202 and uses a separate eight-character confirmation on an enrolled Mac. The USB pairing code, email code and join confirmation serve separate purposes. See [registration and sign-in](menu-and-updates.md#multiple-computers-and-devices).

A board keeps up to four per-Mac keys under one versioned NVS entry. The old BLE credential becomes the first slot on upgrade. One paired Mac owns the current radio sessions. Both radios derive separate directional keys from the selected pairing. Auto can move to a verified USB Mac or accept an authenticated wireless hello while idle. Manual selection persists until switched. Approval cards, read acknowledgements, reply destinations and replay stay scoped to the selected Mac. Both firmware targets share the same implementation.

Local pairing requires no account. The optional Hub copy is an opaque, board-bound envelope encrypted by the AppKit menu with a separate passphrase. The menu and board confirm each transfer over verified USB. The daemon relays the envelope and the board stores one copy. On another paired Mac the menu decrypts it and requests a fresh Hub session through the normal login and approval path. No existing Mac session or remote permissions are copied. See the [USB and key transfer protocol](protocol.md#portable-teneva-hub-key).

## Saved Wi-Fi networks

On a verified USB attachment, compare the current Mac SSID with the last sync for that board. Offer a changed network in the bell only when the board needs a Wi-Fi service link. The daemon associates the offer with the original USB connection. The bell queues offers behind approvals and updates and presents one board at a time. A stale offer cannot start a Keychain request or save through another transport.

After USB pairing, the Mac can supply credentials over paired USB or encrypted Bluetooth. The board tests a candidate in RAM before writing one of four local NVS slots. The radio switch controls when testing and automatic selection may run. The board accepts its old single profile after an upgrade. Wi-Fi credentials in board flash remain unencrypted. Unpairing on the Mac preserves these records.

An assigned address and an authenticated SmartReminder connection are independent states. The board listens on the LAN and the paired Mac dials it, following fresh address hints from paired links. Neither a public connectivity test nor Hub access is required. BLE stays first for delivery. See [Wi-Fi verification and roaming](protocol.md#wi-fi-verification-and-roaming).

## Mac desktop inbox

The daemon owns `desktop-inbox/` under its state directory. `host/desktop-inbox.js` keeps one owner-only JSON file per notification UUID, including read state and source metadata. The Mac menu reads a revision from its normal authenticated poll. It loads bodies only while the window is open and requests just the changes after the first load. A new daemon generation forces a full refresh. Live approvals and questions come from the current pending map. Drafts are private to the open window.

The archive expires entries at the configured age in rolling 24-hour periods. The service advertises the accepted periods (1–7, 14, 30, 60 and 90 days) and uses 30 days when no valid preference is saved. The window, Settings and menus use that list, falling back to 1–7 for older services. Changing retention leaves board replay and voice eligibility independent. Matching messages share reads and explicit dismissals by UUID. The desktop never sends long message bodies, the full archive or text drafts to boards or peers. Only an authenticated local completion can provide a stored Codex reply target. A legacy handoff needs a separate matching entry in the owner-only local voice history. The menu supplies the message ID and the daemon checks the original thread at submission. A live answer goes to the original pending request instead.

The native window filters by host, search text and read state. By default it combines requests and notifications in descending timestamp order, retaining the service order for ties. An explicit choice of no grouping, project or date is saved per installation. The earlier project toggle maps to project or date when set. Selection tracks stable notification IDs, a range anchor and a focused row. Range selection skips requests and collapsed rows. The menu captures the displayed selection and checks it again before acting. Grouping changes keep selected IDs. Hidden or expired rows leave a multi-selection. Row actions use only the retained IDs and issue requests of at most 500 IDs. A local unread flag overrides the grouped bell display without changing device replay. Deletion removes the matching card from active links and keeps other turns, requests and peer histories intact. DesktopWorkspace.swift hosts the inbox and the existing controllers’ content views in one AppKit window. The macOS menu bar and toolbar copy current device and agent commands from the status menu. The status menu uses the desktop's grouping, filter, inbox and open page commands. The Dock gets a populated copy when it opens and provides Quit itself. Grouped shortcuts keep the IDs present at opening. History actions keep the selected host’s unread IDs or the history revision, so a later arrival cannot be swept into the same action. Each desktop has its own toolbar identifier so AppKit cannot synchronize temporary page controls to another instance. DesktopSettings.swift presents a grouped form in the same window using the live preference commands. The application presents confirmations as attached sheets. Only its desktop process can request a Dock icon. InboxImages.swift decodes bounded local thumbnails off the main thread for trusted notifications. InboxDictation.swift uses an on-device speech request bound to the selected card. Transcription changes the draft only. Paired boards keep their native audio path.

InboxKeyboard.swift routes events in the inbox window. The active desktop page, attached sheets, text editor and pane determine which shortcuts are available. Navigation and menu actions share the selection model and revalidate notification IDs. A weak anchor locates the detail scroll view. Sending by keyboard requires the editable reply view, matching focused card and draft, committed input and a valid text reply. Search uses the system field editor. Other pages retain their own responders.

## Device notification history

The Mac menu keeps the latest message per conversation. A separate in-memory window keeps the ten most recent notification UUIDs for Passport 0.3.48+ and Waveshare 0.3.36+. A message in both views shares one read flag. Reading an older turn cannot mark a newer turn read. The board keeps its own ten cards in RAM, newest first by receipt time and sequence. The [device protocol](protocol.md) describes silent replay, read synchronization and dismissal.

Home shows the unread count and opens the newest unread message, falling back to the newest card. Opening Details or displaying the same summary continuously for two seconds marks that message read in place. A card change, leaving the list, sleep or an approval interrupts the interval. A replay that changes the visible card's index preserves the timer for that UUID. During an approval or voice reply the board defers the latest live arrival. Silent replay and duplicate deliveries do not take focus.

## Codex desktop startup

The default Mac installation registers a bundled LaunchAgent through `SMAppService` when both launch at login and desktop sync are enabled. The same executable handles `--prepare-codex-login` before AppKit starts. It checks the main login item and delegates to `configure-codex-dock.js prepare-login` to restore the managed shim in the user's GUI environment. The bell still handles app relocation, legacy migration and normal startup. Disabling either option or uninstalling unregisters the agent.

A matching live proxy and child PID pair identifies a connection. A direct stdio app server under the selected desktop bundle indicates a missed connection. Command-line tools and the bell's own hook checks do not trigger a restart reminder. See [desktop sync](menu-and-updates.md#codex).

## Codex voice preview

Passport 0.3.49+ and Waveshare 0.3.36+ negotiate session replies. A confirmed recording continues the original Codex thread at its current end, even from a read or earlier completion. Each confirmation has a fresh attempt ID. Older boards retain the single-use local offer. Opening, reading or restoring a card never submits a turn.

While voice is enabled, the daemon stores eligible Codex mappings for its ten-message window in an owner-only file, `codex-voice-history.json`. It includes conversation and source metadata, timestamps, read state and up to 128 recent attempt IDs. It excludes audio, notification bodies and account keys. Disabling voice removes the file. The menu handoff alone cannot grant reply authority. Restored cards may have a generic title when the original text is unavailable.

The paired Mac resolves the notification UUID to a local Codex thread. The local-only release ignores earlier peer consent, skips persisted remote routes and suppresses voice offers on forwarded notifications. A hook identifying a different host also loses its local offer. A matching host name cannot grant reply access to a Tailnet peer. Notification delivery and approval grants are independent of voice support.

Passport 0.3.50+ and Waveshare 0.3.36+ negotiate hold-to-talk for each eligible card. The audio task samples at 16 kHz and produces 8 kHz IMA ADPCM in a bounded ring buffer. The UI sends ordered 1024-byte blocks to the paired Mac while the button is held. Release commits the last block after a minimum length and signal check. Only a final block permits a local Codex turn. A full buffer aborts the recording. Legacy links retain six-second G.711 μ-law recording and separate confirmation. See the [voice design and device references](passport-voice.md). The source computer builds an in-memory WAV for the Codex app-server. It checks the thread ID at `thread/read` and `thread/resume`, requires an idle session and audio-capable model, and rejects a changed model or last turn during validation. Only `turn/start` on that thread is allowed, in read-only mode. It never retries the recording automatically.

If resume explicitly reports an active writer before submission, the daemon checks the local Codex Desktop bridges over Unix sockets in an owner-only directory. Only the bridge reporting the exact loaded, idle thread with direct input enabled, the same model and the same completed last turn can receive audio. It issues a read-only turn on that thread and keeps its private RPC responses out of the desktop stream. The desktop owns the turn after acceptance. No handoff occurs after an ambiguous submission or for a peer reply.

When Show Details is enabled, each board advertises `voiceRefresh` in the USB hello when a lost USB link disabled a previous reply. The host verifies the challenge and checks the original device, local offer, active transport, read state and eligibility before returning `voice-ready` with only the notification ID. The board restores only an offline offer for that ID and channel. Recovery does not create another card, start the microphone or send audio. Disabling Show Details blocks the reader, recording and voice recovery locally. The host still manages its notification history and authorization.

On Passport, the [ES8311 capture sequence](https://github.com/espressif/esp-adf/blob/master/components/esp_codec_dev/device/es8311/es8311.c) clears the ADC serial output mute bit while recording. Playback keeps this output muted. A local level meter uses the captured signal and silent recordings return to preparation without uploading. The Codex completion hook may arrive just before the preceding turn closes. The new local card can display Reply immediately. The host still rejects audio while another submission for the same thread is active.

## Microphone capture on the two boards

The audio worker owns the clock pins for both recording and playback. Passport reads two 16-bit slots on I²S0. Waveshare reads two 32-bit slots on I²S1 and takes the high 16 bits of each [ES7210](https://files.waveshare.com/wiki/common/ES7210_DS.pdf#page=15) word. Each read is 512 bytes. The worker discards the first 80 ms, selects an active channel by dynamic range and keeps it while it still varies. A symmetric 47-tap half-band filter runs across read boundaries before each 2:1 reduction. Channel changes clear its history. Each recording starts with empty history.

To check for regular gaps before filtering, the USB log reports the selected slot and the percentage of input energy in the two strongest positions of a repeating 16-frame group. Compare this with the decoded 8 kHz waveform and the response in the original thread. A periodic tone can also concentrate energy in a few positions. The diagnostic contains no audio samples and does not suppress a recording.

Passport starts the audio worker before the radios, including on a muted boot. The task waits for a cue or a recording request. Its 8 KiB workspace holds either the prepared notification sound or the first eight audio blocks. The worker finishes playback before changing uses. Both the capture loop and the UI use aligned blocks, so even a six-second legacy clip can span the workspace and one heap extension. To leave room for the display, DMA and active links, recording requires 22,000 bytes of free heap and limits the extension to the smaller of the remaining budget and the largest block minus 2,048 bytes. The USB startup diagnostic reports the free heap, largest block and chosen buffer size. Once capture has stopped, the UI clears both areas before returning ownership. The next tone is synthesized again.
