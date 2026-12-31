# Repository Instructions

These instructions apply to the entire repository.

## Before any change / 变更前先开分支

每项新任务都要先从最新的 `origin/main` 创建并切换到独立分支，再修改任何文件，包括文档和配置。同一任务的后续修改沿用该分支。禁止直接在 `main` 上修改或提交，也不要复用已合并的分支。

Create and switch to a dedicated branch from the latest `origin/main` before editing any file for a new task, including documentation and configuration. Continue related work on that branch. Never edit or commit directly on `main` or reuse a merged branch.

## Language / 语言

Use English by default for new installations and primary documentation. Keep Simplified Chinese available and preserve existing preferences. Keep `README.md` and `README.zh.md` in sync.

新安装和主文档默认英文，保留简体中文和已有语言偏好。同步维护两种语言的 README。

## Public update notices / 面向公众的更新提示

为每个版本单独撰写简短、易懂、内容一致的中英文更新摘要，突出本版对用户有用的新功能和重要改进。「有可用更新」和升级后的「新功能」使用同一份公开摘要。不得复制开发对话、个人需求、调试过程或内部验收记录。提示中不得出现具体设备的名称、编号、连接状态、当前固件或逐台刷写步骤。设备详情和升级操作放在「检查设备固件」及对应的确认界面。发布前核对未配对、单设备和多设备环境中的公开摘要一致。

Write a short, plain-language summary for each version in English and Simplified Chinese. Focus on new features and improvements that matter to users. Use the same public summary in Updates available and What’s new. Exclude development conversations, individual requests, debugging details and internal test records. Keep device names, identifiers, connection status, installed firmware and flashing steps in Check device firmware and its confirmation screens. Before release, verify that the public summary is identical with no paired devices, one device or several devices.

## Before changing code

1. Read `.ai/context.md` for the project map and current facts.
2. Read `.ai/conventions.md` and `docs/coding-guidelines.md` for working rules.
3. Read the product, architecture, decision, roadmap, or sprint documents relevant to the task.
4. Inspect the existing code and tests; do not assume the documentation is perfectly current.

## While working

- Preserve the intent and scope of the request.
- Prefer small, reviewable changes that fit existing patterns.
- Add or update tests when behavior changes.
- Never add secrets, credentials, or sensitive user data.
- Surface contradictions between code, tests, and documentation instead of silently choosing one.

## Required firmware acceptance / 固件修改必须双机验收

For every firmware change, including board configuration, assets and build scripts, complete this loop on the current branch. Apply it to device lab changes as well.

每次修改固件（含板级配置、资源和构建脚本）或设备实验室，都要在当前任务分支完成以下闭环。

1. For UI or input changes, first use Computer Use to explore both [virtual devices](docs/device-lab.md). Cover the intended behavior and recovery with deterministic checks in `tools/device-lab/accept.py`. Review the full before and after screens before deliberately changing any expected pixels. For decisions, check the visible labels, cancelled gestures and the outcome for the original request ID.

   改动界面或输入时，先用 Computer Use 探索[两款虚拟设备](docs/device-lab.zh.md)，再把预期行为和恢复路径写成 `tools/device-lab/accept.py` 的确定性断言。确需更新画面基线时，先审阅改动前后的完整截图。涉及审批和问答时，核对可见文案、取消手势和原请求 ID 对应的主机结果。

2. **Run `bash host/tools/verify.sh firmware` from the repository root after changes and again after every fix.** It tests both ordinary applications with virtual BLE and both pairs of isolated streaming images. The `streams` pair has radios off. The `radios` pair sends cards over virtual BLE with USB display and input. The command checks all six runs and the native tests. Require exit 0 on the final changes before reporting success or opening a PR. A previous build, one board, a partial suite or a skipped ordinary BLE case cannot satisfy this check.

   **完成改动后及每次修复后，都从仓库根目录运行 `bash host/tools/verify.sh firmware`。** 命令验收两款常规固件及两组隔离串流镜像。`streams` 关闭无线，`radios` 经虚拟 BLE 收发卡片并通过 USB 串流和注入输入。复核六次运行证据并执行原生检查。只有最终改动退出码为 0 才能报通过或提交 PR。不得以旧构建、单机、部分通过或跳过常规固件的 BLE 代替。

3. On failure, keep the printed evidence directory. Find the first failure in `boards/suite.html`, `streams/suite.html` or `radios/suite.html`, build logs, `events.jsonl`, screenshots and host results. Reproduce, diagnose, fix the cause within scope and add regression coverage. Repeat step 2 on **both** boards without waiting for routine confirmation. Never weaken checks or regenerate baselines just to pass. If genuinely blocked, report the failure, evidence and missing access or dependency.

   失败时保留打印出的证据目录，从 `boards/suite.html`、`streams/suite.html` 或 `radios/suite.html`、构建日志、`events.jsonl`、截图和主机结果定位首个故障。自主复现、排查、在任务范围内修复根因并补回归测试，然后回到第 2 步重跑**两款**设备。不要为变绿而放宽断言或重录基线。确实受阻时说明失败点、证据和缺少的权限或依赖。

4. When authorized to submit a PR, follow CI on the latest commit. Inspect any failed job and its `device-lab-*` artifact, fix and recheck locally, then update the same branch and check CI again. Record both board results, [S3 simulator assistance](docs/device-lab-ble.md), fixes and evidence. Separate program checks, visual observations and outstanding hardware work. The firmware check does not authorize flashing, merging or publishing.

   获准提交 PR 后跟进最新提交的 CI。检查失败任务与 `device-lab-*` 附件，修复并本地复验，再更新原分支并继续检查 CI。记录两款结果、[微雪模拟器辅助](docs/device-lab-ble.zh.md)、修复与证据。分开报告程序断言、视觉观察和真机待验项。固件验收不授权刷机、合并或发布。

### Optional physical USB and BLE acceptance / 可选真机 USB 与 BLE 验收

Leave volume and language unchanged on both devices. Use a fresh stream image with speaker output suppressed. Never adjust volume to silence a test. Run volume and language changes only in simulation. Check the original volume on restoration where reported. The optional [live Codex check](docs/device-lab-codex.md) requires the same safeguards. Discard interrupted runs and keep the failed evidence if someone operates the device during automation.

两款真机都不得调整音量和语言。使用重新构建、已阻止扬声器输出的串流镜像，禁止通过切换音量来消音。音量及语言切换只在模拟器验收。恢复时核对设备可报告的原音量。可选的[真实 Codex 对话验收](docs/device-lab-codex.zh.md)执行相同保护。自动化期间如有人操作设备，保留受干扰记录，另起一轮验收。

Use the [physical USB procedure](docs/device-lab-usb.md) only on an explicitly authorized target. Confirm any temporary write and restoration scope first. Keep the application backup private, work on one device at a time and verify readback, the original version and pairing after restoration. Never run a programmer from CI. Keep the serial report, simulator report, visual observations and release checks separate. `serial` has radios off. For [physical BLE](docs/device-lab-radio.md), obtain explicit authorization including radio use and restoration. Use `serial-ble` on macOS after `verify --require-radios`. Require `verify --require-serial-ble` on each board plus renewed production USB and BLE after restoration. Stop on any busy or mismatched target.

仅在明确授权的目标上执行[真机 USB 验收](docs/device-lab-usb.zh.md)。临时刷写前确认操作及恢复范围。原应用私下备份，逐台操作，恢复后核对回读、原版本及配对。CI 不得烧录。分开记录真机串流、模拟器、视觉观察和发布验收。`serial` 关闭无线。[真机 BLE](docs/device-lab-radio.zh.md) 需另行明确授权无线测试及恢复。先通过 `verify --require-radios`，再在 macOS 上使用 `serial-ble`。逐台通过 `verify --require-serial-ble` 并在恢复后确认原 USB 与 BLE 连接。设备忙碌或不匹配时停止。

For an automatic trial, treat `pending-restore` as incomplete. For `--hold`, check the separate return record after closing the viewer. If the original application, ownership or restored connections cannot be verified, keep the backup and stop before testing another device.

自动试验的 `pending-restore` 表示尚未完成。使用 `--hold` 时，关闭查看器后另查恢复记录。若原应用、串口归属或恢复后的连接无法核实，保留备份，暂停下一台测试。

## Device compatibility and feature preservation / 设备兼容与功能保留

- 默认在所有受支持的设备类型上同步实现和测试每项设备功能，包括 AI Passport 和微雪。保持操作含义和屏幕提示一致，保留各机型的硬件特性和默认值。硬件确有限制时，说明原因、替代操作或降级行为，并验证新旧服务与固件的兼容性。

  Implement and test each device feature on every supported device type by default, including AI Passport and Waveshare. Keep actions and prompts consistent while preserving model-specific capabilities and defaults. Document hardware limitations and fallback behavior. Verify compatibility across supported service and firmware versions.
- 以已发布版本和变更前的实际行为为基准，逐项回归已有功能、操作入口、设置和恢复路径。未经用户明确要求删除，不得移除、隐藏或破坏已有功能。重构、改版和迁移也遵守此规则。

  Check existing features, controls, settings and recovery paths against the released version and pre-change behavior. Preserve them through redesigns, refactors and migrations. Never remove, hide or break a feature unless the user explicitly requests its removal.

## Before merging any PR or preparing a release / 合并 PR 或准备发布前

按 `docs/release-checklist.md` 逐项核对。将以下检查结果、起止版本、实测机型和发现的问题记录在 PR 中。检查未完成或未通过时不得合并。

Follow `docs/release-checklist.md`. Record results, source and target versions, device models tested and any issues in the PR. Do not merge until all checks pass.

1. **双语文档。** 对照实际功能、默认值、按键、提示和故障恢复流程，检查并同步中英文 README、使用说明、各机型固件说明、帮助、版本说明和升级提示。确认两种语言内容一致，并验证菜单和命令行安装包中的帮助。

   **Bilingual documentation.** Check both READMEs (`README.md`, `README.zh.md`), user guides, device manuals, Git-tracked help (`host/help.zh.md`, `host/help.en.md`), release notes and upgrade prompts against actual features, defaults, controls and recovery paths. Keep Chinese and English complete and equivalent. Verify packaged help in both languages in the app and CLI.
2. **真实服务升级。** 在真实 Mac 上通过正常更新流程从已发布旧版升级到待合并版本。验证升级前说明、取消、安装、重启接管、升级后提示、版本、设置、配对和通知保留。

   **Real service upgrade.** On a real Mac, use the normal updater to upgrade a released version to the PR build. Verify the change summary, cancellation, installation, restart, service handoff, post-upgrade notice, running version and retention of settings, pairings and notifications.
3. **真实固件升级。** 每种受支持机型都要用真机逐台通过 SmartReminder 铃铛主菜单的「检查设备固件」升级。核对目标设备、升级说明和版本，重启后验证版本、配对、重连、通知及新旧功能。模拟测试、编译或校验包不能替代真实升级，直接刷写不能替代服务内固件更新。

   **Real firmware upgrades.** Upgrade one physical device of each supported type at a time through SmartReminder's bell menu using Check device firmware. Verify the target, change summary and versions. After reboot, confirm the running firmware, pairing, reconnection, notifications and both existing and new features. Builds, checksum checks and simulations alone cannot satisfy either upgrade check. Direct flashing cannot satisfy the service-driven firmware check.

## Before finishing

- Run the relevant checks and report their results.
- Update documentation only when the source of truth changed.
- Record consequential, durable choices in `docs/decision-log.md`.
- Refresh `docs/current-sprint.md` when delivery state changes.
- Summarize changed files, validation, assumptions, and remaining risks.
