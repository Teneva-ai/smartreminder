# SmartReminder 0.6.12 · Mac switching and permission requests

## English

Development build 59 pairs with AI Passport **0.3.56** and Waveshare **0.3.42**.

1. **Update before adding a Mac.** Update the Mac service first. Connect the original board by USB and use **Settings → Check device firmware**. Check the ID, update one board at a time and wait for the same board to report its new version. The existing Mac and verified networks carry over. Older single-Mac firmware can still replace a pairing.
2. **Pair each Mac once.** Connect the board to the new Mac by USB. Check its name and compare the six digits in the bell and on the board. If they match, press middle briefly or tap Allow on Waveshare. Reject any mismatch. No account or Bluetooth connection is required. Each board keeps up to four Macs, with one active at a time.
3. **Use the board at home and at work.** Use Wi-Fi sync in each location. The board tests each 2.4 GHz network, keeps up to four distinct names and switches automatically. A failed test keeps the old settings. In Auto, a verified USB attachment can switch Macs. When idle, the first authenticated wireless connection selects the Mac. Bluetooth takes priority for delivery. Choose **Settings → Mac → Switch** to hold a specific Mac. Keep pressing to return to Auto.
4. **Carry an optional Hub key.** On a signed-in Mac, use **Teneva Hub → Save encrypted key** with a paired USB board. Set a separate passphrase of at least 12 characters and keep a backup of the account key. Pair the new Mac first, then sign in from the setup guide or Teneva Hub menu. Enter the passphrase and confirm on the board. The new Mac creates its own session. If approval is enabled, compare the separate eight-character join code on a signed-in Mac. This build also fixes pending join requests being reported as failures.
5. **Manage access.** Select the correct Mac and confirm **Forget Mac → Review** on the board to free a slot. **Unpair** in the bell clears only that Mac’s local record. Saved Wi-Fi and the encrypted key remain. Replace the copy after rotating the key. Erase it separately in Teneva Hub over paired USB before handing over the board. The passphrase protects only the Hub copy.
6. **Codex permission requests.** After updating SmartReminder, reopen ChatGPT with Codex Desktop approvals enabled. Review the request on the active Mac’s board. Press middle to allow, left to deny or right to return to Codex. Waveshare also accepts a tap on the matching button. Tool consent applies once. Network and listed file permissions last only for the current turn. Use the computer for sign-in, typed input, unclear requests or permissions that do not fit on the card. Automatic review still runs first when enabled.
7. If the menu bar is crowded, reopen `~/Applications/AgentReminder.app` in Finder. Click the bell in the upper right of Wi-Fi settings for the same menu.

[Pairing and buttons](hardware-and-buttons.md) · [Hub and updates](menu-and-updates.md) · [Troubleshooting](troubleshooting.md) · [Offline help](../host/help.en.md)

## 简体中文

开发版构建号 59，配套 AI Passport **0.3.56** 和微雪 **0.3.42**。

1. **先升级再添加电脑。** 先更新 Mac 服务，用 USB 接到原电脑，从「设置 → 检查设备固件」核对编号，逐台升级并等原设备报告新版本。原电脑配对和已验证的网络会保留。旧单机固件配对时仍会替换原电脑。
2. **每台 Mac 配对一次。** 将设备用 USB 接到新 Mac，核对电脑名称和铃铛、设备上显示的六位配对码。相符才短按中键同意，微雪也可轻点「同意」。不符请拒绝。配对无需账户或蓝牙连接。每台设备最多记住 4 台电脑，一次使用一台。
3. **在家里和办公室使用。** 两处各做一次「同步网络」。设备会先验证，再保存最多 4 个不同名称的 2.4 GHz 网络并自动切换。验证失败保留原配置。「自动」模式下，已验证的 USB 接入可切换电脑。空闲时先通过无线认证的电脑接管。投递优先使用蓝牙。可在「设置 → 电脑 → 切换」固定目标，继续按可回到「自动」。
4. **按需携带联机密钥。** 在已登录的 Mac 上通过已配对的 USB 设备，从 Teneva Hub 选择「保存加密密钥」，设置至少 12 个字符的独立口令，另行备份账户密钥。新 Mac 配对后，从设置向导或 Teneva Hub 菜单登录，输入口令并在设备上确认。新 Mac 创建独立会话。若开启加入审批，请在已登录的 Mac 上核对另一组 8 位加入核对码。本版也修复了等待批准被误报为失败的问题。
5. **管理访问。** 在设备上选中目标电脑，再到「移除电脑 → 查看」核对并确认，释放名额。铃铛「解绑」只移除本机记录。已保存的 Wi-Fi 和加密密钥会保留。更换账户密钥后请替换副本。转交设备前，请通过已配对的 USB 在 Teneva Hub 单独删除副本。口令只保护联机密钥副本。
6. **Codex 权限申请。** 更新 SmartReminder 并启用「Codex 双端审批（桌面端）」后重开 ChatGPT。在当前电脑的设备上核对请求，短按中键同意、左键拒绝、右键回电脑。微雪也可轻点对应按钮。工具授权只同意这一次，联网和列出的文件权限只在本轮有效。登录、文字输入、内容不明确或卡片放不下的权限请在电脑处理。开启自动审核时仍由 Codex 先判断。
7. 菜单栏放不下铃铛时，从访达重新打开 `~/Applications/AgentReminder.app`，点「Wi-Fi 设置」窗口右上角的铃铛，可打开同一个菜单。

[配对与按键](hardware-and-buttons.zh.md) · [联机与更新](menu-and-updates.zh.md) · [故障排查](troubleshooting.zh.md) · [离线帮助](../host/help.zh.md)
