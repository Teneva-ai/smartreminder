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

## Device compatibility and feature preservation / 设备兼容与功能保留

- 开发固件时可用[设备实验室](docs/device-lab.zh.md)启动两款虚拟设备。先观察实际画面和交互，再固化断言。分别记录模拟、真机、程序检查和视觉判断，保留受阻及未验证项。模拟器结果不能替代下方真机升级检查。

  Use the [device lab](docs/device-lab.md) to run both virtual boards during firmware work. Explore the rendered UI before adding assertions. Distinguish simulator, physical, automated and visual evidence, including blocked and untested cases. Physical upgrade checks below still apply.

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
