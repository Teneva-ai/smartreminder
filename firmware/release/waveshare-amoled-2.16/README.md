# SmartReminder · Waveshare ESP32-S3-Touch-AMOLED-2.16 0.3.38

[简体中文](#简体中文) · [English help](../../../host/help.en.md) · [Release notes](../../../docs/release-0.6.7.md)

A blue outline marks a press. Release middle promptly on the same card to approve. Holding or changing cards cancels the press. On Waveshare, tap Allow and release inside it. Sliding off or mixing touch and keys does not approve.

With SmartReminder 0.6.7, connect only the target over USB and use **Settings → Check device firmware**. Check the ID suffix, versions and changes. Wait for the same board to reconnect and report the target version. Send a test notification.

From Home press middle for **Settings**. Press **Next** five times for **Language** and **Adjust** to switch. In Chinese use 设置 → 下一条 → 语言 → 调整. New boards start in English. Previously paired boards keep Chinese on upgrade. Switching affects this board alone and survives a restart.

| Screen | Left / top | Middle | Right / bottom |
| --- | --- | --- | --- |
| Home | — | Settings | Alerts |
| Alert | Back | Details if enabled | Next |
| Details | Back | Reply or explanation | Page |
| Settings | Back | Adjust | Next |
| Approval | Deny | Allow | To Mac |
| Two choices | First | Second | To Mac |

The first press wakes the display. Opening details or viewing a card for two seconds marks it read. Alerts opens the newest unread of ten. In Settings adjust volume, font, layout, details, screen timeout (15, 30 or 60 seconds) and language. Disabling details hides voice replies. Hold right or bottom to scroll long requests.

Enable local Codex voice replies on the Mac. On eligible cards choose Details → Reply. Check the destination, hold the recording control, speak after Recording appears and release to send to the original conversation. The limit is 30 seconds. No new conversation is created. If the result is uncertain, check the Mac before retrying.

Use a short press on PWR for Allow. Firmware through 0.3.35 used the right button. Tap the labels after rotation. Slide off Hold to cancel. Text defaults to 35 px with 40 px available. A green bolt beside the battery means charging. Orange indicates 15% or less without charging.

Bluetooth LE is preferred. After 8 seconds without Bluetooth, the board tries saved 2.4 GHz Wi-Fi. Once Bluetooth is stable for 2 seconds Wi-Fi sleeps. Paired USB provides fallback. Configure personal Wi-Fi or PEAP/MSCHAPv2 over USB after verifying enterprise trust on the Mac. Device storage is unencrypted. For recovery, use the image offsets listed below only on the 16 MB board with 8 MB PSRAM.

Choose **Unpair…** on a device row in the bell, check the ID and confirm. This works online or offline. Only this Mac forgets the pairing and local name. Other devices stay paired. The board keeps its history and Wi-Fi settings. To reconnect, use USB and confirm a new pairing. If the cable is still attached, choose **Continue pairing… → Retry pairing**.

## 简体中文

在铃铛的设备行选择「解绑…」，核对编号后确认。在线、离线均可。只删除这台 Mac 上的配对和本地名称，其他设备仍保持配对。设备上的历史消息和 Wi-Fi 设置会保留。再次使用时，请接入 USB 并在设备上确认新配对。若线还连着，点「继续配对… → 重新配对」。

审批时按下中键会出现蓝框，在同一卡片上短按松手即可同意。长按或换卡会取消这次按压。微雪也可轻点「同意」并原地松开，滑出或混用触屏和实体键不会批准。

首页中键进设置，按五次「下一条」选到「语言」，中键「调整」切换。英文界面用 Settings → Next → Language → Adjust。新设备默认英文，已配对设备首次升级保留中文。与 Mac 分开保存，重启后保持。

**SmartReminder 0.6.7 搭配微雪 0.3.38。** 升级前只连接目标板，核对编号和版本。0.3.34／0.3.35 右键同意，升级后中键同意、右键回电脑。等待重启后向导确认版本，再发送测试通知。

**Waveshare 0.3.38 for SmartReminder 0.6.7.** Press middle to confirm pairing or approve. Press right to hand an approval back to the Mac. Use [Help 05–07](../../../host/help.en.md) for notification history, local Codex voice replies and touch controls.

**微雪固件 0.3.38，Mac 服务 0.6.7。** 插入 USB 后服务会核对已有配对，首次配对或换电脑时请核对主机名并短按中键确认。设备优先使用低功耗蓝牙。失去蓝牙 8 秒后尝试已保存的 2.4 GHz Wi-Fi，蓝牙恢复稳定 2 秒后关闭 Wi-Fi。两者都不可用时仍可通过已配对的 USB 接收通知和审批。

电量计检测到电池时在机器名右侧显示剩余百分比。绿色闪电表示电源芯片报告正在充电，充满或停止充电时闪电消失。电量不高于 15% 且没有充电时显示橙色。新版压缩字库并在 PSRAM 中缓存常用字形，保留原字号和字形。

配对时可通过 USB 同步个人网络或 PEAP/MSCHAPv2 企业网络。首次使用公司网络，先在 Mac 登录并按系统提示确认服务器信任。只检测到 5/6 GHz 时，在铃铛的备用 Wi-Fi 设置中选择可与 Mac 互通的 2.4 GHz 接入点。Wi-Fi 连接使用每台设备独立的主机名和加密会话。旧版的个人网络可继续使用，重新配网后以新配置为准。设备 NVS 未开启静态加密。

首页中键设置，右键通知。通知页左键返回，中键详情，右键下一条。设备保留最近 10 条，停留两秒或打开详情即已读。详情左键返回，中键回复，右键下一页。见[双板操作说明](../../../host/help.zh.md)。

设置页左键返回，中键调整，右键下一条。音量、35／40 像素正文（默认 35）、方向、显示详情和熄屏时间均可保存。关闭详情会隐藏回复。点屏幕按键与短按实体键作用相同，滑动正文可滚动。

启用本机 Codex 语音后，看到「进入详情可回复」时进入详情，选择回复。按住右键或对应屏幕录音键，出现「录音中」后说话，松开发送，最长 30 秒。触屏录音时滑出按键会取消。

适用于
CO5300、CST9220、16 MB Flash 和 8 MB PSRAM 的微雪 2.16 英寸 AMOLED 板。

| 文件 | 写入地址 |
| --- | --- |
| bootloader.bin | `0x0000` |
| partitions.bin | `0x8000` |
| boot_app0.bin | `0xe000` |
| firmware.bin | `0x10000` |

从项目根目录运行 `bash flash.sh`。脚本逐个写入上述区域。
更新预编译文件时，从同一 PlatformIO 构建复制前三个构建输出
`bootloader.bin`、`partitions.bin`、`firmware.bin`，并取对应 Arduino
框架的 `tools/partitions/boot_app0.bin`，最后重新生成 `SHA256SUMS`。
