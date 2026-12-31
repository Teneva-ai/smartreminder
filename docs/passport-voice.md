# Voice replies on AI Passport and Waveshare

[简体中文](passport-voice.zh.md) · [Device controls](hardware-and-buttons.md#board-controls) · [Offline help](../host/help.en.md)

[SmartReminder 0.6.20](release-0.6.20.md) includes AI Passport 0.3.67 and Waveshare 0.3.50. Update the Mac first. Choose **Devices → Check device firmware** or **Check device firmware** in the 0.6.18 bell menu. Verify one board at a time and keep it connected until the bell confirms the version.

Recording starts more reliably on AI Passport, including after a muted startup. Both models reduce gaps in speech. If you see Recording unavailable, check the firmware version in Devices → Check device firmware. Wait for alerts to finish, then try again. If the issue persists, reply from the original chat.

## Send a reply

For a live Codex question, open Details and select **Write your own reply** when offered. Press middle to open the voice screen. Hold right (bottom in portrait) to speak and release to reply in the original turn. To disable voice on one board, turn off **Show Details** on that board. This also hides notification details. You can still choose a numbered answer. After sending a voice reply to a completion, you can turn the page or go back as soon as the receipt appears.

If ChatGPT keeps the original chat open, enable **Settings → Codex → Sync desktop approvals and questions** and reopen ChatGPT after updating. SmartReminder can then reply through the open chat once it is idle. It never creates a new chat or switches models.

On the paired Mac, enable **Settings → Codex → Device voice replies (preview)**. Voice is off by default. Use the Codex runtime bundled with ChatGPT and a model with audio input. Enable Details on the board. A local Codex completion card can show **Reply in details**. Choose Details → Reply and check the computer and conversation before recording. Opening the reply screen leaves the microphone off.

Hold right in landscape or bottom in portrait and speak after **Recording** appears. Release to send. On Waveshare you can also hold the touch control and slide off it to cancel. Cancel before recording if the destination is wrong. Device and Mac language choices are independent.

Release at **Limit reached** to send up to 30 seconds. Continuing to hold until timeout cancels. Silent clips, recordings under 0.4 seconds, unreliable input or a lost connection prevent partial submission. If the chat is busy, wait or continue on the Mac. If told to check the Mac, inspect the original chat before retrying. Older cards showing Record and Stop use the six-second mode with explicit confirmation.

## Audio and privacy

Both devices downsample the 16 kHz microphone input to 8 kHz mono and send IMA ADPCM over the paired link. Audio uses 4,000 bytes per second, or 120,000 bytes for 30 seconds before framing. An 8, 16 or 32 KiB ring buffer absorbs short delays. Overflow cancels. The Mac temporarily holds chunks in memory and clears them on cancel or timeout.

The board withholds the last fragment until release and signal checks pass. The Mac decodes WAV, checks the model and original session, and appends the audio there. Codex may retain it in history. There is no separate transcription API, model switch or new chat. Local use needs no registration. Remote approval grants do not enable remote voice.

The [implementation comparison](passport-voice.zh.md) records push-to-talk streaming, server transcription and local transcription alternatives. Streaming fits the device memory budget and keeps submission tied to release.
