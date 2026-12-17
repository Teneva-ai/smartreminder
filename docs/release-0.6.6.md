# SmartReminder 0.6.6 · Device unpairing and resumable updates

## English

- Choose a board in the bell menu, select **Unpair…**, verify its ID and confirm. This works online or offline. The Mac removes its pairing and local name. Other devices stay connected. Wi-Fi settings and history on the board remain. To reconnect, plug it in over USB and confirm pairing on the board.
- If an update stops, check for updates again. The installer rechecks saved chunks, resumes where supported and otherwise restarts only the incomplete chunk. It follows macOS proxy settings unless you explicitly configure an HTTPS or all-protocol proxy for the installer.
- The new bell can retry the signed feed on the Pages mirror. Older bells need access to updates.teneva.ai to obtain the new installer. Only if both download hosts fail can the installer fetch the matching GitHub Release archive. Signatures and SHA-256 checks remain mandatory.
- Existing settings and pairings carry over. AI Passport 0.3.53 and Waveshare 0.3.38 are unchanged. No reflash is required for those versions. For manual installation choose the SmartReminder tar. The AgentReminder alias is identical.

[Guide](../README.md) · [Offline help](../host/help.en.md)

## 简体中文

- 在铃铛中选择设备，点「解绑…」，核对编号后确认。在线和离线都能解绑，仅移除这台 Mac 上的配对和本地名称。其他设备保持连接，设备上的 Wi-Fi 设置与历史消息保留。再次使用时请接入 USB 并在设备上确认配对。
- 更新中断后重新检查更新。安装器会复核已保存的分块并尝试续传，不支持续传时只重下未完成的分块。默认使用 macOS 系统代理，安装器环境里显式设置的 HTTPS_PROXY 或 ALL_PROXY 优先。
- 新版铃铛支持从 Pages 备用域名读取签名更新信息。旧版铃铛仍需访问 updates.teneva.ai 获取新安装器。仅在两个下载域名都失败时才从 GitHub 官方 Release 获取对应整包，仍须通过签名和 SHA-256 校验。
- 保留现有设置和配对。AI Passport 0.3.53、微雪 0.3.38 固件未变，已是这些版本无需重刷。手动安装请选择 SmartReminder 的 tar 包，同摘要的 AgentReminder 文件供旧版使用。

[使用说明](../README.zh.md) · [离线帮助](../host/help.zh.md)
