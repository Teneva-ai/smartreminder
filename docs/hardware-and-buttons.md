# Hardware Pairing, Buttons & Codex Voice Reply

> Back to [SmartReminder README](../README.md) · [简体中文](hardware-and-buttons.zh.md)

## Pairing from the Menu Bar Bell

On first launch with no paired hardware, the **Device Setup Wizard** opens once automatically. Choose **Set up later** to use SmartReminder in zero-hardware mode, or open **Add Device…** from the bell menu anytime. Standalone pairing requires no Teneva Hub login.

1. **Connect one board over USB**: The wizard spends ~9 seconds detecting existing firmware. Because both supported boards share a USB identifier, select your physical model during the countdown on first setup. Back up stock firmware before first-time flashing.
2. **Confirm pairing on the device**: When the screen shows **Pair this computer**, confirm on the device (short-press the middle button on current firmware; Waveshare `0.3.34`/`0.3.35` used the right button). If pairing times out, click **Retry Pairing** or **Continue Pairing…** from the bell menu.
3. **Send a test notification**: Click **Send Test Notification** in the wizard (targets the current device) or **Settings → Send Test Notification** (targets all local devices).

### BLE-First & Backup 2.4 GHz Wi-Fi

- **BLE primary**: Both Waveshare (`0.3.38`) and AI Passport (`0.3.53`) with host `0.6.5` prefer Bluetooth Low Energy. Approve macOS Bluetooth permission when prompted; once the menu shows **Bluetooth LE** or **Backup Wi-Fi**, you can unplug USB and run on battery or USB power.
- **Automatic failover**: The device turns off Wi-Fi 2 seconds after a stable BLE link is established. If BLE stays disconnected for 8 seconds, it falls back to the saved 2.4 GHz Wi-Fi network.
- **Credentials stay off disk**: Wi-Fi passwords are written directly to the device over USB and never stored in host configs or logs. Both personal Wi-Fi and enterprise **PEAP/MSCHAPv2** are supported (captive portals and guest isolation are not). See the [AI Passport Guide](../firmware/release/folotoy-ai-passport/README.md) and [Protocol Docs](protocol.md).
- **Switching Macs**: Plug the device into a new Mac over USB and confirm the hostname on-screen to transfer pairing (declining or waiting 60 seconds keeps the prior Mac).
- **Multiple boards**: One Mac can pair multiple boards simultaneously; each row shows name/model, last 4 digits of device ID, active channel, USB status, and battery level.
- **Flashing notes**: Connect only one board when flashing. If the Waveshare serial port does not appear, hold **BOOT/−** while plugging in USB, then release. See [Waveshare flashing guide](https://docs.waveshare.com/ESP32-S3-Touch-AMOLED-2.16/Instructions-For-Use) and [Passport backup & restore](../firmware/release/folotoy-ai-passport/README.md).

## Button Map & Everyday Controls

Portrait Up / Middle / Down buttons correspond to Landscape Left / Middle / Right. When the screen is asleep, the first press wakes it.

| Screen | Left (Portrait Up) | Middle | Right (Portrait Down) |
| --- | --- | --- | --- |
| **Home** | — | Settings | Notifications |
| **Notification List** | Back | Details (blank if Details disabled) | Next (loops) |
| **Settings** | Back | Adjust | Next (loops) |
| **Notification Details** | Back | Voice Reply | Next Page |
| **Approval** | Deny | Approve | Return to Mac (hold to scroll) |

- **Waveshare AMOLED 2.16"**: With USB facing down, Left / Middle / Right are `BOOT/−`, `PWR`, and `+`. You can also tap on-screen buttons, swipe card text, or press-and-hold the on-screen mic button (release in place to send, slide off to cancel).
- **Auto-read & sync**: Viewing a card for 2 seconds or opening Details marks it read and syncs with the Mac menu bar.
- **On-device settings**: Press Middle from Home, then cycle through **Volume**, **Font Size**, **Orientation**, **Show Details**, **Auto-Sleep** (`15s` / `30s` default / `60s`), and **Language** (saved independently per device).

## Codex Voice Reply (Local Beta)

Enable **Settings → Codex Voice Reply (Beta)** in SmartReminder `0.6.3+` (requires AI Passport `0.3.51+` or Waveshare `0.3.36+` and ChatGPT Desktop built-in Codex with an audio-capable model).

| Mode | Record | Send | Cancel |
| --- | --- | --- | --- |
| **Standard (Passport & Waveshare)** | Hold Right (Portrait Down) after seeing **Recording** (up to 30s) | Release to send | Press Left (Portrait Up) before recording |
| **Compatibility Mode** | Short-press **Record**, then **Stop** (up to 6s) | Middle button (**Send**) | **Cancel** on confirm screen |

- Voice replies append a new turn to the original local Codex session (read-only sandbox; no new conversation is created) and work on any of the last 10 local Codex completion notifications.
- Works standalone without a Teneva account; notifications from other Macs remain read-only. See [Voice Recording Scope](passport-voice.md) for full details.
