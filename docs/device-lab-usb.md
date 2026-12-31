# Physical USB acceptance

[简体中文](device-lab-usb.zh.md) · [Device lab](device-lab.md) · [Release checklist](release-checklist.md) · [USB stream with physical BLE](device-lab-radio.md)

## Plan and limits

Stream images suppress notification and preview playback before speaker initialization, even during reset or USB loss. The lab namespace starts with its own factory defaults. A volume label there is not a reading of the user's settings. The physical suite wakes the display, verifies unchanged test volume after reboot and denies an approval without switching language. Volume adjustment and Chinese activation run only in simulation. Restoration compares the original authenticated USB volume where available. The current protocol does not report language.

Use the same staged USB application on a virtual board first and on a named,
authorized physical board second. Keep the product protocol and release
images independent of the lab. A USB test session runs a disposable host.
It must never answer a request from a live agent or overwrite a production
pairing. The Passport has three ADC keys. Its labels represent those keys.
Waveshare uses touch coordinates, including drags off the approval button.

In the initial review on marsMBP both ESP32 applications built and the
existing virtual USB viewer confirmed pairing, hold protection on Passport
and drag cancellation on Waveshare. The installed service owns both serial
ports. Its firmware handoff requires one verified board, no pending approval
and a matching model, identity, version and port. Do not race that reader.

Before any approved write, identify the actual chip, check the partition
table, save and verify the original application and restrict all writes to
its partition. Restore that copy after the trial. Verify the original service
can authenticate the board again. Do not use a full flash image for this.

Share the USB scenarios and offline checks with the simulator. Replace
virtual clock advances with elapsed time and fresh virtual flash with a reset
of the test namespace only. Bind each physical run to an enumerated USB
device, the running image and new boot identities. A real board has no
second simulated SPI decoder. Verify its captured RGB565 output against
reviewed regions and record the lack of independent optical confirmation.
Battery readings vary. Do not drop controls or replace existing baselines
to make a physical screenshot pass.

An injected contact exercises the firmware sampler. Check the host receipt
and the original caller in addition to the pixels. BLE and Wi-Fi are disabled
in this build. Record radio, physical buttons and glass, audio, battery,
real conversations and in-service upgrades separately. The ordinary firmware
CI remains simulation-only and must never open a hardware port.

## Start with the simulator

Run `bash host/tools/verify.sh firmware` from this checkout and keep the printed
evidence directory. Check both ordinary BLE runs, then both USB runs. Look
at any failed scenario before deciding whether to try hardware. Use the same
staged application and ELF in `.runtime/device-lab/variants/BOARD-stream`.
The lab checks the application descriptor against the ELF. The device sends
the complete ELF digest because the printable SDK helper returns a prefix.

On Apple Silicon, a separate ESP-EMU storage probe on each board wrote a
control record under `ar` and enrolled the isolated host under `sr-device-lab`.
After the test reset the device reported zero hosts and rejected the old
enrollment. Both saved virtual NVS partitions retained the active control
record. The first probe shutdown closed the pseudo-terminal while its
reader was still active. The completed probe stopped the reader first.

The [sensor probe](../tools/device-lab/probe_power.py) supplies AXP2101 and
CW2017 register values to the firmware inside ESP-EMU. Run the following
command after the dual-board check to cover every percentage.

```sh
.runtime/device-lab/venv/bin/python tools/device-lab/probe_power.py --all-levels
```

The serial verifier checks the exact battery icon and digits, power symbol
and text color against the latest USB report from this boot. The reference
shapes come from Waveshare's 0–100% simulated charging sweep and match the
Passport sweep independently. Each shape hashes a row-major mask of pixels
different from the background in an 18-pixel-high strip. The power symbol
is checked separately. Never regenerate the references as part of a test.

On Waveshare the dynamic slot is `[372,196,456,214)`. On Passport a numeric
reading can make the title scroll. Check the title's presence in portrait
and its exact pixels in landscape. With no reading keep the original
Passport crop, including the USB symbol and `--%`. Keep all control crops
and both standard simulator profiles unchanged. These checks measure what
the firmware drew. They cannot verify the physical battery or fuel gauge.

Repeated virtual Passport resets exposed a startup race at 71% and 81%.
The panel could begin the next title update before the USB strip header
arrived. Align both streams at their respective complete full-screen scans
before comparing the first frame. The corrected sweep passed 103 restarts
and 206 comparisons. Of those, 33 finished an in-flight transfer in at most
6 ms of additional simulated time. An aligned pixel mismatch still fails.

At `5703c8c`, PlatformIO reported a static RAM increase of 840 bytes on Passport and 1,088 bytes on Waveshare. Reported flash use increased by 2,420 and 2,320 bytes respectively. The USB builds disable radios. These differences describe the complete test configurations. They cannot isolate the cost of the encoder or predict CPU utilization.

At `5703c8c`, both simulated boards passed 16 ordinary and 14 USB scenarios each. The USB profiles excluded three BLE cases each. The four runs recorded 546 assertions, 271 PNGs, 143 crop checks and 221 independent panel comparisons. The offline verifier rejected 20 altered traces, including reused boot identities, a shortened ELF digest, a retained test pairing, an abbreviated hold and a missing final refresh.

### Optional virtual rollback drill

After the dual-board check, exercise the application backup, write, readback
and restore against disposable ESP-EMU flash. This command has no serial port
argument. It uses an emulated ROM loader on a loopback UART. It saves logs
and `simulation.json` in `.runtime/device-lab/drills/`.

```sh
py=.runtime/device-lab/venv/bin/python
"$py" -m pip install esptool==4.9.0
"$py" tools/device-lab/rehearse.py passport
"$py" tools/device-lab/rehearse.py wave
```

On ESP-EMU 1.7.0 the C3 default stub hit an unmapped read at
`0x3FCE0008` when starting a write, including uncompressed writes. The drill
uses esptool's second stub on the virtual C3 only. The S3 uses the default.
The tests checked the adjacent sector and the end of flash, then compared
the restored 8 MiB and 16 MiB images byte for byte. Physical USB, host
handoff and power loss are outside the drill.

## Physical results on 30 December 2026 UTC

The Mac service stayed online with the other board connected. On an Apple
Silicon Mac, we replaced one application at a time and ran the simulator's
USB cases. After each trial we verified every restored sector, the original
version, both USB pairings and both Bluetooth links. The tests used synthetic
requests and a separate Hub. No production request was answered.

| Physical USB | AI Passport | Waveshare AMOLED 2.16 |
| --- | ---: | ---: |
| Original and restored version | 0.3.64 | 0.3.48 |
| Test checkout | `5703c8c` | `096d85d` |
| Restored bytes from 0x10000 | 3,129,344 | 5,271,552 |
| Passed / excluded BLE | 14 / 3 | 14 / 3 |
| Assertions / screenshots / regions | 111 / 56 / 30 | 115 / 58 / 30 |
| Sampled gestures / boots | 38 / 8 | 40 / 8 |
| Accepted refreshes | 88 | 172 |
| RGB565 / encoded bytes | 9,276,950 / 1,849,752 | 29,178,384 / 2,953,005 |
| Minimum reported free heap in bytes | 167,996 | 219,128 |
| Isolated full refresh request in ms | 332–344 | 230–331 |

The table counts one successful suite per board. The last row uses eight
separate home screen requests per board with four USB line settings.
It includes host synchronization time. It does not estimate continuous
frame rate or CPU load. A frame can cover part of the display. The encoded
sizes count stream lines, excluding beacons and normal host messages.

- **Program checks.** Checked startup, pairing, notification details and read
  receipt, hold protection, approve, deny, handoff, question answers to the
  original callers, rotation, sleep, restart and cleared test settings.
  An intentionally dropped packet blocked input until a complete refresh.
  Rechecking the recordings rejected 23 altered traces per board. The serial
  verifier ties the receipt to a sampled input before the two-second automatic
  read. A read alone cannot establish that Details opened.
- **Passport.** The first layout check stopped before writing. Two reads
  confirmed the original partition layout described below. An early test
  image then produced a truncated USB record. One of 58 full refreshes was
  rejected in a separate probe. The test sender now limits each packet to
  144 bytes before Base64 and waits for space to send the whole line.
  With smaller packets alone, three of 360 requests still failed.
  Polling for space could leave the queue stalled. Use the SDK’s bounded
  flush to re-enable transmit interrupts when there is too little space.
  All 120 requests in the final probe passed with one pixel digest.
  The separate command below completed 720 more requests without retries.
  Median latency was 339 ms and the 95th percentile was 348 ms.
  A separate input probe missed all three Details taps 54–65 ms
  after the card refresh. Passport needs a stable key release. Waiting at
  least 220 ms after refresh opened Details on all three follow-up attempts.
  Passport reported no core dump partition. Neither board logged a panic.
- **Waveshare.** Offline verification caught a restart recorded before the
  final frame. The receiver now records the complete frame first. The rerun
  passed, including two swipes that left the approval pending. The later C3 fix
  left all 12 allocated S3 ELF sections unchanged. Only the embedded ELF
  digest and trailing checksums differ. The table retains the original run.
- **Browser input.** On Passport, a background heartbeat blocked a click
  to confirm a question even after the full suite had passed. The request
  remained open. A second click answered it once. The controller now lets
  one action wait for the heartbeat, checks the displayed request again
  and refuses concurrent actions. The two regression cases failed six
  times in six attempts on the old controller and passed 24 of 24 after
  the change. On the physical board, three requests during heartbeats
  succeeded and three simultaneous second requests were refused.
  The installed test image was built at `f2318c8`. Rebuilding at `5703c8c`
  produced identical application, ELF, bootloader and partition files.
  We reran the browser and full suite without another write.
- **Visual review.** Computer Use exercised both virtual USB boards in Safari.
  The Mac was locked during the physical trials. The agent used the CLI
  and local API and reviewed English and Chinese decision labels, rotated
  question options and a black screen during sleep. In a separate headless
  Chrome session the agent used the mouse to operate the physical Passport.
  In ten browser screenshots, all 768,000 sampled source pixels matched
  their corresponding USB captures after accounting for display scaling.
  On Waveshare the browser drag test used the simulator and the physical
  board received its gestures through the CLI and the API. Only part of
  the last metadata line was visible in the first Waveshare Details view.
  Checking that line after paging remains open. These tests
  do not verify optical output, physical switches or touch,
  audio, battery accuracy, live conversations, wireless replay or upgrades
  through the bell. Those require separate checks.

## Use a dedicated test board

These commands assume the matching test image is already running on an
authorized device. Replace the model and port with the verified target.
Use one session at a time. Keep the URL, host records and evidence private.

```sh
board=wave
port=/dev/cu.usbmodemTEST
python3 tools/device-lab/lab.py serve "$board" --backend serial --port "$port" --reset-lab
```

Open the local viewer and follow the [interaction guide](device-lab.md#first-run).
Use fixture requests only. Stop the viewer with Ctrl-C before starting a
suite. The test application has BLE and Wi-Fi disabled. Time runs continuously.
The first press wakes a sleeping display. Pairing consumes a test slot.
`--reset-lab` clears test slots and settings on entry and clean exit.
After a lost connection, check the USB identity and repeat a clean session.

```sh
out=".runtime/hardware/$board-$(date -u +%Y%m%dT%H%M%SZ)"
python3 tools/device-lab/lab.py test "$board" --backend serial --port "$port" --reset-lab --output "$out"
python3 tools/device-lab/lab.py verify --require-serial "$out/suite.json"
```

Require a successful run and offline verification. A test build records the
sources, application, ELF, bootloader and partition hashes. Stale builds
are rejected before accessing the bench. `--require-serial` also checks the
current checkout and build. For archival review use plain `verify` with the
corresponding version of the verifier. Each successful reset includes a
new USB hello reporting zero enrolled test hosts. Keep the original
`suite.html`, `suite.json` and adjacent run directory. The suite includes a
deliberately lost USB packet, refusal to act on an invalid screen, recovery,
two original question callers and a real display timeout. Three BLE cases
are excluded. The test uses the real Hub with synthetic callers in a
temporary home. The offline verifier checks evidence consistency. It cannot
establish who produced a report.

### Check for intermittent loss

After the dual-board check, CI exercises three consecutive full refreshes
on each virtual USB device during the gauge probe. For longer tests on a
named physical board, stop the viewer first. Use the same authorized USB
test image as the suite.

```sh
py=.runtime/device-lab/venv/bin/python
"$py" tools/device-lab/probe_usb.py "$board" --port "$port" --count 120
```

The probe does not flash, pair or clear settings. Each request must finish
a new full scan on the original boot. It stops on the first failure without
retrying. Keep the printed directory under `.runtime/device-lab/drills/`.
It contains a manifest and an event log. A successful run adds timings in
`refreshes.json`. Pixel hashes may vary when the title scrolls. A successful
probe alone does not satisfy the USB suite.

## Temporary application trial on macOS

Use [trial.py](../tools/device-lab/trial.py) only after explicit authorization
for the named board, interruption, application write and restoration. The
installed SmartReminder service and the recognized release must match the
target. Resolve pending work first. By default, leave only the selected USB
board connected for the service handoff. Install the optional programmer
only in the lab environment.

```sh
py=.runtime/device-lab/venv/bin/python
"$py" -m pip install esptool==4.9.0
shasum -a 256 .runtime/device-lab/variants/*-stream/.pio/build/*/firmware.bin
"$py" tools/device-lab/trial.py "$board" --port "$port" --suffix "$confirmed_suffix" \
  --version "$original_version" --confirm-write "$reviewed_sha256" --output "$out"
```

If both models are already paired and online over USB **and** Bluetooth,
add `--keep-peer-online` to the trial command. This is a separate, explicit
lab handoff. It needs the macOS command line tools. It does not change the
bell's single-device upgrade rule or stop the service.

On Passport, the original 8 MiB table may describe a factory slot of
`0x7f0000` bytes instead of the staged `0x300000`. Accept only those two
layouts. The complete 4 KiB table sector must match apart from the slot
length and its checksum. Identity and assets can sit inside the larger
slot. Cap writes at `[0x10000, 0x310000)` in either case. Check the same
physical table digest again before restoration. Never install the build's
partition table to resolve a mismatch.

1. Match both USB identities, versions, ports and serial owners to the local
   service. Check the pending queue and hold its firmware update lock.
2. While new USB scans are paused, ask macOS to re-enumerate just the target
   by its unique registry entry and serial number. Use normal device access.
   Stop if access is refused or the other board's registry entry changes.
3. Require the original target back on the same port with no reader and the
   other board still connected. Verify the target again in the ROM loader.
4. After rollback, release the lock and verify both USB versions, authenticated
   pairings and Bluetooth links on the same service process. Keep the other
   board connected until verification finishes.

Supply a **new** output directory. For exploration use `--hold` in a terminal
instead of `--output`. Wait for `BENCH READY`, run the viewer or tests separately
and stop them before pressing Enter to restore. Close the viewer or suite
within 30 minutes. Automatic restoration cannot take a port held by another
session. Do not unplug the board.

Keep `.runtime/device-lab/backups/` private. Each trial stores the exact
affected sectors, hashes and recovery status. It checks the chip, USB identity,
flash capacity, protections and live partition table, verifies the original
bytes against the release and writes only at `0x10000`. Any mismatch stops the
trial. Verify the restored sectors, original version and authenticated pairing
before moving on. If the host or cable fails during a write, keep the backup
and verify the original target and layout again before recovery. Never use
full-chip erase or a full image as a shortcut.

If the selected port disappears before restoration, the tool keeps the update
and port locks and waits up to 20 seconds for the original path. It checks the
full USB identity and requires a free port before the ROM and layout checks.
It never switches to another port or retries a failed write. If the wait
expires or a check fails, keep the private backup and stop the bench.

After backup, the programmer rechecks its update lock, service process,
pairings, pending work, USB identity and both macOS serial device nodes.
During a temporary trial, use the same checkout for the viewer. It checks
the active programmer, port, full chip identity, model and image before
opening the port. For an automatic trial, `pending-restore` is incomplete.
Only a matching restoration record can finish that run.

Before restoring, the programmer compares all affected sectors with the
expected test write, including padding and any untouched original sectors.
If the original is already present it reads it back without writing. After
an interrupted first write it accepts only original, erased or attempted
bytes in the write span, with the remainder unchanged. Unexpected changes
require a manual recovery review. Keep power connected and preserve the
backup. Do not override the checks or start another trial.
