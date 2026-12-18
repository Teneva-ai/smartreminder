# SmartReminder 0.6.9 · Wi-Fi sync and independent wireless controls

## English

1. Update the Mac service first. Settings, pairing keys and notifications carry over. In the bell, choose **Settings → Check device firmware** with one board connected by USB. Check the model and ID before confirming. Update AI Passport to **0.3.54** or Waveshare to **0.3.40**. Updating the Mac alone does not flash either board.
2. From Home, open **Settings**. Press **Next** six times from Volume for **Wi-Fi**, then move to **Wi-Fi sync**, **Status** and **Bluetooth**. Use the middle button or tap the corresponding Waveshare control. Wi-Fi and Bluetooth now have separate switches. Both settings persist after restart. Keeping both radios on may shorten battery life.
3. Choose **Wi-Fi sync → Sync** over paired Bluetooth or USB. Your Mac checks for a compatible 2.4 GHz network with the same name, including when the Mac uses 5 or 6 GHz. If the board says **Check Mac**, review the network, allow Keychain access for the current personal network if desired, or enter missing details on the Mac. Verify certificates on enterprise networks. No typing on the board is required.
4. **Saved** confirms storage. **Status** shows the connection. Syncing with Wi-Fi off leaves it off. With Wi-Fi on, **Retry** appears only when paired, configured and disconnected. An unchanged connected profile keeps its connection. If both radios are off, use USB or turn one back on.
5. Older boards still support their existing USB setup. **Update Mac** means the service needs upgrading. Local use requires no account. The paired Mac still delivers notifications and handles approvals and voice replies. Experimental board enrollment in a private network is excluded from this release.
6. A Keychain prompt for an existing Hub account can remain open while you use local notifications, approvals and device settings. If access fails, choose **Teneva Hub → Retry account access**. The existing account is preserved.

[Guide](../README.md) · [Offline help](../host/help.en.md)

## 简体中文

1. 先升级 Mac 服务，保留设置、配对和通知。每次只用 USB 连接一块板，在铃铛中选择「设置 → 检查设备固件」。确认机型和编号后，将 AI Passport 升至 **0.3.54** 或将微雪升至 **0.3.40**。只更新 Mac 不会刷写设备。
2. 从首页进入「设置」，从音量按六次「下一条」到 Wi-Fi，后面依次是「同步网络」「网络状态」「蓝牙」。用中键操作，微雪也可以点触屏。Wi-Fi 和蓝牙可独立开关，重启后保留设置。同时开启可能缩短续航。
3. 通过已配对的蓝牙或 USB 选择「同步网络 → 同步」。即使 Mac 使用 5 或 6 GHz，也会优先查找同名且认证方式兼容的 2.4 GHz 网络。设备显示「查看电脑」时，请在 Mac 上核对网络，可授权钥匙串自动填入当前个人网络的密码，或手动补填缺少的信息。企业网络请核对证书。设备上无需打字。
4. 「已保存」表示配置已写入，是否连上请看「网络状态」。Wi-Fi 关闭时同步不会自动打开它。开启后，只有已配对、已保存网络且断线时才显示「重试」。重复同步相同配置时会保持已有连接。两个开关都关闭时，可使用 USB 或重新打开其中一个。
5. 旧固件仍能沿用原来的 USB 配网方式。看到「升级服务」时请先更新 Mac。单机使用无需账号。通知、审批和语音回复仍由配对的 Mac 处理。本次发布不开放设备直接加入私有网络的实验功能。
6. 钥匙串等待授权时，本地通知、审批和设备设置仍可使用。如果无法读取原账户，请在「Teneva Hub → 重新读取账户」中重试。原账户会保留。

[使用说明](../README.zh.md) · [离线帮助](../host/help.zh.md)
