## Changes and compatibility / 变更与兼容性

Describe the user-visible changes, older versions supported and recovery steps. List known issues.
说明功能变化、旧版兼容、恢复路径和已知问题。

## Before merge / 合并前验收

Record actual versions, results and evidence. Leave unverified items unchecked. CI uses simulated updates.
记录实测版本、结果和依据。未验证的项目留空。CI 模拟升级不能代替实机验收。

- [ ] Firmware and lab changes — `bash host/tools/verify.sh firmware` passed. Link both CI reports. List virtual BLE and USB stream results per board, the Waveshare simulator assist, fixes and retests. Record visual findings separately. 固件和实验室改动须双机验证通过。附两套 CI 报告、各机型的虚拟蓝牙和 USB 串流结果、微雪模拟器辅助及修复复验记录。单列视觉观察。
- [ ] English and Chinese READMEs, guides, packaged menu and CLI help, release notes and prompts match the build. 中英文文档、帮助和升级提示与实物一致。
- [ ] Source, extracted release and pinned download agree. Check prerequisites and retry failures. 源码、解压发布包和指定提交下载安装一致，已检查依赖和下载重试。
- [ ] Mac service / 真实服务升级 — … → … · cancel, install, restart, notices, settings, pairings and notifications
- [ ] AI Passport / 铃铛升级固件 — … → … · target, reboot, reconnect, pairing, notifications, controls and language
- [ ] Waveshare / 铃铛升级固件 — … → … · same checks plus touch and rotation
- [ ] Existing features and recovery paths verified on both models. 已回归两款设备的已有功能及恢复路径。
