## Change and impact / 变更与影响

Describe the user-visible change, baseline, compatibility, recovery and any risks.
说明实际变更、对照基线、兼容、恢复路径及风险。

Review `bash host/tools/verify.sh plan` against shared dependencies and the [checklist](../docs/release-checklist.md). Explain any expansion or exclusions.
按[清单](../docs/release-checklist.zh.md)核对计划及共享依赖，说明扩大范围或排除的原因。

## Evidence / 验收记录

Use passed now, reused, not applicable, failed or unverified. Cite the source run or PR, commit, versions, models and relevant inputs. Explain why previous evidence still applies.
逐项标明本次通过、复用、不适用、失败或未验证。附原记录、提交、起止版本、机型和适用依据。可合并同一证据覆盖的项目。

| Area / 项目 | Result / 结果 | Evidence, scope and issues / 依据、范围与问题 |
| --- | --- | --- |
| Affected features, recovery and CI / 功能、恢复及 CI | | |
| Bilingual help, prompts and packaging / 双语帮助、提示与打包 | | |
| Simulation by model and transport / 按机型与链路的模拟结果 | | |
| Mac update / 真实服务升级 | | |
| AI Passport / 铃铛升级与交互 | | |
| Waveshare / 铃铛升级与交互 | | |

Separate simulation (including S3 assistance), visual findings and real hardware. Link failures and focused retests. Merge only when all required checks have valid evidence.
分开记录模拟（含微雪辅助）、视觉观察与真机结果。附失败和针对性复验记录。必查项均有有效通过依据后方可合并。
