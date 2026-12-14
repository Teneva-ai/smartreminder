# AgentReminder · FoloToy AI Passport

适用于 FoloToy AI Passport（ESP32-C3，8 MB Flash，240 × 320 屏）。**固件 0.3.33 配合主机 0.5.35 优先使用低功耗蓝牙。** 首次通过 USB 配对，在通行证上按中键确认。升级后重新接入 USB 即可识别原配对。Mac 铃铛菜单会显示每台设备的通知通道，蓝牙授权或开关有问题时可以直接进入系统设置。

设备从 CW2017 读取电量。USB 图标表示接入 USB 主机，单独接充电器时可能不显示。公开固件沿用电量计已有的电芯参数，读数无效时隐藏电量。请勿仅凭电池容量选择其他电芯参数。

**换电脑时**，把 Passport 用 USB 接到新 Mac，核对设备上的电脑名称后按中键确认。确认后会替换原电脑的配对，换回去也需要再次确认。拒绝或等待 60 秒会保留原配对。本次连接不会重复提醒，可从铃铛菜单点「配对设备并同步 Wi-Fi…」重试。接回当前配对的 Mac 无需再确认。

蓝牙认证成功并保持 2 秒后关闭 Wi-Fi。开机或失去蓝牙后等待 8 秒，再尝试已配置的 Wi-Fi。两种无线连接均不可用时，可以继续用 USB。配对时通过 USB 自动同步 Mac 当前的 2.4 GHz 网络。首次或手动配对缺少信息时，可在配对窗口补填或点「跳过」。日常重插 USB 会静默重试，仍需补填时可从铃铛菜单设置。Mac 使用其他频段时可选择同一局域网的 2.4 GHz 接入点。支持个人网络和 PEAP/MSCHAPv2，要求设备和电脑可以互访。保存配置和实际连通是两个状态。密码只保存在设备 NVS，不写入主机配置或日志，设备未开启 NVS 静态加密。

无待审批时，30 秒无操作后关闭背光。短按任一键唤醒，首次短按不会清除通知。新通知和审批会自动点亮屏幕。开机或断开后，蓝牙前 30 秒快速广播，未连接时再降低广播频率。认证完成后，设备向 Mac 请求省电连接参数，实际参数由双方协商。

Firmware 0.3.33 and host 0.5.35 prefer Bluetooth LE, then optional authenticated Wi-Fi, then USB. Reconnect USB once after upgrading. Pairing tries to sync the current 2.4 GHz network. Fill in missing details or choose Skip. Reconnecting USB retries silently. The bell menu shows the active connection and backup settings. Bluetooth can be used without Wi-Fi credentials. The backlight turns off after 30 seconds with no pending approval. Tap once to wake the screen.

The USB symbol indicates host presence. The public build preserves the CW2017 cell profile and hides invalid readings. A blank gauge may need a vendor-confirmed profile before it can report a percentage.

**Switching computers** — Connect Passport to the new Mac over USB. Check the computer name on the device and press the middle button to replace the previous pairing. Switching back also requires confirmation. Decline or wait 60 seconds to keep the current pairing. To retry on the same connection, use **Pair device and sync Wi-Fi…** in the bell menu. Reconnecting to the paired Mac needs no confirmation.

| 场景 | 上键 | 中键 | 下键 |
| --- | --- | --- | --- |
| 审批 / USB 配对 | 拒绝 | 同意 | 交回电脑 |
| 二选一 | 第一项 | 第二项 | 交回电脑 |
| 仅电脑可回答的问题 | 向上滚动 | 向下滚动 | 交回电脑 |
| 通知列表 | 上一张 | 下一张 | 短按清除当前通知，长按切换音量 |
| 空闲页 | — | 长按切换横竖屏 | 长按切换音量 |

长按中键约半秒可在任意页面切换横竖屏，重启后保留方向。横屏时把有三个键的一边转到上方，提示从左到右对应三个实体键。竖屏时提示沿右侧竖排。短按在松键后生效。

较长的二选一选项显示在正文区。审批和问题的长正文会自动滚动。长按上键可往下翻，到末尾后再次长按上键可回到开头。上键、中键、下键按设备竖放时右侧从上到下命名。[FoloToy 正面按键示意](https://ai-passport.folotoy.cn/guides/getting-started/)

Hold the middle button for about half a second on any screen to switch between portrait and landscape. The orientation survives a restart. In landscape, turn the three-button edge to the top so the labels line up from left to right. In portrait, the labels line up along the right side. Hold the button nearest the upper-right corner in portrait to scroll through long cards.

横竖屏空闲页均在主机名下方固定显示「蓝牙」「USB」「Wi-Fi」。绿色表示已连到服务，灰色表示未连接或待机。下一行显示「音量：大声」「音量：小声」或「音量：静音」。横屏通知页也显示音量档位，消息卡片上的主机名和项目名各占一行。

收到新审批、问题或通知时，屏幕点亮并显示卡片。默认播放两声短促的「滴滴」，每声 120 毫秒，间隔 208 毫秒。1 秒内连续收到多张卡片只播放一组提示音。在空闲页或通知页，长按下键约半秒，按「大声 → 小声 → 静音 → 大声」循环切换，每次松手后再长按。切换到有声档时自动试听两声。小声档将相同波形的振幅减半，音高、时长和间隔保持不变。重启后保留档位，升级前打开提示音的设备沿用大声档，静音设备保持静音。通知页短按下键会清除当前通知。

In both orientations the idle screen shows Bluetooth, USB and Wi-Fi in one row. Green means connected to the service. Gray means disconnected or on standby. The idle and notification screens show the volume level. By default, incoming cards play two 120 ms beeps separated by 208 ms. Cards arriving within one second share one cue. On the idle or notification screen, hold the lower of the three buttons on the right for about half a second to cycle through Loud, Soft and Mute. Each audible level plays a preview. Soft uses the same two beeps at half the digital amplitude. The setting survives a restart. Upgrades preserve mute and map the previous On setting to Loud. A short press clears the selected notification.

## 安装与恢复

1. 用 [FoloToy 官方桌面工具](https://ai-passport.folotoy.cn/tools/desktop-app/) 备份通行证当前的完整 Flash。备份可能包含设备身份及私有配置，请保存在本机。
2. 从仓库根目录运行 `bash install.sh --flash --board folotoy-passport` 安装主机服务并刷机。已安装主机服务时，也可用 `bash flash.sh --board folotoy-passport` 只刷设备。脚本先校验镜像，再读取现有分区表。通过校验后，仅写入位于 `0x10000`、至少 3 MiB 的唯一工厂应用分区。
3. 首次安装后，在配对卡出现时按中键确认。把 Passport 添加到已配对其他设备的主机时，接入通行证并执行 `node ~/.agentreminder/app/host/agentreminder.js pair`。

需要用 [官方本地玩法安装工具](https://ai-passport.folotoy.cn/tools/web-flasher/) 安装完整玩法时，选择 `AgentReminder-AI-Passport-full.bin`。它从 `0x0` 写入，范围止于 `0x310000` 前，并会写入新的分区表。首次启动会初始化 NVS。完整安装前，请根据当前玩法的实际分区表核对身份、配置和素材的存放位置。实测设备的素材区从 `0x310000` 开始，`cardid` 位于 `0x356000`。

For a compatible Passport, run `bash install.sh --lang en --flash --board folotoy-passport`, or use `bash flash.sh --lang en --board folotoy-passport` to flash only. The script verifies the images and the on-device partition table before writing the single factory app at `0x10000`. Back up the current board with the official desktop tool before replacing its app. The full image is available for the official community-play installer and includes a replacement partition table.

## 从源码构建

安装 PlatformIO 和 esptool 4.9.0 后，在仓库根目录运行：

```sh
bash firmware/build-passport.sh
```

脚本生成合并镜像、应用镜像和 SHA-256 校验值。

旧版蓝牙固件曾实测在原分区表上仅刷应用后启动，设备通过 USB 握手及字库自检。右侧中间键可确认配对。关闭主机测试服务的 USB 数据链路并重启服务后，设备通过蓝牙重新连接，完成了一次实体键审批和完成通知显示。

## 公司 Wi-Fi（PEAP/MSCHAPv2）

USB 配网会读取 Mac 当前成功认证的网络、对应的钥匙串账号密码和服务器证书链。无法读取账号时，Mac 会显示安全输入框。设备要求 CA 链校验和服务器证书指纹均通过；不关闭证书校验，也不导出客户端私钥。认证服务器换证后需通过 USB 重新配网。此流程暂不支持 EAP-TLS、TTLS、MFA 或网页认证。

新版铃铛菜单提供备用 Wi-Fi 设置：可选择 USB 设备和独立的 2.4 GHz 网络，补填账号密码，读取或选择 CA 和服务器指纹，并查看 Wi-Fi 与服务连接状态。普通审批无需先结束才能配网；设备正在配对或刷机时暂不可保存。

0.3.23 已在公司 PEAP/MSCHAPv2 网络上完成真实关联，证书链检查和服务器指纹匹配均通过。主机暂停 USB 数据通道后，设备仍通过加密 Wi-Fi 接收测试通知并返回心跳，随后 USB 通道恢复。主机优先使用从 USB 学到的设备 IP，并在认证成功后保存地址，以兼容不提供 mDNS 发现的企业网络。随后曾观察到 USB 串口消失时，Wi-Fi 服务仍在线。电池续航和断电冷启动仍需另行验收。
