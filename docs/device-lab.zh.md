# SmartReminder 设备实验室

[English](device-lab.md) · [选型与硬件](device-lab-research.zh.md) · [真机 USB 验收](device-lab-usb.zh.md) · [真机 BLE 与 USB 串流](device-lab-radio.zh.md) · [微雪蓝牙诊断](device-lab-ble.zh.md) · [验收记录](#acceptance) · [发版真机检查](release-checklist.zh.md)

直接运行 ESP32 应用，连接隔离的 SmartReminder 主机。开发时先启动虚拟设备，观察画面、尝试交互，再将稳定步骤和可观察的结果写入 [accept.py](../tools/device-lab/accept.py)。工具不依赖特定模型。应用和常规固件都不加载实验室代码。

<a id="firmware-check"></a>

## 选择固件检查范围

语音提示场景检查通知标题和详情正文首行能否完整显示四字测试句，并核对同一张卡的已读回执。模拟卡只读，麦克风录音、无线传输和原会话回传需要另行真机验证。

在仓库根目录运行 `bash host/tools/verify.sh plan`。独立实验室和浏览器测试用 `bash host/tools/verify.sh lab`。只改独立 C++ 测试时按计划传入测试名，例如 `bash host/tools/verify.sh native voice_pcm`。仅影响一款机型时在下方命令末尾加 `passport` 或 `wave`。共享设备功能、传输、构建或模拟器变化时使用双机。命令会自动安装实验室。除下述依赖外还需准备好 C++17 编译器。

```sh
bash host/tools/verify.sh firmware
```

命令先检查实验室代码和浏览器输入处理，再为每款选中的机型构建三个镜像。双机运行时，`test boards` 用虚拟 BLE 运行两款常规固件，AI Passport 使用 `emu`，微雪使用 `sim-hci`，从应用启动并调整模拟器内的空闲任务栈。`test streams` 在伪终端上运行两款隔离 USB 测试镜像，每张 USB 截图都要与当时独立采集的屏幕画面相符。仅 `streams` 排除三个 BLE 场景。`test radios` 同时验证两款[联合串流镜像](device-lab-radio.zh.md)的虚拟 BLE 和屏幕总线画面，微雪沿用虚拟栈调整。常规固件产物还用于原生、Wi-Fi、字体和尺寸检查。

本地的 `verify --require-boards`、`verify --require-streams` 和 `verify --require-radios` 要求本轮按指定配置重新构建，并比对代码、当前应用、ELF、引导程序、分区表和构建日志。SHA-256 摘要覆盖 `firmware`、`host` 和 `tools/device-lab` 下的已跟踪文件及未被忽略的新文件。允许未提交的本地改动，每次新运行的证据都须匹配其输入。单机报告必须同时指定所需配置和 `--only passport` 或 `--only wave`，默认仍要求双机。部分通过无效。未受影响的机型单独引用[既有结果](release-checklist.zh.md)。

1. 界面或交互改动先探索受影响的虚拟设备，补充预期行为和恢复流程的断言。确需变更已审阅的区域基线时，保留前后完整截图。
2. 必须返回 0。失败时保留命令打印的 **Firmware evidence** 目录，默认位于 `.runtime/device-lab/checks/`。从 `boards/suite.html`、`streams/suite.html` 或 `radios/suite.html` 的首个失败步骤开始，安装阶段失败看命令输出。用各次运行的 `build.log`、`manifest.json`、`events.jsonl`、`result.json` 和 PNG 复现。环境和单元检查通过后，某一配置失败不会中断其他机型和链路的测试。只要有失败，整个命令仍会失败。
3. 修复根因后只重跑失败项和受影响的检查。禁止跳过 BLE、盲目刷新基线，或仅凭重试成功忽略故障。记录失败和通过的两次证据。确实受阻时列出剩余故障和证据。

[开发分支推送](../.github/workflows/firmware-push.yml)涉及固件、主机链路及配对相关文件、实验室或检查本身时，以及 [PR、main 推送和手动验证](../.github/workflows/verify.yml)时，使用[同一个操作](../.github/actions/firmware/action.yml)。有开放 PR 时由 PR 接手。同一集成文件树可以复用已成功的分支检查所覆盖的机型。详见[选择规则](smartreminder-migration.zh.md#github-actions)。成功或失败均将本轮已有证据作为独立 `device-lab-*` 附件保留 7 天。解压后打开 `boards/suite.html`、`streams/suite.html` 和 `radios/suite.html`。使用匹配基线的工作树执行 `python3 tools/device-lab/lab.py verify PATH/boards/suite.json`，并将路径换成 `PATH/streams/suite.json` 和 `PATH/radios/suite.json` 分别离线检查完整性。严格本地复核还需要原构建产物。

CI 只负责确定性检查。当前 Agent 跟进最新任务，修复后只重跑受影响的本地检查和已获授权的 PR 检查。视觉判断和真机实测另记。固件检查命令不接触真机。

同一命令还会模拟两款设备的电量计，检查 Passport 的横竖屏和微雪的充电、非充电状态，覆盖 0%、67% 和 100%。每张画面还必须能拒绝错误的百分比。检查结果在证据目录的 `power.log` 和 `power/simulation.json`。完整的逐值检查见 [USB 指南](device-lab-usb.zh.md)。

## 首次运行

使用 Git 工作副本、Python 3.11 或 3.12、Node.js 20 以上版本、Git、curl 和常规 PlatformIO 构建环境。双机检查已在 Apple Silicon macOS（Python 3.12.5、Node 20.19.6）和 Ubuntu 24.04 x86-64（Python 3.12.16、Node 22.23.5）上通过。已锁定的 Linux arm64 模拟器包尚未实测。首次安装和编译需要联网。在仓库根目录执行以下命令。

```sh
python3 tools/device-lab/lab.py setup
.runtime/device-lab/venv/bin/python -m unittest discover -s tools/device-lab -v
python3 tools/device-lab/lab.py serve wave --backend sim-hci
```

安装目录为 `.runtime/device-lab`，含 Python 虚拟环境、ESP-EMU 1.7.0 及配套的协同仿真客户端。下载的模拟器和绑定文件会校验预设 SHA-256。PlatformIO 在常规位置缓存 SDK。只有需要选用已有的兼容可执行程序时才设置 `PLATFORMIO`。

用 Computer Use 在本机打开 **Open** 行的地址。链接片段可以控制当前会话，页面会将它移到当前标签页的存储中并清理地址栏。请保密，避免分享链接或直接粘贴启动终端的输出。

1. 点击 **Pair over USB**，再点设备中央的确认提示。等到出现 **USB · verified**。
2. 点击 **Send completion**，进入详情，对照设备画面和未读数量。点击 **Ask for approval**。长按允许或从允许拖到别处应保持待审批。短按可作出决定。
3. 点击 **Ask a question**。打开选项，切到第二项，确认。核对回答及待处理数量。**Save PNG** 保存当前屏幕。
4. 在虚拟 BLE 配置中，依次选择 **Use virtual BLE**、**Disconnect BLE**、**Send completion**、**Use virtual BLE**。主机会在切到蓝牙前断开 USB 消息通道。macOS 的 `serial-ble` 真机使用 **Use physical BLE**，USB 串流保持工作。进入 Alerts 查看补发内容。
5. **Reboot** 保留设备存储和主机，默认恢复 USB。已配对的蓝牙设备可用 **Reboot to BLE** 验证重启后能否仅经蓝牙连接。**New simulator** 创建新 Flash 和新主机。完成后用 Ctrl-C 停止会话，再运行同型号的自动验收。

`Run clock` 每步推进 250 毫秒。默认情况下虚拟芯片会在操作间暂停。主机仍按真实时间运行，审批和问题有五分钟时限。真机串口模式持续运行。浏览器每 250 毫秒轮询。**Rotate view** 会反向映射鼠标坐标，PNG 保留面板原方向。

指针一旦移出按键标签，页面就取消手势，即使随后移回。画面或待处理队列变化后，原点击也会失效。微雪滑动请从正文区起手。用 CLI 发送跨控件的直线滑动，单独验证固件自身的取消行为。浏览器拦截手势时不会调用驱动。

## Agent 调用

在第二个终端将 `SR_LAB_SESSION` 设为 **Session** 行里的标识，或传 `--session RUN_ID`。Agent 应使用自己启动的进程给出的标识。以下示例从未配对、默认方向、时钟暂停的 `wave` 会话开始。

```sh
export SR_LAB_SESSION='RUN_ID'
python3 tools/device-lab/lab.py action wave state
python3 tools/device-lab/lab.py action wave pair
python3 tools/device-lab/lab.py action wave tap '{"x":240,"y":56}'
python3 tools/device-lab/lab.py action wave question '{"prompt":"Choose a target","options":["Local","Staging","All"]}'
python3 tools/device-lab/lab.py action wave tap '{"x":240,"y":56}'
python3 tools/device-lab/lab.py action wave tap '{"x":390,"y":56}'
python3 tools/device-lab/lab.py action wave capture '{"name":"staging"}'
python3 tools/device-lab/lab.py action wave tap '{"x":240,"y":56}'
python3 tools/device-lab/lab.py action wave logs
```

将问题的 `result.id` 和 `result.session` 与 `state.host.results` 中的记录对应。预期 `index=1` 和 `answer=Staging`，且原 ID 已不在 `state.host.pending` 中。`decision=choice` 由入站 `wire` 事件记录，主机的选项结果包含下标和文字。回答只交还隔离的测试调用方，不执行命令，不发往真实 Agent 会话。只填合成数据。CLI 返回 JSON，已截图的步骤包含本地路径。需要重新打开页面时可用 `action BOARD url` 获取私密链接。

| 操作 | 参数及行为 |
| --- | --- |
| `state`、`logs`、`capture` | 当前状态、近期事件或 PNG。可选截图名 `name` 为 1–64 个英文字母、数字、下划线或连字符。 |
| `tap`、`hold`、`swipe` | 原始屏幕左上角为原点，传整数 `x,y`。滑动还需 `x2,y2`。可选 `ms` 依次默认 180、750、450，范围依次为 100–400、600–3000、150–3000 毫秒。 |
| `key` | `index` 为 0/1/2，`ms` 可选 100–3000。Passport 对应三个 ADC 电平，虚拟微雪对应 BOOT/−、PWR 和 +。微雪 USB 测试固件仅支持触摸注入。 |
| `notify`、`approval`、`question` | 可选 `title,detail`、`title,reason` 或 `prompt,options`。选项 2–16 个，每个最多 80 字符。省略参数可直接使用样例。 |
| `pair`、`usb`、`detach`、`ble`、`disconnect` | USB 配对、连接或断开主机 USB 链路、连接或断开 BLE。联合串流模式下 `ble` 开启广播并锁定 USB 消息直至重启，`disconnect` 断开 GATT 并暂停广播。配对还需要点按确认。 |
| `step`、`wait` | 分别用于推进模拟器时间、按真机时间等待，`ms` 范围为 10–120000。 |
| `reboot`、`fresh`、`sync` | 重启、重新开始或请求完整 USB 画面。已配对的蓝牙设备可用 `reboot` 参数 `{"link":"ble"}` 跳过 USB 重连。真机只有显式启用 `--reset-lab` 才能用 `fresh`，仅清理 USB 测试设置并重建隔离主机。 |

微雪默认方向三个触摸目标约为 `(90,56)`、`(240,56)` 和 `(390,56)`。Passport 只能点击或长按对应按键提示，竖屏为 `(213,56)`、`(213,160)`、`(213,272)`，横屏为 `(56,26)`、`(160,26)`、`(272,26)`。这款机型没有触摸屏，正文点击和滑动会被拒绝。

## 运行配置与自动验收

```sh
python3 tools/device-lab/lab.py test boards
python3 tools/device-lab/lab.py test streams
python3 tools/device-lab/lab.py test radios
python3 tools/device-lab/lab.py test all
python3 tools/device-lab/lab.py test passport
python3 tools/device-lab/lab.py test wave --backend sim-hci
python3 tools/device-lab/lab.py test wave --backend stream
python3 tools/device-lab/lab.py verify .runtime/device-lab/runs/RUN-suite.json
```

开发时先运行 **`test boards`**，一次构建并验收前两行的常规应用，含虚拟蓝牙。微雪使用显式标记的模拟器栈调整。`test all` 跑下表十种虚拟配置。单独指定型号时仍默认 `emu`。`build BOARD` 只构建。`serve` 和 `test` 默认会编译、组装临时 Flash 并启动模拟器。`--no-build` 复用已有镜像和 ELF，修改源码后应重新构建。`release` 直接运行仓库中通过校验的发布包。

| 型号与后端 | 实际运行内容 | BLE |
| --- | --- | --- |
| `passport emu` | 常规 C3 构建 | 虚拟 GATT |
| `wave sim-hci` | 常规 S3 镜像，直接启动应用，虚拟加载器将每核空闲任务栈设为 1536 字节 | 虚拟 GATT，带模拟器辅助 |
| `wave emu` | 常规 S3 构建，在临时 NVS 中关闭蓝牙 | 当前模拟器受阻 |
| `wave hci` | 只在 S3 测试构建里将每核空闲任务栈改为 4096 字节 | 虚拟 GATT |
| `passport stream`、`wave stream` | USB 测试固件走伪终端，另用 SPI/QSPI 独立比对 | 两种无线均关闭 |
| `passport stream-ble`、`wave stream-ble` | ESP-EMU 中 USB 串流及输入注入，另行核对屏幕写入 | 虚拟 GATT，S3 使用模拟器辅助 |
| `passport serial-ble`、`wave serial-ble` | [真机 USB 串流及输入](device-lab-radio.zh.md)，使用隔离的 macOS 主机 | 真实 CoreBluetooth 与 GATT |
| `passport serial`、`wave serial` | [ESP32 真机](device-lab-usb.zh.md)在指定端口运行匹配的测试应用，必须单独启用 | 两种无线均关闭 |
| `passport release`、`wave release` | 已打包的应用，在临时 NVS 中关闭蓝牙 | 无匹配 ELF |

微雪的 `sim-hci` 和 `stream-ble` 只在模拟器内存中覆盖两处栈大小常量，保留栈保护。重启前检查模拟器保存的 Flash 除 NVS 和空白填充外没有变化。它绕过 ROM 和引导程序，不能验证未经调整的 S3 栈空间。`diagnose-ble` 可单独构建最小 Arduino 程序复现原始问题，详见[对照及证据](device-lab-ble.zh.md)。

`test wave --backend stock-hci` 在常规构建上启用蓝牙，是单独诊断命令。当前模拟器版本下预期会触发 IDLE0 栈保护而失败。升级模拟器、SDK 或改变任务布局后应重新检查。不能把崩溃记成通过。

退出码 `0` 表示适用检查通过，`1` 表示执行或断言失败，`2` 表示只完成了部分验证。已知的 `wave emu` 阻塞会令 `test all` 返回 `2`，不影响独立的 `test boards`。`test all --allow-blocked-s3` 只允许这一项阻塞时返回零，JSON 和 HTML 仍显示 `partial`。明确排除的场景不计入通过数。`verify` 用于复核已完成且没有失败的套件，保留部分通过的退出码。它还检查辅助运行的每次启动、临时覆盖与 NVS 保存记录。

## 边界和恢复

- [控制器](../tools/device-lab/device.py) 负责生命周期、主机、操作和取证。按用户和型号跨工作树加系统锁。真机另有归一化端口锁和串口独占。拒绝并发操作。浏览器输入会带上 `state` 返回的 `view` 值，CLI 或 API 也可把它放进操作 JSON，拒绝基于旧画面的输入。
- [模拟器](../tools/device-lab/emulator.py) 解析实际总线事务。[画面层](../tools/device-lab/screen.py) 处理 RGB565 和手势。[无线层](../tools/device-lab/radio.py) 经 HCI 将固件 Bluedroid 接到本地 Bumble 控制器。[主机适配](../tools/device-lab/host.js) 在临时目录中复用真实 Hub、Link、问题卡和加密 Session。使用测试调用方，仅 `serial-ble` 通过正式 Mac 助手使用系统蓝牙。实验室主机不启动桌面桥接或用户守护进程。虚拟中心设备沿用 [Mac 服务筛选条件](../host/bluetooth/Bridge.swift)，要求广播和 GATT 都包含配对设备的完整服务 UUID，检查可确认写和通知属性，写入分片上限为 180 字节。
- [USB 接收器](../tools/device-lab/stream.py) 复用同一套手势。[隔离构建](../tools/device-lab/build.py) 只在 `.runtime/device-lab/variants` 中加入 `SR_LAB_STREAM`。真实显示写入后再发送像素条，游程长度与 RGB565 均按小端编码，经 base64 分行，带序号和 CRC32。Passport 和微雪的游程缓冲区分别为 144 和 384 字节，行缓冲区均为 576 字节。Passport 等待 USB 发送队列能容纳整包后再发送，整帧由电脑组装。丢块立即标记无效，直到 `sync` 完成前禁止交互。输入采样和释放均有回执。重启后必须收到不同的启动随机数。真机串口超过 6 秒未收到信标即停用旧画面，需重新同步。长按从固件首次采样开始计时，滑动结束前单独采样终点。
- [真机 USB 会话](device-lab-usb.zh.md)只打开指定串口。写入前比对枚举的 USB 身份、测试信标中的机型和完整 ELF 摘要。主动重启时只允许原设备在原端口重新连接。启动随机数防止跨次误操作，无法防护另一名能直接访问 USB 的操作者。只有单独的临时刷测工具可以烧录已授权设备，查看器和 CI 都不调用它。
- HTTP 只绑定 `127.0.0.1`，读取状态和发操作均需本地会话令牌。主机、测试板及证据应妥善保管。不要转发端口。自动化优先通过 CLI 接入。

## 复现失败

CLI 会打印 `.runtime/device-lab/runs` 下的证据目录。套件 JSON/HTML 及同级运行目录要一起保留。`manifest.json` 记录代码版本、工作区是否有改动、配置和镜像摘要。`events.jsonl` 包含有序操作、固件诊断、传输元数据、输入采样和截图摘要。`result.json` 关联场景、请求、断言、主机快照和 PNG。交互会话只记录观察。编译时另存构建日志。分享前先检查敏感信息。

1. 从首个失败步骤、设备画面、请求 ID、链路和主机状态定位。保留失败目录，用 `serve` 从相同初态复现。修复后重新构建，比较新一轮结果。
2. 用[已审阅的画面区域](../tools/device-lab/screens.json)校验稳定文字和控件。摘要覆盖 Pillow 按 `[左, 上, 右, 下)` 裁切后的 RGB 字节。修改预期之前先看完整截图。动态时间、主机标识和滚动文字不做逐像素断言。不能只因摘要变化就接受新基线。
3. 在对应版本上用 `verify` [离线复核](../tools/device-lab/evidence.py)可信的套件 JSON。程序交叉检查操作和断言顺序、屏幕初始化、GATT 与应用层收发、决策、调用方、收件箱回执、复位、PNG 和已审阅的画面区域。它能发现证据内部的矛盾，不能证明作者身份，也不会重放无线通信。分开记录程序、视觉及真机结论。

<a id="acceptance"></a>

## 验收记录

<a id="review"></a>

### PR 独立复查 · 2026-12-30 UTC

**复现误通过。** 在 `ed3e94a` 的一次性副本中同时注入四项故障，旧命令仍通过 26/26 项。绿色审批键显示 **Deny**，点按却同意。广播缺少已配对设备的服务 UUID。Passport 没有开屏，微雪的屏幕寻址方向错误。另一次单独改错微雪 QSPI 像素写入指令，旧测试仍通过。旧严格复核也会在本地源码修改后接受改动前的结果。

**Computer Use 和视觉复查。** 在 Safari 中，从微雪同意键内滑到键外，移动 7 个设备像素也可能触发同意。现在离开控件、画面改变或待处理请求变化都会取消按下的操作。使用隔离调用方检查短按、长按、越界拖动和旋转界面。两款都从菜单切换到中文，重启后观察三个按钮并点“拒绝”。主机收到 `deny`，待处理数归零。Passport 使用 ADC 按键，点击标签对应实体按键操作。

**USB 恢复。** 独立比对两路画面时发现上次启动的尾部像素条可能延迟抵达。复位即停用旧会话，收到新的启动标识并主动请求全屏同步后才恢复。每款测试都主动丢弃一个真实数据包，验证画面损坏时拒绝输入，随后必须完整恢复。出现任何额外的串流错误都会失败。

**故障回归。** 在一次性副本里逐项还原。新检查在启动阶段识别两款显示故障，在首次审批画面识别两款错误按键。移除服务 UUID 后两款 BLE 验收失败，USB 测试仍跑完，整条命令返回 1。微雪 QSPI 像素写入指令从 `0x32` 改为 `0x02` 也在启动时失败。恢复后完整命令返回 0。同一提交在构建后修改源码，也会使严格复核失效。

**重启时还有两项待处理。** 在 `63e17c3` 的副本中让主机重连时跳过待答问题，两款常规固件仍通过 32/32 项。在 Safari 中用两款模拟设备验证正常顺序后，将它加入必跑场景。先由不同的测试调用方发出审批和问题，重启后只连 BLE。两个原 ID 必须按顺序各补发一次。拒绝审批，再选择 `Staging`，核对画面、原调用方和待处理数从 2 到 1 到 0。再次注入同一故障，两款均在补发检查失败。

**蓝牙写入和截屏时序。** `fbdd456` 的[分支 CI](https://github.com/Teneva-ai/smartreminder/actions/runs/52674066472/job/163012007133)截到了 Passport 未刷新完的审批按键。[集成 CI](https://github.com/Teneva-ai/smartreminder/actions/runs/52674071072/job/163012023539) 则误通过了横屏连续提问，第一张截图仍在首页，第二张才看到第一题。在临时实验中保持发送顺序，延迟第一题 2.25 秒，两款均复现误通过。另延迟审批 1.96 秒，Passport 复现画面比对失败。现在等 GATT 写入应答后才计入画面刷新时间，第二题发送前后各检查一次第一题。相同的两组延迟测试均通过，未修改已有像素基准。

**Apple Silicon 上的程序验证。** Passport 0.3.64 和微雪 0.3.48 的常规应用在虚拟 BLE 下各通过全部 16 项。两款隔离串流镜像各通过 14 项，各排除三个 BLE 场景。四组共 543 条断言、270 张 PNG、143 次已审阅区域比对和 218 次 USB 与屏幕写入比对。另通过 57 项 Python 测试、3 项浏览器事件测试和原生检查。独立离线验证中，每款的 50 份异常副本均被拒绝，即使更新副本索引中的文件摘要也无法放行。覆盖问题回答交错、已读确认缺失、拒绝被改成同意、旧画面比对被复用和输入采样缺失等。

**运行日志。** 报告和 CI 摘要列出两款设备的 `Notification sound failed`（模拟器未模拟音频）和 Passport 缺少崩溃转储分区的日志及次数。未列入例外的 ESP 错误行和包含 `failed` 或 `unavailable` 的固件诊断会使复核失败。

**边界。** 屏幕解码器覆盖当前应用使用的指令、引脚映射和显示开关，无法核实真机电气表现、玻璃朝向或实际亮度。模拟 GATT 沿用 Mac 的发现和写入规则，未运行 CoreBluetooth。实测耗时与复位见[真机 USB 结果](device-lab-usb.zh.md)。真实无线、实体输入、声音、电量精度、升级和真实 Agent 会话仍需另验。

### 此前的固件 CI · 2026-12-30 UTC

Ubuntu x86-64 上的[分支构建](https://github.com/Teneva-ai/smartreminder/actions/runs/52647493912) `fd527cd` 和 [PR 集成构建](https://github.com/Teneva-ai/smartreminder/actions/runs/52647577647/job/162924602484) `3096832` 各自通过 40 项实验室测试、两款常规固件构建、每款 13 个模拟场景、合计 177 条断言和原生检查。下载的两份附件均与 GitHub 的摘要和实际检出提交一致。离线复核逐份核对了 107 张截图的摘要和 30 个画面区域。两次均未操作真机。

在一次性副本中改错 Passport 首页的一个字母，启动检查失败，微雪仍完成验收。恢复文字后两款均通过，未修改基线。演练还发现失败页把已完成的检查和截图数量误报为零。现已在报告和 CI 摘要中列出首个失败步骤、已通过的断言数和已保存的截图数。

### 两款常规应用的 BLE 验收 · 2026-12-29 UTC

- **确定性程序断言**　`3f35d22` 的 `test boards` 和离线复核均返回 0。Passport 0.3.64 常规启动、微雪 0.3.48 用同一常规应用和[模拟器栈调整](device-lab-ble.zh.md)启动，各通过 13 个场景。两款共 177 条断言、107 张截图、30 次画面区域匹配。包含断线后只补发一次、回传已读，以及重启后保留配对，只通过 BLE 重新订阅 GATT、协商 MTU 185、完成双向应用握手、恢复同一条已读历史并拒绝审批。另一次连续重启试验在每款上各做 10 次，交替拒绝审批和选择第二个答案，200 条断言通过。每轮都未重新配对、未回退 USB，结果回到原测试调用方。
- **Computer Use 视觉检查**　在浏览器中完成微雪 USB 配对，使用 **Reboot to BLE** 两次。蓝牙连接状态和审批卡可辨认，按 **Deny** 后回到主页，待审批从 1 变为 0。传输记录另证实拒绝经 BLE 返回对应请求。
- **完整对照**　`164e962` 的 `test all` 及复核均返回 2。八种配置合计 96 个场景通过、1 个受阻、4 个排除，627 条断言、377 张截图、108 次画面区域匹配、168 次串流与独立屏幕比对。无辅助的 S3 蓝牙仍受阻。两份发布包缺少匹配 ELF，两份串流构建禁用了无线。各轮结果有重叠，不能相加。
- **新副本复验**　全新检出 `164e962`，单独安装实验室环境并重新构建两款应用。`test boards` 再次通过 26 个场景和全部 177 条断言，离线复核通过。两款应用与先前构建各有 65 字节差异，均局限于内嵌 ELF 摘要、末尾校验字节和摘要。每份应用使用各自的 ELF。
- **串流回归和修复**　第一轮八组测试在微雪旋转布局下发现 957 个像素不一致。虚拟时钟恰好暂停在滚动文字写入面板之后、相应 USB 数据发完之前。只在有未完成的传输时继续推进虚拟时间，每次 1 毫秒，最多 200 毫秒。连续 280 次 10 毫秒步进后，含启动和操作的 292 次对照全部一致，最长额外推进 11 毫秒。完整帧错一个像素和半帧卡死仍会失败。当时 33 项工具测试通过，补充[回调和堆诊断](device-lab-ble.zh.md)后共 36 项通过。
- **当轮真机状态**　只读观察到微雪 0.3.48 已连接 BLE。该轮未操作真机。后续两款设备的[真机 USB 验收](device-lab-usb.zh.md) · [真机 BLE 与 USB 串流](device-lab-radio.zh.md)单独记录。

### 最初七组配置的验收记录

在 Apple Silicon、macOS 27.3.1 上运行，代码 `5d1cf9d`，基于 `b3ca60a`。七份清单均记录了干净的工作区。使用已有编译缓存时，自动构建和运行耗时 172 秒。结论为**部分通过**，七种配置合计 81 个场景通过、1 个受阻、4 个排除。共 517 条显式断言、313 张截图、90 次画面区域匹配。离线复核重算文件摘要和区域后返回 2。完整重建使用了明确允许微雪已知阻塞的选项，较早的默认套件也已验证返回 2。

| 模拟器 | 固件 | 应用 SHA-256 前缀 | 场景通过 | 断言 | BLE 补发 |
| --- | --- | --- | ---: | ---: | --- |
| Passport emu | 0.3.64 | `3ea8b2cb1094` | 12 | 78 | 通过 |
| 微雪 emu | 0.3.48 | `e9a069a94a68` | 11 | 70 | 受阻 |
| 微雪 hci | 0.3.48 | `4361794ecd02` | 12 | 79 | 测试栈通过 |
| Passport stream | 0.3.64 | `925b5b9dfb31` | 12 | 75 | 排除 |
| 微雪 stream | 0.3.48 | `eb9b1bbd46e2` | 12 | 76 | 排除 |
| Passport release | 0.3.64 | `3d7a4d50c870` | 11 | 69 | 排除 |
| 微雪 release | 0.3.48 | `fa2a1de516a7` | 11 | 70 | 排除 |

### Computer Use 与视觉判断

先探索界面，再编写对应的程序断言。在 Safari 中，Passport 的三个提示能对应实体键。虚拟 BLE 断线后，在 Alerts 里能找到并打开补发的通知。另一次问题选择返回了 “Full suite”。微雪上长按允许 832 毫秒，以及从允许拖走，都保留了待审批状态。随后短按拒绝才结束审批。切换方屏布局后，预览文字一度横倒。增加仅浏览器生效的旋转与坐标逆映射后，可以正向阅读。通过 CLI 连发两个问题，Computer Use 选择第二项后点返回，重新打开仍显示第 2/3 项 “Staging build”，提交后下一题选择 “Amber”。两款的布局重启后都保留。这些是对虚拟屏幕的定性观察，自动化套件不会生成视觉评分。

### 确定性断言

- 检查固件握手、字体、屏幕尺寸和首页像素。设备确认 USB 配对后重新鉴权。完成通知只投递一次，打开详情，核对已读回执和主机中的原条目。最初测试推进过了设计上的两秒自动已读时限，模拟器改在 1.3 秒后观察摘要。Passport 真机还要等卡片刷新后至少 220 毫秒，让松键状态稳定。两款真机都须先采样到详情按键再收到已读回执，回执时间达到或超过卡片显示两秒即拒绝。
- 检查审批长按和拖动保护、拒绝和允许。核对问题选项、回答下标及原测试调用方。在变更后的布局中，两位调用方同时等待，返回操作不提前提交，两个原请求 ID 依次各完成一次。没有向真实 Agent 对话发送消息。
- 在两种 HCI 配置中，协商 MTU 185、订阅、建立应用会话，并断开 USB 后备链路。断线后投递离线通知，重连仅补发一次且保留原未读 ID，再经 BLE 回传已读。重启保留配对，从同一主机补回已读历史。检查息屏、唤醒、音量、方向和全新存储。
- 两款串流配置各丢弃一个真实数据包，不完整画面上禁止点击，随后重新同步。息屏时重新同步仍保持黑屏。Passport 81 个、微雪 83 个观测点的 USB 串流与独立屏幕总线采集均一致，涵盖电源状态、尺寸和每个 RGB565 像素。没有逐次比对所有刷新。

### 开发、修复与复验

**USB 串流和输入。** 增加独立 C++ 显示和采样适配，编译、启动测试镜像，两款都接入 Mac 伪终端。Passport 切换横屏后重启，等待完整刷新超时。原因是复位命令发出后还可能收到缓冲区内上次启动的信标。改为等待不同的启动随机数，并用回归测试注入旧信标。随后每款连续重启 10 次，均保留配对且画面匹配。最终两组串流测试通过。长按在两端分别实测到 144 次采样、754 毫秒和 32 次采样、752 毫秒，微雪滑动 18 次采样、402 毫秒。

**S3 虚拟蓝牙。** 调整时序、ROM、执行批量和内存的八组实验均未消除原异常。独立诊断在配对时触发 `Stack canary watchpoint triggered (IDLE0)`。回溯可解析到 `xPortEnterCriticalTimeout` 和 `vTaskSwitchContext`。仅在 HCI 测试构建引入 C++ 链接包装，为每核提供 4096 字节空闲栈，保留栈保护。重新构建并部署到 ESP-EMU 后跑通全部 12 项。不能据此判断真实芯片也有同一故障，或将此措施视为生产固件修复。

| USB 测试镜像测量值 | Passport | 微雪 |
| --- | ---: | ---: |
| 相对常规构建静态 RAM / Flash 增量，字节 | 1,016 / 2,032 | 1,016 / 1,948 |
| 首次整幅刷新，原始 / 编码字节 | 153,600 / 20,423 | 460,800 / 28,437 |
| 首次刷新，各条处理及写出累计虚拟毫秒 | 64.6 | 41.7 |
| 成功接收的刷新次数 | 71 | 242 |
| 成功刷新合计原始 / 编码字节 | 6,835,966 / 1,300,044 | 25,774,304 / 3,368,751 |
| 虚拟设备上报的最低空闲堆，字节 | 168,664 | 221,004 |

编码字节统计包括带序号的串流行，不含发现信标和普通主机通信。分条耗时包含编码及写出。测试镜像还关闭了无线，不能据此推算真机吞吐、持续帧率或 CPU 利用率。内存布局以镜像和分区为准，SDK 的通用板卡横幅显示的是默认值。

**其他检查。** 21 项实验室自测和 60 项相关主机测试通过。固件基线通过 17 个原生检查、两种 Wi-Fi 配置、两款编译、字体和大小检查。仓库发布包与已有摘要一致，不含测试工具。未修改应用、服务、产品协议和发布镜像。另一个全新副本从零安装依赖后，Passport 全部 12 项通过。两次 Passport 构建的应用文件只在内嵌 ELF 摘要、末尾校验字节和摘要处不同。上面的 CLI 示例将 “Staging” 返回给了原测试调用方。

**本轮范围。** 上述模拟器实验未打开实际设备端口。虚拟设备缺少编解码外设，报告 `Notification sound failed`，C3 还报告缺少 core dump 分区。后续[两款真机 USB 实测](device-lab-usb.zh.md)已覆盖串流、输入注入、重启和原应用恢复。屏幕色彩和亮度、触摸按键手感、真实无线、音频与语音、充电、桌面 Agent 实际送达和通过铃铛升级仍需分别验证。
