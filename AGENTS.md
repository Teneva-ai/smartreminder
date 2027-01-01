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

## Regression scope and reuse / 按影响回归，复用验收

**只对实际变更和受影响的功能做回归测试。未改动且未受影响的部分复用已有的有效验收结果。** 先运行 `bash host/tools/verify.sh plan`，再结合依赖、共享协议、配置、生成物、兼容和恢复路径确定范围。修复后只重跑失败项及本次修复影响的检查。提交号、分支、PR、合并或发布阶段变化本身不触发重复验收。

**Run regression tests only for changes and their effects. Reuse valid results for unaffected behavior.** Start with `bash host/tools/verify.sh plan`. Review dependencies, shared protocols, configuration, generated files, compatibility and recovery. After a fix, rerun failed checks and checks affected by the fix. A new commit ID, branch, PR, merge or release stage alone is no reason to repeat acceptance.

- 记录基线、实际差异、受影响范围、已跑项目和复用依据。复用须能追溯到成功的提交、CI 链接或验收记录，相关输入、测试条件、平台和板型仍匹配。区分本轮通过、复用、不适用、未验和失败。缺证、结果冲突、环境变化或新风险时补测受影响范围，边界不明时扩大检查，必要时全量。
- Record the baseline, delta, affected scope, new checks and evidence reused. Link the successful commit, CI run or acceptance record and check that relevant inputs, test conditions, platforms and models still match. Distinguish passed now, reused, inapplicable, unverified and failed. Expand coverage for missing or conflicting evidence, changed conditions and new risks. Use full coverage when the impact cannot be bounded.
- 不为未受影响的功能重复安装、刷机、录音、发卡、换线或要求用户再次确认。每次正式发布仍核对实际版本、产物、摘要、签名和线上分发。验收记录不能代替操作授权。
- Avoid repeat installs, flashing, recordings, cards, cable changes or user confirmations for unaffected areas. For every release check the actual version, artifacts, digests, signatures and public delivery. Evidence never grants permission to operate a device or publish.

## Firmware acceptance / 固件验收

1. For UI or input changes, first use Computer Use to explore the affected [virtual devices](docs/device-lab.md). Cover behavior and recovery in `tools/device-lab/accept.py`. Review the full screens before changing expected pixels. Check visible labels, cancelled gestures and the original request ID for decisions.

   界面或输入变化先用 Computer Use 探索受影响的[虚拟设备](docs/device-lab.zh.md)，再在 `tools/device-lab/accept.py` 覆盖行为和恢复。修改像素基线前审阅前后完整截图。审批和问答核对文案、取消手势和原请求 ID。

2. Use `bash host/tools/verify.sh firmware` for shared firmware, transport, build or simulator changes. For proven model-specific inputs append `passport` or `wave`. Each selected board requires the ordinary BLE, radio-off USB stream and USB stream with virtual BLE profiles, strict evidence verification and native checks. Use `bash host/tools/verify.sh lab` for isolated lab tests. A single-board or partial result cannot cover shared changes.

   共用固件、传输、构建或模拟器变化运行 `bash host/tools/verify.sh firmware`。已确认单机独有的输入在命令末尾加 `passport` 或 `wave`。每款受影响机型都要通过常规蓝牙、关闭无线的 USB 串流、虚拟蓝牙加 USB 串流、严格证据校验和原生检查。独立实验室测试可运行 `bash host/tools/verify.sh lab`。单机或部分结果不能覆盖共享改动。

3. Keep failed evidence. Inspect the first failure in the suite reports, logs, screenshots and host results. Fix the cause and add regression coverage. Preserve the strict BLE, build and screenshot checks. Report blocked work and missing prerequisites.

   保留失败证据。从报告、日志、截图和主机结果定位首个错误，修复根因并补回归。不得跳过蓝牙、放宽构建校验或盲目重录画面。受阻时说明卡点和缺少的条件。

4. When authorized to submit a PR, follow the affected checks. Inspect failed jobs and their `device-lab-*` artifacts. Record the models, [S3 simulator assistance](docs/device-lab-ble.md), fixes and evidence. Separate program checks, visual observations and hardware work.

   获准提交 PR 后跟进所选检查。查看失败任务和 `device-lab-*` 附件，记录机型、[微雪模拟器辅助](docs/device-lab-ble.zh.md)、修复与证据。分开报告程序断言、视觉观察和真机验收。

### Optional physical USB and BLE acceptance / 可选真机 USB 与 BLE 验收

Leave volume and language unchanged on both devices. Use a fresh stream image with speaker output suppressed. Never adjust volume to silence a test. Run volume and language changes only in simulation. Check the original volume on restoration where reported. The optional [live Codex check](docs/device-lab-codex.md) requires the same safeguards. Discard interrupted runs and keep the failed evidence if someone operates the device during automation.

两款真机都不得调整音量和语言。使用重新构建、已阻止扬声器输出的串流镜像，禁止通过切换音量来消音。音量及语言切换只在模拟器验收。恢复时核对设备可报告的原音量。可选的[真实 Codex 对话验收](docs/device-lab-codex.zh.md)执行相同保护。自动化期间如有人操作设备，保留受干扰记录，另起一轮验收。

Use the [physical USB procedure](docs/device-lab-usb.md) only on an explicitly authorized target. Confirm any temporary write and restoration scope first. Keep the application backup private, work on one device at a time and verify readback, the original version and pairing after restoration. Never run a programmer from CI. Keep the serial report, simulator report, visual observations and release checks separate. `serial` has radios off. For [physical BLE](docs/device-lab-radio.md), obtain explicit authorization including radio use and restoration. Use `serial-ble` on macOS after `verify --require-radios`. Require `verify --require-serial-ble` on each board plus renewed production USB and BLE after restoration. Stop on any busy or mismatched target.

仅在明确授权的目标上执行[真机 USB 验收](docs/device-lab-usb.zh.md)。临时刷写前确认操作及恢复范围。原应用私下备份，逐台操作，恢复后核对回读、原版本及配对。CI 不得烧录。分开记录真机串流、模拟器、视觉观察和发布验收。`serial` 关闭无线。[真机 BLE](docs/device-lab-radio.zh.md) 需另行明确授权无线测试及恢复。先通过 `verify --require-radios`，再在 macOS 上使用 `serial-ble`。逐台通过 `verify --require-serial-ble` 并在恢复后确认原 USB 与 BLE 连接。设备忙碌或不匹配时停止。

For an automatic trial, treat `pending-restore` as incomplete. For `--hold`, check the separate return record after closing the viewer. If the original application, ownership or restored connections cannot be verified, keep the backup and stop before testing another device.

自动试验的 `pending-restore` 表示尚未完成。使用 `--hold` 时，关闭查看器后另查恢复记录。若原应用、串口归属或恢复后的连接无法核实，保留备份，暂停下一台测试。

## Device compatibility and feature preservation / 设备兼容与功能保留

- 共享设备功能默认在 AI Passport 和微雪上同步实现和测试。保持操作含义和屏幕提示一致，保留各机型的硬件特性和默认值。硬件确有限制时，说明原因、替代操作或降级行为，并验证新旧服务与固件的兼容性。

  Implement and test shared features on both AI Passport and Waveshare. Keep actions and prompts consistent while preserving model-specific capabilities and defaults. Document hardware limitations and fallback behavior. Verify compatibility across supported service and firmware versions.
- 以已发布版本和变更前的实际行为为基准，回归受影响的功能、操作入口、设置和恢复路径。未经用户明确要求删除，不得移除、隐藏或破坏已有功能。重构、改版和迁移也遵守此规则。

  Check affected features, controls, settings and recovery paths against the released version and pre-change behavior. Preserve them through redesigns, refactors and migrations. Never remove, hide or break a feature unless the user explicitly requests its removal.

## Before merging any PR or preparing a release / 合并 PR 或准备发布前

按[发布清单](docs/release-checklist.zh.md)判断适用项，在 PR 中记录实测、复用证据、起止版本、机型和问题。受影响的必查项未通过或缺少有效证据时不得合并。

Use the [release checklist](docs/release-checklist.md) to select applicable checks. Record fresh results, reused evidence, source and target versions, models and issues in the PR. Block the merge on failed or unverified required checks.

1. 同步受影响的双语 README、指南、固件说明、帮助、版本说明和升级提示。帮助、资源打包或入口变化时验证菜单与 CLI 的中英文帮助。

   Synchronize affected bilingual READMEs, guides, firmware manuals, help, release notes and upgrade prompts. Verify installed menu and CLI help in both languages when help, packaging or access changes.
2. 安装、更新、迁移、启动接管或数据保留路径受影响时，在真实 Mac 通过正常更新流程从已发布旧版升级。验证说明、取消、安装、重启接管、升级后提示、版本、设置、配对和通知。

   When installation, updates, migration, startup handoff or data retention changes, upgrade a real Mac from a released version through the normal updater. Verify preview, cancellation, installation, restart, notices, version, settings, pairings and notifications.
3. 固件镜像或设备升级路径变化时，逐台用铃铛「检查设备固件」升级受影响机型。共享升级逻辑覆盖双机。核对目标、版本、说明、重启、配对、重连、通知和受影响功能。仅服务交互改变时验证相关交互，沿用有效的固件升级证据。

   For changed firmware images or upgrade paths, use the bell’s Check device firmware on each affected physical model separately. Shared updater changes cover both. Check target, versions, notes, reboot, pairing, reconnection, notifications and affected behavior. For service interaction changes alone, exercise the interaction and retain valid firmware upgrade evidence.

需要实机验收时，模拟、编译或校验包均不能替代，直刷不能替代铃铛升级。Required physical upgrades cannot be replaced by simulations, builds, checksum checks or direct flashing.

## Before finishing

- Run the relevant checks and report their results.
- Update documentation only when the source of truth changed.
- Record consequential, durable choices in `docs/decision-log.md`.
- Refresh `docs/current-sprint.md` when delivery state changes.
- Summarize changed files, validation, assumptions, and remaining risks.
