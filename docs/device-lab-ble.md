# Why BLE startup hits the Waveshare IDLE0 watchpoint in ESP-EMU

[简体中文](device-lab-ble.zh.md) · [Run the device lab](device-lab.md) · [Acceptance record](device-lab.md#acceptance) · [USB stream with physical BLE](device-lab-radio.md)

**Conclusion**

The evidence points strongly to an interaction between ESP-EMU 1.7.0's virtual Bluetooth callbacks and the ESP32-S3 SDK's small idle stack. A simulated CPU really does store into the protected area. A standalone Arduino sketch can reproduce it without SmartReminder. Keep the shipping firmware, build flags and stack checks intact. The installed Waveshare was connected over BLE. The local rebuild was never installed on hardware.

## Reproduce

After [setup](device-lab.md), run these commands separately from the repository root. The two diagnostics deliberately return nonzero on the observed fault.

```sh
python3 tools/device-lab/lab.py diagnose-ble
python3 tools/device-lab/lab.py test wave --backend stock-hci
python3 tools/device-lab/lab.py test boards
```

1. `diagnose-ble` builds a [standalone sketch](../tools/device-lab/repro/src/main.cpp) and runs [five controls](../tools/device-lab/diagnose.py) without SmartReminder, LVGL, enrollment data, host, display or touch models. `diagnosis.json` records hashes of the app, ELF, console logs and task traces, along with callback return sites and idle allocations. A block returns 2, an unexpected outcome returns 1. Review the workaround if the block disappears.
2. `stock-hci` boots through ROM and the bootloader with the ordinary app and matching ELF. Confirming USB enrollment starts BLE. This produced `Stack canary watchpoint triggered (IDLE0)` and exit 1. Preserve the failure.
3. `test boards` runs ordinary Passport and the assisted Waveshare profile below. `test all` adds the original boot path, separate lab builds and bundled firmware controls. Tests use disposable host state, one-time pairing and local simulated controllers. They never operate a physical device.

### Same S3 sketch image across four controls

Tested on Apple Silicon, macOS 27.3.1, PlatformIO espressif32 6.12.0, Arduino-ESP32 2.0.17 and ESP-IDF 4.4.7. The first four rows use the same app `888f552ef5b2…` and its ELF. The sketch prints compile-time SDK defaults. The assisted run records the virtual override separately.

| Chip | Controller and boot | Observed |
| --- | --- | --- |
| S3 | Built-in controller, ordinary boot | IDLE0 watchpoint |
| S3 | Silent external HCI endpoint, ordinary boot | Received `01 03 0c 00`, the HCI Reset command. Same fault with zero replies |
| S3 | Built-in, direct app start | Same IDLE0 fault. Skipping the bootloader alone has no benefit |
| S3 | Built-in, direct app start with stack assist | Reached advertising and the next Arduino loop |
| C3 | Same source, built-in, ordinary boot | Reached advertising and the next loop. The SDK defaults to 2304 idle bytes without the same end-of-stack watchpoint |

In an additional external Bumble comparison, both the minimal S3 and ordinary SmartReminder failed after the first HCI Reset. The silent endpoint reproduces this without relying on any controller response. The sketch only tests startup. The full application tests cover GATT, encrypted sessions, visible messages and original request outcomes.

The ordinary application descriptors on both boards say `esp-idf: v4.4.7 38eeba213a` and `v4.4.7-dirty`. The latter is embedded in the prebuilt Arduino SDK, independent of the checkout's Git status. Its debug line numbers differ from upstream. For example, the ELF labels the two allocations `port_common.c:189–190`. Use the upstream links for function semantics and the actual ELF, instructions and traces for execution paths.

### Recheck without a debug port

Since `cf2ca5a`, `diagnose-ble` separates firmware console output from emulator diagnostics. It compares VHCI callback return PCs with the instruction after the interrupt wait in `esp_pm_impl_waiti` in the matching ELF. Only completed returns count here. A missing return cannot establish a return site. These counts describe the observed runs and can vary.

| Standalone sketch | Returns after wait / completed returns | Resume PC | Total idle stack bytes |
| --- | ---: | --- | ---: |
| S3 ordinary | 19 / 19 | `0x42095406` | 2048 |
| S3 silent HCI | Send-available callback started, no return | None | 2048 |
| S3 direct | 19 / 19 | `0x42095406` | 2048 |
| S3 assisted | 29 / 29 | `0x42095406` | 3072 |
| C3 ordinary | 29 / 29 | `0x4208eb82` | 2304 |

An additional ordinary Waveshare app probe used a disposable pairing, the built-in controller and no host. All 19 returns before the unassisted fault and all 28 in the assisted five-second observation window resumed at this app's `0x42156842`, immediately after `waiti 0`. This measures callback context. Full communication tests use the external virtual controller. [Emulator heap tracing](https://github.com/espressif/esp-emulator/blob/b6a3fa9c29d4c1f4ae53bf5849239dbc34f92b08/docs/guides/HOST-INTERFACES.md#heap-tracing) on both the sketch and the Waveshare app showed the two idle stacks going from 2048 to 3072 bytes combined. Their two task control blocks stayed at 688 bytes combined. The assisted diagnostic fails if heap evidence for both stacks is missing.

## Observations and inference

[ESP-EMU uses the matching ELF to intercept VHCI](https://github.com/espressif/esp-emulator/blob/b6a3fa9c29d4c1f4ae53bf5849239dbc34f92b08/docs/guides/BLE.md). The [Bluedroid send-available callback](https://github.com/espressif/esp-idf/blob/v4.4.7/components/bt/host/bluedroid/hci/hci_hal_h4.c#L488-L493) posts work downstream. The Waveshare SDK has 1024-byte idle stacks with both the write watchpoint and software canary enabled.

- Debugging the ordinary app `e9a069a94a68…` at `host_send_pkt_available_cb` showed CPU0 running `IDLE0`. SP `0x3fcf4600` was 604 bytes from the stack base `0x3fcf43a4`. The standalone sketch had the same distance. With a larger virtual IDLE0 stack, both the transmit-ready and receive callbacks unwound through `0x50002003` to `esp_vApplicationIdleHook` and `prvIdleTask`. This identifies the emulated context. It does not establish the hardware callback context.
- Fault PC `0x40383f3f` is `s32i.n a8, a1, 28`. A1 `0x3fcf43b0` gives a store at `0x3fcf43cc`, inside `0x3fcf43c0…0x3fcf43df` by [IDF's upward 32-byte alignment](https://github.com/espressif/esp-idf/blob/v4.4.7/components/freertos/port/xtensa/port.c#L386-L399). The backtrace includes `xPortEnterCriticalTimeout`, `vTaskSwitchContext` and interrupt exit. The store can trigger the guard before crossing the actual stack base.
- Adjusting only the allocation and registered size of IDLE0 to 2048 bytes during virtual startup left IDLE1 untouched and passed the original 12 scenarios. Two further trials with 1280 and 1536 bytes per core both passed. We selected 1536, adding 1024 bytes in total across the two simulated cores. The stack checks remain enabled. The early debugger pilot exposed a wildcard GDB listener and has been stopped. The delivered tools never start GDB or require a debug port.

## Hardware cross-check

[PR #16](https://github.com/Teneva-ai/smartreminder/pull/16) recorded a service-driven upgrade of Waveshare to 0.3.48, Bluetooth reconnection and one targeted Bluetooth delivery. Two read-only queries of the existing 0.6.18 service at 16:27 and 16:35 UTC both showed a Waveshare running 0.3.48 with BLE enabled, connected and preferred. No test message, flash read, reset or write was sent to that device. The status endpoint supplies no application hash.

A separate rebuild of `85fe642` had the same S3 app length as bundle `fa2a1de516a7…`. All 65 differing bytes were within the ELF digest at `[176,208)`, the final checksum byte and the 32-byte digest. The rebuild with its own ELF also hit IDLE0 in ESP-EMU. Comparing the current S3 build to that rebuild outside the same metadata leaves only four changed bytes at `0x1410…0x1413` in the [BLE name](../firmware/src/ble_transport.cpp), AgentReminder to SmartReminder. Eight functions matched in address, length and instructions across both builds, covering idle allocation, idle hook, watchpoint, both VHCI callbacks, critical-section entry, task switching and the idle task. This comparison applies to Waveshare only. The historical test and live connection do not qualify the newly built application on hardware.

## What the assist changes

The [loader](../tools/device-lab/s3.py) restricts the application workaround to `wave --backend sim-hci`. It checks app and ELF hashes, chip, SDK, symbols, IRAM instructions and both heap call targets. It uses [ESP-EMU loader options](https://github.com/espressif/esp-emulator/blob/b6a3fa9c29d4c1f4ae53bf5849239dbc34f92b08/docs/guides/CLI.md) to start the app directly and overlay one byte each in two immediate constants in the virtual IRAM copy of [vApplicationGetIdleTaskMemory](https://github.com/espressif/esp-idf/blob/v4.4.7/components/freertos/port/port_common.c#L154-L182). These control allocation and the size registered with the scheduler. The app file, ELF, bundles and sources stay unchanged. This profile cannot validate ROM, the bootloader or original stack headroom.

An EN reset discards the overlay. Instead `reboot` saves the emulator's private scratch flash, checks that only NVS and erased tail padding changed, and starts a new process with both bytes applied again. Only `fresh` replaces both flash and host. Unknown versions and layouts are refused. Unexpected resets and watchpoints fail the test. `verify` checks boot and image records for each restart.

On emulator or SDK changes rerun the standalone controls and unassisted `stock-hci` first. Retire the assist once ordinary boot reliably handles BLE replay, restarts, approvals and questions. Keep this accommodation out of production firmware.
