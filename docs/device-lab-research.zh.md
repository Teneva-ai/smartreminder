# 面向 Agent 的设备验收 · 技术验证与设计

[English](device-lab-research.md) · [运行实验室](device-lab.zh.md) · [后续验收结果](device-lab.zh.md#acceptance) · [S3 蓝牙复查](device-lab-ble.zh.md) · [设备协议](protocol.md) · [真机验收](release-checklist.zh.md)

## 2026-12-29 的实验结论

主路线采用虚拟芯片直接运行 **PlatformIO 构建的原应用**，在固件使用的总线上接入屏幕、按键和触控外设。独立的测试主机通过 USB 或虚拟 GATT 收发。浏览器与 Agent API 共用操作入口。发版清单要求的真机验收仍需单独完成。

基线为 Apple Silicon、macOS 27.3.1，`origin/main` 的 `b3ca60a`。开放的 [PR #28](https://github.com/Teneva-ai/smartreminder/pull/28) 修改两份 README。另有事件适配器、收件箱、启动器和通用固件分支在开发。通用固件分支还包含 BOX-3、微雪 AMOLED 2.06 和 LCD 4.3、5、7 五款**预览**目标、新的屏幕抽象和进程内 UI 测试。此次检查的分支、工作树、Hub 文档、组织代码和 Drive 中尚未找到单独的 MessageHub 或 Message Protocol V2 规范。测试适配器在守护进程外运行，不复用产品消息传测试命令，不预设 V2 的格式或兼容性。新增机型需单独配置和验证。

## 主线硬件和软件

| 目标 | 显示和输入 | 构建与限制 |
| --- | --- | --- |
| FoloToy AI Passport 0.3.64 | [ST7789P3](../firmware/src/board_passport.h)，竖屏 240×320、硬件横屏 320×240。SPI CS 1、SCK 8、MOSI 9、D/C 20。ADC1 通道 0 电阻按键，无触摸。 | ESP32-C3，8 MiB Flash，0x10000 起的 3 MiB 工厂应用，启动后 80 MHz。ES8311、CW2017。 |
| 微雪 ESP32-S3-Touch-AMOLED-2.16 0.3.48 | [CO5300](../firmware/src/board_config.h) 480×480，QSPI CS 12、SCK 38、D0–3 接 4–7。CST9220 地址 0x5A，SCL 14、SDA 15、IRQ 11。BOOT/− 0、+ 18，AXP2101 的 PWR 地址 0x34。 | ESP32-S3，16 MiB Flash，8 MiB OPI PSRAM，6 MiB OTA 应用。ES8311 播放，ES7210 采集。 |

[PlatformIO](../firmware/platformio.ini) 6.2.0、espressif32 6.12.0、Arduino ESP32 2.0.17、GCC 8.4、LVGL 9.2.2、ArduinoJson 7.2.0。MicroLink 是单独实验。PlatformIO 的通用开发板横幅显示默认内存，实际需查看分区、内存类型和镜像头。主线新构建与发布包版本号相同，摘要不同，应同时记录二者。

[UI](../firmware/src/ui.cpp) 将局部 RGB565 像素交给 `BoardDisplay::draw`，方屏有软件旋转和偶数对齐。[固件](../firmware/src/main.cpp) 鉴权后分发 JSON。[蓝牙](../firmware/src/ble_transport.cpp) 用 Bluedroid，每台设备有独立的 B623A0C0… 服务，C1 写入、C2 通知，MTU 185，2 字节长度头，明文最多 16 KiB。[RadioSession](../firmware/src/radio_session.cpp) 和[主机 Session](../host/bluetooth.js) 使用新随机数、双向独立的 HMAC-SHA256 派生密钥及 AES-256-GCM。保留 USB 探测与配对证明、历史、已读及问题能力协商，不能跳过握手直接把链路标成已验证。

## 实际实验

- **基线**。运行 `bash host/tools/verify.sh firmware`，17 个 C++ 程序、两种 Wi-Fi 配置、两款构建、字体和尺寸校验通过。链接器给出的 RAM / Flash 占用分别为 Passport 82,580 / 3,068,528 字节，微雪 90,320 / 5,265,369 字节。静态值不含动态堆和任务栈。
- **[ESP-EMU 1.7.0](https://github.com/espressif/esp-emulator/releases/tag/v1.7.0)**。Passport 用已有整包，微雪按 0、0x8000、0xe000、0x10000 合并四个发布文件，均返回 USB-JTAG hello。再运行本地构建和匹配的 ELF，实测两款首页、配对页、确认回包与配对保存，覆盖芯片二进制中的 LVGL、字形、GPIO / ADC 或触摸、串口解析及 NVS。没有打开真实串口。
- **[esp32sim 0.5.0](https://github.com/mikroverk/esp32sim/releases/tag/v0.5.0)**。两款发布镜像都从 20260528 ROM ELF 启动。S3 用 `--board custom --device 2:480:480:0:co5300 --flash-mb 16 --psram-mb 8 --tft-png screen.png` 跑五个虚拟秒，报告 31 帧，成功显示首页，触摸初始化失败。C3 进入应用，提示缺少 core dump 分区，未验证 C3 画面。两款本地 ELF 的 `--ble` 均因缺少 `_bt_controller_bss_start` 被拒。[源码](https://github.com/mikroverk/esp32sim/tree/60e94fc398c7435fa393fff00d0f5fc1f31202f5) 有虚拟 BLE 和 CST92xx 模型，尚不能确认与本项目二进制兼容。
- **[Wokwi](https://docs.wokwi.com/guides/esp32)**。支持两款 CPU 和自定义固件，官方矩阵未支持 Bluetooth。[硬件列表](https://docs.wokwi.com/getting-started/supported-hardware) 未找到两款整板的完整匹配，需自定义外设。本机无 [CI 令牌](https://docs.wokwi.com/wokwi-ci/cli-installation)，未上传固件或运行该平台。
- **[LVGL PC 端口](https://github.com/lvgl/lv_port_pc_vscode/blob/a5e0cd488bac841a53b5728b038186045ee5b10c/src/hal.c)**。SDL 鼠标无法覆盖直接读取 ADC 和原始触摸的路径。以主线 `ui.cpp`、锁定版 LVGL、实际压缩字形和通用分支的临时外设及服务适配做原生实验。240×320 和 480×480 的字体初始化、画面变化及中键从首页进入设置均通过，适合快速检查布局，未执行芯片二进制和无线链路。
- **[Agentic HIL](https://github.com/agentic-hil/agentic-hil/tree/7771ac7acfa60f80e0e3514a2227a2405701dd8f)**。运行上游机器锁、串口身份与互斥、ESP32 镜像、刷写捕获、证据测试，165 项通过，31 项因平台跳过，3 项 doctor 因假调试器位于系统临时目录失败。把夹具放在常规工作目录后这 3 项通过。可借鉴资源互斥和证据记录，仍需 SmartReminder 画面与手势适配。没有实际刷写。

## 二进制运行所需的适配

[协同仿真总线](https://github.com/espressif/esp-emulator/blob/b6a3fa9c29d4c1f4ae53bf5849239dbc34f92b08/proto/esp_cosim.proto) 需同时声明片选、时钟和数据引脚。两款均为软件片选，只声明 CS 时屏幕传输为 **0**。Passport 根据 D/C 区分指令和数据，面板反显是 ST7789P3 初始化的一部分，需跟踪显存方向。微雪的 LCD 指令在 24 位地址的中间字节，像素可以跨次续传。按固件的输入坐标呈现 RGB565 画面。

[示例 CST9220](https://github.com/espressif/esp-emulator/blob/b6a3fa9c29d4c1f4ae53bf5849239dbc34f92b08/examples/parts/cst9220/src/lib.rs) 的校验码会被 [SensorLib](../firmware/lib/SensorLib/src/touch/TouchDrvCST92xx.cpp) 拒绝。虚拟外设需返回 0xCACA 前缀，正确续读分段 I²C，报告有效单点、下降沿与释放，并反向换算交换及镜像坐标。Passport 的三个按键使用不同毫伏值。点击对应提示可驱动按键，正文无触摸或滑动能力。

[虚拟 HCI](https://github.com/espressif/esp-emulator/blob/b6a3fa9c29d4c1f4ae53bf5849239dbc34f92b08/docs/guides/BLE.md) 使用 Bumble 0.0.236，需对厂商操作码 0xFD09 明确回复不支持。Passport 随后完成广播、连接、MTU 185 协商及服务和两条特征发现。此阶段应用层传输仍待验证。S3 启用蓝牙会反复触发 IDLE0 栈保护。仅在虚拟 NVS 中放入 `ar/bt-enabled=false`，触摸配对和 USB 即可工作。保留该异常，尚不能推定真机崩溃或 S3 蓝牙可用。

## 真机屏幕串流评估

使用独立测试构建及明确指定的授权测试串口。保持生产镜像、固件检查、BLE 特征、Wi-Fi 和主机服务原样。LVGL 重用缓存前复制或压缩**已提交的像素条**，C3 不能再留整屏副本。分块要有序号、边界和慢接收端恢复逻辑，丢块必须标记画面无效。输入经正常采样处理。先识别专用测试固件再允许注入，不开放无认证的局域网输入接口。

| 指标 | Passport | 微雪 |
| --- | ---: | ---: |
| RGB565 整帧 | 153,600 B | 460,800 B |
| 原绘图缓存上限 | 7,680 B | 15,360 B |
| 每秒十张原始整帧 | 1.536 MB/s | 4.608 MB/s |
| 115200 波特 8N1 理论整帧时间 | 13.3 秒 | 40 秒 |
| Mac 端首页游程编码，2 字节计数加 RGB565 | 13,640 B | 18,824 B |
| Mac 端首页 zlib 级别 1 | 6,082 B | 9,418 B |

压缩测试使用缺少可选外设时采集的首页，未算帧头和每条重启编码的开销。局部更新和游程编码适合大块纯色，快速滚动或噪声会降低收益。CPU 开销随变化像素数增长。USB-JTAG 使用原生 USB，**上述串口估算不代表 USB 实测吞吐**。Wi-Fi 可容纳更大帧，但会和消息收发竞争，且涉及画面隐私和额外鉴权。真机需实测帧率、积压、CPU、最小剩余堆、按键延迟和无线稳定性。

## 验收计划

分离设备生命周期、传输及屏幕和手势接口。每个资源使用操作系统锁，临时目录与配对隔离，不接入日常账号。先通过 Computer Use 探索，再固化步骤。用真实主机收件箱、待处理请求、回答标识、协议事件、时钟和像素断言。保留清单、操作、脱敏日志、截图和逐项结果。模拟器、真机、程序断言、视觉判断和未验证项分别记录。失败时保留证据且返回非零。模拟通过不能替代发版验收。
