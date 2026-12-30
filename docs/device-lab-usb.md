# Physical USB acceptance

[简体中文](device-lab-usb.zh.md) · [Device lab](device-lab.md) · [Release checklist](release-checklist.md)

## Plan and limits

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

PlatformIO reported a static RAM increase of 1,080 bytes on Passport and 1,088 bytes on Waveshare. Reported flash use increased by 2,318 and 2,320 bytes respectively. The USB builds disable radios. These differences describe the complete test configurations. They cannot isolate the cost of the encoder or predict CPU utilization.

The simulator run at `06401c5` passed 16 ordinary and 14 USB scenarios on each board. The USB profiles excluded three BLE scenarios each. The four runs recorded 545 assertions, 270 PNGs, 143 crop checks and 220 independent panel comparisons. The offline verifier rejected eight modified traces per board, including reuse of boot identities, a shorter ELF digest, a retained test pairing, an abbreviated hold and a missing final refresh.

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
