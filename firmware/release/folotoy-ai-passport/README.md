# SmartReminder · AI Passport 0.3.67

0.3.67 减少断音，改善静音开机后的首次录音。看到「录音中」后再说话。

0.3.67 reduces gaps in speech and improves the first recording after a muted startup. Wait for Recording before speaking.

[简体中文](#简体中文) · [English help](../../../host/help.en.md) · [Release notes](../../../docs/release-0.6.20.md)

**Codex questions.** Read the question, then press the middle button (Details) to see the options without submitting. Details shows one numbered option at a time. Press right (bottom in portrait) to cycle and middle to confirm. Press left to reread the question, then left again to answer on the Mac. The number stays visible while the answer scrolls. A pending approval stays in front.

For a live Codex question, open Details and select **Write your own reply** when offered. Press middle to open the voice screen. Hold right (bottom in portrait) to speak and release to reply in the original turn. To disable voice on one board, turn off **Show Details** on that board. This also hides notification details. You can still choose a numbered answer.

**Scroll speed.** In Settings, press Next four times from Volume. Press Adjust to choose Slow (default, 2× the 0.6.16 speed) or Fast (4×) for long names and text. The board remembers your choice after a restart.

**Notification previews.** The Mac and project names each have a dedicated 18 px row. Long names scroll sideways. Long previews and details start scrolling after 2.6 seconds. Turning a page pauses automatic scrolling for 5.5 seconds.

**Codex permissions.** Reopen ChatGPT after updating the Mac service. With desktop approvals enabled, check the tool or file and network access on the card. Press middle to allow, left to deny or right to hand back to the Mac. Tool consent is for one call. Listed file and network permissions apply only to this turn.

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

The ESP32-C3 has 8 MB flash and a 240 × 320 display. Body text defaults to 24 px with 21 px available. Back up the original flash before installing a community image. Prefer the setup guide. The app-only image starts at `0x10000` on the supported partition layout. Never use the full image for routine upgrades. The public build does not program a battery profile. Use `bash firmware/build-passport.sh` to build without a cell profile.

Choose **Unpair…** on a device row in the bell, check the ID and confirm. This works online or offline. Only this Mac forgets the pairing and local name. Other devices stay paired. The board keeps its history and Wi-Fi settings. To reconnect, use USB and confirm a new pairing. If the cable is still attached, choose **Continue pairing… → Retry pairing**.

## 简体中文

**Codex 选择题**　收到选择题后，先看题目，按中键「详情」查看选项。这一步不会提交。详情页一次显示一个选项和序号，右键（竖屏下键）切换，中键确认。左键返回题目，再按左键可回电脑作答。文字滚动时序号仍然可见。等待中的审批会保留在前面。

Codex 提问后若继续工作，可在题目详情选「自行撰写回复」（如有），按中键进入语音界面。按住右键（竖屏下键）说话，松开发送到原会话的当前轮次。只想在某台设备上停用语音时，在该设备关闭「显示详情」。这也会隐藏通知详情，但仍可选择编号选项。

**滚动速度**　在「设置」中从「音量」按四次「下一条」，再按「调整」切换「慢」（默认，为 0.6.16 的 2 倍速）和「快」（4 倍速）。长名称和正文共用此设置，重启后保留。

**通知预览**　电脑名和项目名各占一行，字号为 18 像素，长名称横向滚动。长通知和详情显示 2.6 秒后自动滚动，按键翻页后暂停 5.5 秒。

**Codex 权限。** 更新服务后重开 ChatGPT。启用桌面双端审批时，核对卡片上的工具、文件路径和联网请求，短按中键同意、左键拒绝、右键回电脑。工具仅授权一次，列出的文件和联网权限仅本轮有效。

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

[0.3.67 功能变化与升级步骤](../../../docs/release-0.6.20.md) · [Changes and upgrade steps in English](../../../docs/release-0.6.20.md#english)

可同时接入多块板核对版本。刷写时请只保留这一台，通过「设备 → 检查设备固件」核对 USB 编号和升级说明。刷写后保持连接，等待同一设备报告 0.3.67。若超时先重插检查，不要立即再次刷写。

适用于 FoloToy AI Passport（ESP32-C3，8 MB Flash，240 × 320 屏）。**固件 0.3.67 搭配 SmartReminder 0.6.20 优先使用低功耗蓝牙。** 首次通过 USB 配对，在通行证上按中键确认。升级后重新接入 USB 即可识别原配对。Mac 铃铛菜单会显示每台设备的通知通道，蓝牙授权或开关有问题时可以直接进入系统设置。

设备从 CW2017 读取电量。USB 图标表示接入 USB 主机，单独接充电器时可能不显示。公开固件沿用电量计已有的电芯参数，读数无效时在机器名右侧显示「--%」，USB 接入提示独立显示。请勿仅凭电池容量选择其他电芯参数。

Wi-Fi 和蓝牙独立重连。电脑为每块板选择一条本地投递路径，优先蓝牙，其次 Wi-Fi 和 USB。两种无线连接均不可用时，可以继续用 USB。配对时通过 USB 自动同步 Mac 当前的 2.4 GHz 网络。首次或手动配对缺少信息时，可在配对窗口补填或点「跳过」。换网后重插 USB 时，可在弹窗中选择「同步」或「跳过」。Mac 使用其他频段时可选择同一局域网的 2.4 GHz 接入点。支持个人网络和 PEAP/MSCHAPv2，要求设备和电脑可以互访。保存配置和实际连通是两个状态。密码只保存在设备 NVS，不写入主机配置或日志，设备未开启 NVS 静态加密。

无待审批时，默认 30 秒无操作后关闭背光。可在设置中选择 15、30 或 60 秒。短按任一键唤醒，首次短按只唤醒屏幕。新通知和审批会自动点亮屏幕。开机或断开后，蓝牙前 30 秒快速广播，未连接时再降低广播频率。认证完成后，设备向 Mac 请求省电连接参数，实际参数由双方协商。

Firmware 0.3.67 and SmartReminder 0.6.20 prefer Bluetooth LE, then optional authenticated Wi-Fi, then USB. Reconnect USB once after upgrading. Pairing tries to sync the current 2.4 GHz network. Fill in missing details or choose Skip. When the network changes, reconnect USB to review the sync prompt. The bell menu shows the active connection and backup settings. Bluetooth can be used without Wi-Fi credentials. With no pending approval, the backlight turns off after 15, 30 (default) or 60 seconds of inactivity. Tap once to wake the screen.

The USB symbol indicates host presence. The public build preserves the CW2017 cell profile and hides invalid readings. A blank gauge may need a vendor-confirmed profile before it can report a percentage.

## 按键速查

横屏把按键边转到上方，从左到右为左、中、右键。竖屏时这三颗键依次是右侧的上、中、下键。熄屏后首次按键只唤醒。表中没有注明长按的操作均为短按。

| 页面 | 左键（竖屏上键） | 中键 | 右键（竖屏下键） |
| --- | --- | --- | --- |
| 首页 | — | 设置 | 通知 |
| 通知列表（显示详情开启） | 返回 | 详情 | 下一条 |
| 通知列表（显示详情关闭） | 返回 | — | 下一条 |
| 设置 | 返回 | 调整 | 下一条 |
| 通知详情 | 返回 | 回复（灰色时查看原因） | 下一页 |
| 回复准备 | 取消 | — | 按住说话 |
| 录音中 | — | — | 松开发送 |
| 兼容模式的确认页 | 取消 | 发送 | 重录 |
| 发送中 | — | — | — |
| 发送结果 | 返回 | — | — |
| 审批或 USB 配对 | 拒绝 | 同意 | 回电脑 |
| 选择题预览 | 回电脑 | 详情 | 长题目可翻页 |
| 选择题详情 | 返回 | 确认或进入语音 | 下一条，长按滚动 |
| 标有「第一项」「第二项」的卡片 | 第一项 | 第二项 | 回电脑 |
| 仅电脑可回答的问题 | 向上 | 向下 | 回电脑 |

**设置**　从首页按中键进入。右键「下一条」依次选中音量、字体、方向、显示详情、滚动速度、自动熄屏、语言、Wi-Fi、同步网络、网络状态、蓝牙、电脑和移除电脑。中键按屏幕提示操作，左键「返回」。按「下一条」选到「电脑」，配对至少两台 Mac 后会显示「切换」。「移除电脑」的「查看」会先显示选中的电脑，确认后才移除。

**显示详情**　默认开启。关闭后只显示通知卡片，隐藏语音标记和「只读」提示，同时停用设备回复。中键留空。审批、配对和问题不受影响。重新开启详情后，仍需电脑授权才能回复。通知不会创建 Codex 对话。确认发送的语音只追加到原对话，无法恢复原对话时停止发送。

**调字号**　在设置中选中「字体」，按中键「调整」。正文在 24 和 21 像素之间切换，默认 24 像素，沿用之前保存的选择。

**长按提示**　审批或问题正文超出一屏时提示长按右键滚动。竖屏时提示改为下键。提示固定在正文外，使用 18 像素字体，按键旁的主操作文字保持 24 像素。

**新通知**　收到新通知时自动切到对应卡片，包括设备正在显示设置或其他通知详情时。若正在审批、配对或语音回复，结束后再显示最新到达的卡片。重连时恢复的历史通知不会弹出。

**未读数量**　首页「通知」按钮上的浅蓝色数字和下方「未读」显示同一数量，最多 10 条。没有未读时隐藏按钮上的数字。

**浏览通知**　首页右键「通知」优先打开最新的未读消息，全部已读时打开最新一条。保留最近 10 条，同一会话的消息分别保存。无通知时按键变灰。中键打开详情。右键在列表按时间从新到旧切换下一条，在详情切换下一页，到末尾后循环。左键逐级返回列表和首页。普通浏览超时熄屏后，再次唤醒回到首页。

**自动已读**　卡片在亮屏时连续显示 2 秒或打开详情即算已读。自动弹出的卡片和关闭详情时的卡片也按 2 秒计时。快速翻过不算已读。离开或被审批打断后重新计时。读完后停留在当前消息。同一会话的已读卡片和早期卡片也可以回复。需要删除记录时请在 Mac 端清除。

**重连**　设备和本地试用版 Mac 服务在内存中保留最近 10 条消息。重连后静默补回这台 Mac 仍保留的消息，包括已读，并按消息同步已读状态。旧版服务合并过的历史消息无法还原。

较长的二选一选项显示在正文区。审批和问题的长正文会自动滚动。审批和问题页长按右键可往下翻，到末尾后再次长按右键可回到开头。[FoloToy 正面按键示意](https://ai-passport.folotoy.cn/guides/getting-started/)

In landscape, the buttons run from left to right along the top edge. In portrait, they run from top to bottom on the right edge. Press right on Home to open the newest unread card or the latest card when all are read. Right cycles through ten recent messages from newest to oldest, including multiple turns of one conversation. Middle opens Details. Right advances one page. Left returns to the list and then to Home.

New notifications appear automatically, even from Settings or another card. During approval, pairing or a voice reply, the latest arrival waits until the interaction ends. The number beside Notifications counts unread cards and hides at zero.

Opening Details marks a card read immediately. Otherwise a card must stay visible for two continuous seconds, including automatic previews and cards with Details disabled. A quick skip leaves it unread. Reading keeps the card on screen. A fresh confirmation can continue the original conversation from an older card. The device and matching preview Mac service keep up to ten messages in memory and sync read status on silent replay. Clear notifications on the Mac to remove them.

Only Home offers Settings. Press middle to enter, right to highlight the next item, middle to adjust or left to return. Volume, Font, Orientation, Show Details (显示详情), Scroll speed and Screen Timeout persist across restarts. Select Font to switch between 24 px (default) and 21 px body text. Hold right to scroll a long approval or question.

In Details, press middle to prepare a voice reply or see why a gray Reply is unavailable. Check the destination computer and conversation. Hold right for up to 30 seconds, then release to send. The paired Mac buffers audio in memory until release. A Record and Stop screen indicates six-second compatibility mode with separate confirmation.

Show Details defaults to on. When off, the middle key is inactive on the list. A visible summary becomes read after two seconds. Voice indicators and replies are disabled on this device. Approvals and questions still work. Re-enabling Details still requires the Mac to authorize replies. Notifications never create Codex conversations. A confirmed recording goes only to the original conversation. Sending stops if it cannot be resumed.

横竖屏空闲页均在主机名下方固定显示「蓝牙」「USB」「Wi-Fi」。绿色表示已连到服务，灰色表示未连接或已关闭。下一行显示「音量：大声」「音量：小声」「音量：轻声」或「音量：静音」。横屏通知页也显示音量档位，消息卡片上的主机名和项目名各占一行。

收到新审批、问题或通知时，屏幕点亮并显示卡片。默认播放两声短促的「滴滴」，每声 120 毫秒，间隔 208 毫秒。1 秒内连续收到多张卡片只播放一组提示音。在设置页选中「音量」后按「调整」，按「大声 → 小声 → 轻声 → 静音 → 大声」循环切换，每次短按切换一档。切换到有声档时自动试听两声。小声档将相同波形的振幅减半，轻声再减半，音高、时长和间隔保持不变。重启后保留档位，升级会保留原档位，包括静音。

In both orientations the idle screen shows Bluetooth, USB and Wi-Fi in one row. Green means connected to the service. Gray means disconnected or switched off. The idle and notification screens show the volume level. By default, incoming cards play two 120 ms beeps separated by 208 ms. Cards arriving within one second share one cue. Adjust Volume in Settings to cycle through High, Low, Quiet and Mute. Each audible level plays a preview. Low halves the digital amplitude of High. Quiet halves it again. The setting survives a restart. Upgrades preserve the selected level, including Mute.

## 安装与恢复

1. 用 [FoloToy 官方桌面工具](https://ai-passport.folotoy.cn/tools/desktop-app/) 备份通行证当前的完整 Flash。备份可能包含设备身份及私有配置，请保存在本机。
2. 从仓库根目录运行 `bash install.sh --flash --board folotoy-passport` 安装主机服务并刷机。已安装主机服务时，也可用 `bash flash.sh --board folotoy-passport` 只刷设备。脚本先校验镜像，再读取现有分区表。通过校验后，仅写入位于 `0x10000`、至少 3 MiB 的唯一工厂应用分区。
3. 首次安装后，在配对卡出现时按中键确认。把 Passport 添加到已配对其他设备的主机时，接入通行证并执行 `~/.local/bin/smartreminder pair`。

需要用 [官方本地玩法安装工具](https://ai-passport.folotoy.cn/tools/web-flasher/) 安装完整玩法时，选择 `AgentReminder-AI-Passport-full.bin`。它从 `0x0` 写入，范围止于 `0x310000` 前，并会写入新的分区表。首次启动会初始化 NVS。完整安装前，请根据当前玩法的实际分区表核对身份、配置和素材的存放位置。实测设备的素材区从 `0x310000` 开始，`cardid` 位于 `0x356000`。

For a compatible Passport, run `bash install.sh --lang en --flash --board folotoy-passport`, or use `bash flash.sh --lang en --board folotoy-passport` to flash only. The script verifies the images and the on-device partition table before writing the single factory app at `0x10000`. Back up the current board with the official desktop tool before replacing its app. The full image is available for the official community-play installer and includes a replacement partition table.

## 从源码构建

安装 PlatformIO 和 esptool 4.9.0 后，在仓库根目录运行：

```sh
bash firmware/build-passport.sh
```

脚本生成合并镜像、应用镜像和 SHA-256 校验值。

旧版蓝牙固件曾实测在原分区表上仅刷应用后启动，设备通过 USB 握手及字库自检。右侧中间键可确认配对。关闭主机测试服务的 USB 数据链路并重启服务后，设备通过蓝牙重新连接，完成了一次实体键审批和完成通知显示。

## Enterprise Wi-Fi · PEAP/MSCHAPv2

Use **Backup Wi-Fi settings** with paired USB or encrypted Bluetooth. Select the board and a reachable 2.4 GHz network. The Mac tries the current authenticated network, Keychain credentials and the server certificate chain. Supply missing information in the Mac window. Verify the CA chain and server fingerprint again when the server certificate changes. The board checks both. It does not support EAP-TLS, TTLS, MFA or web sign-in. Finish pending approvals, pairing or flashing if the board reports busy.

## 公司 Wi-Fi（PEAP/MSCHAPv2）

在已配对的 USB 或加密蓝牙连接上配网时，Mac 会尝试读取当前已认证的网络、对应的钥匙串凭据和服务器证书链。无法读取账号时，Mac 会显示安全输入框。设备要求 CA 链校验和服务器证书指纹均通过；不关闭证书校验，也不导出客户端私钥。认证服务器换证后需重新核对证书并配网。此流程暂不支持 EAP-TLS、TTLS、MFA 或网页认证。

新版铃铛菜单提供备用 Wi-Fi 设置：可选择已配对的设备和独立的 2.4 GHz 网络，补填账号密码，读取或选择 CA 和服务器指纹，并查看 Wi-Fi 与服务连接状态。若设备忙，请先完成待处理的审批、配对或刷写，再保存。

0.3.23 已在公司 PEAP/MSCHAPv2 网络上完成真实关联，证书链检查和服务器指纹匹配均通过。主机暂停 USB 数据通道后，设备仍通过加密 Wi-Fi 接收测试通知并返回心跳，随后 USB 通道恢复。主机优先使用从 USB 学到的设备 IP，并在认证成功后保存地址，以兼容不提供 mDNS 发现的企业网络。随后曾观察到 USB 串口消失时，Wi-Fi 服务仍在线。电池续航和断电冷启动仍需另行验收。

## 语音回复试用

在标有「进入详情可回复」的本机 Codex 完成通知详情按中键「回复」。核对电脑和会话后，按住右键说话，松手发送。竖屏时按住下键。录音最长 30 秒，录满后仍需及时松手。录音前可按左键取消。录音过程中配对 Mac 会在内存暂存音频，松手后才会提交到本机原会话。按住时间太短、静音或缓冲区溢出会取消本次录音。若仍看到「录音」和「停止」，则按兼容模式操作，最长 6 秒，录好后按中键确认。

早期通知和已回复的通知都可以继续回复。每次发送都追加到原会话末尾。Mac 只在开启语音时保存最近 10 条中的可恢复会话记录，不在该记录中保存音频或通知正文。旧版没有保存来源的通知无法补授权。

| 屏幕提示 | 处理方式 |
| --- | --- |
| 只读 | 在详情页按灰色「回复」查看原因。来自其他电脑的通知、测试通知和其他 Agent 的通知只供查看。 |
| 会话忙，请稍后 | 等原会话完成当前任务后，再录音确认。 |
| 找不到原会话 | 在原电脑检查会话。设备不会自动新建会话。 |
| 请在电脑核对 | 发送结果不确定，先检查原会话，避免重复发送。 |
| 已发到原会话 | Codex 已接收录音。任务完成后另有通知。 |

Voice replies are available only for Codex conversations on the paired Mac. Notifications from other computers remain read-only.
