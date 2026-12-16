# FoloToy AI Passport integration

[简体中文 and research references](folotoy-feasibility.zh.md) · [Device manual](../firmware/release/folotoy-ai-passport/README.md)

SmartReminder runs as an independent community firmware image alongside the existing Mac service. The original identity-card experience can sync profile data and images over Bluetooth. The project has no verified background update or button-return interface for that firmware. FoloToy toy MQTT capabilities do not establish compatibility with Passport.

Community installation replaces the active application and any data in the written range. Back up the complete device first. The examined unit stores assets starting at 0x310000 and identity at 0x356000. Verify the partition table for each device. Supported updates replace only the application. The merged community image must end before the asset area.

The side green light indicates charging. A controllable GPIO and vibration hardware have not been established. The firmware uses the screen and speaker and leaves unidentified pins alone.
