# SmartReminder event model and adapters

[简体中文](event-architecture.zh.md) · **Host implementation and design** · 2026-12-29

The host uses the same event model for **Codex CLI and desktop, Claude Code, DeepSeek dsh, WorkBuddy and Antigravity**. The default path keeps existing hook definitions, trust settings and native replies. macOS users may opt into [fast notices](menu-and-updates.md#fast-notices) or [Antigravity progress](antigravity-performance.md) separately. There is no general OS notification listener.

The [registry](../host/agent-adapters.js) supplies the native names for installation and detection, and limits the actions for each channel. [Command hooks](../host/command-hooks.js) handle the shared input format. The [Codex bridge](../host/codex-approval-proxy.js), [WorkBuddy monitor](../host/workbuddy.js) and [Antigravity parser](../host/antigravity.js) retain their protocol-specific checks. Each adapter emits [private events](../host/event-model.js) at the point where the native input is understood. The existing service owns card delivery and deadlines.

For standard built-in command notices, the hook posts directly to `/notify`. Only connection refusal triggers the normal startup checks and one retry. An ambiguous disconnect never resends the message. Interactive hooks still check readiness. Manual commands with custom agent names continue to use their existing stdout protocol. They cannot register desktop channels or enable voice. The legacy HTTP routes do not accept new event envelopes or response handles.

The compatibility baseline includes release `v0.6.18`, main at `b3ca60a`, AI Passport 0.3.64 and Waveshare 0.3.48. Main adds Linux supervision, Antigravity and Codex startup changes while still reporting service version 0.6.18. **Select a path by demonstrated capability.** Standard installations keep their existing hook commands, public APIs and board firmware.

## 1. Event flow

```mermaid
flowchart LR
    A["Command hooks"] --> B["Source adapters"]
    C["Codex desktop bridge"] --> B
    D["WorkBuddy monitor"] --> B
    B --> E["Event handling in the existing daemon"]
    E --> F["Progress and timers"]
    F -->|"Still waiting"| G["Notifications"]
    E --> G
    E --> H["Pending requests"]
    G --> I["Existing Hub and Tailnet delivery"]
    H --> I
    I --> J["Bell, AI Passport, Waveshare"]
    J -->|"Read or dismiss"| G
    J -->|"User action"| K["Validate and claim the request"]
    K -->|"Recheck the original request"| B
```

One adapter can span processes. The command hook owns stdout. The desktop bridge owns its RPC or thread writer. The daemon owns cards and deadlines. The return arrow uses only the registered original channel. No additional daemon, message broker, event database or per-agent service is needed.

| Responsibility | Boundary |
|---|---|
| Installation and discovery | A built-in registry describes entry points, events, capability ceilings and ownership of settings. Keep detection, installation, trust checks, repair and removal outside event handling. |
| Intake and conversion | Filter sensitive fields at the source, check the native contract and emit zero or more ordered events per input. Keep tool names, client version differences and response formats inside the adapter. |
| Event handling | Reuse the daemon for source policy, deduplication, concurrency, timers and routing. Pure transformations can replay sanitized fixtures without real actions. |
| Presentation and delivery | Existing Hub, Tailnet, menu and device capabilities determine the output. Adding an agent should require no changes to either firmware or to each transport. |
| Return path | The owner holds a non-serializable responder, original option values and cancellation signal. Only that owner can translate a valid action into one native answer. |

A new source needs detection, conversion and fixtures. Add configuration management for managed installations, start and stop for monitors, and response and cancellation for interactive sources. Start with reviewed, bundled adapters. Future OS, generic CLI and webhook sources default to read-only notifications with separate authorization and rate limits. Disable OS mirroring by default for directly connected apps.

### Minimal adapter contract

| Operation | Input → output | Constraint |
|---|---|---|
| `probe` | Installation location and client capabilities → available entry points, ownership and trust status | Read only. Distinguish unknown from disabled. Never grant trust. |
| `normalize` | Filtered input and configuration snapshot → ordered events and an optional private responder | Distinguish ignored, unsupported and malformed inputs. Enrich at the source first. Conversion performs no file reads or dispatch. |
| `manage`, `watch` | Explicit configuration or lifecycle action → change result or stoppable subscription | Manage only owned entries. Disabling stops new work. Existing requests finish under their original policies. |
| `respond`, `cancel` | Original responder plus verified action or close reason → written, unsent or unknown | Allow one valid submission per handle. Release this instance only. Cancellation cannot synthesize a reply. |

A source reporting build completion emits a single `notice` through `normalize`. It can omit the optional operations. A future approval API requires a separate intent and responder. Older notices cannot acquire approval rights retroactively.

## 2. Internal model v1

### Four event types and two classes of user action

| Event | Minimum content | Effect |
|---|---|---|
| `activity` | Phase `model.start/end`, `tool.start/end` or `turn.end`, correlation identifiers, tool category and wait hint as needed | Update timers only. A still-valid expired timer may produce a tentative reminder. |
| `notice` | `kind` of `done/input/idle/info/test`, title, optional detail and reason | Produce the existing notification. An `input` reminder can direct the user to the computer. It grants no answer rights. |
| `request` | Intent, prompt, allowed actions, optional display options, remaining time and internal reference | Create a pending card. Handoff may be the only action. Keep native prompts available. |
| `close` | Matching request reference and reason such as answered at origin, cancelled, expired or disconnected | Retire the matching pending card and timer. Repeated closure is harmless. |

**Message actions** read, dismiss or explicitly reply to a notification by card UUID. **Request actions** approve, deny, hand off, choose an option or submit an eligible custom answer on a live request. Validate the two separately. Dismissing a notification cannot grant a command. Choice indices and speech cannot authorize permissions. Keep pairing, keys, Wi-Fi, firmware, accounts and service management on dedicated interfaces.

### Fields and identity

| Field | Owner | Rule |
|---|---|---|
| `v, type, eventId` | Built-in intake | Version, event type and occurrence identity. A retry keeps its ID. Different events from one input get different ordinals. |
| `source` | Receiving channel | `agent, channel, scope`. Distinguish installation, forwarded source, verified peer and bridge generation. A display hostname grants no local rights. |
| `context` | Source adapter | Optional `sessionId, turnId, itemId, toolId` and display fields `host, project, conversation`. Missing IDs may permit display. Never guess a reply destination. |
| `payload` | Type-specific converter | Allow only fields for this type. Preserve user text, localize system hints under existing preferences and pass legacy wording through. |
| `receivedAt, sequence` | Receiving daemon | Local receipt time and stable order. Preserve original card time, sequence and UUID across forwarding and replay. Use a monotonic clock for local intervals and deduct elapsed time. |
| `requestRef, cardId, attemptId` | Runtime, as needed | Refer to a live request, an existing card UUID and one explicit reply attempt respectively. Reuse existing mappings without adding fields to every frame. |

An example normalized record inside the daemon uses synthetic IDs. There are no command arguments, file contents or return addresses.

```json
{
  "v": 1,
  "type": "activity",
  "eventId": "00000000-0000-4000-8000-000000000000.42",
  "source": {"agent": "antigravity", "channel": "hook", "scope": "antigravity"},
  "context": {"host": "demo", "sessionId": "s7", "toolId": "t9", "stableToolId": true},
  "payload": {"phase": "tool.end"},
  "receivedAt": 1770000000000,
  "sequence": 42
}
```

**Three different relationships**

- Deduplicate events by source scope and event ID. Treat separate legacy hook invocations without stable IDs independently. Never collapse by similar text, time or project name. Sources with reliable native IDs can apply their existing duplicate rules.
- Keep display grouping by host, project, session ID and the existing title fallback. One group can contain multiple cards. An approval and several questions can coexist in one thread. Never route answers by group key.
- Match pending work by scope, typed native ID and request instance. A resolved RPC ID can be reused. Async questions additionally identify the thread, turn, item and question index. A command hook binds to the waiting invocation.

v1 stays internal. Optional additions preserve existing meanings. An unknown major version, intent or grant scope cannot trigger an action. Retain legacy arguments, responses, errors, timeouts and disconnect semantics. A new producer cannot claim Codex reply rights by sending an `agent` name, local hostname or capability flag.

### Requests and actions

| Intent | Possible actions | Data retained at origin |
|---|---|---|
| `approval` | `allow / deny / handoff` | Original operation, exact scope, native decision set and mapping |
| `choice` | `choose(index) / handoff`, plus `answerVoice` for eligible async questions | Original option values, question identity, writer and turn guard |
| `form` | `choose(index)` for supported binary fields only, otherwise hand off | Field name, type and enum or boolean values |
| `nativeOnly` | `handoff` only | The native client owns all actions. With no pending request, emit only a `notice` |

For the legacy binary protocol, interpret `deny` as option 0 and `allow` as option 1 for a two-choice question. Reserve literal denial and approval for actual approval intent. Submit the original label without descriptions or display truncation. Hand off when a complete mapping is unavailable.

## 3. Reducing high-frequency hook cost

### Where the time goes

Local macOS arm64, Node 20.19.6, 50 samples per row, in milliseconds. The two groups used different parent processes. Compare within a group.

| Scenario | P50 | P95 |
|---|---:|---:|
| A · Empty Node process | 26.46 | 27.90 |
| A · Load the current main module | 40.05 | 42.64 |
| A · Codex permission hook returns immediately with desktop handling enabled | 39.94 | 43.87 |
| B · Codex Stop command | 52.34 | 55.65 |
| B · Antigravity pre-tool command | 53.07 | 55.77 |
| B · Pair of pre-tool and post-tool commands | 107.56 | 119.86 |
| B · Resident parsing and the same four loopback requests | 0.75 | 1.07 |

These estimates predate implementation. Group A interleaved isolated invocations. Group B used synthetic inputs, in-memory configuration and a mock daemon on a random loopback port. The resident control omits startup, configuration and session lookup. These results exclude real agent scheduling, hardware latency and total task duration. At the median, 100 fully serialized pairs would account for about 10.8 seconds. See the [measured launcher results](antigravity-performance.md).

At baseline, the [hook entry point](../host/agentreminder.js) loaded device, voice and network modules, queried the hostname on Mac and fetched full `/status` before posting. Removing that request leaves process startup costs. [Antigravity](../host/antigravity.js) observes both sides of tool and model calls, making it the first candidate. Occasional Stop events and approvals waiting for a human can keep their entry points.

### Standard and optional launch paths

1. **Keep the installed command.** Dispatch early and load daemon-only modules lazily. Preserve hook strings and trust. For known noninteractive paths, post directly when warm and use existing startup only on a definite failure to connect. Retain SSH forwarding, service handoff and update locks. Measure this step first.
2. **Offer a small progress command for Antigravity.** Startup still exceeded the budget, so the pilot builds a [Swift launcher](../host/AntigravityProgress.swift) with the Mac toolchain on opt-in. Each eligible invocation starts a small process, extracts an allowlist of fields, sends one local request and exits after acknowledgement. It skips Node startup, hostname probes, transcripts, SQLite, device enumeration and waiting for Tailnet. Linux keeps the existing runtime.
3. **Accelerate managed read-only notices.** A second [Swift launcher](../host/AgentNotices.swift) handles Stop from Codex, Claude Code, dsh and WorkBuddy and supported Notification events from Claude Code and dsh. It preserves the original session and project. When necessary it looks up Codex thread metadata read-only and uses the same bounded transcript slices or sessions index as the standard command. The [daemon](../host/agent-notices.js) receives only display fields. See the [notice checks and timings](#fast-notices).

| Input | Preferred route | Behavior to retain |
|---|---|---|
| Before and after a model call, start and successful end of a known ordinary tool | Small command to daemon `activity` | Send both edges, keep independent timers and stay silent for fast calls. |
| Before `run_command` | Keep the full hook initially | Already-allowed commands can still pass through review. Preserve the setting, original content, signed response check and return path. |
| Antigravity questions, review, errors, Stop or unknown input | Existing hook into the same converter | Retain error categories, preview filtering and cancellation. Either path must clear a timer set by the other. |
| Managed completion hooks for the other four agents, Claude Code and dsh Notification | Optional notice launcher, then the existing notice adapter | Never accept commands, tool arguments, decisions or reply addresses. Unsupported inputs go to the original command. |
| Desktop bridge and existing monitors | Call the adapter directly | Avoid another command. Assess authentication, payload exposure, failure and cancellation before adopting direct HTTP hooks. |

**Limit the small command to dispatch and extraction.** Share timer policy, wording, reminder eligibility and decisions. Compare both paths on identical fixtures. Use tool names only for classification. Exclude raw arguments, results, user prompts, reasoning, raw errors and environment variables from progress frames. Keep the project display name. For tool events without reliable call IDs, oversize input or uncertain formats, hand off before any side effect. Forward the buffered prefix and remaining stdin exactly once, in byte order, preserving exit status, stdout and cancellation without writing to disk.

Register one command per managed event. Classify tools inside that command and retain the existing wildcard matcher so end and failure signals still arrive. Measure the call mix and fast-path coverage. A workload dominated by `run_command` may see little of the gain measured on ordinary file reads. Consider a separate pre-command trial only when the service can atomically confirm review is off, settings are current and no side effect has occurred.

### Antigravity progress transport, failure and backpressure

The launcher uses a dedicated Unix domain socket in the same daemon. Accept progress only. Expose no approvals, voice, file reads or administrative actions. Follow the [existing short-path design](decision-log.md). Distinguish installations, check directory ownership and privacy, reject symlinks and verify peer identity. Keep the Hub session socket and menu token separate. Enable only for confirmed locally managed installations. SSH forwarding, nondefault destinations and ambiguous installations retain HTTP.

Both routes must reach the same timer registry for a source. Key by source scope, origin host, session, model or tool, and invocation ID. Exclude the transport name. The progress channel accepts only version, invocation identity, phase, tool category, session identity and necessary display metadata. The daemon checks current integration and `notify.idle` preferences and supplies local provenance. Preserve legacy timer matching for old input with just host and session without raising its trust. Disable invalidates existing timers. Re-enabling cannot replay them.

| Outcome | Per-invocation response |
|---|---|
| Applied or explicitly ignored under current policy | Finish. The acknowledgement describes local processing only. |
| Unsupported, explicitly unaccepted or failure before connection | Fall back to the original command once only when no effect occurred. Reuse existing startup and wait logic for an absent daemon. |
| Response lost after sending | Outcome unknown. Never resend through another channel or repeat an approval. Count anonymously. Future invocations may revert to the previous route. |
| Overload | Prioritize closures, cancellations, user decisions and end events. Shed new speculative timers first. Avoid a burst of fallback Node processes. |

Initial trial bounds are 4 KiB per progress frame, 512 wait timers and 4,096 exact redelivery entries for at most 60 seconds. The retry cache covers progress with stable IDs only. Keep pending requests separately. Start with a 50 ms progress acknowledgement budget and count timeouts as failures. On detected channel failure, cancel affected tentative reminders if an end signal may be missing. Uncorrelated failures can still cause false reminders. They must never produce an actionable grant.

**Timer example.** Tools A and B start in one thread. A succeeds after 100 ms. Remove only A. B can raise one “May need approval” reminder after its wait hint, clamped to 0–120 seconds, plus 15 seconds. Preserve the 120-second pre-model and 30-second post-model timers. A new model call or Stop clears this session. Disabling the integration clears the source. Duplicate starts cannot ring twice. Recheck the instance in timer callbacks. With reliable turn or call IDs, late starts cannot revive closed instances. Otherwise retain legacy observation order and acknowledge that missing events cannot be reconstructed.

## 4. Replies and compatibility

### Who can act

Intersect the source's capabilities, the individual request's actions, user preferences, channel authorization and current endpoint capabilities. Check on display and again at submission. Fall back to a binary choice, a read-only hint or the originating client under the existing rules. A “No” answer to a question does not deny a command.

1. **Register.** Bind the responder before displaying a pending card. Preserve the default 300 seconds, existing 5–3,600 second bounds and outer client timeouts. Reconnect with the remaining budget. Exclude targeted pairing requests from general actions.
2. **Compete.** The native window, bell, paired devices and authorized peers share a decision. Check instance, deadline and action in the daemon. The bridge rechecks the native request immediately before writing. An earlier native answer withdraws its matching card. Ignore late responses. A live menu works without a board.
3. **Finish.** Handoff, disconnect, timeout, native cancellation and no eligible recipient leave the decision to the original client. A hook with no decision prints nothing. Preserve native desktop ownership and the distinction between `resolved` and `cancel`. Closing a card means local processing ended. Direct the user to the original conversation when delivery is uncertain. Never automatically retry.
4. **Restart.** Preserve existing upgrade handoff, inbox views and bounded voice history. Do not persist live responders or replay user decisions. Restoring a view grants no authority.

**Example race.** Approval A and async question B share a thread. Desktop answers A first. The bridge closes only A. A subsequent Allow for A from Waveshare has no live match. AI Passport selects the second option for B. The daemon claims B with index 1. The bridge rechecks the thread and expected turn. A changed turn stops the send so the old answer cannot enter a new turn. If both boards answer B concurrently, the daemon accepts only the first valid submission.

### Per-source contracts

| Source | Preserve | Constraints |
|---|---|---|
| Codex CLI / Stop | Completion preview, title and directory fallback, recursive Stop guard, manual permission flow and independent trust checks | Defer to automatic review and desktop ownership. Keep CLI preference, desktop sync and voice consent independent. |
| Codex desktop | Native window first. Preserve command and file approvals, turn-only permissions, one-time tool consent, supported forms and synchronous questions | Incomplete permissions, login, hidden choices and unknown scopes stay on the computer. Preserve native decline and cancel distinctions. |
| Codex async questions | One pending card per eligible question. Return via the original writer with thread, turn and question identity. Retire on changed turn, closure or answer | Synchronous RPC returns the original label. Descriptions are display text. Only eligible async questions offer a custom voice answer. Keep these separate from post-completion replies. |
| Claude Code | PermissionRequest, Stop, matching notifications, binary single questions, version-dependent Elicitation and older notification fallback | Restore original boolean, enum and label values. Never submit multi-select, secret, complex or already answered prompts inadvertently. |
| DeepSeek dsh | Cordis, tool matcher, PreToolUse decision, Stop and input reminders | The Claude-compatible format has different capabilities. Questions stay read-only. |
| Antigravity | Shared App, CLI and IDE settings. Tool and model waits, errors, background work, cancellation, questions, review and top-level completion. Read at most 64 KiB from the allowed current log tail | Native questions stay read-only. Command review defaults off. Require a complete display, verify the response for this invocation and command, and recheck consent before submission. Elapsed time grants nothing. |
| WorkBuddy | Stop completion. When enabled, examine changed audit records every second. Deduplicate by session, request and tool call. Skip old, settled and pre-enable records | Omit command arguments. Leave decisions in WorkBuddy. |
| Tests and future generic sources | Read-only test notifications, local tests without Tailnet and targeted sound checks outside history | No native impersonation, inferred approvals, text-derived reply targets or simulated clicks. |

**Replies must stay in the original conversation.** The daemon resolves a confirmed local Codex completion by notification UUID. Preserve voice consent, board eligibility, single-use legacy uploads, modern attempt IDs, concurrency guards, original writer and idle checks. Report busy, changed or unavailable originals. Never create, fork or redirect to another thread. Peer voice stays disabled. A live async question uses its original bridge and expected turn. Receipt and read status never trigger a submission.

### Interfaces, clients and devices

| Combination | Compatibility contract |
|---|---|
| Old command or plugin → new service | Preserve `host/agentreminder.js`, installation paths, custom directories, plugins and existing trust. Keep `/notify`, `/approval`, `/interaction`, `/antigravity/event`, the `/inbox` family and `/status`. Preserve delivery counts, background 202, long polls and disconnect cancellation. |
| New intake → old service | Absent progress channel selects the old command. An explicit missing Antigravity endpoint permits immediate notification fallback only. Delayed alerts are unavailable. Never return an unverified command decision. |
| Mixed menu and firmware versions | Use negotiated, authenticated capabilities and existing frames. Keep ordinary approvals, legacy binary choices, read-only hints and handoff. The paired local picker supports 2–16 distinct choices, existing size guards and zero-based indices. Hiding Details on one board affects its voice entry points while retaining numbered choices. |
| Inbox, offline use and reconnect | Keep 100 menu groups. Silently replay ten UUIDs or ten groups by capability. Older wireless clients receive up to 20 unread cards. Preserve ordering, pacing, read state and dismissal scope. Menu clears use the snapshot at opening so arrivals survive. |
| Multiple devices and computers | One preferred valid link per board. Preserve BLE, Wi-Fi and USB failover, active Mac isolation and reconnect. Retain Tailnet authorization rechecks, revocation, outages, dismissal sync and local priority. Peers receive no local picker index or voice route. |
| Install, settings and recovery | Preserve bilingual preferences, hook ownership and trust, login startup, reopen confirmation, standalone plugins, optional Linux systemd and SSH forwarding. Retain pairing, network setup, sleep controls, firmware locks, offline help, upgrade handoff, repair and removal. |

**Compatibility detail.** The [protocol](protocol.md) now reflects the [Hub implementation](../host/agentreminder.js). Reading a card propagates to history-capable boards, preserves the card and stays local. Unified launchers and a desktop inbox are separate development branches outside this baseline. Allow entry point aliases and per-card view subscriptions. Keep desktop retention, drafts, dictation and text replies independent of the ten-card replay window.

## 5. Migration, validation and rollback

| Step | Allowed change | Gate |
|---|---|---|
| 0 · Baseline | Capture sanitized inputs, outputs and ordering in isolation | Cover the matrix below. Separate main-only features from released behavior. |
| 1 · Compare | Evaluate both transformations on a single input. Only the old path has side effects | After normalizing clock values and random IDs, explain all differences in cards, original values, deadlines, cancellation, language and output. No double send. |
| 2 · Switch one source | Move Antigravity progress first, then notices. Keep the old command | Measure lazy loading first. Evaluate the native path separately against the budget below. |
| 3 · Conditional trial | Replace only eligible high-frequency commands in an isolated installation. Leave Codex commands and custom settings alone | Cross-version use, rollback, damaged packages, failed upgrades and uninstall must pass. Keep the simpler path if gains are insufficient. |
| 4 · Interactive sources | Wrap existing responders one at a time. Migrate desktop questions and voice last | Verify each entry point independently. Never write, install or replay a real decision twice. No simultaneous firmware upgrade required. |

**Trial targets.** See the [local results and open checks](antigravity-performance.md). On the same host and input with the real command launch method, warm up 20 times and measure at least 500 pairs per configuration. Report individual and paired P50, P95, P99, child and daemon CPU, memory, process count, IPC count, failures and fallback rate. Target warm ordinary tool pairs at P95 ≤25 ms and at least 70% faster than the same-machine baseline. At most one request per event, zero Node launches, no routine disk writes and no sound on quick success. Also exercise cold starts, 100 serial calls, eight concurrent calls, large inputs, wake, service restart and a slow peer. Compare real task duration with integration disabled, current and proposed paths. Measure approval display latency separately, excluding human response time.

| Test group | Minimum counterexamples and pass criteria | Reuse |
|---|---|---|
| Progress | Same session on two hosts, parallel same-name calls, reordering, timer boundaries, disable, errors, lost acknowledgement and capacity. No stale timers when mixing paths | [Antigravity](../host/test/antigravity.test.js), [WorkBuddy](../host/test/workbuddy.test.js) |
| Decisions | Native window, menu and both boards race. Revoke, expire, disconnect, reuse IDs and interleave questions with approvals. Test without a device. At most one native result per request | [Flow](../host/test/flow.test.js), [Bridge](../host/test/codex-approval-proxy.test.js), [Hub](../host/test/smartreminder.test.js) |
| Conversations | Busy or changed, explicit rejection, uncertain send, reply after read, older board and restart. Zero misroutes or automatic retries | [Voice](../host/test/codex-voice.test.js), [Original writer](../host/test/voice-desktop.test.js) |
| Hardware and network | Zero, one or two devices, mixed firmware, Mac switch, replay, clear snapshot and peer revocation. Check model-specific buttons, touch, sound and prompts | [Bluetooth](../host/test/bluetooth.test.js), [Wi-Fi](../host/test/wifi.test.js), [Tailnet](../host/test/tailnet.test.js) |
| Installation and recovery | Trusted commands, same-name user hooks, long paths, languages, damaged settings, cancelled upgrade, Linux and SSH. No trust expansion or lost settings | [Install](../host/test/install.test.js), [Trust](../host/test/codex-hooks.test.js), [Migration](../host/test/migration.sh), [Linux](../host/test/linux-service.test.js) |

**Rollback.** Block rollout on any misroute, duplicate decision, unintended grant, exposure of sensitive fields or lost feature. Disable the new route per source. Existing owners finish pending work or hand it back. The launch path must detect missing components before execution and invoke the old command. Before downgrade, restore only unmodified entries managed by this installation. Preserve later user edits. Recheck trust, startup, pairing, notifications and one real interaction after rollback. Metrics may include only source and event categories, duration, counts and result codes. Exclude text, paths, thread IDs, tokens and audio.

Local checks cover part of this matrix. Future merges or releases still require the [full checklist](release-checklist.md), including bilingual help, a normal upgrade on a real Mac and service-driven firmware upgrades from the bell on both physical models, one at a time.

<a id="checks"></a>
## 6. Local compatibility and timing checks · 2026-12-28

The [cross-version suite](../host/test/agent-upgrade.js) compares release `51ae423`, main `b3ca60a` and this branch. It checks generated commands, matchers, order and timeouts with both Claude version profiles. Each of the 61 command cases compares HTTP payloads and native stdout in English and Simplified Chinese, including manual commands. The comparison allows the existing AgentReminder to SmartReminder rename in two stock messages. Six muted notifications and twelve hooks with integrations paused made no requests and wrote no answers on all three hosts.

Both previous services also ran with current hooks and vice versa. Separate cases compare 18 desktop requests and questions, WorkBuddy audit notices and [3,688 Antigravity input and setting combinations](../host/test/antigravity-upgrade.js).

The [concurrency check](../host/test/flow.test.js) sends five sources with the same host, project and session ID. Two successive notices share one menu row. Clearing it leaves four requests independently answerable. [Board simulations](../host/test/smartreminder.test.js) exercise both models as the first responder. [Desktop tests](../host/test/codex-approval-proxy.test.js) cover native cancellation, ID reuse, late answers and distinct writers.

On macOS, 250 host tests and seven cross-version tests passed on Node 22. A subset of 182 tests passed on Node 24 on the same Mac. This leaves a native Linux run open. The unmodified release tests on Node 20 reproduced the [pilot baseline](antigravity-performance.md) with 191 of 194 passing. Two tests expected the old brand and one expected a list without Antigravity. All three passed after updating just those expectations in a separate test copy.

The macOS menu and AppKit checks, package verification and isolated source, archive and download installations passed. The [migration suite](../host/test/migration.sh) exercised historical installers, cancellation, rollback, a damaged update chunk, Chinese language retention and an existing pairing. It used isolated state, simulated downloads and a stub for app launch. The running user installation and physical devices were untouched.

### Completion commands

The [Stop benchmark](../host/tools/benchmark-agent-notices.py) alternated the first launcher in each pair, comparing the Antigravity-only pilot (`1b785b5`) with the all-agent package (`0c5346a`). Both used the generated shell commands and isolated real daemons on one M3 Max Mac running macOS 27.3.1 and Node 20.19.6. Each side ran 20 warm-ups and 500 measured launches per agent. All 4,000 timed launches returned the expected inbox entry, checked outside the timing interval. Inputs were synthetic. Times in milliseconds cover command launch through exit.

| Stop | Pilot P50 | All agents P50 | Pilot P95 | All agents P95 |
| --- | ---: | ---: | ---: | ---: |
| Codex CLI | 43.23 | 39.97 | 47.99 | 44.16 |
| Claude Code | 42.62 | 39.43 | 45.00 | 41.57 |
| DeepSeek dsh | 43.23 | 39.95 | 62.21 | 59.26 |
| WorkBuddy | 42.41 | 39.27 | 44.03 | 40.73 |

Direct notification posting alone left median latency almost unchanged. The final package also overlaps the Mac name lookup with startup and skips unrelated parsers. Median savings were 3.14–3.28 ms. Every Stop in that comparison launched Node.

### Antigravity after adding the other adapters

The [progress benchmark](../host/tools/benchmark-antigravity.py) alternated two installations in the same mode. Each side warmed up for 20 pairs and measured 500 pairs of `read_file` hooks. Each cell gives milliseconds before and after the change. The last column counts pairs where the candidate was faster.

| Reference and mode | P50 | P95 | P99 | Faster |
| --- | ---: | ---: | ---: | ---: |
| Main `b3ca60a`, default | 90.174 → 79.665 | 123.350 → 112.441 | 201.108 → 171.034 | 492/500 |
| Pilot `1b785b5`, default | 84.858 → 79.739 | 90.464 → 84.837 | 95.885 → 90.267 | 496/500 |
| Pilot `1b785b5`, opt-in fast path | 16.498 → 16.524 | 17.623 → 17.866 | 18.992 → 20.157 | 241/500 |

The fast path acknowledged all 1,000 events with no Node fallback or status query. Its P95 rose by 0.243 ms and stayed below the 25 ms target. Each default run used 1,000 Node hooks and the candidate made no status queries. The default path still exceeds the target. Timing varied across runs. In separate candidate runs the default P95 reached 157.978 ms and the fast path recorded 15.396 and 17.960 ms. A separate test denied 100 simulated command approvals. P95 from launch until the menu API returned the pending request was 47.404 ms, excluding human response. No command was executed.

The [17 measurement records](benchmarks/agent-adapters-2026-12-28.jsonl) include exploratory runs and the interleaved comparisons. Both tables use candidate `0c5346a`. Comparing its packaged files with `4c2aa39` found only the Codex desktop bridge had changed, outside the timed commands. The tests measure local hook overhead. They exclude model execution, physical display and audio, and a live upgrade.

To reproduce, point `main`, `pilot` and `candidate` at separate checkouts or extracted trees containing `host/`. Run the following from a checkout with the updated benchmark scripts on macOS. Both sides of a fast comparison must support the opt-in launcher.

```sh
python3 host/tools/benchmark-agent-notices.py --before "$pilot" --after "$candidate"
python3 host/tools/benchmark-antigravity.py --compare-root "$main" --root "$candidate"
python3 host/tools/benchmark-antigravity.py --compare-root "$pilot" --root "$candidate"
python3 host/tools/benchmark-antigravity.py --compare-root "$pilot" --root "$candidate" --fast
```

<a id="fast-notices"></a>
## 7. Fast notices on macOS

[Enable or restore each agent separately](menu-and-updates.md#fast-notices). The switch only edits recognizable command strings belonging to this installation. It preserves matcher groups, timeouts, interpreter paths, hook positions, unrelated settings and file permissions. The changed Codex Stop definition may need review in Codex. SmartReminder never grants trust. A standard reinstall keeps the selected mode. Roll back each agent before downgrading.

The shared notice binary uses its own private local socket. The launcher reads session metadata in the calling profile. A bounded frame carries the display title, project basename, session ID, at most 400 UTF-16 units of preview and the event's display metadata. Verification URLs are omitted from the message preview. The [service](../host/agent-notices.js) validates the frame, rechecks current preferences and runs the standard notice converter. An unrecognized input, changed Mac name or unavailable endpoint can use the original command. A lost acknowledgement after a complete send never triggers replay. Receipt confirms local handling only.

The [notice tests](../host/test/agent-notices.test.js) compare the original and native commands with Node disabled on the expected fast path. They cover both languages, local title lookups, preference changes, mixed approvals, concurrent delivery, replay, service restart, launcher damage and mode restoration. The [upgrade tests](../host/test/agent-upgrade.js) also run cached commands with historical services. The desktop bridge, WorkBuddy audit monitor, interactive hooks and standalone plugins retain their original paths.

### Measured command costs

On the same M3 Max Mac with macOS 27.3.1 and Node 20.19.6, the [benchmark](../host/tools/benchmark-agent-notices.py) compared the previous unified host (`d930690`) with the extracted package (`09a1381` · SHA-256 prefix `ab6e27b4fb8e`) using two isolated daemons. Each side warmed up 20 times and ran 500 timed commands per scenario. The command that ran first alternated within each pair. All inputs were synthetic. The two Notification cases used `agent_needs_input`. The last two Stop cases omitted the explicit title and used a temporary database or transcript.

Times below are milliseconds before and after opting in. Wall time covers the installed shell command through process exit. Child CPU includes user and system time for the command and its children. The benchmark checked the expected inbox entry, empty approval list, silent command output and actual transport counts outside the timed interval.

| Scenario | P50 | P95 | P99 | Mean child CPU |
| --- | ---: | ---: | ---: | ---: |
| Codex Stop | 39.736 → 9.502 | 42.695 → 10.684 | 46.800 → 11.615 | 38.751 → 5.636 |
| Claude Code Stop | 39.740 → 9.539 | 45.128 → 10.913 | 47.803 → 11.571 | 39.238 → 5.677 |
| DeepSeek dsh Stop | 41.480 → 9.844 | 47.092 → 11.192 | 48.407 → 11.654 | 40.919 → 5.885 |
| WorkBuddy Stop | 42.369 → 9.848 | 46.285 → 11.004 | 47.647 → 11.768 | 40.930 → 5.881 |
| Claude Code Notification | 39.293 → 9.230 | 40.432 → 10.108 | 43.188 → 11.697 | 38.118 → 5.503 |
| DeepSeek dsh Notification | 39.354 → 9.222 | 41.475 → 10.068 | 43.803 → 10.576 | 38.242 → 5.490 |
| Codex SQLite lookup | 43.314 → 10.332 | 46.082 → 11.326 | 47.745 → 12.229 | 40.919 → 6.169 |
| Claude Code transcript lookup | 44.101 → 10.106 | 47.427 → 11.195 | 48.091 → 11.759 | 42.125 → 6.030 |

The candidate was faster in 4,000 of 4,000 pairs. Each candidate launch received exactly one socket acknowledgement, with no HTTP fallback. Each baseline used one HTTP notification. Across the eight cases, P95 fell 75.0–76.4% and mean child CPU fell 84.9–85.7%. Mean daemon CPU, including the inbox verification request, ranged from 0.710 to 1.057 ms per call across both sides. These are local hook results. They exclude the initial Swift build, model execution, app scheduling and delivery to a physical device.

### Default commands and fallback

A separate comparison kept standard commands on both `d930690` and `9df6c70`. All 8,000 timed launches used HTTP exactly once. Across scenarios P50 increased by 0.014–0.134 ms. P95 changes ranged from −0.236 to +0.513 ms, with the largest increase on WorkBuddy Stop. Different runs saw different absolute baselines. Use only the paired values within each run to compare paths.

The launcher accepts up to 512 KiB of input and 4,096 bytes in a local frame. Oversize inputs and unknown notification types use the original command and can incur additional startup cost.

| Scenario | P50 | P95 | P99 | Mean child CPU |
| --- | ---: | ---: | ---: | ---: |
| Claude Code Stop, small | 39.616 → 9.555 | 46.024 → 10.929 | 47.681 → 11.529 | 39.494 → 5.675 |
| Claude Code Stop, +256 KiB | 43.368 → 12.424 | 51.671 → 16.930 | 54.514 → 20.166 | 43.351 → 8.069 |
| Claude Code Stop, +640 KiB | 52.208 → 57.866 | 55.057 → 61.100 | 56.008 → 63.557 | 48.666 → 52.503 |
| dsh, unknown Notification | 43.544 → 47.722 | 49.589 → 53.875 | 51.616 → 55.080 | 42.018 → 45.110 |

Each row uses another 500 pairs after 20 warm-ups. The first two accepted all 1,000 candidate events through the socket. The last two used the Node fallback exactly once per event. The padding is an unused input field. P95 rose by 6.043 ms for the 640 KiB case and 4.286 ms for the unknown type. The last two rows show why an agent with frequent unsupported payloads can benefit from keeping the default.

### Daemon memory

In the first input-size comparison with `9df6c70`, mean service CPU including each inbox check ranged from 0.831 to 1.172 ms per call. The final resident memory snapshots differed by about 33 MiB. To check for accumulating state, a separate run sent 50,000 synthetic Stop notices to each of three isolated daemons. Both candidate services had fast notices enabled. This test bypassed command launch, used one persistent connection for each HTTP stream and a new connection per socket event. It verified acknowledgement counts, no pending approvals and the exact 100 most recent session IDs at each nonzero checkpoint.

Values below are MiB after two forced garbage collections per checkpoint. The measured JavaScript heap did not grow steadily after 5,000 events. RSS includes runtime and native allocations. The socket service used about 4 MiB more RSS than the original at the last checkpoint. This run cannot establish a long-term memory bound.

| Service and route | Heap at 5k | Heap at 20k | Heap at 50k | RSS at 50k |
| --- | ---: | ---: | ---: | ---: |
| Previous HTTP | 5.33 | 5.24 | 5.28 | 74.94 |
| Candidate HTTP | 5.48 | 5.37 | 5.40 | 75.48 |
| Candidate socket | 5.55 | 5.28 | 5.33 | 78.98 |

### Compatibility checks

- Final code `1b20737` passed 262 host tests and eight cross-version tests on Node 22.17.0 with no skips. The first candidate `9df6c70` passed 261 host tests and eight cross-version tests on the same runtime. It also passed a 193-test subset on Node 24.22.3 on macOS, including the Linux service tests. Native Linux execution remains unverified.
- The unmodified Node 20 release suite again passed 191 of 194. Two checks require the previous brand and one expects a list without Antigravity. Updating only these expectations in a separate test copy passed the three checks.
- The notice tests compared 28 inputs in both languages and delivered each of the six hook types through the real daemon to two simulated board profiles. Both received matching cards from the standard and fast paths. Unpaired links gained no voice capability. Only local Codex completions retained a reply target for the original session.
- In a temporary installation, an in-place replacement of `d930690` preserved its existing Antigravity executable, proof and hook definitions. The six new notice commands worked alongside it. Restoring each agent returned all four configuration files to their original bytes.
- In an isolated profile, Codex CLI 0.178.0 reported a changed Stop hash and an unchanged PermissionRequest hash via `hooks/list`. Both definitions remained untrusted throughout. Restoring the standard command restored the original hash. Claude Code 2.1.358 was detected with Elicitation support. Its diagnostic reported the same unavailable keychain before and after the switch in the isolated environment. Login was untested. Both clients' settings matched their original bytes after rollback. No live model, user trust grant, physical board or user installation was used.
- The [Antigravity benchmark](../host/tools/benchmark-antigravity.py) compared the two fast paths before and after sharing launcher code. For 500 pairs, P50 was 17.766 → 17.681 ms, P95 was 21.624 → 21.695 ms and P99 was 22.769 → 23.303 ms. Each side acknowledged 1,000 events with no Node fallback. One cold launch took 3.494 s including the existing reconnect wait. In 100 simulated denials, P95 to the pending request appearing in the menu API was 50.217 ms. No reviewed command ran.
- The complete macOS run on `9df6c70` included AppKit and isolated migration checks. Historical installers exercised cancellation, failed launch rollback, damaged download recovery, pairing and language retention. Downloads and launches were simulated. This build supplied the release-suite results, default command comparison, Antigravity timings and memory samples.
- After that run, testing found two cases where the shell could keep using Node. A restored binary could lack execute permission, or its modification time could be in the same second as the service descriptor. `09a1381` checks executability before reusing a launcher and compares modification times with the same whole-second precision as macOS `/bin/sh`. The recovered commands were tested with Node disabled. All 31 affected launcher and cross-version tests passed on Node 22. Node 24 passed 24 checks including the in-place pilot upgrade.
- While starting the input-size test, one newly compiled launcher exceeded the three-second installation check. It stopped before any hook edit or timing sample. The table uses the completed separate run. `1b20737` allows eight seconds for this installation check. A simulated 3.5-second first launch timed out with the old check and passed with the new one. An explicit check failure left the original settings intact. Comparing all 56 files of the final package (`3e0a2ab479dc`) with the timed package (`ab6e27b4fb8e`) found just the installation timeout and its comments in [the launcher manager](../host/hook-launcher.js) had changed. Routine commands, approval deadlines, service version and firmware versions stayed the same.
- The final package passed checksum checks for both models, source, archive and simulated download installations, and English and Chinese menu and CLI help checks. A short run repeated all eight notice scenarios against the extracted package with one socket acknowledgement per invocation. Node 24 passed 25 focused tests, including an isolated replacement of the earlier pilot. These checks do not replace a live upgrade or physical device acceptance.

### Measurement records

The [eight aggregate records](benchmarks/fast-notices-2026-12-29.jsonl) identify the package digest and reference revision for each run. The first `9df6c70` comparison also had 4,000 faster pairs out of 4,000. Its P95 reductions ranged from 70.8% to 76.2%. In its separate fallback run, the 640 KiB case added 5.613 ms at P95 and the unknown type added 3.595 ms. The main notice and fallback tables use the later `final_matrix` and `final_limits` records.

To reproduce these comparisons on macOS, set `before`, `first` and `after` to the extracted trees for `d930690`, `9df6c70` and `09a1381` respectively. Run the current scripts from this checkout. To check a newer package, point the candidate variables at its extracted directory.

```sh
python3 host/tools/benchmark-agent-notices.py --before "$before" --after "$after" --matrix --fast
python3 host/tools/benchmark-agent-notices.py --before "$before" --after "$first" --matrix
python3 host/tools/benchmark-agent-notices.py --before "$before" --after "$after" --limits --fast
python3 host/tools/benchmark-agent-notices.py --before "$before" --after "$first" --fast --memory --samples 50000
python3 host/tools/benchmark-antigravity.py --compare-root "$before" --root "$first" --fast
python3 host/tools/benchmark-antigravity.py --root "$first" --fast --lifecycle --pairs 100
```
