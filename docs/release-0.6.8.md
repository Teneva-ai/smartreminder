# SmartReminder 0.6.8 · Teneva Hub on long data paths

## English

- Fixed a local connection failure between the bell and the Mac service when the data folder path was too long. This could also affect shorter-looking paths containing accented letters or Chinese characters.
- Update from the bell. SmartReminder chooses a shorter local address when needed. Your data, account and Keychain entries stay in place. Local use still needs no account.
- If the bell still reports a local session error, check your Mac user’s access to the data and temporary folders and restart SmartReminder. See [Help, topic 09](../host/help.en.md).
- AI Passport 0.3.53 and Waveshare 0.3.38 are unchanged. No firmware update is needed. For manual installation choose the SmartReminder tar. The AgentReminder copy is identical and supports older updaters.

## 简体中文

- 修复数据目录路径过长导致铃铛和 Mac 服务无法建立 Teneva Hub 本地会话的问题。含中文或重音字符的路径有时看起来不长，也会触发这个问题。
- 从铃铛更新即可。SmartReminder 会在需要时自动使用较短的本地通信地址。数据、账户和钥匙串条目保留在原处。单机仍可免注册使用。
- 如果仍提示无法建立本机会话，请检查当前 Mac 用户对数据目录和临时目录的权限，再重启 SmartReminder。详见[帮助第 09 节](../host/help.zh.md)。
- AI Passport 0.3.53 和微雪 0.3.38 固件未变，无需重刷。手动安装请选择 SmartReminder 的 tar 文件。AgentReminder 同内容副本供旧版更新器使用。
