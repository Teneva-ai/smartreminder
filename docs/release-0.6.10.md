# SmartReminder 0.6.10 · Verified Wi-Fi and automatic switching

## English

1. Update the Mac service first. Your preferences, pairings and notifications carry over. Connect one board by USB, open **Settings → Check device firmware**, confirm the ID and update AI Passport to **0.3.55** or Waveshare to **0.3.41**. Older firmware keeps its existing single-network behavior.
2. Pairing tries the Mac’s 2.4 GHz network. After changing networks, attach the paired board by USB with Wi-Fi on. If the service is unreachable over Wi-Fi, review the automatic prompt and choose **Sync** or **Skip**. You can also use **Settings → Wi-Fi sync → Sync** over paired Bluetooth or USB. If prompted, review the network and credentials on the Mac. Entering Wi-Fi details is optional. You can skip it and use Bluetooth.
3. **Testing** checks association and a stable IP address. The board saves up to four different names. A failed test preserves the previous settings. A fifth verified network replaces the oldest written entry. With Wi-Fi off, **Turn on** means enable it before restarting or sync again later.
4. With Wi-Fi enabled, the board tries saved networks automatically. **Status → Wi-Fi only** means it joined the LAN. **Linked** confirms an authenticated Wi-Fi connection to the paired Mac. Wake the Mac and check LAN access if it stays on Wi-Fi only. Bluetooth still takes priority for delivery. **Retry** is available while disconnected with a saved network.

[Guide](../README.md) · [Offline help](../host/help.en.md)

## 简体中文

1. 先升级 Mac 服务，保留设置、配对和通知。每次用 USB 接入一块板，在「设置 → 检查设备固件」核对编号，将 AI Passport 升至 **0.3.55**，微雪升至 **0.3.41**。旧固件继续使用原来的单网络模式。
2. 配对后会尝试同步 Mac 的 2.4 GHz 网络。换网后，保持 Wi-Fi 开启并接入已配对的 USB 设备。若设备未通过 Wi-Fi 连上服务，在弹窗中选择「同步」或「跳过」。也可用已配对的蓝牙或 USB，在「设置 → 同步网络」点「同步」。需要时在 Mac 上核对网络并补填信息。可以跳过 Wi-Fi，继续使用蓝牙。
3. 「验证中」会检查能否接入网络并获得稳定的 IP 地址。设备按不同名称最多保存 4 个网络，验证失败保留原设置。第 5 个网络验证成功后替换最早写入的一项。Wi-Fi 关闭时若显示「等开启」，请在重启前打开 Wi-Fi，或稍后重新同步。
4. Wi-Fi 开启后设备会自动尝试已保存的网络。「网络状态」中的「仅连网络」表示已接入局域网，「服务在线」表示已通过 Wi-Fi 和配对的 Mac 建立认证连接。若一直显示「仅连网络」，请唤醒 Mac 并检查局域网互访。投递仍优先使用蓝牙。已保存网络且断线时可以点「重试」。

[操作指南](../README.zh.md) · [离线帮助](../host/help.zh.md)
