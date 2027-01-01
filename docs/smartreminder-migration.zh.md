# SmartReminder 迁移对接指南

[English](smartreminder-migration.md)

适用于从 AgentReminder 0.5.44 和 0.5.45 接收更新的首个 SmartReminder 版本。首版为 0.6.0，构建号 47。联机更新为 0.6.1，构建号 48。旧固件升级向导随 0.6.2（49）发布。[0.6.3（50）](release-0.6.3.md) 开始使用签名更新服务。

按[合并与发布核对清单](release-checklist.zh.md)检查受影响的中英文帮助、实际菜单与固件操作。打包脚本会校验帮助中的三个版本和主题编号。安装器在签名前把两份帮助复制到应用资源中，同时为命令行安装副本。

[SmartReminder 0.6.20](release-0.6.20.md)（构建号 67）从 0.6.19（66）原地升级，保留已有 Hook 命令和设置。使用 Codex 同步时重开 ChatGPT。通过「设备 → 检查设备固件」逐台确认 AI Passport 0.3.67 和微雪 0.3.50。

[SmartReminder 0.6.19](release-0.6.19.md)（构建号 66）可从 0.6.18（构建号 65）原地升级。保留设置、定义未变的 Hook 授权、配对和通知，原有通知可在桌面收件箱查看。使用 Codex 同步时重开 ChatGPT。AI Passport 0.3.64 和微雪 0.3.48 保持不变。

[SmartReminder 0.6.18](release-0.6.18.md)（构建号 65）配套 Passport 0.3.64 和微雪 0.3.48。升级后重开 ChatGPT。旧固件保留原有二选一操作，其他问题请在原会话回答。仅新注册联机账户需验证邮箱。升级后保留当前账户和密钥。请先更新服务并逐台通过铃铛更新固件，再添加电脑。旧配对会作为第一台电脑保留，已保存的网络不变。多电脑记录和加密联机密钥仅由新固件识别。旧固件仍使用单机记录，回退后请核对当前电脑。该次迁移同时影响服务和两款设备的升级路径。

## 应用与命令名称

安装器将应用安装到 `~/Applications/SmartReminder.app`，可执行文件为 `Contents/MacOS/SmartReminder`。沿用已有的签名标识和登录项标识。只迁移使用相同数据目录的应用。升级时在原位置保留相对链接，启动失败会恢复原应用和运行文件。全新安装只有一个应用。保留 `~/.agentreminder`、`AGENTREMINDER_HOME`、钥匙串访问方式、设备身份和通信协议。

新 Hook 使用 `host/smartreminder.js`，原路径 `host/agentreminder.js` 在同一进程转入新入口。仍有效的 Codex 命令逐字保留。两个归档名对应完全相同的内容，旧客户端仍可使用原校验文件。默认命令在 `~/.local/bin/smartreminder`。安装时保留其他同名命令和终端启动文件，卸载时只移除本应用创建的链接。

## GitHub Actions

升级 Action 时核对固定提交对应的官方清单中的 `runs.using`，各工作流统一使用完整提交哈希和版本标注。选中 `ci` 的 PR 会下载本次刚上传的小型计划文件并逐字节比对。后续运行复用结果时只读元数据。

**Verify and prepare release** 比对完整 Git 文件树。在完整仓库中可查看工作区（含未跟踪文件）或两次提交间的范围。本地命令预览范围，CI 还会核对历史运行结果。

```sh
bash host/tools/verify.sh plan --base origin/main
bash host/tools/verify.sh plan --base v0.6.19 --head v0.6.20 --json
```

- **分支与 PR**。已有开放 PR 时由 PR 接手[固件预检](device-lab.zh.md#firmware-check)。PR 可复用同仓库、匹配文件树上已通过预检的机型。预检后只补充不影响任何检查的说明也可沿用。若该 PR 上次通过的提交与记录的集成文件树一致，则从它开始计算实际差异，否则采用成功的 main 祖先提交。中间失败或取消的改动仍在范围内。
- **主线**。合并文件树与已通过 PR 的实际集成文件树一致时复用其结果。压缩或变基合并还须有相符的已合并 PR 记录。其他推送从成功的 main 祖先提交计算差异。计划链接到依据，PR 的计划附件保留 30 天。只读取运行元数据。发布文件必须从可信的 main 生成。
- **Regression gate** 要求计划和所有选中任务成功，只有未选中的任务可以跳过。缺少基线或影响不明时扩大范围。基础设施故障排除后只重试失败的任务。可在手动运行时选 `full` 全量检查。真机结果和复用依据另记入 PR。

按计划传入逗号分隔的检查名，例如 `bash host/tools/verify.sh mac 'menu,setup'` 或在 Linux 上运行 `bash host/tools/verify.sh linux 'event-model.test.js'`。省略范围时运行该平台完整套件。单改独立 C++ 测试可用 `bash host/tools/verify.sh native voice_pcm`，无须重建固件。准备 Xcode 工具、Node.js 22 和 Python 3.12。用 `bash host/tools/verify.sh ci` 检查选择规则及执行脚本，`lab` 检查实验室单元和浏览器逻辑，`firmware passport`、`firmware wave` 或 `firmware` 验证受影响机型。固件命令包含实验室测试、PlatformIO 6.2.0 安装、每款机型三种模拟配置、严格证据校验及原生检查。独立的 `device-lab-*` 附件保留 7 天。

仅改帮助版本行或固件校验清单时由打包检查覆盖。选中打包时使用空目录运行 `bash host/tools/verify.sh package dist/candidate`。候选附件保留 7 天，含说明、安装归档及兼容别名、两款固件 ZIP 和 SHA256SUMS。需要比对安装时在 Mac 上继续运行 `bash host/tools/verify.sh installs dist/candidate`。CI 用 Ubuntu 生成的同一份包，在独立目录对照源码、解压包和指定提交下载安装。实际编译和签名，模拟网络与启动。核对版本、默认值、权限、帮助、固件与修复路径。更新站保留按提交号和按哈希访问的固件，支持无 Git 修复。

合并后等该提交的 main 检查通过，再在 main 手动运行 **Verify and prepare release**，填写不带 v 的版本号并确认已记录验收。常规草稿沿用该提交的检查结果，从 main 重新构建并校验发布包。记录丢失时可选全量检查。版本号留空只验证。写入任务核对最新 main、版本和新标签名，创建草稿并核对五个附件的摘要。已有标签不会覆盖。不要把签名私钥或 Cloudflare 凭据上传到 GitHub。保留完整历史目录，在本地签名并部署，确认更新站可用后由发布者公开同一提交的草稿。**Verify public release** 自动核对公开下载、签名和两代修复文件。失败时排查后可重试或运行 `node host/tools/verify-published.mjs v0.6.20`。以下 0.6.3 说明保留为迁移示例。

## 发布顺序

1. 保留 `popomars/agentreminder` 的 `main`、旧版所需的原始文件和完整 Release 附件。0.5.43 及更早菜单仍按原流程获取脚本并传入 SHA，0.5.44 增加仓库和清单参数，0.5.45 开始检查 Release 是否就绪。
2. 在 `Teneva-ai/smartreminder` 的受保护分支准备可公开读取的版本。首版主机版本必须高于 0.5.45，两套固件版本均不得降低。按下文构建、验证并发布安装包。**旧菜单在合入 main 后就能发现版本**，应提前准备好附件并尽量缩短合入和发布的间隔。附件还未就绪时，旧菜单安装会安全退出，可稍后重试。
3. 新仓库的安装器将 `publisher` 和裸脚本默认分支分别设为 `$primary_repo` 和 `$primary_branch`，同步修改新仓库 README 的首次安装命令。旧仓库的脚本保留原发布者，以兼容旧菜单的 `--ref`。两边都必须优先使用菜单显式指定的仓库和 SHA。
4. 首版可将 `CFBundleName`、`CFBundleDisplayName` 设为 SmartReminder。保留原安装路径、可执行文件和身份，覆盖原应用，避免出现两个登录项。物理改名、迁移 Bundle ID 或配置目录需要单独设计并验证。

## 构建及发布整包

1. 修改主机、菜单、安装器或固件后，在仓库根目录运行 `python3 host/tools/release-package.py --update`。提交生成的 `release-package.sha256` 和源码。保留构建工具中的文件白名单。构建使用固定顺序、权限和时间戳的标准 USTAR，包内含 install.sh，摘要独立存放以避免循环依赖。
2. 从计划发布的准确提交运行 `asset=$(python3 host/tools/release-package.py)`，默认输出在 dist。未加 --update 时会拒绝过期摘要。使用该命令返回的文件名，勿上传 dist 通配符匹配的历史构建。可执行 `(cd dist && shasum -a 256 -c ../release-package.sha256)` 再次核对。
3. 在对应仓库以同一提交创建正式 Release，标签 `vX.Y.Z`。上传 `SmartReminder-X.Y.Z-<SHA256前12位>.tar` 和内容相同的 `AgentReminder-X.Y.Z-<SHA256前12位>.tar` 兼容包。旧版更新器按 `release-package.sha256` 中的旧名查找附件。核实 SHA256SUMS 中两个文件的摘要一致。另保留两款独立固件包及各自的校验信息。确认 GitHub 返回的 digest 与提交中完整的 64 位摘要一致。同一主机版本仅升级固件时，需向该版本 Release 增加新摘要命名的整包，保留历史附件。
4. 不要将发布凭据写入客户端。旧菜单和新菜单均可匿名安装。GitHub 分支查询与 Release 元数据仍受共享 IP 限额约束，受限时稍后重试。

## Cloudflare Pages 更新服务（从 SmartReminder 0.6.3 起）

清单、安装脚本和固件修复文件发生网络错误时，从 updates.teneva.ai 切换到 smartreminder-updates.pages.dev。两个域名属于同一个 Pages 项目，部署后都要检查。签名错误即停止。旧版铃铛在收到新版之前仍需访问主域名。

签名安装器按整包和分块 SHA-256 将可续传内容暂存在私有目录 app/.update-cache。复用前逐块校验，每个域名最多尝试两次。服务器忽略 Range 时接收完整分块。两个域名均无法提供有效分块才可使用 GitHub Release，由签名版本号和摘要生成文件名，只允许已有的 GitHub 下载域名跳转。备用包必须同时符合签名清单的整包摘要和有序分块摘要。8 MiB 分块大小须与 update-site.mjs 一致，不通过 GitHub 发现新版。

已发布的 0.6.1 和 0.6.2 使用 GitHub 检查更新。线上首份清单归档原版 0.6.1，原安装器不支持分片，因此只用于核对和下载验证。下一版必须提升版本和构建号，保留 GitHub 正式版和原安装契约供旧菜单过渡。不要覆盖已发布的附件。

AgentReminder 0.5.46 已使用同一签名服务，并跳过仅归档的清单。它固定从 SmartReminder 0.6.1 归档修复两款设备的固件。构建工具从该提交补齐 6 个固件文件。SmartReminder 0.6.3 则按实际安装的提交修复，发布时必须同时保留历史目录。

新菜单按上面的顺序访问两个固定域名的 /v1/ 路径，拒绝重定向。latest.json 包含 Base64 编码的 payload 原始字节和 Ed25519 签名 signature。内置公钥验证通过后，读取提交、原始 plist、脚本摘要、整包摘要和有序分片摘要。仅有可用升级时才取 releases/{commit}/install.sh，校验后传入 --update-digest 和 --update-chunks。安装器从 objects/{sha256}.bin 顺序下载，每片最多 8 MiB，按摘要复用缓存并校验续传结果。合并后仍需验证整包、安装器、plist 和版本。固件修复使用 releases/{commit}/firmware/release/ 下的文件及已安装应用内的 SHA256SUMS。两个域名都无法提供可信更新信息时保留本机功能，不通过 GitHub 查询版本。

发布步骤

1. 先运行 `bash host/test/migration.sh`。测试会使用临时密钥在独立目录生成签名站点，运行真实菜单解析、两种固件修复与安装器分片重试。测试目录不能部署。再在可信工作目录按上文从准确提交生成 dist 下的整包。确认发布提交、版本、附件摘要。只对审核过的发布提交签名。
2. 执行 `node host/tools/update-site.mjs <40位提交SHA>`。工具逐项比对 tar 和提交中的文件，拒绝不支持分片的旧安装器。随后读取仓库外 ~/.config/teneva/smartreminder-update.pem，私钥仅由发布者保管，需离线备份。更换密钥前先用现有密钥发布信任新公钥的过渡版。
3. dist/update-site 是专用公开目录。保留历史分片和固件，换机器时从可信归档恢复目录。核对文件清单，禁止放入凭据和未发布构建。使用 Cloudflare Pages Direct Upload 执行 `wrangler pages deploy dist/update-site --project-name smartreminder-updates --branch main`，一次部署完整目录。
4. 通过自定义域名验证清单签名、版本、分片和整包摘要，再向旧版客户端开放 GitHub 更新。失败时回滚 Pages 部署。已升级的客户端拒绝降级。

## 旧菜单检查接口与信任边界（截至 SmartReminder 0.6.2）

`install.sh` 文件头定义发行策略（owner/repo 和 branch），安装时生成应用签名资源 `Contents/Resources/UpdateSources.json`。仅过渡版允许回退至原仓库。0.6.0 的配置和内建默认值都只接受 Teneva-ai/smartreminder。不要将来源放入用户偏好或远端清单。

```json
[
  {"provider":"github","repository":"Teneva-ai/smartreminder","branch":"main"}
]
```

`host/menu-bar/UpdateCheck.swift` 的 `UpdateRepository` 独立限制可信身份。新增仓库需要在可信旧版本中先发布白名单变更。缺失、损坏、未知提供方或非法仓库会丢弃整份策略并使用内建安全默认值。自建服务器需要新增经过审核的 provider、固定 HTTPS 主机、清单和签名验证、下载实现及测试。当前不支持任意 URL。

以 `https://api.github.com/repos/{owner}/{repo}/` 为根，禁止重定向。检查顺序如下。

1. GET `git/ref/heads/{branch}`，Accept 为 `application/vnd.github+json`。只接受对应的 `refs/heads/{branch}`、`object.type=commit` 和 40 位小写十六进制 SHA。
2. 0.5.45 从 `https://raw.githubusercontent.com/{owner}/{repo}/{sha}/` 读取 `host/menu-bar/Info.plist`、安装脚本及摘要。0.5.44 仍用 GitHub Contents API 获取清单和脚本。清单必须包含以下字段。

| 字段 | 值或规则 |
| --- | --- |
| CFBundleIdentifier | `io.github.popomars.agentreminder.menu` |
| AgentReminderUpdateProtocol | 字符串 `1` |
| CFBundleShortVersionString | 三段十进制，每段 1–9 位，例 `0.6.0`。禁止 v 前缀和预发布后缀 |
| CFBundleVersion | 延续递增，0.5.45 为 46 |
| AgentReminderFirmwareVersions | 字典，键 `waveshare-amoled-2.16`、`folotoy-passport`，版本格式同上，0.6.3 分别为 0.3.36 和 0.3.51 |
| SmartReminderChanges | 从 0.6.3 起，必须为 `service` 和以上两个板型分别提供 `version`、`zh`、`en`。版本必须匹配目标。两种语言均需填写 1–400 个可打印字符。 |

3. 有升级时，0.5.45 读取 `release-package.sha256` 并查询 `releases/tags/v{version}`。仅接受公开正式版、uploaded 状态、文件名和 sha256 摘要完全一致的附件。随后从同一提交获取 `install.sh`。脚本必须使用 LF，前两行依次为 `#!/usr/bin/env bash` 和 `# AgentReminder-Update: 1`。仅允许更高主机版本，或同版本且至少一套固件包升版。不同提交本身不会触发重装。检查失败后在过渡版可从下一仓库重新解析，SmartReminder 则停止本轮检查，绝不混用清单和脚本。有效低版本不会触发安装。全失败时沿用静默冷却策略，缓存仅供提示。
4. 用户确认后运行本次检查取得的脚本。下载阶段不得切换仓库或分支。脚本从该 SHA 读取 `release-package.sha256`，通过 `https://github.com/{owner}/{repo}/releases/download/v{version}/{asset}` 下载整包，仅允许一次跳转至 GitHub 的 release-assets 或 objects 文件域名。解包前验证 SHA-256，解包后比对内外安装器。对照原始 plist 字节的 SHA-256、版本、主机常量和已安装版本。GitHub 仓库写权限属于信任边界，清单摘要不能认证发布者。应保护两个仓库的发布分支和维护者账号。

## 安装契约

```bash
bash install.sh --ref "$sha" --repository Teneva-ai/smartreminder \
  --expected-version 0.6.3 --plist-sha256 "$digest" \
  --skip-hooks --refresh-codex-hooks --no-pair --no-autostart --lang zh
```

摘要为 64 位小写十六进制。语言支持 zh 和 en。继续支持旧版仅传 `--ref "$sha"` 与常规选项、现有本地安装和无菜单 CLI。菜单更新不传 `--flash`、`--init-tailnet`。脚本成功退出码为 0，失败返回非零并写 stderr。先暂存、校验、编译和签名，再替换文件。通过 `open -n … --args --replace-existing` 交接，失败恢复旧应用和主机文件。进程被强杀、掉电、启动请求成功后的崩溃无法由 EXIT 回滚保证。

## 同一提交必须提供的路径

- 根目录 `release-package.sha256`、`install.sh`、`uninstall.sh`、`flash.sh`。
- `host/` 下的 `help.zh.md`、`help.en.md`、`agentreminder.js`（保持单行 `const VERSION = '0.6.3';` 与 plist 一致）、`uninstall.js`、`bluetooth.js`、`bluetooth/agentreminder-bluetooth`、`tailnet.js`、`wifi.js`、`workbuddy.js`、`codex-hooks.js`、`codex-voice.js`、`voice-history.js`、`codex-approval-proxy.js`、`codex-approval-cli`、`open-codex.sh`、`configure-codex-dock.js`、`tools/hardware-check.js`。另保留 `integrations/dsh/cordis.patch.yml`。
- `host/menu-bar/` 下的 `Info.plist`、`Main.swift`、`Help.swift`、`UpdateCheck.swift`、`DeviceSetup.swift`、`WiFiSettings.swift`、`en.lproj/InfoPlist.strings`、`zh-Hans.lproj/InfoPlist.strings`。
- `firmware/release/waveshare-amoled-2.16/` 下的 `SHA256SUMS`、`bootloader.bin`、`partitions.bin`、`boot_app0.bin`、`firmware.bin`。
- `firmware/release/folotoy-ai-passport/` 下的 `SHA256SUMS`、`AgentReminder-AI-Passport-app.bin`、`AgentReminder-AI-Passport-full.bin`。注意目录名与清单中的板型键不同。

## 升级提示验收

1. 检查中英文菜单能否分别展示与目标版本匹配的功能说明。旧菜单由安装器在替换前提示，选择「稍后」应保留旧版。新版菜单已展示对应说明时，安装器跳过重复确认。
2. 安装器把升级前的版本写入 `Installation.json` 的 `previousVersion`。重启后等本机 `/inbox` 报告目标服务版本，审批结束后再显示一次变化。首次安装、重复启动、同版本重装均不弹出升级成功提示。可从设置回看。
3. 关闭自动检查，使用「检查设备固件」离线对比本机固件包。开启自动检查后，正常检查间隔为 24 小时，失败后或接入设备时共用 1 小时的最短间隔。手动检查独立进行。
4. 同时接入两块板并交换 USB 顺序，确认按设备分别展示，较高版本不降级。只留要更新的板，核对型号、版本与功能说明后再确认写入。原设备在 45 秒内未能通过 USB 配对和版本验证时，应提示重新连接核对。首次刷写通过向导配对。
5. 0.6.3 固件包使用 Passport 0.3.51 和微雪 0.3.36。核对两款镜像版本、校验清单和双语帮助。微雪 0.3.34／0.3.35 仍按右键同意，升级后按中键。逐台确认配对保留、触控或按键、通知、语音和自动熄屏。

## 原位兼容和验收

- 升级时验证原 `~/Applications/AgentReminder.app`、`Contents/MacOS/AgentReminder` 和 `app/host/agentreminder.js` 仍可使用。保留自定义路径和既有 CLI 子命令。保留 `Installation.json` 中的 statePath、node、python、language、signingIdentity（如有），记录实际 repository 和 revision。固件修复只从该来源取文件，核对签名包内的校验清单。无法确定提交的本地构建仅使用本地包。
- 原样保留 config.json 的未知字段、配对 ID 和密钥、蓝牙、Wi-Fi、Tailnet 密钥和 peers、睡眠偏好、Agent 自定义目录、UserDefaults、登录项选择、服务标识、端口和硬件协议。沿用已有签名身份。不得要求重新配对或自动刷写。
- 保留 Codex、Claude、dsh、WorkBuddy 的命令、顺序、路径和信任数据。只刷新已启用且需要变更的 Codex 定义。变更后提示用户在 Settings → Hooks 或 `/hooks` 审核，macOS 权限由用户在系统设置确认。禁止代写信任或授权。
- 在有完整历史的本仓库运行 `bash host/test/migration.sh`。测试用临时 HOME、真实编译签名和模拟下载、系统对话框和 open，签名测试站点由临时密钥生成。上线前还需在隔离 Mac 上验证实际 GitHub 访问、Launch Services 接管、登录项、权限提示、跨主机通知、设备连接和固件修复。保留旧仓库供长期未升级用户使用。
