# Agent device testing · feasibility and design

[简体中文](device-lab-research.zh.md) · [Run the lab](device-lab.md) · [Subsequent results](device-lab.md#acceptance) · [S3 BLE follow-up](device-lab-ble.md) · [Device protocol](protocol.md) · [Physical acceptance](release-checklist.md)

## Decision after the bench probes, 2026-12-29

Run the **unmodified PlatformIO application** on a virtual chip. Attach the display, buttons and touch controller to the buses the firmware actually uses. Put a private test host on the other end of USB or virtual GATT. Give an agent a local browser view and the same controls through a narrow API. Treat the hardware-dependent checks in the release checklist as a separate gate.

The baseline was `origin/main` at `b3ca60a` on Apple Silicon, macOS 27.3.1. The open setup-guide PR [#28](https://github.com/Teneva-ai/smartreminder/pull/28) edits the two READMEs. The local event-adapter, inbox, launcher and universal-firmware branches have separate work in progress. The last has five more **preview** targets (BOX-3, AMOLED 2.06, LCD 4.3, 5 and 7), different panel abstractions and an in-process UI test. No standalone MessageHub or Message Protocol V2 specification was located in the checked branches, worktrees, Hub documentation, organization code search or Drive. Keep the host test adapter outside the daemon. Do not repurpose product messages, introduce a new event vocabulary on the wire or assume V2 compatibility. Future ports need an explicit board profile and separate evidence.

## Mainline hardware and software

| Target | Screen and input on the bus | Build and constraints |
| --- | --- | --- |
| FoloToy AI Passport, 0.3.64 | [ST7789P3](../firmware/src/board_passport.h), native 240×320, hardware landscape 320×240. SPI CS 1, SCK 8, MOSI 9, D/C 20. ADC1 channel 0 resistor ladder. No touch. | ESP32-C3, 8 MiB flash, 3 MiB factory app at 0x10000, 80 MHz after setup. ES8311 and CW2017. |
| Waveshare ESP32-S3-Touch-AMOLED-2.16, 0.3.48 | [CO5300](../firmware/src/board_config.h), 480×480. QSPI CS 12, SCK 38, D0–3 on 4–7. CST9220 at 0x5A, SCL 14, SDA 15, IRQ 11. BOOT/− 0, + 18 and AXP2101 PWR at 0x34. | ESP32-S3, 16 MiB flash, 8 MiB OPI PSRAM, 6 MiB OTA application. ES8311 output, ES7210 input. |

[PlatformIO](../firmware/platformio.ini) 6.2.0, espressif32 6.12.0, Arduino ESP32 2.0.17, GCC 8.4, LVGL 9.2.2 and ArduinoJson 7.2.0 built both targets. MicroLink is a separate experiment. The general PlatformIO board banner lists the development kit's default memory. The configured partitions, memory type and boot image headers determine the two actual layouts. The source and the release images have the same reported version but different hashes. Record the image hash in addition to the version.

[UI](../firmware/src/ui.cpp) draws partial RGB565 regions into `BoardDisplay::draw`, with software rotation and even alignment on the square panel. [Firmware](../firmware/src/main.cpp) dispatches JSON after authentication. The [BLE server](../firmware/src/ble_transport.cpp) uses Bluedroid, per-board service B623A0C0…, C1 writes and C2 notifications, MTU 185, a 2-byte length and maximum 16 KiB plaintext. [RadioSession](../firmware/src/radio_session.cpp) and the [host Session](../host/bluetooth.js) use fresh nonces, directional HMAC-SHA256 key derivation and AES-256-GCM. The USB discovery and pairing proof, history, read receipts and question capability come from the existing protocol. No test should mark a link verified in lieu of completing its handshake.

## What actually ran

- **Baseline.** `bash host/tools/verify.sh firmware` passed 17 C++ programs, both Wi-Fi profile configurations, both firmware builds, font and size checks. The linker reported RAM / flash of 82,580 / 3,068,528 bytes on Passport and 90,320 / 5,265,369 on Waveshare. Static RAM figures exclude heap and task stacks.
- **[ESP-EMU 1.7.0](https://github.com/espressif/esp-emulator/releases/tag/v1.7.0).** Ran the released Passport full image and the four Waveshare release pieces at 0, 0x8000, 0xe000 and 0x10000. Both returned a USB-JTAG hello. Then ran local builds with matching ELFs. Observed the initial screens, the enrollment prompt and the decision with the new pairing saved. This exercised the actual chip binary, including LVGL, fonts, GPIO / ADC or touch, serial parsing and NVS. No physical port was opened.
- **[esp32sim 0.5.0](https://github.com/mikroverk/esp32sim/releases/tag/v0.5.0).** Both release images booted from the 20260528 ROM ELFs. S3 with `--board custom --device 2:480:480:0:co5300 --flash-mb 16 --psram-mb 8 --tft-png screen.png` reported 31 frames and displayed the home screen after five virtual seconds. Touch initialization failed with that configuration. C3 reached application startup with the known missing core dump partition warning. No C3 display was validated here. Both local ELFs were rejected by `--ble` for missing `_bt_controller_bss_start`. The [source](https://github.com/mikroverk/esp32sim/tree/60e94fc398c7435fa393fff00d0f5fc1f31202f5) has virtual BLE and CST92xx models. Availability of a model alone cannot establish compatibility with these binaries.
- **[Wokwi](https://docs.wokwi.com/guides/esp32).** Supports these CPUs and custom firmware. The official peripheral matrix excludes Bluetooth. The [catalog](https://docs.wokwi.com/getting-started/supported-hardware) did not provide a ready match for the two full boards. Custom chip work would be needed. [CI](https://docs.wokwi.com/wokwi-ci/cli-installation) requires a token, unavailable here. No firmware was uploaded and no Wokwi execution is claimed.
- **[LVGL PC port](https://github.com/lvgl/lv_port_pc_vscode/blob/a5e0cd488bac841a53b5728b038186045ee5b10c/src/hal.c).** Its SDL pointer misses our direct ADC and raw touch path. Built a native probe from mainline `ui.cpp`, the project's pinned LVGL, real packed glyphs and temporary board/service shims adapted from the local universal branch. Both 240×320 and 480×480 passed font initialization, buffer change and a simulated middle press from Home to Settings. A good fast layout test. This does not execute the firmware binary or the radio.
- **[Agentic HIL](https://github.com/agentic-hil/agentic-hil/tree/7771ac7acfa60f80e0e3514a2227a2405701dd8f).** Ran upstream tests for machine locks, port identity and exclusion, ESP32 images, flash capture and evidence. 165 passed, 31 platform skips, 3 doctor failures. The tool rejected fake debugger paths in the system temporary directory. Re-running those three with the upstream fixtures in a non-temporary workspace passed. Useful coordination and evidence patterns. Its generic controls still need a SmartReminder screen and gesture adapter. No programmer was invoked on hardware.

## What made the binaries work

[Co-simulation](https://github.com/espressif/esp-emulator/blob/b6a3fa9c29d4c1f4ae53bf5849239dbc34f92b08/proto/esp_cosim.proto) must claim clock/data pins as well as CS. The drivers use software chip select. Claiming just CS yielded **zero** screen transfers. Passport uses D/C. Treat panel inversion as part of ST7789P3 initialization and follow the current memory access direction. Waveshare sends the LCD command in the middle byte of the 24-bit address phase. Pixel data can continue across transactions. Capture logical RGB565 in the same coordinates accepted by firmware input.

The [example CST9220](https://github.com/espressif/esp-emulator/blob/b6a3fa9c29d4c1f4ae53bf5849239dbc34f92b08/examples/parts/cst9220/src/lib.rs) returned a check code that [SensorLib](../firmware/lib/SensorLib/src/touch/TouchDrvCST92xx.cpp) rejects. The test peripheral must expose the 0xCACA prefix, continue split I²C reads at the correct byte, report a valid single contact, send falling edges and reverse the board's swap/mirror. Test transitions include a clean release. Use millivolts for the three Passport buttons. Taps on their on-screen labels can operate them, but a touch or swipe on the Passport body is unsupported.

With [virtual HCI](https://github.com/espressif/esp-emulator/blob/b6a3fa9c29d4c1f4ae53bf5849239dbc34f92b08/docs/guides/BLE.md), Bumble 0.0.236 needed an explicit unsupported-command reply to vendor opcode 0xFD09. Passport then advertised, connected, negotiated MTU 185 and exposed its real service and two characteristics. At this stage application traffic was still unverified. S3 with BLE enabled repeatedly triggered an IDLE0 stack canary during Bluetooth startup. A virtual NVS entry `ar/bt-enabled=false` allowed touch pairing and USB verification without modifying firmware code. Keep the crash visible as an emulator limitation under investigation. Do not infer a hardware crash or a working S3 radio.

## Physical screen streaming assessment

Use a separate test build and an explicit serial port on an authorized bench. Keep the production image, Device Check, BLE characteristics, Wi-Fi and host daemon unchanged. A stream should copy or compress the **flushed strip** before LVGL reuses it, without an entire shadow screen on the C3. Frame sequence, bounds and resynchronization matter when the receiver stalls. A dropped region must invalidate the picture. Forward gestures to the normal sampling path. On a dedicated board require a test identity before enabling injection. Avoid an unauthenticated LAN input listener.

| Measure | Passport | Waveshare |
| --- | ---: | ---: |
| Full RGB565 | 153,600 B | 460,800 B |
| Largest existing draw buffer | 7,680 B | 15,360 B |
| Raw at 10 full frames/s | 1.536 MB/s | 4.608 MB/s |
| Raw frame at 115200 baud 8N1, theoretical | 13.3 s | 40 s |
| Home frame in runs of two-byte count and RGB565, on Mac | 13,640 B | 18,824 B |
| Home frame zlib level 1, on Mac | 6,082 B | 9,418 B |

The compression experiment used the captured initial screens with missing optional peripherals. It excludes framing and per-strip restarts. Dirty rectangles and runs favor flat cards. Noise and fast scrolling can erase that benefit. Compression costs scale with changed pixels. The target USB-JTAG peripheral is native USB, so the line coding above **does not measure USB throughput**. Wi-Fi could handle larger frames but would compete with delivery, expose sensitive pixels and require separate authenticated access. Measure actual frame rate, backlog, CPU, heap low-water mark, key latency and radio stability on a dedicated unit before relying on a hardware stream.

## Acceptance plan

Separate device lifecycle and transport from screen and gesture controls. Hold an OS lock per resource. Use a private directory and ephemeral pairing, never an installed account. Make input and observation available to Computer Use before writing regression steps. Assert behavior with the actual host inbox, pending request and answer identity, wire events, clock and captured pixels. Store a manifest, action log, sanitized device events, screenshots and per-scenario outcomes. Distinguish simulated hardware, physical runs, deterministic assertions, visual observations and unfinished checks. An acceptance failure must leave evidence and a nonzero status. A successful simulated run cannot qualify a release.
