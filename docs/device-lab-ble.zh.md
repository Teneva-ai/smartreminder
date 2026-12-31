# 微雪在 ESP-EMU 里启用蓝牙时为什么触发 IDLE0 栈保护

[English](device-lab-ble.md) · [运行设备实验室](device-lab.zh.md) · [验收记录](device-lab.zh.md#acceptance) · [USB 串流与真实 BLE](device-lab-radio.zh.md)

**判断**　有充分证据表明，这是 ESP-EMU 1.7.0 的虚拟蓝牙回调与这版 ESP32-S3 SDK 空闲任务栈之间的兼容问题。模拟 CPU 确实写进了栈保护区。独立的 Arduino 程序就能触发，无须 SmartReminder 的业务逻辑。实验室保留了原有固件、编译配置和栈保护。在用的微雪可经 BLE 连接，本地新构建未刷入真机。

## 怎样复现

在 [setup](device-lab.zh.md) 之后，从仓库根目录分别运行。已知故障对应的命令保留非零退出码。

```sh
python3 tools/device-lab/lab.py diagnose-ble
python3 tools/device-lab/lab.py test wave --backend stock-hci
python3 tools/device-lab/lab.py test boards
```

1. `diagnose-ble` 单独构建[最小程序](../tools/device-lab/repro/src/main.cpp)，运行[五个对照](../tools/device-lab/diagnose.py)。不加载 SmartReminder、LVGL、配对配置、主机、触摸或显示模型。`diagnosis.json` 记录镜像、ELF、串口输出和任务轨迹的摘要，以及模拟器观察到的回调返回位置和空闲任务分配。`blocked` 返回 2，异常结果返回 1，若阻塞消失则需要重新评估。
2. `stock-hci` 用常规构建和匹配 ELF 运行 ROM、引导程序和应用。确认 USB 配对会启动 BLE。实测在这里发生 `Stack canary watchpoint triggered (IDLE0)`，返回 1。不要把这项失败改为跳过。
3. `test boards` 运行常规 Passport 和下述微雪辅助配置。`test all` 另含原始启动路径、独立测试镜像和发布包对照。测试固定使用临时主机、一次性配对和本机虚拟无线控制器。真机不参与。

### 同一份最小 S3 镜像的对照

在 Apple Silicon、macOS 27.3.1、PlatformIO espressif32 6.12.0、Arduino-ESP32 2.0.17、ESP-IDF 4.4.7 上运行。前四行共用应用 `888f552ef5b2…` 及配套 ELF。程序打印 SDK 的编译期值，辅助运行中的实际虚拟栈配置另记在清单中。

| 芯片 | 控制器与启动方式 | 实际观察 |
| --- | --- | --- |
| S3 | 模拟器内置控制器，常规启动 | IDLE0 栈保护 |
| S3 | 外部 HCI 接收端保持沉默，常规启动 | 收到 `01 03 0c 00` 即 HCI Reset，零回复时仍触发同一保护 |
| S3 | 内置控制器，直接启动应用 | 仍触发 IDLE0，排除跳过引导本身的影响 |
| S3 | 内置控制器，直接启动并调整虚拟栈 | 执行到开启广播，下一轮 Arduino 循环仍存活 |
| C3 | 同一份源码，常规启动，内置控制器 | 到达广播和下一轮循环。SDK 默认空闲栈 2304 字节，未启用相同的末端写监视点 |

在另一次外部 Bumble 对照中，最小 S3 和常规 SmartReminder 均在首条 HCI Reset 后失败。接收端不给任何答复时也能触发，排除了必须先有控制器回复才能触发故障的假设。最小程序只说明启动行为。GATT、加密会话、可见消息和原请求响应由完整设备验收验证。

两份常规应用的描述符均标有 `esp-idf: v4.4.7 38eeba213a` 和 `v4.4.7-dirty`，对应 Arduino 预编译 SDK。后一个标记随 SDK 写入，与本次 Git 工作区是否干净无关。配套 ELF 的调试行号与上游版本有差异。例如两次分配在 ELF 中标为 `port_common.c:189–190`。本文用上游链接说明函数语义，以本次 ELF 的地址、指令和运行轨迹判定实际执行路径。

### 无需调试端口的复查

从 `cf2ca5a` 开始，`diagnose-ble` 将固件控制台与模拟器日志分开，取出 VHCI 回调返回地址，对照配套 ELF 中 `esp_pm_impl_waiti` 等待中断指令之后的地址。下表只统计已完成的回调。没有回调返回时不能由地址判断执行位置。数目用于复查本次现象，不作为未来的固定期望值。

| 最小程序 | 回到等待指令之后的次数 / 总返回次数 | 返回位置 | 空闲任务栈总字节数 |
| --- | ---: | --- | ---: |
| S3 常规 | 19 / 19 | `0x42095406` | 2048 |
| S3 HCI 无回复 | 0 次返回，已调用发送就绪回调 | 无 | 2048 |
| S3 直接启动 | 19 / 19 | `0x42095406` | 2048 |
| S3 辅助 | 29 / 29 | `0x42095406` | 3072 |
| C3 常规 | 29 / 29 | `0x4208eb82` | 2304 |

另用常规微雪应用、临时配对和内置控制器运行，不连接主机。无辅助时故障前的 19 次返回、辅助后 5 秒观测窗口中的 28 次返回，都指向本次应用的 `0x42156842`，紧随 `waiti 0`。这是回调路径观测，完整的通信验收另用外部虚拟控制器。[模拟器堆跟踪](https://github.com/espressif/esp-emulator/blob/b6a3fa9c29d4c1f4ae53bf5849239dbc34f92b08/docs/guides/HOST-INTERFACES.md#heap-tracing)显示，最小程序和常规微雪的两块空闲任务栈均从合计 2048 增至 3072 字节，两个任务控制块合计仍为 688 字节。辅助诊断缺少这两块栈的分配记录时会失败。

## 直接证据与推断

[ESP-EMU 用匹配的 ELF 接管 VHCI](https://github.com/espressif/esp-emulator/blob/b6a3fa9c29d4c1f4ae53bf5849239dbc34f92b08/docs/guides/BLE.md)。[Bluedroid 的发送就绪回调](https://github.com/espressif/esp-idf/blob/v4.4.7/components/bt/host/bluedroid/hci/hci_hal_h4.c#L488-L493)会唤醒下游工作。此次微雪 SDK 的空闲任务栈为 1024 字节，末端写监视点和软件栈保护都开启。

- 对常规应用 `e9a069a94a68…` 调试时，`host_send_pkt_available_cb` 入口的 CPU0 当前任务为 `IDLE0`。SP `0x3fcf4600` 与栈底 `0x3fcf43a4` 相距 604 字节，最小程序测得相同距离。扩大虚拟 IDLE0 后，收发回调的回溯均经 `0x50002003` 回到 `esp_vApplicationIdleHook` 和 `prvIdleTask`。这是模拟器里的观测，不能推断真机也在这个任务上执行回调。
- 崩溃帧 PC `0x40383f3f` 是 `s32i.n a8, a1, 28`，A1 为 `0x3fcf43b0`，落点 `0x3fcf43cc`。按 [IDF 的 32 字节向上对齐规则](https://github.com/espressif/esp-idf/blob/v4.4.7/components/freertos/port/xtensa/port.c#L386-L399)，它在 `0x3fcf43c0…0x3fcf43df` 保护区内。调用链可解析到 `xPortEnterCriticalTimeout`、`vTaskSwitchContext` 和中断退出。保护区被写不等于已经越过实际栈底。
- 单独在模拟启动时将 IDLE0 的分配与登记长度改为 2048 字节，保持 IDLE1 不变，原 12 个场景即全部通过。随后把两核都设为每核 1280 字节、每核 1536 字节各试一轮，也都通过。选择每核 1536 字节，两核合计增加 1024 字节，仅由模拟器承担。没有关闭栈保护。早期调试发现模拟器的 GDB 服务会监听所有网卡，试验已停止。当前工具不启动 GDB，也不需要开放调试端口。

## 与真机记录对照

[PR #16](https://github.com/Teneva-ai/smartreminder/pull/16) 的微雪 0.3.48 通过服务内升级，恢复了蓝牙连接并有一次定向蓝牙送达。本次于 16:27 和 16:35 UTC 两次只读查询在用的 0.6.18 服务，均看到 0.3.48 微雪已启用蓝牙，BLE 已连接且为首选链路。没有向真机发测试消息、读取闪存、复位或烧录。状态接口不提供应用摘要。

在隔离目录重编 `85fe642`，微雪应用与仓库发布包 `fa2a1de516a7…` 等长，全部 65 个差异字节局限在 `[176,208)` 的 ELF 摘要、末尾一个校验字节和 32 字节摘要。重编镜像配自己的 ELF，在 ESP-EMU 中也触发 IDLE0。将当前微雪构建与这次重编比较，排除同一组元数据后，仅 `0x1410…0x1413` 四字节不同，对应 [BLE 名称](../firmware/src/ble_transport.cpp)从 AgentReminder 改为 SmartReminder。两版的栈分配、空闲钩子、写监视点、两项 VHCI 回调、进入临界区、任务切换和空闲任务共 8 个函数的地址、长度与指令均一致。此比较仅针对微雪。历史真机记录和在线状态不能代替新镜像的真机验收。

## 辅助运行的边界

对于 SmartReminder 应用，[加载器](../tools/device-lab/s3.py)只在 `wave --backend sim-hci` 生效。它验证应用与 ELF 摘要、芯片、SDK、符号、IRAM 指令和两次堆分配调用目标。通过 [ESP-EMU 的加载参数](https://github.com/espressif/esp-emulator/blob/b6a3fa9c29d4c1f4ae53bf5849239dbc34f92b08/docs/guides/CLI.md)直接启动应用，在虚拟 IRAM 中覆盖 [vApplicationGetIdleTaskMemory](https://github.com/espressif/esp-idf/blob/v4.4.7/components/freertos/port/port_common.c#L154-L182) 两处立即数各一个字节，分别控制分配和向调度器登记的栈大小。不会改写应用、ELF、发布包和源代码。该配置不能验证 ROM、引导程序或原始栈余量。

普通 EN 复位会丢失覆盖。`reboot` 因此让模拟器将状态保存到本次私有 Flash 副本，确认除了 NVS 和尾部空白填充外没有任何变化，再启动新模拟进程并重新加载两个字节。`fresh` 才会同时换掉 Flash 与主机。程序拒绝未知版本和布局，异常复位或保护触发会令验收失败。`verify` 复核每次重启的状态和镜像记录。

以后升级模拟器或 SDK 时先跑最小对照和无辅助 `stock-hci`。等原样启动也能稳定完成蓝牙补发、重启、审批及问答后，再移除辅助配置。不要为通过模拟器测试而改动生产固件。
