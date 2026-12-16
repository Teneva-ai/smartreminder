# SmartReminder 0.6.4 · Build 51

## English

SmartReminder now starts in English on new installations. The Mac, AI Passport 0.3.52 and Waveshare 0.3.37 each remember their own language. Existing Mac installations keep their choice. Previously paired devices start in Chinese after upgrading from Chinese-only firmware. Notifications retain their original text.

1. Review the changes in the bell menu, install the service update and reopen **Settings → What’s new**. Close the device guide before choosing **Settings → Language → English / 简体中文**. Offline help follows this choice. For a one-time override run `node ~/.agentreminder/app/host/agentreminder.js help 05 --lang en`.
2. Update each board separately through **Settings → Check device firmware**. Connect only the target board by USB, check the model, ID suffix and versions, then confirm. Keep it connected until the same board reports the new version. If verification times out, reconnect and check the version before retrying.
3. On Home press middle for Settings, press Next five times to select Language, then press Adjust. In Chinese use 设置 → 下一条 → 语言 → 调整. Waveshare also accepts touch. Restart and send a test notification to check the selection.
4. Older boards retain their existing controls until updated. Waveshare through 0.3.35 uses right to approve. From 0.3.36 use middle. Local Codex voice replies still require opt-in and an audio-capable model. Remote notifications remain read-only for voice.

[English guide](../README.md) · [Offline help](../host/help.en.md)

## 简体中文

SmartReminder 新安装默认英文。Mac、AI Passport 0.3.52 和微雪 0.3.37 分别保存语言。Mac 升级时保留原来的选择。已配对设备从纯中文固件升级后保留中文。通知原文不变。

1. 在铃铛菜单核对说明并升级服务，重启后可在「设置 → 本版新功能」回看。关闭设备向导后，选择 **Settings → Language → 简体中文**。离线帮助跟随语言设置。临时指定中文可运行 `node ~/.agentreminder/app/host/agentreminder.js help 05 --lang zh`。
2. 从「设置 → 检查设备固件」逐台升级。只用 USB 连接目标板，核对机型、编号尾号和版本再确认。保持连接直到同一设备报告新版本。验证超时时先重连查看版本，再决定是否重试。
3. 首页中键进设置，按五次「下一条」选到「语言」，按「调整」切换。英文界面使用 Settings → Next → Language → Adjust。微雪也可触摸操作。重启后发送测试通知，确认语言保留。
4. 未升级的设备沿用原有操作。微雪 0.3.35 及以前按右键同意，0.3.36 起按中键。本机 Codex 语音回复仍需手动开启并使用支持音频的模型。远程通知不支持语音回复。

[中文指南](../README.zh.md) · [离线帮助](../host/help.zh.md)
