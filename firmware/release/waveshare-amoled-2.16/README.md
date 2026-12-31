# SmartReminder · Waveshare ESP32-S3-Touch-AMOLED-2.16 0.3.50

0.3.50 改善麦克风采样，减少语音中的断音。看到「录音中」后再说话。

0.3.50 improves microphone capture to reduce gaps in speech. Wait for Recording before speaking.

[简体中文](#简体中文) · [English help](../../../host/help.en.md) · [Release notes](../../../docs/release-0.6.20.md)

**Codex questions.** Read the question, then press the middle button (Details) to see the options without submitting. Details shows one numbered option at a time. Press right (bottom in portrait) to cycle and middle to confirm. Press left to reread the question, then left again to answer on the Mac. The number stays visible while the answer scrolls. A pending approval stays in front.

For a live Codex question, open Details and select **Write your own reply** when offered. Press middle to open the voice screen. Hold right (bottom in portrait) to speak and release to reply in the original turn. To disable voice on one board, turn off **Show Details** on that board. This also hides notification details. You can still choose a numbered answer.

**Scroll speed.** In Settings, press Next four times from Volume. Press Adjust to choose Slow (default, 2× the 0.6.16 speed) or Fast (4×) for long names and text. The board remembers your choice after a restart.

**Notification previews.** The Mac and project names each have a dedicated 22 px row. Long names scroll sideways. Long previews and details start scrolling after 2.6 seconds. Turning a page or swiping the text pauses automatic scrolling for 5.5 seconds. In Settings → Volume, Adjust cycles through High → Low → Quiet → Mute. Quiet halves the digital amplitude of Low. Audible levels play a preview. Restarting or upgrading keeps the selected level.

**Codex permissions.** Reopen ChatGPT after updating the Mac service. With desktop approvals enabled, check the tool or file and network access on the card. Press middle to allow, left to deny or right to hand back to the Mac. Tool consent is for one call. Listed file and network permissions apply only to this turn. You can also tap the corresponding button.

**Several Macs.** Compare the six digits on the board and in the bell before pressing middle to accept USB pairing. Up to four Macs keep separate pairings. In Settings → Mac, press Switch to select each Mac in turn, then Auto. Manual selection survives restart. In Auto, verified USB can switch Macs. When idle, the first authenticated wireless link wins. Bluetooth connects to one Mac. To free a slot, select a Mac and confirm Forget Mac → Review. Wi-Fi and the encrypted Hub copy are retained.

**Optional Hub key.** On a signed-in Mac, choose Teneva Hub → Save encrypted key over paired USB. Use a separate passphrase of at least 12 characters. Pair the board with the new Mac, choose Sign in from this board and enter that passphrase. Verify each action on the board. Existing Hub join approvals still apply. Keep a separate backup. Replace the copy after key rotation and erase it before handing over the board.

**On the board**, open Settings and press Next until Wi-Fi is selected. Use the middle key or tap the matching Waveshare control. For verified networks, use AI Passport 0.3.55 or Waveshare 0.3.41 and SmartReminder 0.6.10 or later.

- **Wi-Fi** switches On or Off independently of Bluetooth and USB. On automatically tries saved 2.4 GHz networks. Off keeps the saved settings. Previous Auto and Always settings both become On. Keeping both radios on can shorten battery life.
- **Wi-Fi sync** copies the Mac’s network settings over paired Bluetooth or USB. On 5 or 6 GHz, the Mac checks for a compatible 2.4 GHz network with the exact same name. If you see Check Mac, review the preselected network or pick another 2.4 GHz network. When you request sync on the board, macOS may ask once to autofill the current personal network’s password from Keychain. If you decline or no password is available, enter it in the Mac window. Update Mac means the service needs updating.
- **Testing** means the board is joining the selected network and checking that its IP address stays stable. **Saved** confirms storage. **Not saved** leaves the old networks available. Check the password, signal and router, then sync again. **Turn on** means the board holds the latest request in memory. Enable Wi-Fi before restarting to test and save it.
- **Status** shows **Wi-Fi only** after joining the network and **Linked** after the paired Mac authenticates over Wi-Fi. If it stays on Wi-Fi only, wake the Mac, open the bell and check that both devices can reach each other on the LAN. With Wi-Fi on and a saved network, press **Retry** while disconnected to reconnect immediately. When connected, the middle button is hidden. If you see Sync first, choose Wi-Fi sync.
- **Bluetooth** toggles independently. Both switches survive a restart. With both off, use paired USB or turn a radio back on. Notifications and replies still go through the paired Mac.

**After changing networks**, connect the paired board by USB with Wi-Fi on. If the Mac detects a different network and the board has no Wi-Fi link to the service, the bell offers to sync once per USB connection. Check the board ID and network, then choose **Sync** or **Skip**. Skip keeps your saved networks. If the name or security differs, choose a 2.4 GHz network manually. Bluetooth can stay connected.

**Adding another network.** Pair once, then sync at each location. The board keeps up to four distinct network names, including the existing one after an upgrade. A verified password change updates the same slot. A fifth network replaces the oldest written entry after verification. Large enterprise certificates can fill storage sooner. If the Mac is unavailable for about 45 seconds, the board tries other saved networks, then waits before repeating. Bluetooth stays independent.

A blue outline marks a press. Release middle promptly on the same card to approve. Holding or changing cards cancels the press. On Waveshare, tap Allow and release inside it. Sliding off or mixing touch and keys does not approve.

With SmartReminder 0.6.20, connect only the target over USB and use **Devices → Check device firmware**. Check the ID suffix, versions and changes. Wait for the same board to reconnect and report the target version. Send a test notification.

From Home press middle for **Settings**. Press **Next** until **Language** is selected and **Adjust** to switch. In Chinese use 设置 → 下一条 → 语言 → 调整. New boards start in English. Previously paired boards keep Chinese on upgrade. Switching affects this board alone and survives a restart.

| Screen | Left / top | Middle | Right / bottom |
| --- | --- | --- | --- |
| Home | — | Settings | Alerts |
| Alert | Back | Details if enabled | Next |
| Details | Back | Reply or explanation | Page |
| Settings | Back | Adjust | Next |
| Approval | Deny | Allow | To Mac |
| Question preview | To Mac | Details | Page when needed |
| Question details | Back | Confirm or open voice | Next, hold to scroll |
| Card labeled First and Second | First | Second | To Mac |

The first press wakes the display. Opening details or viewing a card for two seconds marks it read. Alerts opens the newest unread of ten. In Settings adjust volume, font, layout, details, scroll speed, screen timeout (15, 30 or 60 seconds) and language. Disabling details hides voice replies on this board. Hold right or bottom to scroll long requests.

After Language, **Next** cycles through Wi-Fi, Wi-Fi sync, Status, Bluetooth, Mac and Forget Mac. Press **Next** until **Mac** is selected. **Switch** appears with two or more paired Macs. Under **Forget Mac**, **Review** shows the selected Mac before you confirm removal.

Enable local Codex voice replies on the Mac. On eligible cards choose Details → Reply. Check the destination, hold the recording control, speak after Recording appears and release to send to the original conversation. The limit is 30 seconds. No new conversation is created. If the result is uncertain, check the Mac before retrying.

Use a short press on PWR for Allow. Firmware through 0.3.35 used the right button. Tap the labels after rotation. Slide off Hold to cancel. Text defaults to 35 px with 40 px available. A green bolt beside the battery means charging. Orange indicates 15% or less without charging.

Bluetooth LE is preferred. Wi-Fi and Bluetooth reconnect independently. Paired USB provides fallback. Configure personal Wi-Fi or PEAP/MSCHAPv2 over paired USB or encrypted Bluetooth after verifying enterprise trust on the Mac. Device storage is unencrypted. For recovery, use the image offsets listed below only on the 16 MB board with 8 MB PSRAM.

Choose **Unpair…** on a device row in the bell, check the ID and confirm. This works online or offline. Only this Mac forgets the pairing and local name. Other devices stay paired. The board keeps its history and Wi-Fi settings. To reconnect, use USB and confirm a new pairing. If the cable is still attached, choose **Continue pairing… → Retry pairing**.

## 简体中文

**Codex 选择题**　收到选择题后，先看题目，按中键「详情」查看选项。这一步不会提交。详情页一次显示一个选项和序号，右键（竖屏下键）切换，中键确认。左键返回题目，再按左键可回电脑作答。文字滚动时序号仍然可见。等待中的审批会保留在前面。

Codex 提问后若继续工作，可在题目详情选「自行撰写回复」（如有），按中键进入语音界面。按住右键（竖屏下键）说话，松开发送到原会话的当前轮次。只想在某台设备上停用语音时，在该设备关闭「显示详情」。这也会隐藏通知详情，但仍可选择编号选项。

**滚动速度**　在「设置」中从「音量」按四次「下一条」，再按「调整」切换「慢」（默认，为 0.6.16 的 2 倍速）和「快」（4 倍速）。长名称和正文共用此设置，重启后保留。

**通知预览**　电脑名和项目名各占一行，字号为 22 像素，长名称横向滚动。长通知和详情显示 2.6 秒后自动滚动，按键翻页或滑动正文后暂停 5.5 秒。在「设置 → 音量」按「调整」，依次切换「大声 → 小声 → 轻声 → 静音」。轻声的数字振幅为小声的一半。有声档会试听，重启或升级后保留档位。

**Codex 权限。** 更新服务后重开 ChatGPT。启用桌面双端审批时，核对卡片上的工具、文件路径和联网请求，短按中键同意、左键拒绝、右键回电脑。工具仅授权一次，列出的文件和联网权限仅本轮有效。也可轻点对应按钮。

**多台电脑。** 用 USB 配对时先核对铃铛和设备上的六位码，再按中键同意。最多保存 4 台电脑的独立配对。在「设置 → 电脑」按「切换」依次选择，循环一轮回到「自动」。手动选择重启后保留。自动模式允许已验证的 USB 切换电脑，空闲时先通过无线认证的电脑接管。蓝牙一次连一台。释放名额时先选中电脑，再到「移除电脑 → 查看」核对确认，Wi-Fi 和加密联机密钥会保留。

**可选的联机密钥。** 用 USB 接到已配对且已登录的 Mac，从 Teneva Hub 选择保存加密密钥，设置至少 12 个字符的独立口令。新 Mac 配对后，从设备登录并输入该口令。每次操作都要在设备上确认。原有 Hub 加入审批仍生效。请另行备份密钥，更换账户密钥后替换副本，转交设备前删除副本。

**在设备上**从首页进入「设置」，按「下一条」选到 Wi-Fi。按中键操作，微雪也可点对应的屏幕按键。验证后保存网络需要 AI Passport 0.3.55 或微雪 0.3.41，搭配 SmartReminder 0.6.10 或更高版本。

- **Wi-Fi** 独立开关。开启后在已保存的 2.4 GHz 网络间自动切换，关闭保留配置。旧版「自动」和「常开」升级后均为开启。蓝牙连接和 USB 插拔不改变开关，同时开启两种无线功能可能缩短续航。
- **同步网络** 通过已配对的蓝牙或 USB 获取 Mac 的网络配置。若 Mac 使用 5 或 6 GHz，会先查找同名且认证方式兼容的 2.4 GHz 网络。看到「查看电脑」时，请核对备用 Wi-Fi 窗口预选的网络，或手动选择其他 2.4 GHz 网络。由设备发起同步时，macOS 可能会请求一次钥匙串授权，自动填入当前个人 Wi-Fi 的密码。若拒绝或没有保存密码，请在 Mac 窗口手动输入。「升级服务」表示需要更新 Mac 服务。
- **验证中** 表示设备正在试连并检查 IP 地址是否稳定。「已保存」表示写入成功。「未保存」时保留原网络，请检查密码、信号和路由器后重新同步。「等开启」表示设备只在内存中暂存最后一次同步，请在重启前打开 Wi-Fi 完成验证和保存。
- **网络状态** 显示「仅连网络」表示已接入 Wi-Fi，「服务在线」表示已通过 Wi-Fi 和配对的 Mac 建立认证连接。若一直显示「仅连网络」，请唤醒 Mac、打开铃铛，检查两端能否在局域网中互访。已保存网络且 Wi-Fi 开启时，掉线后可按中键「重试」。已连接时隐藏中键提示。看到「先同步」时，回到「同步网络」从电脑获取配置。
- **蓝牙** 可单独开关。两个开关重启后保留。全部关闭时可通过已配对的 USB 使用，或在设备上重新打开无线连接。通知和回复仍经过配对的 Mac。

**换网后**，保持设备 Wi-Fi 开启，用 USB 接回已配对的设备。若 Mac 检测到网络变化，且设备尚未通过 Wi-Fi 连上服务，铃铛会自动弹出同步提示，每次接线只提示一次。核对设备编号和网络后点「同步」，或点「跳过」保留原配置。名称或认证方式不匹配时，请手选 2.4 GHz 网络。蓝牙可以保持连接。

**添加其他网络。** 只需配对一次，到新地点后再同步。设备按网络名称最多保存 4 个网络，包含升级前已有的网络。同名网络改密后验证通过才更新，第 5 个网络验证成功后替换最早写入的一项。大容量企业证书可能提前占满存储。约 45 秒仍连不上 Mac 时，设备会尝试其他已保存的网络，之后间隔一段时间再试。蓝牙不受影响。

在铃铛的设备行选择「解绑…」，核对编号后确认。在线、离线均可。只删除这台 Mac 上的配对和本地名称，其他设备仍保持配对。设备上的历史消息和 Wi-Fi 设置会保留。再次使用时，请接入 USB 并在设备上确认新配对。若线还连着，点「继续配对… → 重新配对」。

审批时按下中键会出现蓝框，在同一卡片上短按松手即可同意。长按或换卡会取消这次按压。微雪也可轻点「同意」并原地松开，滑出或混用触屏和实体键不会批准。

首页中键进设置，按「下一条」选到「语言」，中键「调整」切换。英文界面用 Settings → Next → Language → Adjust。新设备默认英文，已配对设备首次升级保留中文。与 Mac 分开保存，重启后保持。

**SmartReminder 0.6.20 搭配微雪 0.3.50。** 升级前只连接目标板，核对编号和版本。0.3.34／0.3.35 右键同意，升级后中键同意、右键回电脑。等待重启后向导确认版本，再发送测试通知。

**Waveshare 0.3.50 for SmartReminder 0.6.20.** Press middle to confirm pairing or approve. Press right to hand an approval back to the Mac. Use [Help 05–07](../../../host/help.en.md) for notification history, local Codex voice replies and touch controls.

**微雪固件 0.3.50，Mac 服务 0.6.20。** 插入 USB 后服务会核对已有配对，添加电脑时先核对主机名和配对码，再短按中键确认。设备优先使用低功耗蓝牙。Wi-Fi 和蓝牙独立重连。电脑为每块板选择一条本地投递路径，优先蓝牙，其次 Wi-Fi 和 USB。两者都不可用时仍可通过已配对的 USB 接收通知和审批。

电量计检测到电池时在机器名右侧显示剩余百分比。绿色闪电表示电源芯片报告正在充电，充满或停止充电时闪电消失。电量不高于 15% 且没有充电时显示橙色。新版压缩字库并在 PSRAM 中缓存常用字形，保留原字号和字形。

配对时可通过 USB 同步个人网络或 PEAP/MSCHAPv2 企业网络。首次使用公司网络，先在 Mac 登录并按系统提示确认服务器信任。只检测到 5/6 GHz 时，在铃铛的备用 Wi-Fi 设置中选择可与 Mac 互通的 2.4 GHz 接入点。Wi-Fi 连接使用每台设备独立的主机名和加密会话。旧版的个人网络可继续使用，重新配网后以新配置为准。设备 NVS 未开启静态加密。

首页中键设置，右键通知。通知页左键返回，中键详情，右键下一条。设备保留最近 10 条，停留两秒或打开详情即已读。详情左键返回，中键回复，右键下一页。见[双板操作说明](../../../host/help.zh.md)。

设置页左键返回，中键调整，右键下一条。音量、35／40 像素正文（默认 35）、方向、显示详情、滚动速度和熄屏时间均可保存。关闭详情会隐藏回复。点屏幕按键与短按实体键作用相同，滑动正文可滚动。

从「语言」继续按「下一条」依次选中 Wi-Fi、同步网络、网络状态、蓝牙、电脑和移除电脑。按「下一条」选到「电脑」，配对至少两台 Mac 后会显示「切换」。「移除电脑」的「查看」会先显示选中的电脑，确认后才移除。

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
