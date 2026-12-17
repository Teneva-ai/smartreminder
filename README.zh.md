# SmartReminder

[English](README.md) | **简体中文**

`v0.6.5` · `macOS 13+` · `Node.js 18+` · [LICENSE](LICENSE)

从 Mac 菜单栏即时查看 AI Coding Agent（Codex、Claude Code、dsh、WorkBuddy）的完成通知与待审批事项，一键同意、拒绝或回答二选一问题。

> **零硬件门槛**：无需购买任何开发板，装完即可直接用 **Mac 菜单栏铃铛** 收通知与处理审批；如果你手头有微雪 ESP32-S3 AMOLED 2.16" 或 FoloToy AI Passport，随时可配对成桌面实体审批终端。

![SmartReminder Demo](docs/assets/demo.gif)

## 核心能力

- **零硬件即用**：Mac 菜单栏铃铛常驻，实时汇总未读通知与待审批卡片，支持一键同意、拒绝、回答二选一或交回原对话。
- **多端同步撤卡**：Codex 桌面双端审批在原窗口、Mac 铃铛或硬件设备任一处处理后，其余入口自动撤卡。
- **可选实体桌面终端**：通过低功耗蓝牙（优先）+ 备用 2.4 GHz Wi-Fi / USB 配对微雪 ESP32-S3 或 AI Passport，离桌也能看通知、按实体键审批。
- **Codex 本地语音回复（试用）**：在已配对硬件上按住按键即可语音追问本机 Codex 会话，松手直接追加到原对话。

## 支持的 Agent 与可选硬件

| 类型 | 支持项 | 说明 |
| --- | --- | --- |
| **AI Agents** | Codex CLI / Codex 桌面端 | 支持 PermissionRequest / Stop hooks、桌面双端同步撤卡与本机语音回复 |
| **AI Agents** | Claude Code CLI | 支持审批、AskUserQuestion 及 2.1.76+ Elicitation |
| **AI Agents** | dsh / WorkBuddy (macOS) | 支持任务完成通知与本地安全审批提醒 |
| **可选硬件** | 微雪 ESP32-S3-Touch-AMOLED-2.16 | 触控 + 物理三键、BLE 优先、电量与充电状态显示（固件 `0.3.38`） |
| **可选硬件** | FoloToy AI Passport | 物理三键、BLE 优先、支持企业 PEAP Wi-Fi 与语音回复（固件 `0.3.53`） |

## macOS 快速开始

需要 **macOS 13+**、**Node.js 18+** 和 **Xcode 命令行工具**（仅刷写硬件固件时才需要 Python 3）。

### 1. 安装 Mac 菜单栏铃铛

从项目根目录（或解压后的 Release 包目录）运行：

```bash
bash install.sh --check-env --lang zh
bash install.sh --lang zh
```

也可以直接从 GitHub 拉取并经 SHA-256 校验安装（无需登录）：

```bash
repo=Teneva-ai/smartreminder
{ revision="$(curl -q -fsSL --max-redirs 0 -H 'Accept: application/vnd.github.sha' "https://api.github.com/repos/$repo/commits/main")" || { echo "下载失败，请检查域名 api.github.com" >&2; false; }; } &&
[[ $revision =~ ^[a-f0-9]{40}$ ]] &&
{ curl -q -fsSL --max-redirs 0 "https://raw.githubusercontent.com/$repo/$revision/install.sh" -o smartreminder-install.sh || { echo "下载失败，请检查域名 raw.githubusercontent.com" >&2; false; }; } &&
  bash smartreminder-install.sh --ref "$revision" --lang zh
```

安装完成后点击菜单栏铃铛即可使用；没有硬件时在向导中选择 **「稍后设置」**。应用安装于 `~/Applications/AgentReminder.app`（保留历史应用名以兼容旧版升级）。

> 新安装默认英文界面，可在铃铛菜单 **Settings → Language → 简体中文** 切换。

### 2. 接入你的 Agent

安装脚本会自动检测并配置常见 Agent 的 hooks：

| Agent | 安装后只需做一步 |
| --- | --- |
| **Codex Hooks** | 在桌面端「设置 → Hooks」或 CLI `/hooks` 审核并信任 `PermissionRequest` 和 `Stop` |
| **Codex 桌面端** | 在铃铛选择 **本地 Agent 接入 → Codex 双端审批（桌面端）→ 启用** 并重启 |
| **Claude Code CLI** | 开启新的 `claude` 会话即可生效 |
| **dsh** | 安装 Claude Code hooks 桥接并指向 `~/.agentreminder/dsh-hooks.json`（[Cordis 示例](integrations/dsh/cordis.patch.yml)） |
| **WorkBuddy** | 重开 WorkBuddy 即可接收完成通知与审批提醒 |

自定义配置目录可通过 `CODEX_HOME` / `CLAUDE_CONFIG_DIR` 环境变量传入，详见 [Codex hooks](https://learn.chatgpt.com/docs/hooks) 与 [Claude Code hooks](https://code.claude.com/docs/en/hooks)。

### 3. 发送测试通知与验证审批

1. 点击铃铛 **设置 → 发送测试通知**（或在终端运行 `node ~/.agentreminder/app/host/agentreminder.js test`）。
2. 在项目目录启动真实会话（如 `claude --permission-mode default` 或 `codex --sandbox read-only --ask-for-approval on-request`），让 Agent 执行一个需要批准的操作，即可在菜单栏一键同意或拒绝。

### 4. 可选：配对桌面硬件

用 USB 数据线连接微雪 ESP32-S3 或 FoloToy AI Passport，点击铃铛 **「添加设备…」** 即可自动检测固件、按需刷写并完成蓝牙与备用 Wi-Fi 配对。完整步骤与按键说明见 [硬件配对、按键与语音回复](docs/hardware-and-buttons.zh.md)。

## 隐私与安全

- **本机优先，免注册使用**：本机通知、审批与语音回复完全无需注册 Teneva 账户；跨电脑同步为可选功能。
- **校验安装**：GitHub 安装脚本与自动更新均校验 SHA-256 摘要及签名清单，且升级服务不会自动刷写硬件。
- **凭据不落盘日志**：设备备用 Wi-Fi 密码通过 USB 直接写入设备，不写入主机配置或日志；账户密钥保存在 macOS 钥匙串。

## 进阶文档导航

| 文档 | 内容 |
| --- | --- |
| [版本变化（0.6.5）](docs/release-0.6.5.md) | 0.6.5 更新亮点与固件配套版本说明 |
| [操作说明与常见问题](docs/troubleshooting.zh.md) | 常见故障排查速查表与命令行离线帮助 |
| [硬件配对、按键与语音回复](docs/hardware-and-buttons.zh.md) | 设备刷机配对、备用 Wi-Fi、按键对照表、Codex 语音回复 |
| [铃铛菜单、更新迁移与多机联机](docs/menu-and-updates.zh.md) | 完整菜单功能、从 AgentReminder 迁移、Linux/SSH 与 Teneva Hub 多机同步 |
| [离线帮助原文](host/help.zh.md) | 菜单栏内嵌离线帮助文档（[English](host/help.en.md)） |
| [协议与远程接入](docs/protocol.md) | 通信协议、SSH 远程转发与企业 Wi-Fi 证书说明 |
| [发布检查清单](docs/release-checklist.zh.md) | 发布流程与 [迁移/CI 说明](docs/smartreminder-migration.zh.md) |

## 开发与卸载

```bash
# 运行主机单元测试 & 验证中英文菜单
node --test host/test/*.test.js
bash host/test/menu-bar.sh

# 卸载（保留配对记录与日志）
bash ~/.agentreminder/app/uninstall.sh
```
