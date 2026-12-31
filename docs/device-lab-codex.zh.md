# 真实 Codex 对话验收

[English](device-lab-codex.md) · [蓝牙台架与恢复](device-lab-radio.zh.md)

这项可选的 macOS 验收使用已登录的 Codex CLI，会消耗模型用量。每次仅创建一个专用会话，检查历史后归档。不会接管、分叉或向已有会话发送内容，不安装钩子、不改 Codex 设置、不启动正式服务，也不负责刷机。

## 运行

使用装有 Node、zsh 且已登录 Codex CLI 的 Mac，先在同一份代码上完成[固件检查](device-lab.zh.md)。CLI 需要支持标准输入输出 app-server、计划模式、阻塞式问答、原生命令审批和轮次完成通知。沿用当前配置的模型。验收期间保持代码和镜像不变，每次使用新的输出目录。

```sh
umask 077
py=.runtime/device-lab/venv/bin/python
for board in passport wave; do
  "$py" tools/device-lab/live_codex.py "$board" --backend stream-ble \
    --output ".runtime/conversations/$board" || break
done
```

真机需按[临时蓝牙验收流程](device-lab-radio.zh.md)取得明确授权，逐台操作。使用 `--hold`，等待 **BENCH READY**。先完成常规 `serial-ble` 套件及证据复核。保持同一端口，保留刷写终端。关闭查看器后另开终端执行以下命令。

```sh
"$py" tools/device-lab/live_codex.py "$board" --backend serial-ble \
  --port "$port" --reset-lab --output ".runtime/physical-conversations/$board"
```

不论结果如何，回到刷写终端按回车恢复，预留足够的时间，避免超时自动恢复。核对私有恢复记录中的回读、原应用、配对集合、USB 和蓝牙连接，再操作下一台。交互通过本身不能证明恢复成功。CI 禁止调用真实对话或刷写器。

## 判定依据

* CLI 实际发出 `agent-turn-complete` 回调。进程内适配层逐项核对会话、轮次、工作目录和最终回答，再将事件交给仓库的 Stop 处理程序。此子进程禁用用户全局钩子。台架核对新通知，打开详情，匹配 BLE 已读和主机确认，再从 Hub 查询该通知所属的会话。
* 打开通知只会标为已读。测试程序通过持有原会话的桌面桥明确发送一条带回执标识的文字回复，验证对话继续。这一步不代表设备输入了文字，也没有验证麦克风。
* 必须收到包含三个真实选项的阻塞式 `item/tool/requestUserInput`。程序私下选取非默认选项。代理必须解决原请求，设备返回的下标、选项文字和最终回答要一致。
* 一次性程序只打印未告诉模型的随机值。只允许测试目录中严格匹配的单次命令请求。批准后验证退出码为零、标准输出与最终回复一致。拒绝后必须看到命令被拒绝。若 Codex 提供的是取消，仅该轮应中断。随后在原会话继续，要求准确复述之前设备选定的选项。
* 每轮都从原会话回读。仅在文本里提问、猜中答案、跳过请求或切换会话均不能通过。

## 证据与边界

仅验收和归档均成功才会生成 `live.json`。结合设备清单、事件、截图、场景结果和轮次标识复核。证据只保存在本机，修复后换新目录运行。设备锁防止多个验收会话同时操作同一台设备。

实际运行产品的 Codex 代理、Stop 处理程序、桌面回复桥、Hub 和固件。私有环回转发器只实现测试需要的接口。全局钩子信任、正式服务 HTTP 处理、轻量通知、语音、光学显示、机械按键和升级需要另行验证。USB 用于串流和注入手势。单独记录 `stream-ble` 虚拟无线与 `serial-ble` 真机 CoreBluetooth 的结果。常规固件验收和已审阅的像素检查仍然必须通过。
