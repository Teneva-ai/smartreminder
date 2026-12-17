# SmartReminder 0.6.5 · Shared approvals and safer controls

## English

- Codex reviews first. With the desktop bridge connected, a manual request appears in the Codex window, bell and connected boards. Decide once to clear it everywhere. Back to Mac dismisses the board cards and leaves the original request open. Check the bridge status in the bell after restarting ChatGPT.
- AI Passport 0.3.53 and Waveshare 0.3.38 show a blue outline on press. Short press and release middle on the same card. On Waveshare you can also tap Allow. Long presses, changing cards while holding, sliding off or mixing touch and keys cannot approve.
- The bell checks Wi-Fi without blocking the menu. The embedded network service retries discovery after reconnecting. Download errors identify the failing host. Run `bash install.sh --check-env` to check prerequisites.
- In the new bell, Return chooses the main update or setup action and Esc defers it. Pairing requires confirmation on the board. Check the target before starting a flash. Use Settings → About to review changes.
- For manual installation choose the SmartReminder tar. The AgentReminder alias has the same checksum for older clients. Install once. Settings and pairings carry over. Use Settings → Check device firmware separately with only the target board connected by USB.

[Guide](../README.md) · [Offline help](../host/help.en.md)

## 简体中文

- Codex 先自动审核。桌面桥接连接后，人工审批会同时显示在 Codex 窗口、铃铛和在线设备，一处处理后同步撤卡。「回电脑」只撤销设备卡片，原请求仍在电脑上等待。重启 ChatGPT 后可在铃铛查看连接状态。
- AI Passport 0.3.53 和微雪 0.3.38 按下时显示蓝框。在同一卡片上短按中键，松手同意。微雪也可轻点「同意」。长按、按住时换卡、滑出或同时操作触屏和实体键不会批准。
- 读取 Wi-Fi 时菜单保持响应，联机服务重连后会重试发现节点。下载错误会显示出错域名。可运行 `bash install.sh --check-env --lang zh` 检查安装条件。
- 新版铃铛的更新和配对引导按回车执行主操作，Esc 暂缓。配对需在设备上确认。开始刷写前核对设备。可在「设置 → 关于」回看变化。
- 手动安装选 SmartReminder 的 tar 包，同摘要的 AgentReminder 兼容包供旧版使用。只安装一次，保留设置和配对。固件请逐台通过「设置 → 检查设备固件」升级，USB 只连接目标设备。

[使用说明](../README.zh.md) · [离线帮助](../host/help.zh.md)
