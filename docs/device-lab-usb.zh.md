# 真机 USB 验收

[English](device-lab-usb.md) · [设备实验室](device-lab.zh.md) · [发布检查](release-checklist.zh.md)

## 方案与边界

先在虚拟设备上运行独立构建的 USB 测试应用，再在已获授权的指定真机上运行同一应用。产品协议与正式镜像独立于实验室。USB 会话使用一次性主机，不能处理真实 Agent 的请求或覆盖正式配对。AI Passport 的屏幕标签映射到三枚 ADC 按键。微雪使用触摸坐标，可从审批键滑出以取消。

在 marsMBP 上初次评估时，两款 ESP32 应用均已构建。虚拟 USB 查看器验证了配对、Passport 的长按保护和微雪的滑出取消。已安装的服务占用两个串口。服务要求只有一个已验证的 USB 设备，没有待处理审批，且机型、身份、版本和端口一致才能交接。不要与服务争用串口。

已获授权的刷测也要先检查芯片和分区表，备份并校验原应用。所有刷写限于应用分区。结束后恢复并确认原服务能重新认证。不要写入全量镜像。

真机和模拟器复用 USB 场景及离线检查。真机按实际时间运行，只重置测试命名空间。每一轮真机记录都绑定到枚举出的 USB 设备、实际运行的镜像以及每次重启后的新标识。真机不具备独立的模拟 SPI 解码器。比对收到的 RGB565 画面与审阅过的区域，单独注明未做光学验证。电量会变化，不能为了通过而删除按键检查或直接覆盖基线。

输入注入会经过固件采样。除像素外还要核对主机回执和原调用方。此构建关闭 BLE 和 Wi-Fi。无线、实体按键与触控面板、音频、电池、真实会话和应用内升级另行记录。常规固件 CI 只在模拟器上运行，不得打开硬件端口。

## 从模拟器开始

在当前工作树运行 `bash host/tools/verify.sh firmware`，保留打印出的证据目录。先看两款常规固件的 BLE 结果，再看两款 USB 结果。排查失败后再决定是否上真机。复用 `.runtime/device-lab/variants/BOARD-stream` 中的应用和 ELF。工具校验应用描述符与 ELF 的对应关系。SDK 打印接口只返回摘要前缀，因此设备直接发送完整 ELF 摘要。

在 Apple Silicon 上分别为两款 ESP-EMU 虚拟设备做了存储隔离实验。在 `ar` 下放入对照记录，在 `sr-device-lab` 下配对隔离主机。测试重置后，两款设备都报告主机数为零，旧配对无法通过认证。保存的两份虚拟 NVS 中，对照记录均仍有效。首次退出实验时伪终端早于读取线程关闭，修正退出顺序后两款均通过。

[传感器检查](../tools/device-lab/probe_power.py)在 ESP-EMU 中提供 AXP2101 和 CW2017 寄存器读数。双板检查结束后可遍历全部百分比。

```sh
.runtime/device-lab/venv/bin/python tools/device-lab/probe_power.py --all-levels
```

真机串口校验按本次启动后最新的 USB 上报值检查电池图标、百分比数字、供电符号及文字颜色。图形基线取自微雪模拟充电 0–100% 的逐值实验，另用 Passport 独立验证。取高 18 像素的区域，按行将像素是否不同于背景编码为掩码后计算摘要，供电符号单独核对。测试不得自动更新基线。

微雪电量栏范围为 `[372,196,456,214)`。Passport 显示数字时竖屏标题可能滚动，核对标题是否可见，横屏仍逐像素比对标题。没有读数时保留原始 Passport 区域，包括 USB 符号及 `--%`。所有按键和两款常规模拟器配置的参考区域保持不变。这里只核对固件显示，不验证实体电池或电量计是否准确。

连续重启虚拟 Passport，在 71% 和 81% 时复现首次同步竞态。面板先开始更新滚动标题，USB 对应条带的头部尚未到达。修复后按两条链路各自完成的整屏刷新对齐首次比对。逐值实验通过 103 次重启和 206 次比对，其中 33 次等待在途传输完成，最多增加 6 毫秒模拟时间。已对齐后的像素差异仍直接报错。

PlatformIO 报告的静态 RAM 占用较常规固件分别增加 1,080 字节（Passport）和 1,088 字节（微雪）。Flash 用量分别增加 2,318 和 2,320 字节。USB 构建同时禁用了无线，这些差值反映整套测试配置，无法据此单独计算编码器开销或推算 CPU 利用率。

在 `06401c5` 上，模拟器每款通过 16 个常规场景和 14 个 USB 场景，USB 配置各排除 3 个 BLE 场景。四轮共记录 545 条断言、270 张 PNG、143 次画面区域检查和 220 次独立面板比对。每款分别修改 8 份轨迹，离线复核全部拒绝，包括复用启动标识、截短 ELF 摘要、残留测试配对、缩短长按及缺失最后一次完整画面。

### 可选的虚拟恢复演练

完成双板检查后，可以用一次性 ESP-EMU 虚拟闪存演练应用区备份、写入、回读和恢复。工具只经本机回环 UART 使用模拟 ROM 下载模式，不接受串口参数。日志和 `simulation.json` 保存在 `.runtime/device-lab/drills/`。

```sh
py=.runtime/device-lab/venv/bin/python
"$py" -m pip install esptool==4.9.0
"$py" tools/device-lab/rehearse.py passport
"$py" tools/device-lab/rehearse.py wave
```

ESP-EMU 1.7.0 上，C3 默认下载程序在开始写入时读取未映射地址 `0x3FCE0008`，不压缩也会失败。因此仅虚拟 C3 演练选用 esptool 自带的第二版下载程序，S3 保持默认。实验检查写入范围相邻扇区和闪存末尾，恢复后逐字节比对完整的 8 MiB 和 16 MiB 镜像。演练不涵盖物理 USB、服务交接或断电。

## 使用专用测试板

以下命令要求已获授权的设备运行对应测试镜像。按核实结果替换型号及端口，每次只运行一个会话。私下保管控制网址、主机记录和证据。

```sh
board=wave
port=/dev/cu.usbmodemTEST
python3 tools/device-lab/lab.py serve "$board" --backend serial --port "$port" --reset-lab
```

打开本机查看器，按[交互指南](device-lab.zh.md)探索。仅发送测试请求。开始运行套件前用 Ctrl-C 退出查看器。测试应用关闭 BLE 和 Wi-Fi，时钟持续运行。屏幕休眠后的首次按键只唤醒屏幕。配对会占用测试槽位。`--reset-lab` 在进入和正常退出时清除测试槽位及设置。连接中断后先重新核实 USB 身份，再从清洁状态启动。

测试构建记录源码、应用、ELF、引导程序和分区表的摘要。接入前会拒绝过期构建。`--require-serial` 还核对当前提交和构建。复核历史记录时在对应版本上用不加该参数的 `verify`。每次成功清理后都要从新的 USB 握手中确认测试配对数为零。

```sh
out=".runtime/hardware/$board-$(date -u +%Y%m%dT%H%M%SZ)"
python3 tools/device-lab/lab.py test "$board" --backend serial --port "$port" --reset-lab --output "$out"
python3 tools/device-lab/lab.py verify --require-serial "$out/suite.json"
```

运行和离线复核均需通过。保留原始 `suite.html`、`suite.json` 及相邻的运行目录。套件覆盖故意丢弃一条 USB 数据包、拒绝在无效画面上操作、恢复、两位原始提问方和真实待机超时。三项 BLE 场景排除。临时目录中的真实 Hub 接收独立的测试请求。离线复核只能检查证据内部一致性，无法证明报告作者身份。

### 排查间歇性丢包

CI 在双板检查的电量测试中对每款虚拟 USB 设备连续请求三次整屏。在指定真机上做较长测试前先停止查看器，使用与套件相同且已获授权的 USB 测试应用。

```sh
py=.runtime/device-lab/venv/bin/python
"$py" tools/device-lab/probe_usb.py "$board" --port "$port" --count 120
```

命令不会刷机、配对或清除设置。每次请求必须在同一次启动内完成新的整屏扫描，遇到首次失败即停止，不自动重试。保留命令打印的 `.runtime/device-lab/drills/` 子目录，内含构建清单和事件日志。成功时另存 `refreshes.json` 计时数据。标题滚动时画面摘要可能变化。单独通过本项不能替代 USB 套件。

## 在 macOS 上临时刷测应用

仅在明确获准对目标设备执行临时中断、应用刷写和恢复后使用 [trial.py](../tools/device-lab/trial.py)。已安装的 SmartReminder 服务与可识别的正式应用需和目标一致。先处理完待办，默认使用服务交接，只保留目标 USB 设备。可选的烧录工具仅装入实验室环境。

```sh
py=.runtime/device-lab/venv/bin/python
"$py" -m pip install esptool==4.9.0
shasum -a 256 .runtime/device-lab/variants/*-stream/.pio/build/*/firmware.bin
"$py" tools/device-lab/trial.py "$board" --port "$port" --suffix "$confirmed_suffix" \
  --version "$original_version" --confirm-write "$reviewed_sha256" --output "$out"
```

如果两款设备均已配对，且两台的 USB 和蓝牙都在线，可以在刷测命令中显式加入 `--keep-peer-online`。这个实验室交接模式需要 macOS 命令行工具，主机服务保持运行，铃铛内升级仍要求单台设备。

Passport 的 8 MiB 原厂分区表可能将工厂应用长度标为 `0x7f0000`，构建表为 `0x300000`。只允许这两种布局。除长度和对应校验值外，整个 4 KiB 分区表扇区必须一致。较大的分区内部可能包含身份和素材，两种布局均限制写入范围为 `[0x10000, 0x310000)`。恢复前再次核对同一实机分区表的摘要。遇到不匹配时禁止换写构建分区表。

1. 核对两台板的 USB 身份、版本、端口和串口占用进程。检查待处理请求，持有服务的固件更新锁。
2. 新的 USB 扫描暂停期间，按唯一注册表条目和序列号请求 macOS 仅重新枚举目标设备。使用正常访问方式，访问被拒或另一台设备的注册表条目改变就停止。
3. 要求原目标回到原端口，串口无人占用，另一台仍在线。在 ROM 下载模式中再次核对目标。
4. 恢复后释放锁，在原服务进程上确认两台的 USB 版本、配对认证和蓝牙连接。检查完成前保持另一台设备连接。

每次传入**新的**输出目录。交互探索时，在终端中将 `--output` 换成 `--hold`，等到 `BENCH READY` 再另开查看器或测试。在 30 分钟内结束会话，再按回车恢复。端口被其他会话占用时无法自动恢复。期间不要拔线。

私下保管 `.runtime/device-lab/backups/`。每次记录受影响扇区的完整内容、摘要及恢复状态。工具校验芯片、USB 身份、闪存容量、保护状态和实机分区表，核对原应用与正式包一致，仅从 `0x10000` 写入。校验不符立即停止。换下一台前核对恢复扇区、原版本与配对认证。写入期间若主机或连接故障，保留备份，重新确认原目标和分区布局后再恢复。不得全片擦除或刷全量镜像。
