# Physical Bluetooth with USB screen and input

[简体中文](device-lab-radio.zh.md) · [Device lab](device-lab.md) · [USB safeguards and recovery](device-lab-usb.md#temporary-application-trial-on-macos)

## What this tests

Use the shipping inbox, pending callers, Bluetooth reconnect timer, encrypted session,
macOS helper and ESP32 GATT implementation. The lab supplies local requests to a
disposable Hub. The standard suite uses no real conversations or production pairings.
The separate [live Codex check](device-lab-codex.md) uses a dedicated conversation.
USB carries
screen updates, gestures, boot control and diagnostics. It also enrolls a new test
key. Before the first BLE message the Hub detaches USB and the device rejects USB
application traffic until its next boot. Wi-Fi stays off.

The lab builds a copy under `.runtime` with `SR_LAB_STREAM` and `SR_LAB_BLE`.
This image uses a separate NVS namespace, local radio address and service UUID.
Advertising starts only after the USB operation for the current boot. BLE accepts
a short list of normal application messages. Pairing and lab commands are USB-only.
The virtual `stream-ble` backend runs this image via a pseudo-terminal and virtual
GATT with independent SPI/QSPI comparisons. Only simulated Waveshare needs the
[virtual stack adjustment](device-lab-ble.md). The physical `serial-ble` backend
uses CoreBluetooth, the real USB port and the board's own clock. CI runs only the
virtual profiles. Preserve the existing USB-only profiles for diagnosis.

## Reproduce on macOS

1. Run the [firmware check](device-lab.md#firmware-check). Set `evidence` to its
   printed directory. Keep the same checkout, binaries and logs through the trial.
   Inspect the selected hash. Confirm the signed helper and macOS Bluetooth access.
2. Obtain explicit authorization for the named board, radio use, temporary
   application write, any repeat writes and restoration. Check that the installed
   service owns the verified USB and BLE links, has no pending requests and the
   board is idle. The device stops handling normal requests. Use a newly
   verified stream image with speaker output suppressed. Keep the controls idle.
   Do not change volume or language. The screen and controls are unavailable while the
   programmer backs up, writes and checks the application. Keep USB connected.
   The last Passport and Waveshare trials took about 20 and 25 minutes each
   from handoff to verified return, including exploration and recovery.
   Stop on any discrepancy. Never run a trial in CI.
3. Set `board` to `passport` or `wave` and use the actual named port, confirmed
   USB identity suffix and currently running version. Use a fresh output directory.
   The separate trial tool requires esptool 4.9.0 in the lab environment.

```sh
umask 077
py=.runtime/device-lab/venv/bin/python
lab=tools/device-lab/lab.py
python3 "$lab" verify --require-radios "$evidence/radios/suite.json"
shasum -a 256 .runtime/device-lab/variants/*-ble-stream/.pio/build/*/firmware.bin
"$py" tools/device-lab/trial.py "$board" --ble --port "$port" \
  --suffix "$confirmed_suffix" --version "$original_version" \
  --radio-suite "$evidence/radios/suite.json" --confirm-write "$test_sha256" \
  --output "$new_output"
python3 "$lab" verify --require-serial-ble "$new_output/suite.json"
```

If both approved boards are attached and verified on USB and BLE, use
`--keep-peer-online` to release only the selected port. Test one at a time.
Each USB identity needs one BLE link reporting the same model and version,
both before handoff and after restoration. The programmer reports byte counts
for long backups and readbacks, with no application bytes in the log.
The original must match the bundled release byte for byte. For an explicitly
authorized, already installed development build, also pass
`--original-build "$reviewed_target_directory" --confirm-original "$original_sha256"`.
Use the original PlatformIO target directory with the matching application, ELF,
bootloader and partition table. Check provenance before selection. A version
string alone is insufficient. The tool verifies chip, flash, partitions, original
bytes and checksum before writing. Keep its private, sector-aligned backup.
Never attach backups, private host data, or viewer links to an issue or CI run.

With `--output`, a successful run stays at `pending-restore` until the
programmer has read back the original application and verified the original
service, pairing set, USB and BLE. A two-board handoff also requires the peer.
The report ties those checks to the trial ID, model, application hash and
handoff mode. A failed or stale return check cannot complete a trial.

To explore first, replace `--output "$new_output"` with `--hold` in a terminal.
After **BENCH READY**, use another terminal for the following commands. Pair in the
viewer and select **Use physical BLE**. Stop the viewer with Ctrl-C before testing.

```sh
python3 tools/device-lab/lab.py serve "$board" --backend serial-ble --reset-lab --port "$port"
python3 tools/device-lab/lab.py test "$board" --backend serial-ble --reset-lab --port "$port" --output "$new_output"
python3 tools/device-lab/lab.py verify --require-serial-ble "$new_output/suite.json"
```

Close the session and press Return in the trial terminal to restore immediately.
Finish before the 30-minute automatic restore. Keep power and USB attached.
Require successful readback of the saved sectors, unchanged installed service and
pairing set, authenticated USB and the original BLE version. Keep the restore
record separate from a viewer or standalone suite. A pass during `--hold`
covers only the running bench. If recovery fails, retain the backup and follow
the [USB procedure](device-lab-usb.md). Do not proceed to another device.

## Reading the evidence

Use `suite.html` for inspection and the strict verifier for acceptance. Correlate
each message ID, frame, sampled input, caller result and both disconnect callbacks.
During a deliberate server disconnect the board pauses advertising. Queue a new
completion in that gap. Resume advertising and let the same Mac controller retry.
Require a single unread history delivery, explicit read receipt, pending approval
replay and an ordered approval and question after a BLE-only restart. Verify the
original callers again after changing display orientation. The separate reset and
USB cases cover settings, recovery and removal of test enrollment.

A pass covers a controlled disconnect at close range. It cannot establish RF range,
optical panel quality, physical finger or key operation, audibility, normal service
upgrades or an answer to a live agent. The screen is captured at the display flush.
UI exploration and visual judgment supplement the deterministic checks.

## Results on 31 December 2026 UTC

**First physical trial.** With `a3c288c`, the Passport viewer authenticated over
BLE. The device sampled an 815 ms hold on Allow without resolving the request.
A short Deny reached the isolated Hub. A completion sent during disconnection
remained unread and appeared as history over BLE after reconnection.

The first automated run passed 12 cases including all three replay scenarios,
then failed in the settings restart. The ROM boot message and a new boot ID
arrived without the previous boot's `restarting` line. A minimal serial probe
reproduced it after USB enrollment. The first bytes the Mac saw after the
restart request were ROM output about 254 ms later. Increasing a host timeout
cannot recover an absent line. The trace cannot localize loss to a particular
USB driver or interrupt.

**Correction.** The BLE test application flushes the prepared restart record.
The host checks the boot identity and reset mode before sending `lab-commit`
on the same USB session. The assisted virtual S3 power-cycles at this boundary.
A five-second firmware fallback prevents a disconnected host from leaving old
pairing state in RAM after erasure. The host rejects a missing acknowledgement,
wrong boot, changed flag or missing commit. A new boot, full display refresh
and evidence of retained or cleared enrollment are still mandatory. The
ordinary application and the radio-free USB profile retain their original
restart paths.

**Passport retest at `afaf240`.** The same minimal probe completed eight
consecutive reboots after enrollment and two test resets. The full physical
suite then passed 17/17 with no exclusions. The eight in-suite resets each
recorded the correct preparation, host commit, new boot identity and refresh.
Commit to first beacon took 896–903 ms. The earlier failure remains a failed
run. The C3 reported the known missing core dump partition at startup.

**Waveshare at `afaf240`.** USB disappeared during the original verification
and the first restore attempt could not open the port. The cause of the USB
interruption is unknown. After the port returned, we checked the saved backup,
original service, full target identity, chip and partition sector again. A new
read of all 5,271,552 bytes confirmed the test application matched the verified
image. We continued without rewriting it. In Safari, dragging off Allow
cancelled the browser action. The device sampled a 798 ms hold without approval
and a 187 ms Deny that cleared the Hub request. The offline notification
returned as unread history over BLE. The full suite then passed 17/17, including
two injected swipes that left the request pending. The eight restart commits
preceded fresh beacons by 1,534–2,543 ms.

| Physical BLE and USB | AI Passport | Waveshare |
| --- | ---: | ---: |
| Temporary application version | 0.3.64 | 0.3.48 |
| Original and restored version / readback bytes | 0.3.65 / 3,133,440 | 0.3.49 / 5,271,552 |
| Passed scenarios / assertions | 17 / 165 | 17 / 169 |
| Screenshots / reviewed regions | 77 / 42 | 79 / 42 |
| Input contacts / boots | 48 / 9 | 50 / 9 |
| Authenticated BLE sessions / disconnects at both ends | 5 / 5 | 5 / 5 |
| Peer MTU in every session | 185 | 185 |
| Resume to authenticated hello, offline notification / restart / pending approval (ms) | 1889 / 2247 / 2312 | 1493 / 1872 / 1834 |
| Stream refreshes / RGB565 bytes / encoded bytes | 122 / 12,654,980 / 2,517,105 | 283 / 43,884,560 / 4,798,270 |
| Lowest reported free heap (bytes) | 88,472 | 151,664 |
| Rejected trace variants after offline review | 31 | 31 |

The reconnect clock starts at the device's USB lock record when the host asks
it to resume advertising. Each number is one observation. The stream counts
completed full or partial refreshes, including USB framing, without periodic
beacons. Heap uses the minimum reported by the SDK. These readings cover the
test load and do not measure isolated CPU cost, frame rate or RF range.

**Visual review.** The Passport stream showed the new and replayed notifications
with their unread labels. The red and green approval actions remained distinct.
The compact question header truncates with an ellipsis in the option picker.
The selected text, second option after reboot and both rotated answers were
legible. The test sampled firmware inputs behind the keys. Physical keys and
glass remain outside this check. Waveshare displayed unread labels for both
notifications and separate Deny, Allow and To Mac controls in both languages.
The question and selected answer remained legible after restart. In the rotated
layout we could read both Staging build and Amber, with controls along the edge.

**Recovery.** All trials restored the affected sectors byte for byte. The two
independent Passport backups were identical. Waveshare recovery has its own
readback record alongside the interrupted attempt. Both boards returned to the
same service with unchanged pairings, verified USB and their original BLE
versions. No optical panel, touch sensor or physical button check took place.

**Offline review at `0aa44d1`.** Both physical reports passed the strict
gate at `afaf240`. We tested the verifier on copies of the logs. The first 25
changes per board were rejected. Of six further changes, five slipped through
on each board. Counting packets allowed a missing or short challenge response,
inverted authentication order, an impossible frame size and an invalid direction.
The verifier now checks those events in order and accepts a challenge split
across several reads. The unmodified traces passed again and all 31 changes
per board failed. These are verifier tests on saved events.

An offline fault test also reproduced the failed rollback when the port was
absent. The tool now waits up to 20 seconds for that exact path while holding
both locks and rechecks identity and ownership before the ROM checks. A
different or busy device stops the operation. We tested the wait with a
programmer double, without causing another physical interruption. Changes to
the tooling invalidate the current-checkout gate for older reports. Use
`verify` for offline review and rebuild before any new trial.

**Two-port safeguards.** The recorded BLE trials each used a single USB
target. Separate offline tests showed that the two-port check could accept
a BLE link with the correct ID and a stale version or model. The updated
check rejects those cases and ambiguous duplicates for either device. Both
handoff modes also refuse to start during a service upgrade.

## Independent review of [#32](https://github.com/Teneva-ai/smartreminder/pull/32)

At `6bfcf2b` we changed copies of event and result data from both physical BLE
runs and both virtual BLE streaming runs. The semantic checks alone missed
110 of 114 additional changes. These probes deliberately ran below the file
integrity check. All four original traces passed after the fix and all 114
changes failed. The verifier now correlates the sampled control, selected
option, Mac callback bytes, firmware notification history, caller identities
and Hub state. It rejects a reply during a hold, a late selection screenshot
and two callers collapsed into one. For the unread replay, the device must
open Details within the two-second exposure window. The BLE receipt can
arrive later. File hashes presuppose a trusted original report.

We also used each board's saved application and test build in a memory-only
programmer with ten cases per model. A changed application on the same chip
previously caused an unconditional overwrite. The new checks stopped that
write, rejected a changed backup and skipped a redundant restore. Partial
writes, readback loss and interrupted tests restored the saved bytes.
Pending work and competing readers stopped programming. These are offline
fault tests. The original single-board trials remain the physical evidence.

**Notification labels.** Visual review at `55333a2` found that the same
notification body could pass with the wrong read state. In separate copies
we substituted the earlier or later screenshot of that card together with
its matching display metadata. All eight swaps passed the previous review.
The firmware check and offline verifier now compare the [status line](../tools/device-lab/notification-states.json)
with reviewed pixels. Initial and replayed cards show **New**. After opening
Details and rebooting, the card shows **Read**. Both real and virtual runs
matched these expectations and all eight swaps failed. The original
physical assertion totals above remain unchanged.

**Which card is open.** At `7ee5f19` a correct receipt could accompany stale
details. In six archived runs (two ordinary simulations, two streaming
simulations and two physical trials), we swapped the original and replayed
details in either direction and substituted the wrong summary. Fifteen of
18 substitutions passed. All 18 now fail and the originals still pass.
Both the running suite and the offline verifier check the [five screens](../tools/device-lab/replay-screens.json)
in order. Reconnection keeps **Build complete** open. Back shows the read
card **2/2**. Home shows Bluetooth, two recent items and one new item.
Alerts opens **Offline build** as new **1/2**. Details must show that
card's title and body with the correct controls.

Only the original Waveshare detail text can move up by 0–18 px as it
scrolls. The controls stay fixed. We check Bluetooth separately from the
USB indicator. The ordinary app may still show USB during its inactivity
timeout. The combined bench releases the USB application link immediately.
Message traces must show BLE delivery in both cases.
