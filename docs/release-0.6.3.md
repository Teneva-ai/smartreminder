# SmartReminder 0.6.3 · Build 50

[English](#english) · [简体中文说明](../README.md) · [English guide](../README.en.md)

## 简体中文

**候选版。** 本次更新分两步。先升级 Mac 服务，再按需逐台升级设备。单机使用无需注册，已有配对和联机设置随服务升级保留。

| 组件 | 版本 | 功能变化 |
| --- | --- | --- |
| Mac 服务 | 0.6.2 → 0.6.3 | 中英文离线帮助、更新说明、独立固件检查、本机 Codex 语音回复开关。之后由 updates.teneva.ai 提供签名更新。 |
| AI Passport | 0.3.33 → 0.3.51 | 最近 10 条通知、未读数、详情翻页、自动已读、统一设置页，以及最长 30 秒的按住录音。 |
| 微雪 2.16 英寸 | 0.3.34／0.3.35 → 0.3.36 | 与 Passport 共用通知、设置和语音操作。支持触屏，正文默认 35 像素，可选 40。 |

从铃铛「帮助」搜索[操作指南](../host/help.zh.md)，设备向导「？」可直达配对说明。全新安装、尚未配对时，可从「检查设备固件」进入向导。

### 升级前后

SmartReminder 0.6.1 和 0.6.2 仍需通过 GitHub 获取这次升级。AgentReminder 0.5.46 和升级后的 SmartReminder 0.6.3 从 updates.teneva.ai 获取签名更新。仅供归档的 0.6.1 清单不会触发安装。

1. 在铃铛菜单选择「检查更新」。旧版铃铛可能先显示版本号，安装器在替换服务前补充功能说明。选「稍后」保留当前版本。
2. 服务重启后查看一次性提示。可从「设置 → 本版新功能」重新查看。安装 Mac 服务不会自动刷写设备。
3. 打开「设置 → 检查设备固件」。可同时查看多块设备。要更新时，只接目标设备的 USB 数据线，核对型号、编号尾号、版本变化和新增功能，再确认。旧 Passport 若提示「升级旧固件」，保留蓝牙连接并按向导操作。
4. 保持 USB 连接，等待原设备报告目标版本。若提示版本未确认，重新连接并核对版本，避免直接重复刷写。完成后从铃铛菜单发送测试通知。

### 两款设备的操作

- 电量显示在机器名右侧。微雪的绿色闪电表示正在充电。Passport 的 USB 图标表示已连接 USB 主机，电量暂时读不到时显示「--%」。

- **微雪按键变化**　配对和审批改为中键同意，右键将审批交回电脑。音量和方向移到设置。可直接点屏幕按键，滑动正文，按住录音键后原地松开发送，滑出取消。

- 首页右键打开通知，优先显示最新未读。停留两秒或进入详情即为已读。每条通知单独保存，铃铛仍按会话分组。
- 首页中键进入设置。可调整音量、字号、方向、显示详情和自动熄屏。关闭详情会同时停用设备回复。
- 在 Mac「设置」开启「Codex 语音回复（试用）」。看到「进入详情可回复」时按中键打开详情，按中键「回复」，按住右键（竖屏下键），看到「录音中」再说话，松开发送。录满 30 秒会停止收音，请及时松手。
- 需要 ChatGPT 桌面端内置的 Codex 和支持音频输入的模型。录音以音频附件追加到原会话，可能随会话保留。回复使用只读环境。「会话忙，请稍后」可能表示另一处 Codex 正在使用原会话。请等待任务完成或在原窗口继续。发送状态不确定时，先在电脑核对原会话。

跨电脑通知与审批仍按原设置工作。来自其他电脑的通知只读，跨电脑语音留待后续版本。已运行较高版本的设备无需降级。

## English

**Release candidate.** Update the Mac service first, then upgrade one device at a time if needed. Local use requires no SmartReminder account. Existing pairings and networking preferences carry over.

| Component | Version | Changes |
| --- | --- | --- |
| Mac service | 0.6.2 → 0.6.3 | Bilingual offline help, change summaries, a separate firmware check and optional local Codex voice replies. Future updates use signed downloads from updates.teneva.ai. |
| AI Passport | 0.3.33 → 0.3.51 | Ten individual notifications, unread count, paged details, automatic read status, unified settings and hold-to-record replies up to 30 seconds. |
| Waveshare 2.16-inch | 0.3.34 or 0.3.35 → 0.3.36 | Same history, settings and voice controls as Passport, with touch and 35 px (default) or 40 px text. |

Open Help from the bell to search the [operating guide](../host/help.en.md). The question mark in Device setup opens the pairing instructions. On a new installation, Check device firmware can take you straight to setup.

### Upgrade and verify

SmartReminder 0.6.1 and 0.6.2 still need GitHub for this upgrade. AgentReminder 0.5.46 and SmartReminder 0.6.3 use signed updates from updates.teneva.ai. The archived 0.6.1 manifest does not trigger installation.

1. Choose **Check for updates** from the bell. Older menus may initially show only a version. The installer shows the changes before replacing the service. Choose **Later** to stay on the current version.
2. After the service restarts, review the one-time summary. Reopen it from **Settings → What’s new**. Installing the Mac service leaves device firmware untouched.
3. Open **Settings → Check device firmware** to compare all connected boards. To flash a board, attach only that board by USB. Verify the model, ID suffix, version and changes before confirming. For **Upgrade legacy firmware**, keep Bluetooth connected and follow the guide.
4. Leave USB connected until the same board reports the target version. If the version is unconfirmed, reconnect and check it before considering another flash. Send a test notification from the bell.

### Controls on both boards

- Battery status appears to the right of the computer name. A green bolt on Waveshare means charging. Passport shows a USB icon when connected to a USB host and “--%” when the battery reading is unavailable.

- **Waveshare button change** — Middle accepts pairing and approvals. Right returns approvals to the Mac. Find volume and rotation in Settings. Tap controls or swipe the text. Hold the recording control and release in place to send. Slide off to cancel.

- Press right on Home to open the newest unread card. Viewing a card for two seconds or opening details marks it read. The board keeps individual messages. The bell groups them by conversation.
- Press middle on Home for volume, font, orientation, Show Details and screen timeout. Turning off Show Details also disables replies on that device.
- Enable **Settings → Codex voice replies (preview)** on the Mac. When “进入详情可回复” appears, press middle for details, press middle again for Reply, then hold right (bottom in portrait). Speak when recording starts. Release to send. Capture stops at 30 seconds. Release promptly when full.
- Requires the Codex runtime bundled with ChatGPT and an audio-capable model. Audio is appended to the original conversation and may remain in its history. The reply runs read-only. A busy thread may still be open for writing in another Codex process. Wait for the task to finish or continue in the original window. If delivery is uncertain, check the original conversation before trying again.

Cross-computer notifications and approvals retain their existing settings. Notifications from other computers are read-only. Remote voice is deferred. Keep a newer device version installed.
