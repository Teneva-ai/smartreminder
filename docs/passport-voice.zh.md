# AI Passport 和微雪语音回复

[English](passport-voice.md) · [设备按键](hardware-and-buttons.zh.md#设备按键) · [离线帮助](../host/help.zh.md)

[SmartReminder 0.6.17](release-0.6.17.md) 配套 AI Passport 0.3.59 和微雪 0.3.45。先升级 Mac 服务，再在铃铛主菜单点「检查设备固件」，逐台核对版本。需要刷写时只连接目标设备，保持接线直到铃铛确认版本。

在配对的 Mac 上开启「设置 → Codex 语音回复（试用）」，此功能默认关闭。请使用 ChatGPT 自带的 Codex 运行环境和支持音频输入的模型，并开启设备的「显示详情」。Mac 与设备可分别设置语言。英文界面的 Reply in details 表示进入详情可回复，Hold 表示按住录音，Release 表示松开发送。

## 操作

若 ChatGPT 仍打开着原会话，请启用「本地 Agent 接入 → Codex 双端审批（桌面端）」，更新后重新打开 ChatGPT。等任务结束，SmartReminder 即可通过桌面端向原会话发送回复。不会新建会话或更换模型。

在提示「进入详情可回复」的 Codex 完成通知上按中键打开详情，按中键「回复」。先看电脑和对话名。看到「按住」时，横屏按住右键，竖屏按住下键。等到出现「录音中」再说话，松手即发送。要放弃回复，在按住录音键前按「取消」。进入回复页不会启动麦克风。微雪也可按住屏幕上的录音键，原地松开发送，滑出按键取消。

录满 30 秒后停止收音，设备显示「已录满」。此时松手会提交已经录好的内容。继续按住至超时会取消。录音不足 0.4 秒、没有检测到声音、录音过程中按键读数异常或连接中断时不会提交半段内容。「会话忙，请稍后」可能表示另一处 Codex 正在使用原会话。请等待任务完成或在原窗口继续。看到「请在电脑核对」时，先检查原会话，避免重复发送。

如果页面仍显示「录音」和「停止」，说明该条通知使用兼容模式。旧版录音最长 6 秒，需要在录音后按中键确认。

## 音频处理方式

录音的传输位置和识别位置可以分开选择。调用云端转写 API 时，音频也需要离开本机。要完全在本机识别，需要在本机部署识别模型。

| 参考实现 | 音频路径 | 对 Passport 的启发 |
| --- | --- | --- |
| [ESPHome 的按键通话](https://esphome.io/components/voice_assistant/#push-to-talk) 和 [Home Assistant 本地语音](https://www.home-assistant.io/voice_control/voice_remote_local_assistant/) | 按键控制录音，设备分段把音频送到主机。主机可以运行 Whisper 等本地识别引擎。 | 录音不必整段保存在设备里。 |
| [小智 ESP32 协议](https://github.com/78/xiaozhi-esp32/blob/main/docs/websocket.md) | 手动控制监听，分帧传输 Opus 音频，协议支持返回识别文本。 | 将按键、音频传输和识别分别处理。 |
| [Omi 后端](https://github.com/BasedHardware/omi/blob/main/backend/README.md) | 后端配置包括 Opus 音频处理和 Deepgram 服务。 | 转写服务需要额外凭据和数据处理约定。 |
| [VoiceInk](https://github.com/Beingpax/VoiceInk) | 在 Mac 上用本地模型转成文字。 | 可作为只接受文本的 Agent 的后续方案。 |
| [OpenAI 按键语音示例](https://github.com/openai/openai-python/blob/main/examples/realtime/push_to_talk_app.py) | 先向实时接口添加音频片段，再提交并发起响应。 | 可以把接收音频和正式提交分离。示例使用的接口与本项目不同。 |

## SmartReminder 的选择

两款设备都从 16 kHz 麦克风输入生成 8 kHz 单声道音频，使用 IMA ADPCM 编码。每秒 4,000 字节，30 秒为 120,000 字节，不含传输封装。设备循环使用 8、16 或 32 KiB 缓冲区。链路跟不上而缓冲区已满时取消本次录音。配对的 Mac 在内存里暂存音频，取消或超时会清理分段。这里只使用配对设备的音频链路，没有增加转写 API。

设备保留最后一段，只有检测到松手并完成声音检查才提交。原电脑将音频解码成 8 kHz 单声道 WAV，检查模型的音频输入能力和会话状态，再追加到原 Codex 对话末尾。音频可能保留在 Codex 的会话历史里。模型不支持语音时会明确提示，设备不会擅自切换模型或另建会话。

## 适用范围

语音回复仅适用于配对 Mac 上的 Codex 完成通知。单机使用无需注册。其他电脑发来的通知可以查看，按灰色「回复」会看到「此条为只读」。开启跨电脑审批也不会开放语音回复。
