# Waveshare MicroLink experiment

## Paired Waveshare firmware

The development firmware for the ESP32-S3 AMOLED 2.16 keeps the screen, touch, buttons, USB, Bluetooth and local Wi-Fi handlers. MicroLink is dormant until the paired Mac provisions the board. Build with PlatformIO in `firmware` using `pio run -e esp32s3-microlink`. The script stages a SHA-256 checked source archive under `.pio`. Set `ML_ARCHIVE` to a local copy to build offline. See [license notices](THIRD-PARTY-NOTICES.txt). The public esp32s3 build excludes the experiment. Only the isolated test peer enables the board mailbox.

1. Pair by USB in the bell and confirm the Mac name on the board. Save the Wi-Fi network on the Mac. Keep USB connected for validation. No account, Wi-Fi password or text entry on the board is needed.
2. Use only a dedicated test account with an existing mode-0600 account file. The Hub currently issues a full device session. Restrict its permissions before enabling normal enrollment. A second approval requirement must be honored. This harness stops and revokes a pending login.
3. On the test Mac, set `MLROOT` to a new empty mode-0700 directory outside Git. Run `python3 validate.py --account "$VALIDATION_ACCOUNT" --device "$BOARD_ID"` from this directory with the installed service and smart-mesh available. The board ID is the full paired ID. The harness logs in two temporary nodes. It sends one encrypted configuration through the local service. Only the paired device can open it. Test notifications use a separate tsnet service with a synthetic inbox. The local service never receives those cards.
4. The first notification is queued automatically. Observe CARD, DELIVERED and READ separately. READ includes the normal automatic read after display. Turn off Wi-Fi, wait for disconnection, then run `touch "$MLROOT/next"`. Check for no delivery until Wi-Fi is restored. Turn Bluetooth off while Wi-Fi is up and repeat. Restore the original switch settings.
5. Run `touch "$MLROOT/stop"`. Confirm device configuration removal and two session revocations. On interruption, run `python3 check.py --cleanup` with the same MLROOT. Revoking the Hub credential still matters if the local board is offline. Restore the original firmware through the test bell.

**微雪集成固件验收**。用铃铛通过 USB 配对并在微雪确认电脑名，在 Mac 上配置 Wi-Fi。设备无需输入文字。仅使用独立验收账户。保持 USB 连接，在专用私有目录设置 MLROOT 后运行上述命令。观察投递和已读回执，已读含屏幕显示后自动标记。逐个开关 Wi-Fi 和蓝牙，关闭 Wi-Fi 期间的测试通知应在重连后投递。结束时恢复开关，执行 stop，核对设备配置清理和两台临时节点注销，再通过铃铛恢复原固件。中断时用同一 MLROOT 运行清理命令。当前凭据仍有普通设备的管理权限，正式开放前需收紧权限。

## Standalone diagnostic

Waveshare ESP32-S3 Touch AMOLED 2.16 only. This standalone diagnostic temporarily replaces the application. The production UI, cards, microphone and approval handlers are absent. Keep it out of release packages. The normal app and AI Passport firmware stay unchanged.

## What is tested

The probe runs [MicroLink](https://github.com/CamM2325/microlink/tree/ebfd26ac770422f84492756efc298a11363d0f30) on ESP-IDF 5.5.2. The staging script verifies the source archive, adds the authenticated binary WebSocket transport expected by the existing Hub and prevents MicroLink from opening NVS. Noise registration, streamed network maps, packet filters, WireGuard and peer discovery run in the ESP32-S3 image. TLS certificate verification remains enabled.

The Mac test harness enrolls two temporary devices under a dedicated existing validation account. It supplies the probe with time, a short-lived enrollment grant, a revocable device token, control public key, peer address and random challenge over a private pipe or trusted USB. The test Mac runs the normal smart-mesh binary with private temporary state. It proxies the test peer endpoint to a temporary Unix socket. Only a matching 32-byte challenge can be echoed. A pass requires a matching reply over TCP, the same source address from the Mac proxy and membership in the Mac's online same-user peer list. Wait for both session revocations and exit code zero.

This does not establish unattended enrollment, long-term reconnection, physical Wi-Fi in QEMU, direct UDP versus DERP, cross-account isolation, end-to-end card delivery or safe approvals. Do not put a permanent account credential in the firmware.

## Hardware result · 2026-12-17

After SmartReminder 0.6.6 synced a reachable 2.4 GHz network over paired USB, the Waveshare joined the existing Tailnet. The Mac saw the board and the first TCP echo passed. MicroLink reported a direct path available at completion. Both test sessions were revoked. The service restored 0.3.38. The full application partition matched the post-sync backup. NVS differed in one 64-bit entry outside the app namespace. Both the synced Wi-Fi profile and original pairing key matched the backup. USB authentication and Bluetooth reconnection succeeded. This verifies a temporary client with USB-assisted enrollment. It does not establish operation with the Mac offline.

## Reproduce in an isolated directory

Use Python 3.12, an activated ESP-IDF 5.5.2 environment, Espressif QEMU with ESP32-S3 and OpenETH, and the installed macOS smart-mesh helper. Run from this directory. Keep the temporary path short for Unix sockets.

```sh
set -eu
umask 077
export MLROOT="$(mktemp -d /tmp/sr-ml.XXXXXXXX)"
export IDF_TARGET=esp32s3 IDF_COMPONENT_MANAGER=0
export QEMU_XTENSA="$(command -v qemu-system-xtensa)"
rev=ebfd26ac770422f84492756efc298a11363d0f30
curl -fsSL "https://codeload.github.com/CamM2325/microlink/tar.gz/$rev" -o "$MLROOT/ml.tar.gz"
ML_COMPONENTS="$(python3 prepare.py "$MLROOT/ml.tar.gz" "$MLROOT/staged")"
export ML_COMPONENTS
for target in qemu waveshare
do
    idf.py -B "$MLROOT/build-$target" -D SDKCONFIG="$MLROOT/$target.config" \
        -D "SDKCONFIG_DEFAULTS=sdkconfig.defaults;$target.defaults" build
done
python3 -B test_check.py
python3 -B check.py --boot
```

Only the following step uses the live service. Set VALIDATION_ACCOUNT to the path of the private mode-0600 validation account file with a key field. Never use a personal account. Do not run two tests concurrently. When interrupted, keep MLROOT and use the cleanup command before another run.

```sh
python3 -B check.py --account "$VALIDATION_ACCOUNT" --mesh "$HOME/.agentreminder/app/host/smart-mesh"
# Recovery after interruption or failed cleanup
python3 -B check.py --cleanup
```

QEMU uses OpenETH, virtual PSRAM and software cryptography. The physical build uses octal PSRAM, USB Serial/JTAG and the existing personal Wi-Fi profile, read locally. Enterprise profiles are unsupported. Both builds require the same live control service. The host can take more than a minute to join, and initial TCP attempts can time out.

The physical probe scans all channels and allows up to 45 seconds for an IP address. It retries disconnections at most three times before the first IP, stopping on explicit authentication failure. It reports ASSOCIATED for a Wi-Fi link, READY after getting an address and WIFI_REASON with a numeric disconnect code. Password-protected personal networks require WPA2 or later. DIRECT_AVAILABLE reports the peer’s direct-path flag at the end of a successful echo. It cannot identify the route taken by every packet.

## Physical trial

Run only after a successful simulation and explicit hardware authorization. The shipping bell does not offer this diagnostic. Use a separate local diagnostic build of the bell with a private package manifest. Keep the service's device check, approval guard, update lock and USB pause. Verify a single USB board, pairing, running version, chip identity, partition table, rollback image and private backup before changing the application. Keep bootloader, partitions and NVS intact. The service wrapper must restore the verified stock app even on test failure, verify readback and check USB pairing after reboot. Keep USB attached throughout. The optional check.py --port transport exchanges test inputs and results only. It cannot install or restore firmware. Never use the generic ESP-IDF flash or erase commands.

## 微雪 MicroLink 实验

仅适用于微雪 ESP32-S3 Touch AMOLED 2.16。独立诊断程序会临时替换设备应用，期间没有日常界面、通知、录音和审批。实验不进入发布包，正式应用和 AI Passport 固件保持原样。

暂存脚本校验固定版本的源码，适配现有 Hub 的认证 WebSocket 通道，禁止 MicroLink 打开 NVS。板端处理 Noise 注册、流式节点列表、访问规则、WireGuard 和节点发现，保留 TLS 证书验证。Mac 用专用验收账户临时登记两个设备，经私有管道或可信 USB 下发时间、临时授权、可撤销设备令牌、控制公钥、对端地址和随机值。正式 smart-mesh 使用临时目录，将测试请求代理到私有 Unix 套接字。只有 32 字节随机值经 TCP 原样返回、来源地址一致且在同用户在线列表中，才算通过。还需确认两个会话均已撤销，脚本退出码为零。

按上方命令在隔离目录构建，使用 Python 3.12、ESP-IDF 5.5.2、支持 ESP32-S3 和 OpenETH 的 Espressif QEMU 及已安装的 Mac 端 smart-mesh。在线步骤的 VALIDATION_ACCOUNT 指向权限为 0600、包含 key 字段的专用测试账户文件。禁止使用个人账户、并发运行或把长期密钥写进固件。异常中止时保留 MLROOT 并执行清理命令。模拟器用虚拟以太网、虚拟 PSRAM 和软件加密。实机用八线 PSRAM、USB Serial/JTAG 和板上已有的个人 Wi-Fi，暂不支持企业认证。Mac 入网可能超过一分钟，首次 TCP 连接可能超时。

实机探针扫描全部信道，最多等待 45 秒获取 IP。获取首个 IP 前断线最多重试三次，明确的认证失败会立即停止。ASSOCIATED 表示已关联 Wi-Fi，READY 表示已获取地址，WIFI_REASON 只报告断线原因码。有密码的个人网络需要 WPA2 或更高版本。DIRECT_AVAILABLE 表示回显成功时对端的直连标志有效，无法据此推断每个包的实际路径。

模拟通过并取得实机授权后，使用独立的本地诊断铃铛和专用校验清单。正式版没有此入口。保留服务的目标核对、待审批检查、更新锁和串口暂停机制。确认仅接一块板，核对配对、版本、芯片身份、分区表、回滚镜像和私有备份。只替换应用，保留引导程序、分区和 NVS。无论测试成功与否，均由服务恢复原应用、回读核验，重启后复核 USB 配对。保持 USB 连接。check.py 的串口参数只交换测试数据，不能刷写或恢复。禁止直接使用 ESP-IDF 刷写或擦除。

本实验无法证明无人值守入网、长期重连、跨账户隔离、通知收发和安全审批。模拟器没有测试物理 Wi-Fi，也未区分 UDP 直连与 DERP 中继。

### 实机结果 · 2026-12-17

SmartReminder 0.6.6 通过已配对的 USB 同步可用的 2.4 GHz 网络后，微雪加入了现有 Tailnet。Mac 发现了微雪，第一次 TCP 回显通过，结束时 MicroLink 报告直连路径可用。两个临时会话均已撤销。服务恢复了 0.3.38，完整应用分区与同步后的备份一致。NVS 仅在应用命名空间之外有一条 64 位记录变化，新 Wi-Fi 配置和原配对密钥均与备份一致。USB 认证和蓝牙重连均通过。此次验证使用了 USB 辅助入网，尚未验证 Mac 离线时的独立运行。
