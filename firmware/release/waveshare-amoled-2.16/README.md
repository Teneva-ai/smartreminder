# 微雪 ESP32-S3-Touch-AMOLED-2.16 固件

**SmartReminder 0.6.3 候选版搭配微雪 0.3.36。** 升级前只连接目标板，核对编号和版本。0.3.34／0.3.35 右键同意，升级后中键同意、右键回电脑。等待重启后向导确认版本，再发送测试通知。

**Waveshare 0.3.36 for SmartReminder 0.6.3.** Press middle to confirm pairing or approve. Press right to hand an approval back to the Mac. Use [Help 05–07](../../../host/help.en.md) for notification history, local Codex voice replies and touch controls.

**微雪固件 0.3.36，Mac 服务 0.6.3。** 插入 USB 后服务会核对已有配对，首次配对或换电脑时请核对主机名并短按中键确认。设备优先使用低功耗蓝牙。失去蓝牙 8 秒后尝试已保存的 2.4 GHz Wi-Fi，蓝牙恢复稳定 2 秒后关闭 Wi-Fi。两者都不可用时仍可通过已配对的 USB 接收通知和审批。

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
