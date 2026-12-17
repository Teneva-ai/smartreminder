# Troubleshooting & Offline Help

> Back to [SmartReminder README](../README.md) · [简体中文](troubleshooting.zh.md)

Open the built-in offline guide anytime from the bell menu: **Help…**. You can search by topic or by an on-screen prompt (for example, `no audio`). Clear the search box to restore all 10 topics. Clicking **?** in the top-right corner of the device wizard opens pairing instructions directly, even while the local host service is temporarily disconnected.

## Common Issues

| Situation | What to Do First |
| --- | --- |
| **No hardware yet or skipping sign-up** | Choose **Set up later** in the wizard, then run **Settings → Send Test Notification** to verify the menu bar bell in standalone mode. |
| **Bell icon missing after install** | Open `~/Applications/AgentReminder.app` from Finder. Confirm no older bell process is mid-operation with a device, then retry connecting. |
| **New board only lights up, or existing device prompts first-time install** | Try a data-capable USB cable, connect only one board directly, and wait ~9 seconds. For an existing device, replug to verify. First-time flashing overwrites stock firmware—back up and confirm the board model first. |
| **Two boards connected at once** | You can inspect both versions simultaneously, but keep only the target board plugged in when pairing or flashing (verify via the last 4 digits of the device ID). If unpaired, enter the wizard via **Check Device Firmware…**. |
| **Test notification works, but real tasks do not alert** | Check **Local Agent Integration** and hook trust status, then restart the target agent client. Note: test notifications do not support voice reply. |
| **Reply button is greyed out or no audio heard** | Press the middle button to view the reason. Test with a fresh local Codex completion notification and speak only after the recording prompt appears. If status is unclear, check the original session. |
| **Firmware version unconfirmed** | Keep power connected, replug the original device, finish pairing, and re-check. Do not immediately re-flash. |

## CLI Help

Run the following in Terminal for the full offline reference:

```bash
node ~/.agentreminder/app/host/agentreminder.js help --lang en
```

Append a topic number to jump directly: `02` for pairing, `06` for voice reply, or `08` for upgrades. Adjust the path if you used a custom install directory.
