# SmartReminder 0.6.7 · Codex hook review and update feedback

## English

- A brief banner and a bell entry replace the blocking Codex trust prompt. You can check for updates while the upgrade summary or hook instructions are open.
- In **Local agent integrations → Codex Hooks**, choose **Review in Codex**. If the app opens the settings home, search for **Hooks** and open **Hooks → User config**. Review each SmartReminder command before trusting it. The CLI alternative is `/hooks`.
- **Recheck** shows both results even if nothing changed. Enabling local integration or connecting desktop approvals does not grant trust. A manual update check also shows the result of a background check already in progress.
- Review new Mac requests in **Teneva Hub**. Compare the codes before allowing access. **Later** keeps a request pending until it expires.
- Settings and pairings carry over. A paired board that is still reconnecting no longer gets a pairing prompt in the upgrade summary. AI Passport 0.3.53 and Waveshare 0.3.38 are unchanged. No reflash is needed. For manual installation, use the SmartReminder tar. The AgentReminder alias is identical.

[Guide](../README.md) · [Offline help](../host/help.en.md)

## 简体中文

- Codex Hooks 需要审核时，铃铛会短暂显示横幅并保留菜单提醒。升级说明和审核指引打开时，仍可检查更新。
- 在「本地 Agent 接入 → Codex Hooks」点「去授权」。若只打开设置首页，中文界面搜索「钩子」，点「钩子 → 用户配置」。英文界面搜索 Hooks，点 Hooks → User config。逐项核对 SmartReminder 命令后再决定是否信任。也可在 CLI 输入 `/hooks`。
- 点「重新检查」会显示两项结果，即使状态未变也有反馈。启用本机接入或连接桌面双端审批不会授予信任。后台已在检查更新时，手动检查也会显示本次结果。
- 在 Teneva Hub 中审核新电脑的加入申请。请先比对两端核对码，再决定是否允许。点「稍后」会保留申请，直到申请过期。
- 升级保留设置和配对。已配对设备仍在重连时，升级说明不再提示重新配对。AI Passport 0.3.53 和微雪 0.3.38 固件未变，无需重刷。手动安装请选择 SmartReminder 的 tar 包，AgentReminder 同名兼容包内容相同。

[使用说明](../README.zh.md) · [离线帮助](../host/help.zh.md)
