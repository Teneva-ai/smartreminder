# SmartReminder device lab

[简体中文](device-lab.zh.md) · [Feasibility and hardware](device-lab-research.md) · [Physical USB testing](device-lab-usb.md) · [Physical BLE with USB streaming](device-lab-radio.md) · [Waveshare BLE diagnosis](device-lab-ble.md) · [Acceptance record](#acceptance) · [Physical release checks](release-checklist.md)

Run the actual ESP32 application with a private SmartReminder host. Start with a virtual device. Inspect the panel, try an interaction, then add the stable steps and their observable outcomes to [accept.py](../tools/device-lab/accept.py). The program has no AI provider dependency. Neither the app nor the normal firmware loads the lab.

<a id="firmware-check"></a>

## Select the firmware check

The voice prompt scenario checks a complete four-character phrase in the notification title and the first line of its details, then verifies the matching read receipt. The simulated card is read-only. A real microphone, radio upload and reply to the original thread need separate hardware testing.

Use `bash host/tools/verify.sh plan` at the repository root. Run `bash host/tools/verify.sh lab` for isolated lab and browser tests. For a standalone C++ test edit use `bash host/tools/verify.sh native voice_pcm` with the selected test names. For a board-specific change, add `passport` or `wave` to the command below. Use both models for shared device, transport, build or simulator changes. The command sets up the lab automatically. Have a C++17 compiler and the prerequisites below available.

```sh
bash host/tools/verify.sh firmware
```

The command checks the lab and browser handlers, then builds three images per selected model. In the two-model run, `test boards` runs ordinary AI Passport `emu` and Waveshare `sim-hci` with virtual BLE. Waveshare starts at the app with adjusted virtual idle stacks. `test streams` runs both isolated USB test images over pseudo-terminals. Each USB screenshot must match its own independent panel capture. Only `streams` excludes the three BLE scenarios. `test radios` exercises both [combined streaming images](device-lab-radio.md) with virtual BLE, the same panel comparisons and the same S3 assist. The ordinary outputs also feed the native, Wi-Fi, font and size checks.

The local checks `verify --require-boards`, `verify --require-streams` and `verify --require-radios` require a fresh build of each exact profile and compare the checkout, current application, ELF, bootloader, partitions and build log. A SHA-256 digest covers tracked and untracked, non-ignored inputs under `firmware`, `host` and `tools/device-lab`. Local edits are allowed. Each new run must match its inputs. The runner uses `--only passport` or `--only wave` with a required profile for scoped evidence. Without that option both models remain mandatory. Partial suites never qualify. Cite the [previous result](release-checklist.md) for an unaffected model separately.

1. Explore UI or control changes on the affected virtual devices first. Add checks for the intended behavior and recovery. Keep the full before and after screens if a reviewed crop changes.
2. Require exit 0. On failure keep the **Firmware evidence** directory under `.runtime/device-lab/checks/`. Start with the earliest failing step in `boards/suite.html`, `streams/suite.html` or `radios/suite.html` or the console if setup failed. Use each run's `build.log`, `manifest.json`, `events.jsonl`, `result.json` and PNGs to reproduce it. After setup and unit checks, a failed profile leaves the other boards and transports running. Any failure still fails the command.
3. Fix the cause and rerun failed and affected checks. Never skip BLE, refresh expected hashes blindly, or accept a retry without understanding the failure. Record the failing and passing runs. If blocked, include the remaining failure and evidence.

[Branch pushes](../.github/workflows/firmware-push.yml) affecting firmware, the host link and pairing files, lab code or the check itself and [PR, main and manual verification](../.github/workflows/verify.yml) use the [same action](../.github/actions/firmware/action.yml). An open PR owns the checks. Reuse successful branch results on the same integration tree for the covered models. See the [selection rules](smartreminder-migration.md#github-actions). The job keeps each run's available evidence for seven days in a separate `device-lab-*` artifact, including on failure. Extract it and open `boards/suite.html`, `streams/suite.html` and `radios/suite.html`. Use `python3 tools/device-lab/lab.py verify PATH/boards/suite.json` and repeat with `PATH/streams/suite.json` and `PATH/radios/suite.json` for offline integrity checks with the matching baselines. The stricter local check also requires the original build outputs.

CI runs deterministic checks. The active agent inspects the latest run, implements repairs and repeats only the affected local and authorized PR checks. Record visual observations and physical checks separately. No physical devices are contacted by the firmware command.

The same command also checks both USB images with simulated battery gauges.
See `power.log` and `power/simulation.json` in the evidence directory.
It checks 0%, 67% and 100% in both Passport layouts and both Waveshare
charging states. Each screen must reject an incorrect percentage.
See the [USB guide](device-lab-usb.md) for a full sweep.

## First run

Use a Git checkout with Python 3.11 or 3.12, Node.js 20+, Git, curl and the normal PlatformIO build prerequisites. The dual-board check passed on Apple Silicon macOS with Python 3.12.5 and Node 20.19.6 and on Ubuntu 24.04 x86-64 with Python 3.12.16 and Node 22.23.5. The pinned Linux arm64 emulator kit remains untested. Initial setup and the first compile need network access. Run from the repository root.

```sh
python3 tools/device-lab/lab.py setup
.runtime/device-lab/venv/bin/python -m unittest discover -s tools/device-lab -v
python3 tools/device-lab/lab.py serve wave --backend sim-hci
```

Setup installs into `.runtime/device-lab`, including a Python virtual environment, ESP-EMU 1.7.0 and its matching co-simulation client. The CLI checks emulator and binding downloads against pinned SHA-256 values. PlatformIO caches SDK packages in its usual location. Set `PLATFORMIO` only to use an existing compatible executable.

Open the printed **Open** URL locally in Computer Use. Keep the fragment private. It grants control of this session. The page moves it to per-tab storage and removes it from the address bar. Do not share the URL or copy server output into a report.

1. Click **Pair over USB** and tap the middle confirmation label on the device. Wait for **USB · verified**.
2. Use **Send completion**, open Details, then compare the screen and unread count. Try **Ask for approval**. Holding or dragging off Allow must leave the request pending. A short tap can decide it.
3. Use **Ask a question**. Open the picker, advance to the second option, then confirm. Check both the answer and pending count. **Save PNG** preserves the current panel.
4. On a virtual BLE profile, choose **Use virtual BLE**, **Disconnect BLE**, **Send completion**, then **Use virtual BLE** again. The host detaches USB messaging before BLE. On the macOS `serial-ble` bench use **Use physical BLE**. The USB stream stays active. Open Alerts and inspect the replay.
5. **Reboot** retains device storage and the host and reconnects over USB. On a paired radio, **Reboot to BLE** tests recovery without a USB link. **New simulator** creates new flash and a new host. Stop the session with Ctrl-C before running a suite on that model.

`Run clock` advances in 250 ms steps. By default the virtual chip pauses between actions. The host uses wall time, including its five-minute request deadline. The serial bench runs continuously. The browser polls every 250 ms. **Rotate view** maps pointer coordinates back to the native panel. PNGs keep the native orientation.

If a pointer leaves a key label, even briefly, the page cancels the gesture. A changed frame or pending queue invalidates a pending click. For a drag on the Waveshare display, start in the body. Use the CLI to send a linear swipe across controls and test the firmware’s own cancellation. A browser cancellation alone does not exercise that driver.

## Agent commands

Set `SR_LAB_SESSION` in a second terminal to the identifier on the **Session** line, or use `--session RUN_ID`. An agent should use the ID from its own process. Example from an unpaired `wave` session with the normal layout and the clock paused.

```sh
export SR_LAB_SESSION='RUN_ID'
python3 tools/device-lab/lab.py action wave state
python3 tools/device-lab/lab.py action wave pair
python3 tools/device-lab/lab.py action wave tap '{"x":240,"y":56}'
python3 tools/device-lab/lab.py action wave question '{"prompt":"Choose a target","options":["Local","Staging","All"]}'
python3 tools/device-lab/lab.py action wave tap '{"x":240,"y":56}'
python3 tools/device-lab/lab.py action wave tap '{"x":390,"y":56}'
python3 tools/device-lab/lab.py action wave capture '{"name":"staging"}'
python3 tools/device-lab/lab.py action wave tap '{"x":240,"y":56}'
python3 tools/device-lab/lab.py action wave logs
```

Match the question's `result.id` and `result.session` against `state.host.results`. Expect `index=1` and `answer=Staging` with that ID absent from `state.host.pending`. The incoming `wire` event carries `decision=choice`. The host result for a choice contains the index and label. Only isolated test requests resolve. No shell command runs and no real agent thread receives a message. Use synthetic data only. The CLI prints JSON including the screenshot path for captured steps. `action BOARD url` prints the private URL if needed.

| Operation | Input and behavior |
| --- | --- |
| `state`, `logs`, `capture` | Current state, recent events or PNG. Optional capture `name` uses 1–64 letters, digits, underscores or hyphens. |
| `tap`, `hold`, `swipe` | Integer `x,y` from the upper left of the raw screen. For a drag also set `x2,y2`. Optional `ms` defaults to 180, 750 or 450 respectively. Ranges are 100–400, 600–3000 and 150–3000 ms. |
| `key` | `index` 0/1/2 and optional `ms` 100–3000. Passport uses three ADC levels. Virtual Waveshare uses BOOT/−, PWR and +. The Waveshare USB test image supports injected touch only. |
| `notify`, `approval`, `question` | Optional `title,detail`, `title,reason` or `prompt,options`. Use 2–16 choices of at most 80 characters. Defaults provide a ready-to-run test. |
| `pair`, `usb`, `detach`, `ble`, `disconnect` | Pair over USB, attach or detach the host USB link, connect or disconnect BLE. In combined profiles, `ble` enables advertising and blocks USB messages until reboot. `disconnect` drops GATT and pauses advertising. Pairing requires a separate tap. |
| `step`, `wait` | Advance virtual time or wait on the physical clock for 10–120000 `ms`. |
| `reboot`, `fresh`, `sync` | Restart, start over or request a complete USB refresh. Paired radios accept `{"link":"ble"}` with `reboot` to skip USB reconnection. Physical `fresh` requires `--reset-lab` and clears only the USB test settings and isolated host. |

Waveshare touch targets in the default layout are around `(90,56)`, `(240,56)` and `(390,56)`. Passport maps clicks or holds on the three visible labels to button presses. Use `(213,56)`, `(213,160)` and `(213,272)` in portrait or `(56,26)`, `(160,26)` and `(272,26)` in landscape. Body taps and swipes are rejected on this button-only model.

## Profiles and test runs

```sh
python3 tools/device-lab/lab.py test boards
python3 tools/device-lab/lab.py test streams
python3 tools/device-lab/lab.py test radios
python3 tools/device-lab/lab.py test all
python3 tools/device-lab/lab.py test passport
python3 tools/device-lab/lab.py test wave --backend sim-hci
python3 tools/device-lab/lab.py test wave --backend stream
python3 tools/device-lab/lab.py verify .runtime/device-lab/runs/RUN-suite.json
```

Start with **`test boards`** to build and test the ordinary applications in the first two rows, including virtual BLE. Waveshare uses a declared runtime assist. `test all` runs the ten virtual profiles. A single board still defaults to `emu`. `build BOARD` compiles only. `serve` and `test` compile by default, assemble a temporary flash and start the emulator. `--no-build` reuses an existing image and ELF. Never rely on it to test a source change. `release` uses checksum-verified repository bundles directly.

| Board and backend | What runs | BLE |
| --- | --- | --- |
| `passport emu` | Ordinary C3 build | Virtual GATT |
| `wave sim-hci` | Ordinary S3 image, direct app start, virtual loader sets idle stacks to 1536 bytes per core | Assisted virtual GATT |
| `wave emu` | Ordinary S3 build, Bluetooth off in temporary NVS | Blocked on this emulator |
| `wave hci` | S3 test-only idle stacks, 4096 bytes per core | Virtual GATT |
| `passport stream`, `wave stream` | USB test firmware over a pseudo-terminal, with independent SPI/QSPI comparisons | Both radios off |
| `passport stream-ble`, `wave stream-ble` | USB stream and injection in ESP-EMU with independent display checks | Virtual GATT, assisted on S3 |
| `passport serial-ble`, `wave serial-ble` | [Physical USB stream and input](device-lab-radio.md) with a private macOS host | Real CoreBluetooth and GATT |
| `passport serial`, `wave serial` | [Physical ESP32](device-lab-usb.md) on the named port, already running the matching test application. Always opt in separately. | Both radios off |
| `passport release`, `wave release` | Bundled applications with Bluetooth off in temporary NVS | No matching ELF |

Waveshare `sim-hci` and `stream-ble` overlay two stack-size constants only in simulated memory. Stack protection stays enabled. On restart it checks the saved flash for changes outside NVS and erased padding. It skips ROM and the bootloader and cannot validate original S3 stack headroom. Use `diagnose-ble` to reproduce the problem in a standalone Arduino sketch. See the [controls and findings](device-lab-ble.md).

`test wave --backend stock-hci` is a separate diagnostic that enables BLE on the ordinary build. It is expected to fail at the IDLE0 watchpoint with this emulator version. Recheck it when changing the emulator, SDK or task layout. Never hide a panic as a passing test.

Return codes are `0` for all applicable checks passing, `1` for execution or assertion failure and `2` for a partial suite. The known `wave emu` block makes `test all` partial. It is separate from `test boards`. `test all --allow-blocked-s3` permits exit zero for that block only. The JSON and HTML still say `partial`. Explicitly excluded scenarios do not count as passed. `verify` rechecks a completed non-failing suite and retains its partial exit code. It also checks assisted boot, overlay and NVS save records.

## Boundaries and recovery

- The [controller](../tools/device-lab/device.py) owns lifecycle, host, actions and evidence. Each model has a per-user OS lock shared across worktrees. A serial bench also has a normalized port lock and exclusive serial access. Concurrent actions are rejected. Browser inputs send the `view` value returned by `state`. CLI and API callers can include this value in the JSON operation to reject a stale view.
- [Emulator](../tools/device-lab/emulator.py) translates actual bus transactions. [Screen](../tools/device-lab/screen.py) handles RGB565 and gestures. [Radio](../tools/device-lab/radio.py) connects firmware Bluedroid to a local Bumble controller over HCI. The [host adapter](../tools/device-lab/host.js) uses the real Hub, Link, question cards and encrypted Session with a temporary home. It uses a fixture caller. Only `serial-ble` uses the system radio through the production Mac helper. The lab host starts neither desktop bridges nor a user daemon. The virtual central applies the [Mac service filter](../host/bluetooth/Bridge.swift) to advertisements and GATT discovery, checks acknowledged write and notification properties and caps writes at 180 bytes.
- [USB receiver](../tools/device-lab/stream.py) shares the same gesture contract. A [staged build](../tools/device-lab/build.py) adds `SR_LAB_STREAM` only in `.runtime/device-lab/variants`. Each strip follows the actual display write. Run lengths and RGB565 words are little-endian, sent as base64 with sequence and CRC32 checks. The run buffer holds 144 bytes on Passport and 384 on Waveshare. Both use a 576-byte line buffer. Passport waits for room for a complete packet in the USB transmit queue. The computer assembles full frames. Missing data invalidates the screen and blocks input until `sync`. A contact is acknowledged at sampling and release. A restarted device must present a different boot nonce. On a physical serial session a six-second beacon gap invalidates the image until resync. A hold starts at the first firmware sample. A drag samples its endpoint before release.
- [Physical USB sessions](device-lab-usb.md) use only the named port. The controller checks the enumerated USB identity, model and full ELF digest in the test beacon before writing. Reopening during a requested restart requires the same port and identity. A nonce limits accidental commands across boots. It offers no protection against another party with local USB access. Only the separate trial utility can flash an authorized board. Neither the viewer nor CI can call it.
- HTTP binds to `127.0.0.1` and requires the local session token for state and actions. Keep the host, test board and evidence private. Do not forward the port. The CLI is the preferred integration for automation.

## Reproducing a failure

The CLI prints the evidence directory under `.runtime/device-lab/runs`. Keep the suite JSON/HTML and adjacent run directories together. `manifest.json` records source revision, dirty state, profile and image hash. `events.jsonl` includes ordered commands, firmware diagnostics, transport metadata, input samples and image hashes. `result.json` ties scenarios to requests, checks, host snapshots and PNGs. Interactive runs are observations. Build logs are saved on compilation. Review files for sensitive content before sharing.

1. Look at the first failing step, device pixels, request ID, transport and host state. Keep the failure directory. Reproduce from the same starting state with `serve`. Rebuild after a fix and compare the new run.
2. Use [reviewed screen regions](../tools/device-lab/screens.json) for stable text and controls. The digest covers RGB bytes after Pillow crops `[left, top, right, bottom)`. Inspect the entire device screenshot before changing any expected region. Keep time, host identifiers and scrolling text out of exact comparisons. A changed hash alone never justifies accepting a new baseline.
3. Use [offline verification](../tools/device-lab/evidence.py) on a trusted suite JSON from the same revision. It compares ordered actions and checks, panel initialization, the GATT and application exchange, decisions, caller IDs, inbox receipts, resets, PNGs and reviewed crops. This detects inconsistencies inside the evidence. It cannot authenticate authorship or repeat the original radio exchange. Keep automated, visual and physical findings separate.

<a id="acceptance"></a>

## Acceptance record

<a id="review"></a>

### Independent PR review · 2026-12-30 UTC

**Reproduced false passes.** In a disposable checkout at `ed3e94a`, the original command passed 26/26 scenarios with four injected faults together. The approval key said **Deny** but still allowed the request. The enrolled service UUID was absent from advertising. The Passport display stayed off and the Waveshare address mode was wrong. A separate Waveshare run also passed with a wrong QSPI pixel opcode. The old strict verifier accepted an earlier run after a local source edit.

**Computer Use and visual review.** In Safari a seven-pixel drag from inside the Waveshare approval control to just outside could become an approval. The browser now cancels a press that leaves a control or changes frame or pending caller. Checked taps, holds, edge drags and rotated controls with isolated callers. On both models, selected Chinese, rebooted, inspected the three captions and chose 拒绝. The host recorded `deny` and the pending count fell to zero. Passport uses ADC keys. Its labels are shortcuts to the physical controls.

**USB recovery.** Comparing the two displays exposed a late strip from the previous boot. After a reset the receiver retires the previous session and waits for a new identity and an explicit full sync. Tests discard one real packet per profile, check that the corrupted image cannot accept a tap and require a clean recovery. Any additional stream error fails the run.

**Fault checks.** Restored each change in the disposable checkout. With the new checks, both bad displays failed at startup and both wrong captions failed on the first approval frame. Removing the UUID failed both BLE runs. Both USB profiles still completed, and the command exited 1. A QSPI pixel write changed from `0x32` to `0x02` also failed at startup. After restoration the full command exited 0. Changing a source after the build invalidated the strict verification even at the same commit.

**Two requests pending at restart.** At `63e17c3` a host edited to skip pending questions on BLE reconnect still passed 32/32 ordinary scenarios. After checking the working sequence on both virtual devices in Safari, we added it to the required restart scenario. Two distinct test callers request an approval and an answer. After rebooting over BLE alone, the host must replay each original ID once in order. Deny the approval, then select `Staging`. Check the screens, each original caller and the pending count as it falls from two to one to zero. Repeating the fault now fails the replay assertion on both boards.

**BLE delivery and capture timing.** At `fbdd456`, [branch CI](https://github.com/Teneva-ai/smartreminder/actions/runs/52674066472/job/163012007133) caught a partly drawn Passport approval. [Integration CI](https://github.com/Teneva-ai/smartreminder/actions/runs/52674071072/job/163012023539) passed with the home screen still visible after the first rotated question. Only the next capture showed that question. Delaying the first question by 2.25 seconds in virtual time while preserving delivery order reproduced the false pass on both devices. Delaying an approval by 1.96 seconds reproduced the Passport pixel failure. The lab now waits for GATT write responses before timing the render window and checks the first question before and after sending the second. Both timing experiments passed without changing any existing pixel baseline.

**Program checks on Apple Silicon.** Passport 0.3.64 and Waveshare 0.3.48 each passed all 16 scenarios on their ordinary applications with virtual BLE. Each isolated streaming build passed 14 and excluded three BLE cases. The four runs recorded 543 assertions, 270 PNG files, 143 reviewed region comparisons and 218 USB-to-panel comparisons. The command also passed 57 Python and three browser handler tests and the native checks. In separate offline tests the verifier rejected 50 altered copies per model, even after the file hashes in each copied index were updated. Examples include misdirected answers, a missing read acknowledgement, a changed denial, a stale screen comparison and a missing contact sample.

**Device logs.** Reports and CI summaries count `Notification sound failed` on both models (audio is outside the simulation) and the missing core dump partition on Passport. Unexpected ESP error lines and firmware diagnostics containing `failed` or `unavailable` fail verification.

**Limits.** The screen decoder models the commands, pin mapping and power settings these applications use. It cannot validate electrical behavior, glass orientation or brightness on a physical panel. The GATT peer uses the Mac discovery and write rules. It does not run CoreBluetooth. See the [physical USB results](device-lab-usb.md) for elapsed times and resets. RF, physical inputs, audio, battery accuracy, device upgrades and live agent sessions require separate checks.

### Earlier firmware CI · 2026-12-30 UTC

The [branch build](https://github.com/Teneva-ai/smartreminder/actions/runs/52647493912) at `fd527cd` and [PR integration build](https://github.com/Teneva-ai/smartreminder/actions/runs/52647577647/job/162924602484) at `3096832` independently passed on Ubuntu x86-64. Each ran 40 lab tests, both ordinary builds, 13 simulator scenarios per board, 177 checks and the native checks. Both downloaded archives matched their GitHub digests and checkout revisions. Offline verification reproduced 107 screenshots by hash and 30 crop matches per archive. Neither run used physical hardware.

In a disposable checkout, changing one letter on the Passport home screen failed the boot check and left the Waveshare run intact. Restoring the label passed both boards without changing baselines. The drill also exposed an inaccurate zero count on the failed report. The report and CI summary now show the first failing step, successful checks and saved screenshot count even when a board fails.

### BLE acceptance on both ordinary applications · 2026-12-29 UTC

- **Program assertions.** At `3f35d22`, `test boards` and offline verification returned 0. Passport 0.3.64 booted normally. Waveshare 0.3.48 used its ordinary app with the [simulator stack adjustment](device-lab-ble.md). Each passed 13 scenarios, totaling 177 checks, 107 screenshots and 30 reviewed crop matches. Tests covered single replay after disconnection, a read receipt, then restart with the same pairing, BLE-only GATT subscription at MTU 185, two-way application handshake, restoration of the same read item and denial of an approval. A separate ten-restart trial per model alternated denials with second-option answers. All 200 checks passed with no USB fallback or re-enrollment, and responses reached the original test callers.
- **Computer Use visual review.** In a browser, paired Waveshare via USB and used **Reboot to BLE** twice. The Bluetooth status and approval card were legible. Choosing **Deny** returned to the home screen and pending approvals fell from one to zero. The trace separately confirmed a denial over BLE for that request.
- **Full controls.** At `164e962`, `test all` and verification returned 2. Eight profiles produced 96 passes, one block, four exclusions, 627 checks, 377 screenshots, 108 crop matches and 168 stream comparisons with the independent panel. Unassisted S3 BLE remains blocked. Both release bundles lack a matching ELF and both USB builds disable radios. These runs overlap and their counts should be kept separate.
- **Clean checkout.** Installed the lab and rebuilt both apps in a separate clean checkout of `164e962`. `test boards` passed all 26 scenarios and 177 checks again. Offline verification passed. Each application differed from its earlier build by 65 bytes confined to the ELF digest, trailing checksum byte and digest. Each used its own ELF.
- **Streaming regression and fix.** The first eight-profile run found 957 different pixels in the rotated Waveshare layout. The virtual clock had paused after drawing scrolling text on the panel and before the associated USB data finished. The comparison now advances the clock in 1 ms increments only during an unfinished transfer, for up to 200 ms. Across 280 consecutive 10 ms steps, all 292 comparisons including startup and actions matched. The longest extra advance was 11 ms. A one-pixel error in a completed frame and a stalled partial transfer still fail. All 33 lab tests at this point passed. The [callback and heap diagnostics](device-lab-ble.md) subsequently brought the passing total to 36.
- **Hardware at the time.** Read-only inspection showed Waveshare 0.3.48 connected via BLE. This run did not operate hardware. See the later [physical USB results for both boards](device-lab-usb.md).

### Original seven-profile acceptance record

Run on Apple Silicon macOS 27.3.1 at `5d1cf9d`, based on `b3ca60a`. All seven manifests recorded a clean checkout. The automatic build and run took 172 seconds with warm build caches. **Partial** with 81 scenario passes across seven configurations, one blocked and four excluded. The suite produced 517 explicit checks, 313 screenshots and 90 reviewed crop matches. Offline verification reproduced the checksums and crop results and returned 2. The explicit allowance was used for the full rebuild. The earlier default suite also returned 2.

| Simulator | Firmware | Application SHA-256 prefix | Passed | Checks | BLE replay |
| --- | --- | --- | ---: | ---: | --- |
| Passport emu | 0.3.64 | `3ea8b2cb1094` | 12 | 78 | Passed |
| Waveshare emu | 0.3.48 | `e9a069a94a68` | 11 | 70 | Blocked |
| Waveshare hci | 0.3.48 | `4361794ecd02` | 12 | 79 | Passed with test stacks |
| Passport stream | 0.3.64 | `925b5b9dfb31` | 12 | 75 | Excluded |
| Waveshare stream | 0.3.48 | `eb9b1bbd46e2` | 12 | 76 | Excluded |
| Passport release | 0.3.64 | `3d7a4d50c870` | 11 | 69 | Excluded |
| Waveshare release | 0.3.48 | `fa2a1de516a7` | 11 | 70 | Excluded |

### Computer Use and visual judgment

Exploratory runs preceded the scripted assertions. In Safari the Passport labels mapped to the three buttons. After a virtual BLE outage the replay could be found in Alerts and opened on the device. A separate question returned “Full suite”. On Waveshare an 832 ms hold and a drag off Allow left the approval pending. A subsequent Deny tap resolved it. At first the rotated square preview showed sideways text. A browser-only rotation with inverse coordinate mapping made it readable. With two CLI questions queued, Computer Use tapped Back, reopened “Staging build” at 2/3, selected it, then answered “Amber” on the next request. Both layouts survived a reboot. These are qualitative observations of virtual panels. The automated suite does not assign visual scores.

### Deterministic assertions

- Check firmware hello, font, screen size and home pixels. Confirm USB pairing on the device and verify the new link. Deliver a completion exactly once, open its details and match the read receipt to the host item. The first test advanced past the intended two-second auto-read threshold. The simulator samples the summary after 1.3 seconds. On a physical Passport, also allow at least 220 ms after the card refresh for the released key to arm. For each physical run, require a sampled Details tap before the receipt and reject a receipt at or after two seconds of card exposure.
- Check approval hold and drag protection, denial and acceptance. Verify the question option, decision index and originating test caller. In the changed layout, keep two distinct callers pending while navigating Back, then resolve the two original IDs exactly once in order. No real agent conversation was used.
- For both HCI profiles, negotiate MTU 185, subscribe, establish the application session and remove USB fallback. Disconnect, queue a completion offline, reconnect, require one history replay with the original unread ID, then read it over BLE. Reset with saved pairing and replay read history from the same host. Check sleep, wake, volume, orientation and fresh storage.
- In each stream profile, discard a real data packet, reject a tap on the incomplete screen, then resynchronize. Resync while asleep keeps the screen dark. The USB path and independent panel capture matched at 81 Passport and 83 Waveshare checkpoints, including power, dimensions and every RGB565 word. The checkpoints cover individual observations. Other refreshes were not compared.

### Development and retest

**USB stream and input.** Added the isolated C++ display and sampler hooks, compiled and booted the test images, then ran both through the Mac pseudo-terminal. Rebooting the landscape Passport timed out waiting for a complete refresh. A queued pre-reset beacon could be accepted after the reset command. Requiring a changed boot nonce fixed that race. A regression injects the stale beacon. Ten consecutive resets on each model retained the pairing and matched the panel. Both final stream runs passed. The sampler measured 144 samples over 754 ms and 32 over 752 ms for the long presses, and 18 over 402 ms for the Waveshare swipe.

**S3 virtual BLE.** Eight timing, ROM, batch and memory trials did not resolve the original panic. The standalone stock probe failed during enrollment with `Stack canary watchpoint triggered (IDLE0)`. Decoding the backtrace reached `xPortEnterCriticalTimeout` and `vTaskSwitchContext`. A separate C++ linker wrapper supplies a 4096-byte idle stack per core in the HCI test image and retains the watchpoint. Rebuilding and deploying to ESP-EMU allowed all 12 scenarios. This does not establish the cause on physical silicon or qualify a production firmware fix.

| USB test image measurement | Passport | Waveshare |
| --- | ---: | ---: |
| Additional static RAM / Flash bytes over regular build | 1,016 / 2,032 | 1,016 / 1,948 |
| First full refresh, raw / encoded bytes | 153,600 / 20,423 | 460,800 / 28,437 |
| First refresh, strip processing and writes in virtual ms | 64.6 | 41.7 |
| Accepted refreshes | 71 | 242 |
| Raw / encoded bytes across accepted refreshes | 6,835,966 / 1,300,044 | 25,774,304 / 3,368,751 |
| Lowest reported free heap in virtual bytes | 168,664 | 221,004 |

Encoded byte totals include sequenced stream lines, excluding discovery beacons and regular host traffic. Strip times include encoding and writes. These figures cannot predict physical throughput, sustained frame rate or CPU load. The test images also disable the radios. For memory layout, use the image and partitions instead of the SDK's generic board banner.

**Other checks.** 21 lab contract tests and 60 targeted host tests passed. The firmware baseline passed 17 native checks, both Wi-Fi configurations, both builds, font and size checks. The repository release package still matches its tracked digest, with no lab files. No app, service, product protocol or shipped image changed. A second checkout installed dependencies from scratch and passed all 12 Passport scenarios. The two Passport application files differed only in the embedded ELF digest and final checksum and digest bytes. The CLI example above returned “Staging” to its original test caller.

**Scope of this earlier run.** No physical port was opened. A virtual console reported `Notification sound failed` with missing codec peripherals and the C3 reported an absent core-dump partition. The later [physical USB trials](device-lab-usb.md) cover streaming, injected input, restarts and application restoration on both models. Check panel color and brightness, physical keys and touch, RF, audio and voice, charging, desktop-agent delivery and upgrades through the bell separately.
