# SmartReminder

[English](README.md) · **简体中文** · [0.6.17 版本说明](docs/release-0.6.17.md) · [许可证](LICENSE)

**在 Mac 菜单栏跟进编程助手的工作。** 铃铛按电脑、项目和会话整理通知。你可以直接查看已完成的任务、审批命令或回答二选一问题。单机使用无需硬件，也无需注册 Teneva 账户。

[安装到 Mac](#macos-快速开始) · [接入编程助手](#接入编程助手) · [配对设备](docs/hardware-and-buttons.zh.md) · [排查问题](docs/troubleshooting.zh.md)

![铃铛与桌面设备同时显示审批，确认一次后两处撤卡。语音追问发回 Codex 原会话。](docs/assets/demo.gif)

*这段早期版本的示意动画串联了两个例子，分别演示命令行审批和 Codex 语音回复。只有配对 Mac 上符合条件的 Codex 会话支持语音回复。*

## macOS 快速开始

需要 **macOS 13 或更新版本**、**Node.js 18 或更新版本**和 **Xcode 命令行工具**。安装器会在本机编译铃铛。编程助手可以稍后接入。

### 从仓库或发布包安装

SmartReminder **0.6.17** 在两款设备上新增「设置 → 滚动速度」。长名称和正文可选「慢」（默认，为 0.6.16 的 2 倍速）或「快」（4 倍速）。[音量与滚动](docs/hardware-and-buttons.zh.md#设置)

SmartReminder 可在多台已配对的 Mac 间切换，保留常用 Wi-Fi，还能在设备上确认 Codex 权限。点开铃铛即可选择「检查设备固件」「检查更新」和「关于」。仅新注册联机账户需验证邮箱。

在项目根目录打开终端，或从 [GitHub Releases](https://github.com/Teneva-ai/smartreminder/releases) 下载 `SmartReminder-0.6.17-<摘要>.tar`，解压后进入该目录。同一版本的 `AgentReminder` 包内容相同，供旧版更新器使用。只需安装一份。先检查环境，再运行安装命令。

```bash
bash install.sh --check-env --lang zh
bash install.sh --lang zh
```

刷写设备固件还需要带 `venv` 的 Python 3。运行 `bash install.sh --check-env --flash` 只会检查所需环境，不会写入设备。首次写入可能需要下载 esptool 4.9.0。

<details>
<summary>直接从 GitHub 安装，无需登录</summary>

以下命令会将安装脚本固定到当前 main 的提交。安装器会用该提交提供的 SHA-256 校验发布包，再解压。最初的下载命令使用 curl。如果需要代理，请先[检查下载设置](docs/troubleshooting.zh.md#下载与代理)。

```bash
repo=Teneva-ai/smartreminder
{ revision="$(curl -q -fsSL --max-redirs 0 -H 'Accept: application/vnd.github.sha' "https://api.github.com/repos/$repo/commits/main")" || { echo "下载失败，请检查域名 api.github.com" >&2; false; }; } &&
[[ $revision =~ ^[a-f0-9]{40}$ ]] &&
{ curl -q -fsSL --max-redirs 0 "https://raw.githubusercontent.com/$repo/$revision/install.sh" -o smartreminder-install.sh || { echo "下载失败，请检查域名 raw.githubusercontent.com" >&2; false; }; } &&
  bash smartreminder-install.sh --ref "$revision" --lang zh
```

</details>

### 测试铃铛

1. 打开菜单栏的 **SmartReminder** 铃铛。没有设备时，选择「稍后设置」。此时可以关闭终端。
2. 选择「设置 → 发送测试通知」，打开「通知」查看。这一步会检查本机服务和已连接的设备。测试通知只读。
3. 新安装默认使用英文。上面的命令用 `--lang zh` 指定简体中文。也可在 **Settings → Language → 简体中文** 切换菜单和离线帮助的语言。每块设备单独设置语言。

为兼容旧版，安装器沿用 `~/Applications/AgentReminder.app` 和 `~/.agentreminder`。可从「设置 → 登录时启动」调整启动方式。

## 接入编程助手

安装器自动检测支持的客户端。以后可从铃铛的「本地 Agent 接入」添加或调整。

| 编程助手 | 安装后要做什么 |
| --- | --- |
| Codex CLI 和桌面端 | 在「设置 → 钩子 → 用户配置」或 `/hooks` 中核对 `Stop` 和 `PermissionRequest`，只信任你认可的命令。 |
| Codex 桌面双端审批 | 从「本地 Agent 接入 → Codex 双端审批（桌面端）」启用并重启所选应用。开启自动审核时，先由 Codex 判断。更新后重开 ChatGPT，可在设备同意单次工具调用或本轮联网、文件访问。在窗口、铃铛或获授权的设备上处理一次，其余提示随即消失。收到选择题后，先看题目，按中键「详情」查看选项。这一步不会提交。详情页一次显示一个选项和序号，右键（竖屏下键）切换，中键确认。左键返回题目，再按左键可回电脑作答。若 Codex 提问后继续工作，开启语音回复后还可选「自行撰写回复」，按中键进入语音界面，按住右键说话，松开发送到原会话。待处理审批会保留在前面。旧固件或只读提示请在原会话回答。 |
| Claude Code CLI | 开启新的 `claude` 会话。支持 `AskUserQuestion`，从 2.1.76 开始还支持 `Elicitation`。 |
| dsh | 参照 [Cordis 示例](integrations/dsh/cordis.patch.yml) 配置 Claude Code hooks 桥接，指向 `~/.agentreminder/dsh-hooks.json` 的绝对路径。 |
| WorkBuddy（macOS） | 重开 WorkBuddy。铃铛显示完成通知和审批提醒，命令仍需回到 WorkBuddy 确认。 |

CLI 会先运行审批 hook，再显示终端提示。[核对 Hooks 信任、自定义路径和真实任务](docs/menu-and-updates.zh.md#配置编程助手)

## 可选的桌面设备

用 USB 数据线接入一台设备，点「添加设备…」，核对型号、电脑名称和六位配对码后在设备上确认。首次刷写前请备份原固件。已有设备请先升级 Mac 服务，再点「铃铛 → 检查设备固件」。升级 Mac 服务不会自动刷写设备。

| 设备 | 0.6.17 配套固件 | 操作方式 |
| --- | --- | --- |
| [FoloToy AI Passport](firmware/release/folotoy-ai-passport/README.md) | 0.3.59 | 三个实体键，正文默认 24 像素 |
| [微雪 ESP32-S3-Touch-AMOLED-2.16](firmware/release/waveshare-amoled-2.16/README.md) | 0.3.45 | 三个实体键和触屏，正文默认 35 像素 |

- **通知与审批**　打开「通知」可查看最近 10 条消息，优先显示最新未读。审批时核对请求，在当前固件上短按中键同意。[按键对照表](docs/hardware-and-buttons.zh.md#设备按键)
- **切换电脑**　在每台 Mac 上用 USB 配对一次，设备可记住 4 台，蓝牙一次连接一台。在设备「设置 → 电脑」切换或选「自动」。家里和办公室的 Wi-Fi 各同步一次即可。[添加和移除电脑](docs/hardware-and-buttons.zh.md#配对设备)
- **携带联机密钥**　在已登录 Mac 的「Teneva Hub」中，用独立口令加密后保存到设备。用 USB 接到新 Mac、核对配对码并完成配对，再从向导登录。加入审批仍然有效。[保存、登录和删除](docs/menu-and-updates.zh.md#多台电脑与多个设备)
- **Wi-Fi 和蓝牙**　优先使用蓝牙，两种无线连接独立开关。设备验证后最多保存 4 个 2.4 GHz 网络，可自动切换。换网后接回 USB，若弹出提示，可选「同步」或「跳过」。[同步网络与检查连接](docs/hardware-and-buttons.zh.md#wi-fi-和蓝牙)
- **语音回复（试用）**　在「设置」开启「Codex 语音回复（试用）」，进入「详情 → 回复」，按住右键录音，最长 30 秒，松手发回原会话。此功能默认关闭，需要支持音频输入的模型。若 ChatGPT 仍打开着原会话，请启用「本地 Agent 接入 → Codex 双端审批（桌面端）」，更新后重新打开 ChatGPT。等任务结束，SmartReminder 即可通过桌面端向原会话发送回复。不会新建会话或更换模型。[语音说明](docs/passport-voice.zh.md)

## 使用指南

| 我想要… | 查看 |
| --- | --- |
| 配对、解绑、切换网络或查看按键 | [设备与按键](docs/hardware-and-buttons.zh.md) |
| 配置编程助手、升级、迁移或卸载 | [铃铛菜单与更新](docs/menu-and-updates.zh.md) |
| 收到其他 Mac 的通知 | [Teneva Hub](docs/menu-and-updates.zh.md#多台电脑与多个设备) · 新注册联机账户需验证邮箱，已有账户用密钥登录。网络组件已内置，远程审批需单独授权。无需安装 Tailscale 或注册其账户。 |
| 排查安装、连接或下载问题 | [常见问题](docs/troubleshooting.zh.md) · 铃铛里的「帮助…」也可离线查看。 |
| 阅读随包安装的说明 | [English](host/help.en.md) · [简体中文](host/help.zh.md) |
| 开发或验证版本 | [协议与 SSH](docs/protocol.md) · [发布检查清单](docs/release-checklist.zh.md) · [构建与发布](docs/smartreminder-migration.zh.md) |
