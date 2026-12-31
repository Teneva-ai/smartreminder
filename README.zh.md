# SmartReminder

**把你的 AI 编程助手装进口袋。**

SmartReminder 是一款面向 Claude Code 和 OpenAI Codex 的开源 ESP32 随身设备。接收任务通知、查看权限请求、通过实体按键批准或拒绝操作，并向支持的会话发送语音回复。

设备可通过低功耗蓝牙（BLE）或 USB 与附近的 Mac 直接连接，也支持 Wi-Fi。同时提供可独立使用的 macOS 菜单栏应用。

**macOS 13+ | Linux | ESP32-S3 | Apache-2.0 开源协议**

[**在 Mac 上安装（无需硬件）**](#快速开始) | [Linux 服务](#linux) | [支持的硬件](#支持的硬件) | [最新版本](https://github.com/Teneva-ai/smartreminder/releases/latest) | [English](README.md)

![SmartReminder 演示动图](docs/assets/demo.gif)

## 让 AI 干活，你去过自己的生活

去游个泳，健个身，吃顿饭，或者泡杯茶。

把 SmartReminder 放在桌上、挂在墙上，或者揣进口袋。路过时看一眼，就知道哪些任务已经完成、哪些 Agent 正在等待你的决定。不必切回编程窗口，也能查看并处理请求。

## SmartReminder 能做什么

- **接收通知：** 按 Mac、项目和会话查看任务完成通知、权限请求以及支持的交互问题。
- **实体按键审批：** 在设备上阅读请求，通过实体按键批准或拒绝操作。
- **语音回复：** 向支持的本机 Codex 会话发送语音回复（预览功能）。
- **多端同步：** 在任一支持的入口处理 Codex 桌面端审批后，其他入口对应的待审批请求会同步消失。
- **无需 Wi-Fi 连接：** 通过蓝牙或 USB 与 Mac 直接通信。
- **多台 Mac 切换：** 在公司、家里和出差之间切换无需重新配对——一台设备最多保存 4 台 Mac 的独立配对信息和 4 个经过验证的 Wi-Fi 网络。

## 工作原理

```text
Claude Code ─┐
Codex       ─┼── Mac 主机应用 ── BLE / USB / Wi-Fi ── ESP32
其他 Agent  ─┘         │
                       └── macOS 菜单栏
```

SmartReminder 接收已接入的 AI 编程助手发出的事件，并将其显示在 Mac 菜单栏和配对设备上。用户对支持的请求作出回应后，结果会回传至原始 Agent 会话。

AI 编程助手仍在原来的主机上运行。ESP32 是独立的通知和交互终端，不负责运行 AI 模型。

## 支持的硬件

| 开发板 | 固件版本 | 交互方式 |
| --- | --- | --- |
| 微雪 Waveshare ESP32-S3-Touch-AMOLED-2.16 | v0.3.50 | 触摸屏、实体按键、麦克风 |
| FoloToy AI Passport | v0.3.67 | 实体按键、麦克风、扬声器 |

两款设备均支持 BLE、Wi-Fi 和 USB。固件刷写和设备配对可通过 Mac 应用完成，无需为这些已支持的开发板单独搭建 PlatformIO 开发环境。

其他 ESP32-S3 开发板需要进行相应的固件移植。

## 快速开始

以下步骤适用于 Mac。[Linux 安装说明](#linux)见下文。

需要 macOS 13+、Node.js 18+ 和 Xcode Command Line Tools。如需刷写固件，还需要 Python 3。

### 1. 安装 Mac 主机应用

```bash
git clone --depth 1 https://github.com/Teneva-ai/smartreminder.git
cd smartreminder
bash install.sh --check-env --lang zh
bash install.sh --lang zh
```

<details>
<summary>或免克隆直接安装</summary>

```bash
repo=Teneva-ai/smartreminder
{ revision="$(curl -q -fsSL --max-redirs 0 -H 'Accept: application/vnd.github.sha' "https://api.github.com/repos/$repo/commits/main")" || { echo "下载失败，请检查域名 api.github.com" >&2; false; }; } &&
[[ $revision =~ ^[a-f0-9]{40}$ ]] &&
{ curl -q -fsSL --max-redirs 0 "https://raw.githubusercontent.com/$repo/$revision/install.sh" -o smartreminder-install.sh || { echo "下载失败，请检查域名 raw.githubusercontent.com" >&2; false; }; } &&
  bash smartreminder-install.sh --ref "$revision" --lang zh
```

</details>

### 2. 接入 AI 编程助手

在 Mac 铃铛菜单中打开 **Agent**（0.6.18 中叫「本地 Agent 接入」），选择要使用的编程助手。

- **Codex** 也可以从**设置 → Codex** 打开。[按需开启功能](docs/menu-and-updates.zh.md#codex)。接收任务通知和命令行审批需要在 Codex 中审核 Hooks。要同步桌面端审批与提问，开启同步后重开桌面应用。开启**登录时启动**后，SmartReminder 会在登录时提前准备同步。如果桌面应用先打开，铃铛会提醒你在方便时重开。设备语音回复默认关闭。
- **Claude Code CLI** 配置完成后需开启新会话。

如果你单独安装过 Claude Code 或 Codex 插件，新插件的 ID 为 `smartreminder`。启用新插件前请先停用旧插件，以免重复收到通知。通过 Mac 应用安装的现有 hooks 可以保留。

### 3. 配对 ESP32 设备

通过 USB 连接支持的开发板，在 Mac 菜单栏选择「设备 → 添加设备…」（0.6.18 直接选「添加设备…」），按照指引完成固件刷写及配对。首次刷写前，请备份设备的原始固件。

[硬件配置与按键说明](docs/hardware-and-buttons.zh.md)

### 4. 验证连接

在设置中发送一条测试通知，确认设备连接正常。测试通知为只读；要验证审批功能，请让已接入的 Agent 发出一条真实的权限请求，并在确认请求内容后进行操作。

**[v0.6.18](https://github.com/Teneva-ai/smartreminder/releases/tag/v0.6.18) 分步教程（英文）**

- [在 macOS 上接收 Claude Code 通知](https://www.teneva.ai/smartreminder/claude-code-notifications-macos/)
- [在 Mac 菜单栏或呼叫器上处理 Codex 审批](https://www.teneva.ai/smartreminder/codex-approvals/)
- [为 Claude Code 和 Codex 制作并配对 ESP32 呼叫器](https://www.teneva.ai/smartreminder/esp32-pager/)

使用 0.6.20 时，请参考[当前菜单指南](docs/menu-and-updates.zh.md)查看最新设置。

## 没有硬件？直接使用 Mac 菜单栏

即使没有 ESP32 开发板，SmartReminder 也能独立运行。

Mac 菜单栏应用将多个 Agent 的通知及支持的权限请求汇总到一个入口，方便在不同窗口之间工作时统一处理。

点菜单栏图标或右键点程序坞图标，可直接打开或隐藏收件箱、搜索和刷新通知、查看待审批项或将未读通知组标为已读。**SmartReminder** 包含应用更新和常用设置，**设备** 包含固件和 Teneva Hub，**Agent** 列出各项接入。

可从访达、程序坞或 **文件 → 打开收件箱**（⌘O）进入。收件箱、设置、设备向导、帮助和结果提示共用一个窗口，点 **返回收件箱** 可继续编辑草稿。在 **显示** 中分组和筛选通知，在 **设备** 中设置 Wi-Fi 或检查固件，在 **Agent** 中管理接入。在左侧搜索框上方选择**全部、已读或未读**，再从右侧选择主机。点收件箱标题旁的**待处理**查看请求。

列表默认**不分组**，最新通知排在最上方。在 **显示** 菜单中可切换为**按工程分组**或**按日期分组**，应用会记住选择。工程名右侧显示 Agent 和主机，有多个来源时逐条标明。列表和详情均以 24 小时制显示本地时间。按住 ⌘ 点选可逐条增减选择，按住 ⇧ 点选可连续选择。右键点已选通知，可批量标记为已读或未读，也可一次确认删除所选通知。

在列表按 **↑/↓** 浏览，按 **⇧↑/⇧↓** 连选，按 **⌘A** 全选可见通知。**⌘T** 标为已读，**⇧⌘T** 标为未读，**Delete** 确认后删除。按 **Return** 进入回复框，只有在编辑这条回复时按 **⌘Return** 才会发送。[收件箱快捷键](docs/menu-and-updates.zh.md#收件箱快捷键)

右侧可查看详情和本机图片预览、处理请求、输入文字或听写回复。已核实的本机 Codex 通知只回复到原会话。**窗口 → 隐藏收件箱** 会保留草稿。Mac 默认逐条保留 **30 天**。按 **⌘,** 打开 **SmartReminder → 设置…**，可选 1–7 天、14 天、30 天、60 天或 90 天。升级会沿用已保存的选择。[桌面收件箱与隐私](docs/menu-and-updates.zh.md#桌面收件箱)

安装时选择「稍后设置」即可开始使用，之后随时添加硬件设备。

## 应用和命令行

在 Mac 上打开 `~/Applications/SmartReminder.app`，或运行 `smartreminder open`。默认安装会创建 `~/.local/bin/smartreminder`，保留现有终端配置。如果 `PATH` 中没有这个目录，请使用完整路径。独立安装使用 `$AGENTREMINDER_HOME/bin/smartreminder`，保留默认命令。遇到同名命令时，请使用安装器显示的备用路径。

| 命令 | 用途 |
|---|---|
| `smartreminder start` | 启动后台服务，已运行时直接复用。 |
| `smartreminder status` · `smartreminder inbox` | 查看连接状态或读取通知和待处理请求。 |
| `smartreminder restart` | 保留收件箱通知并重启本机服务。请先处理待办并等待固件升级完成。 |
| `smartreminder stop` | 停止本机服务。需要保持停止时请先退出 Mac 应用。新的 Hook 事件可能再次启动服务。 |
| `smartreminder help` · `smartreminder uninstall` | 查看离线指南或卸载程序。卸载保留设置、配对和日志。 |

后台进程名为 `smartreminderd`。升级时保留 `~/.agentreminder` 和仍可用的 Hook 命令。尚未提供新命令的旧安装包仍使用 `node ~/.agentreminder/app/host/agentreminder.js status` 和 `~/Applications/AgentReminder.app`。

## Linux

在运行 Agent 的 Linux 主机上，用普通用户从本仓库根目录安装。目标系统包括 Ubuntu 22.04 和 24.04、Debian 12、Rocky Linux 9 及兼容发行版，支持 x86-64 和 ARM64。需要 Bash、Node.js 18 或更高版本和常用命令行工具。建议使用仍在维护的 Node.js LTS。

```bash
bash install.sh --check-env --systemd
bash install.sh --systemd --no-pair --lang zh
~/.local/bin/smartreminder status
~/.local/bin/smartreminder inbox
```

- 安装器会为检测到的 Agent 配置 hooks。可用 `--agent codex`、`--agent claude` 或 `--agent antigravity` 指定，也可用 `--skip-hooks` 暂不配置。重新打开会话，在 Codex 的 `/hooks` 中审核并信任相关 hooks。完成一次任务后，用 `inbox` 查看通知。没有可用设备时在原终端审批。
- `--systemd` 使用默认目录和当前用户的 systemd 会话，立即启动服务，并在登录时自启。用 `systemctl --user status smartreminder` 查看状态。若需开机启动、退出登录后继续运行，可请管理员为该用户启用 linger。升级时重新运行安装命令，处理完待办后执行 `smartreminder restart`。直接通过 systemd 重启可能清空内存中的通知。
- **没有 systemd 用户会话**时，两条安装命令都去掉 `--systemd`，再执行 `smartreminder daemon` 在前台运行。可交给其他进程管理器。手动后台运行用 `start` 和 `stop`。从手动运行切换到 systemd 前，先结束待办并停止原进程。
- 两款设备均可通过 USB 配对。检查 `stty` 及当前用户对 `/dev/ttyACM*` 的读写权限（常见权限组为 `dialout`）。接入一台已有固件的设备，运行 `smartreminder pair`，核对设备名和配对码后在设备上确认，再运行 `smartreminder test`。可使用设备已保存的 Wi-Fi，主机需能解析设备的 .local 名称或访问已记录的地址。菜单栏、蓝牙、自动读取 Wi-Fi 密码和内置 Hub 登录仍需 Mac。
- 服务默认监听 `127.0.0.1:47321`，本机其他用户也可能访问通知。仅在可信主机上使用，不要公开该端口。设备留在 Mac 时可沿用 [SSH 转发](docs/protocol.md)，转发端口不要再启动 Linux 服务。
- 用 `smartreminder log` 排查故障。用 `smartreminder uninstall` 卸载，保留配置、配对和日志。

## 支持的 AI 编程助手

| Agent | 支持的功能 |
| --- | --- |
| Claude Code CLI | 任务完成通知、权限审批、支持的交互问题 |
| OpenAI Codex CLI & Desktop | 任务完成通知、权限审批、桌面端多端同步 |
| DeepSeek dsh | 通过兼容 Claude Code 的 Hooks 桥接接入 |
| Google Antigravity 应用、CLI 和 IDE | [接入说明](docs/menu-and-updates.zh.md#antigravity)涵盖任务完成、问题、审阅、异常、长时间等待提醒、可选的命令审批和 macOS 轻量进度试用 |
| WorkBuddy（macOS） | 任务完成与审批提醒；审批操作在 WorkBuddy 内完成 |

macOS 上可按 Agent 启用[轻量通知](docs/menu-and-updates.zh.md#fast-notices)，减少 Codex、Claude Code、dsh、WorkBuddy 完成通知以及 Claude Code、dsh 普通通知的启动耗时。默认保留标准命令。切换 Codex Stop 后可能需要重新审核信任。

## 连接方式与隐私

| 使用场景 | 连接方式 |
| --- | --- |
| Mac 在附近，没有 Wi-Fi | 蓝牙 BLE 或 USB |
| 配置好的局域网 | Wi-Fi |
| Linux 主机 | 本机服务通过 USB 或 Wi-Fi 连接设备，设备在 Mac 上时可用 SSH 转发 |
| 多台 Mac | 可选 Teneva Hub |

本地通知和审批无需注册 Teneva 账号。设备与 Mac 之间的直接连接无需依赖互联网，但 AI 编程助手仍需满足自身模型服务的网络要求。

远程审批默认关闭，必须经过明确授权后才能使用。

## 文档

- [最新版本下载](https://github.com/Teneva-ai/smartreminder/releases)
- [v0.6.20 更新日志](docs/release-0.6.20.md)
- [硬件配置与按键说明](docs/hardware-and-buttons.zh.md)
- [菜单栏、更新及多机设置](docs/menu-and-updates.zh.md)
- [SSH 与通信协议](docs/protocol.md)
- [常见问题与故障排查](docs/troubleshooting.zh.md)

## 参与贡献

欢迎提交新的 Agent 集成、ESP32-S3 开发板移植和问题反馈。

如果你也做了一个自己的 SmartReminder，欢迎分享你的使用场景和设备配置。

## 开源协议

[Apache-2.0](LICENSE)。由 Teneva 开发。
