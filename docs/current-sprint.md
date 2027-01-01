# Current Sprint

## 2027-01-01 · Regression scope after [0.6.20](https://github.com/Teneva-ai/smartreminder/pull/33)

The pinned GitHub Actions use Node.js 24. The host test matrix stays on Node.js 18, 22 and 24. PRs with CI changes also verify the plan artifact transfer.

GitHub Actions 已固定到使用 Node.js 24 的版本。主机测试矩阵保留 Node.js 18、22 和 24。涉及 CI 的 PR 还会验证计划附件的上传和下载。

Use [the impact plan](smartreminder-migration.md#github-actions) to select jobs and document reused results. The release process still builds from the accepted main revision and verifies published files. These workflow changes leave the released service and firmware unchanged.

按[变更影响](smartreminder-migration.zh.md#github-actions)选择检查，记录复用依据。发布仍从验收通过的 main 生成附件并核对公开文件。此次流程调整不变更已发布的服务或固件。

## SmartReminder 0.6.20 · [Build 67](release-0.6.20.md)

The optional [live Codex checks](device-lab-codex.md) exercise the candidate's proxy and both firmware models. Record virtual and physical runs separately. Required upgrade checks remain separate.

The physical suites use a silent stream build and preserve volume and language. The simulators still exercise both settings. Discard runs with overlapping manual input.

可选的[真实 Codex 对话验收](device-lab-codex.zh.md)覆盖候选版代理和两款固件。模拟与真机结果分开记录，按变更范围另行验收受影响的升级路径。

真机套件使用禁止提示音播放的串流镜像，保持音量和语言不变。两项设置切换在模拟器验收。有人同时操作时该轮不计入验收。

This release combines optional macOS fast hooks for five agents with voice capture fixes in AI Passport 0.3.67 and Waveshare 0.3.50. The signed updater upgraded 0.6.19 and a 0.6.18 pilot on a Mac. Both boards upgraded separately through Check device firmware. The release PR distinguishes these checks from the earlier microphone trials.

本版整合五款 Agent 的 macOS 可选轻量路径和两款设备的录音修复。Mac 已通过签名更新从 0.6.19 正式版和 0.6.18 试用版升级。AI Passport 0.3.67 与微雪 0.3.50 已分别通过「检查设备固件」升级。发布 PR 分开记录本次升级验收和此前的麦克风实测。

## SmartReminder 0.6.19 · [Build 66](release-0.6.19.md)

The Mac inbox, unified launcher, Codex settings, Antigravity and Linux host ship together. AI Passport 0.3.64 and Waveshare 0.3.48 retain the images from [#16](https://github.com/Teneva-ai/smartreminder/pull/16). See the release PR for the 0.6.18 upgrade and final checks.

本版包含 Mac 收件箱、统一启动入口、Codex 设置、Antigravity 接入和 Linux 主机支持。AI Passport 0.3.64 和微雪 0.3.48 沿用 [#16](https://github.com/Teneva-ai/smartreminder/pull/16) 的固件镜像。从 0.6.18 升级和最终检查的结果见本版 PR。

## Agent device testing

Select the affected [lab checks](device-lab.md#firmware-check). Both ordinary applications passed 16 simulator scenarios each with virtual BLE. A BLE-only restart must replay a pending approval and question in order and resolve each with the original caller. Both USB test images passed 14 each over pseudo-terminals with three BLE exclusions per image. The [PR review](device-lab.md#review) reproduced false passes involving display configuration, approval labels, BLE discovery and stale records. CI retains all three suites on failure. The coding agent diagnoses, fixes and reruns the full check.

The [combined bench](device-lab-radio.md) streams the display and injects input over USB during encrypted BLE traffic. Both boards passed 17/17 each in simulation and on real BLE at `afaf240`. We fixed a missing Passport restart acknowledgement in the test image and recovered from a USB interruption during Waveshare readback. We restored Passport 0.3.65 and Waveshare 0.3.49 and verified the original pairings, USB and BLE. The subsequent offline checks cover missing Bluetooth replies and a temporarily absent USB port during recovery.

The independent review of [#32](https://github.com/Teneva-ai/smartreminder/pull/32) rejected 114 altered traces, eight read-state swaps and 18 wrong card substitutions after the fixes. Twenty offline programming exercises covered both boards. Automatic trials now require a matching restoration record before success.

Passport boots normally. Waveshare starts at the app with a [virtual idle-stack adjustment](device-lab-ble.md). Unassisted S3 BLE still triggers IDLE0 in ESP-EMU 1.7.0. On physical USB both models passed 14 scenarios each. Both original applications were restored and read back. Physical controls and upgrades through the bell remain separate.

The [USB bench](device-lab-usb.md) shares the viewer, gestures, isolated host and USB scenarios with ESP-EMU. The physical adapter requires an exact board and image match and measures elapsed time. Both virtual boards passed application rollback and test namespace reset. CI checks the displayed battery percentage and detects incorrect readings on both virtual boards. Keep physical results, optical review and service-driven upgrades separate.

按变更选择[实验室检查](device-lab.zh.md#firmware-check)。两款常规应用在虚拟 BLE 环境中各通过 16 个场景。仅经 BLE 重连后必须按顺序补发待审批事项和待答问题，并将结果分别交还原调用方。两款 USB 测试镜像在伪终端上各通过 14 项，各排除 3 项蓝牙测试。[PR 复查](device-lab.zh.md#review)复现了显示配置、审批按键、蓝牙发现和旧记录造成的误通过。CI 在失败时保留三组验收证据。编程 Agent 负责定位、修复并重跑整套检查。

[真机 USB 验收](device-lab-usb.zh.md)与 ESP-EMU 共用查看器、手势、隔离主机和 USB 场景。真机适配器严格匹配设备和镜像，使用实际经过的时间。两款虚拟设备通过应用恢复演练和测试命名空间重置。CI 核对两款虚拟设备显示的电量百分比并拒绝错误读数。真机结果、实物观察和服务内升级分别记录。

[蓝牙串流验收](device-lab-radio.zh.md)在 BLE 加密通信期间经 USB 采集画面并注入输入。两款设备在 `afaf240` 的模拟器和真实 BLE 上各通过 17/17。已修复 Passport 测试镜像丢失重启确认的问题，并在微雪回读期间 USB 中断后完成恢复。Passport 已恢复 0.3.65，微雪已恢复 0.3.49，均核对了原配对、USB 和 BLE。随后补充离线测试，覆盖蓝牙应答缺失和恢复时 USB 端口短暂消失。

[#32](https://github.com/Teneva-ai/smartreminder/pull/32) 独立审查修复后，新增的 114 个记录反例、8 个互换已读状态的反例和 18 个错卡画面反例均被拒绝。两款设备共完成 20 组离线刷写演练。自动试验须匹配本轮恢复记录后才能通过。

Passport 正常启动。微雪从应用启动并[调整虚拟空闲任务栈](device-lab-ble.zh.md)。无辅助的 S3 蓝牙在 ESP-EMU 1.7.0 中仍触发 IDLE0 栈保护。两款真机各通过 14 项 USB 场景，并已恢复原应用和回读核对。实体操作和通过铃铛升级仍需另验。

## SmartReminder launch commands

The Mac app, login item, terminal and agent integrations now share one service entry point. The default install provides `SmartReminder.app` and `smartreminder`. Concurrent launches reuse one `smartreminderd` process. A guarded restart keeps inbox notifications. One native helper handles idle sleep prevention and Bluetooth across paired boards. Existing hook approvals, settings and pairing records remain in place.

Mac 应用、登录项、终端和 Agent 接入共用一个服务入口。默认安装使用 `SmartReminder.app` 和 `smartreminder`。并发启动只创建一个 `smartreminderd` 后台进程。多台设备的蓝牙连接和防休眠共用一个辅助进程。重启前检查待办并保留收件箱通知，沿用仍有效的 Hook 授权、设置和配对。

## Mac desktop inbox

Keyboard navigation covers visible notifications, range selection, confirmed batch edits, project folding, filters, copying, reading and reply focus. ⌘Return sends only from the active reply editor. The Mac menus and both help languages include the shortcuts.

键盘支持浏览、连续选择、批量标记和确认删除，也可折叠工程、切换筛选、拷贝、翻阅详情和切换焦点。仅在当前回复框内按 ⌘Return 才会发送。已同步 Mac 菜单和中英文帮助。

The menu bar icon and Dock share shortcuts for the inbox, search, refresh, approvals, notification groups, settings and help. Other commands follow the desktop categories. Pairing, reviews, recovery and update shortcuts appear as needed. The Dock uses the system Quit item.

菜单栏图标和程序坞共用收件箱、搜索、刷新、待审批项、通知组、设置和帮助等快捷入口。其他命令沿用桌面菜单分类。配对、审核、重连和更新入口按需出现。程序坞使用系统的退出项。

The inbox, help, device setup and reports share one window and Dock icon. The Mac menu bar and native toolbar provide task-specific commands. Use ⌘, to open Settings in the same window. Mac updates appear in the app menu and firmware checks in Devices. Hide preserves drafts. The inbox shows All, Read and Unread beside the host picker, with Pending beside the title. The two headers share a divider height. The list starts ungrouped with newest messages first and remembers a choice of project or date grouping. Command-click and Shift-click select multiple visible notifications. The context menu and right pane can mark the selection read or unread, or delete it after a single confirmation. Both panes show local time in 24-hour format. Each project shows its shared agent and host on the right. Automation heartbeat reports display the message text in both panes. Verified local messages can show image previews. Users can dictate a draft on the Mac before sending. The app requires an independent matching local reply record to restore replies for older Codex completions.

收件箱、帮助、设备设置和结果提示共用一个窗口和程序坞图标。macOS 菜单栏按用途分类，窗口使用原生工具栏。按 ⌘, 在同一窗口打开设置，应用更新和固件检查分别在「SmartReminder」和「设备」菜单中。隐藏窗口可保留草稿。列表默认不分组，最新通知在上，可切换为按工程或日期分组并记住选择。按住 ⌘ 或 ⇧ 点选可选择多条可见通知。右键菜单和右侧面板支持批量标记为已读或未读，也可一次确认删除所选通知。「全部、已读、未读」和主机筛选同排，「待处理」在收件箱标题旁。左右分隔线对齐。列表和详情均以 24 小时制显示本地时间。工程名右侧显示共同的 Agent 和主机。自动巡检报告在列表和详情中都只显示消息正文。已核实的本机通知可显示图片预览。Mac 支持听写草稿，确认后才发送。旧版 Codex 完成通知需匹配独立的本机回复记录才能恢复回复入口。

The bell opens a two-pane notification history. Search and filter individual messages, review details, answer live requests and type replies to verified local Codex completions in their original conversations. The Mac retains each notification for 30 days by default. It offers 1–7, 14, 30, 60 or 90 days and preserves saved choices. The menu still groups by conversation. The Linux CLI and both boards retain their existing views. Firmware is unchanged.

铃铛新增双栏收件箱。可逐条搜索和筛选通知、查看详情、处理待办请求，并向已核实的本机 Codex 完成通知所属的原会话发送文字回复。Mac 默认逐条保留 30 天，可选 1–7 天、14 天、30 天、60 天或 90 天，并保留已保存的选择。菜单仍按会话分组，Linux 命令行和两款设备保留原有视图。固件保持不变。

Isolated Mac checks covered 9,000 notifications over 90 days, shortening the retention period to 30 days with 3,000 remaining, retention and read state after restart, same-version handoff, bilingual menu and window controls, and delivery to a simulated original Codex thread. Mixed questions kept their single board notification. These isolated tests excluded live Codex submission and physical upgrades.

Mac 隔离测试覆盖了 90 天内的 9,000 条通知、缩短为 30 天后保留的 3,000 条记录、重启后的保留期与已读状态、同版本服务接管、双语菜单和窗口控件，以及模拟 Codex 原会话的回复。混合问题在设备上仍合并为一条提醒。此项隔离测试未向真实 Codex 会话发送回复或进行真机升级。

## Reopening the Mac bell

Reopening SmartReminder restores the current page or opens the inbox. With no window, a hidden bell and Dock persistence off, the shortcut menu appears at the pointer. Wi-Fi settings remain available from each device and through pairing and sync requests.

重新打开 SmartReminder 时，应用会回到当前页面或打开收件箱。若窗口已关闭、铃铛不可见且未启用常驻程序坞，鼠标指针旁会展开快捷菜单。仍可从设备菜单、配对流程和同步请求进入 Wi-Fi 设置。

## Codex desktop startup

With launch at login and desktop sync enabled, the Mac prepares [Codex sync](menu-and-updates.md#codex) at sign-in. If the desktop opens first, the bell offers a reminder and keeps the current session running. Existing settings, hook trust and firmware versions stay in place.

同时开启「登录时启动」和桌面端同步后，Mac 会在登录时提前准备 [Codex 同步](menu-and-updates.zh.md#codex)。若桌面端先启动，铃铛会提醒用户重开，保留当前会话。现有设置、Hooks 信任和固件版本不变。

## Codex settings

Settings and Agents open [one Codex page](menu-and-updates.md#codex) in the inbox window. It separates task notifications and CLI approvals, desktop sync and device voice replies. A trust check includes recovery steps. Desktop sync offers a reconnect action. Existing preferences, hook definitions and both firmware packages are unchanged.

「设置」和「Agent」都能在收件箱窗口中打开[同一个 Codex 页面](menu-and-updates.zh.md#codex)。任务通知与命令行审批、桌面端同步、设备语音回复分别设置。检查信任状态时会显示处理步骤，桌面端可直接重连。现有偏好、Hooks 定义和两款固件包保持不变。

## Antigravity

Antigravity support adds native app, IDE and CLI hooks, reminders and optional command review. Isolated hooks, delayed reminders and simulated cards on both models passed. In Antigravity App 2.43.1 the local inbox received completion previews from `transcript_full.jsonl`, plain-text questions and a native question with options. Answering in Antigravity resumed the original conversation. Approving, denying and returning a command to Antigravity all worked through the Mac inbox API.

Test cards changed to read while Waveshare was the only board online. AI Passport was offline. Screen and physical button checks on both models, plus live CLI and IDE checks, remain pending.

已加入 Antigravity 应用、IDE 和 CLI 的原生 hooks、等待提醒及可选命令审批。隔离环境下的 hooks、延迟提醒与双机型模拟卡片测试已通过。Antigravity 应用 2.43.1 真实会话的完成通知、文字提问和带选项的原生问题已送达本机收件箱。完成通知可显示 `transcript_full.jsonl` 中的回答正文。在 Antigravity 作答后，原会话继续运行。通过 Mac 收件箱接口同意、拒绝和交回命令均已验证。

仅微雪在线时，测试卡片从未读变为已读。AI Passport 当时离线。两款真机的屏幕和实体按键、CLI 和 IDE 真实会话仍待验证。

## Linux host

[PR #21](https://github.com/Teneva-ai/smartreminder/pull/21) adds optional systemd user services and a read-only CLI inbox. [CI on 131df5e](https://github.com/Teneva-ai/smartreminder/actions/runs/51869197142) passed on Ubuntu x64 and ARM64, including stopping and starting the service. Debian 12 and Rocky Linux 9 passed the headless container tests. Run `bash host/tools/verify.sh linux` on Linux. Physical USB and Wi-Fi checks on both boards are pending.

[PR #21](https://github.com/Teneva-ai/smartreminder/pull/21) 增加了可选的 systemd 用户服务和只读命令行收件箱。提交 131df5e 已通过 Ubuntu x64 和 ARM64 测试，包括服务停止和启动。Debian 12 和 Rocky Linux 9 的无桌面容器测试也已通过。在 Linux 上运行 `bash host/tools/verify.sh linux` 可复测。两款设备的 USB 和 Wi-Fi 真机验证仍待完成。

## SmartReminder naming

[PR #22](https://github.com/Teneva-ai/smartreminder/pull/22) uses SmartReminder in the guides, demo, setup and agent prompts. The standalone Claude Code and Codex plugins use `smartreminder`. Disable the previous standalone plugin before enabling its replacement. Existing app-managed hooks, pairing records and update paths stay in place.

[PR #22](https://github.com/Teneva-ai/smartreminder/pull/22) 统一了使用说明、演示、安装和接入提示中的 SmartReminder 名称。独立安装的 Claude Code 和 Codex 插件使用 `smartreminder`。启用新插件前请先停用旧插件。应用管理的 hooks、已有配对和更新路径保持不变。

## SmartReminder 0.6.18 · [Released](https://github.com/Teneva-ai/smartreminder/releases/tag/v0.6.18)

[Build 65](release-0.6.18.md) bundles AI Passport 0.3.64 and Waveshare 0.3.48. The board’s Show Details setting also controls voice input for live questions. Numbered answers remain available on both models. The tests below describe development builds. Release acceptance is recorded separately in the PR.

### Codex Desktop questions

The bridge reports when the desktop app needs a restart. On both boards, Middle opens Details for live single-choice questions. Right cycles through options and Middle confirms. Back restores the question without submitting. Asynchronous questions can take a voice reply on the original turn. Older boards retain their two-choice controls for synchronous requests.

Local verification covered both hardware builds, button and font checks, the bilingual menu and 192 host tests. A running pre-update desktop bridge missed two questions. A temporary forwarder for the current conversation restored both alerts. The new local service and Passport test application 0.3.61 were installed. A test approval and a four-option question coexisted, with two audible cues reported over USB. A physical selection of the second answer reached a local test App Server with the expected question, thread and turn IDs. This first test used an isolated App Server.

The follow-up builds keep the option number fixed and update the selection without rebuilding the card or disarming the controls. Passport also samples the buttons during display flushes. All 17 native C++ checks passed, including two quick presses during a redraw, a held scroll and cancellation on card replacement. Application-only test builds for Passport 0.3.62 and Waveshare 0.3.46 verified and reconnected over USB and Bluetooth with their original pairings. Both advertise the picker. The first long-option test timed out. After ChatGPT restarted with the updated bridge, a live four-option question reached Passport. The user confirmed that pressing Right during scrolling and then Middle selected the second answer. The original Codex turn received that answer, the bridge reported success and both the daemon and menu queues cleared. The live check covered Passport button input only. The release bundles remain unchanged.

The preview and Details flow compiled for Passport 0.3.63 and Waveshare 0.3.47 as local test builds. All 17 native test programs passed. Simulated Passport key and Waveshare touch input required a second deliberate tap to confirm. Both font checks and the bilingual package check passed.

Local application-only updates from Passport 0.3.62 to 0.3.63 and Waveshare 0.3.46 to 0.3.47 passed flash hash checks. Both reconnected over USB and Bluetooth with the original pairings and reported healthy fonts. These were direct test installs. Bell-menu release verification remains separate.

The Passport test returned the second option after opening Details. On Waveshare the first answer reported a reset after Back. A follow-up with distinct colors returned the requested third option, blue. All three replies reached the original turn and the pending queue cleared. The device logs do not identify every key press, so the first reset remains unexplained. Menu tests cover reopening each numbered option with and without voice, including paging in preview. A local check of the UI handlers retained 3/5 after Back and started the next question at 1/5.

### Voice reply controls

Passport and Waveshare now return to Details on a confirmed send. The three-second receipt no longer blocks input or pending cards. Incomplete uploads and failures retain their safeguards.

Both hardware builds, 17 native test programs, both Wi-Fi profile tests, layout and font checks passed. In the key simulation, Passport accepted deliberate taps at 360 ms and Waveshare touch at 220 ms. These are test input timings, not measured device latencies. A local Passport test image changed only the version label to 0.3.60 in a separate staging copy. A guarded application-only write from 0.3.59 passed hash verification and the board reconnected over USB, BLE and Wi-Fi with its original pairing and fonts. The release bundles remain unchanged. Waveshare stayed on 0.3.45. This was not a bell-menu release acceptance run.

A subsequent physical Passport recording added exactly one audio turn to the original test conversation. USB logs showed the transition from uploading to idle after 617 ms and the Details render log 20 ms later, without an intervening result screen. The previous firmware spent 3,000 ms on that screen. The subsequent summary coincided with an incoming completion, so the log cannot establish the physical Back key latency.

### Voice replies in open Codex chats

The desktop bridge can submit a local reply when ChatGPT holds the original idle thread open. Reopen ChatGPT after installing the bridge. No firmware change is required.

On this Mac a second Codex App Server failed to resume an idle test chat because the first still held its writer. The installed bridge then accepted one 10,400-byte compressed recording from a physical board. The original chat gained exactly one audio turn and completed it. Both models were connected, with one physical recording tested. The running ChatGPT window was left open. The test used a separate instance of the installed bridge. All 87 targeted tests passed.

## SmartReminder 0.6.17 · Scroll speed

[Build 64](release-0.6.17.md) bundles AI Passport 0.3.59 and Waveshare 0.3.45. Both boards share a Scroll speed setting after Details. Slow (default) moves at twice the 0.6.16 rate and Fast at four times that rate. The choice applies to long names and automatic reading, survives a restart and needs no Mac protocol change.

两款设备均可在「显示详情」下方调整「滚动速度」。以 0.6.16 为基准，默认「慢」为 2 倍速，「快」为 4 倍速。长名称和正文自动滚动共用此设置，设备分别保存。

## SmartReminder 0.6.16 · Quiet volume and scrolling notifications

[Build 63](release-0.6.16.md) bundles AI Passport 0.3.58 and Waveshare 0.3.44. Both boards keep the Mac and project names visible, scroll long notifications and details, and add Quiet between Low and Mute. About shows the installed version, teneva.ai and one bullet per change. Released in [PR #14](https://github.com/Teneva-ai/smartreminder/pull/14).

0.6.16 新增轻声，通知预览保留两行名称，长通知和详情自动滚动。「关于」逐条列出本版改进。

## SmartReminder 0.6.15 · Bell menu and USB reconnection

[Build 62](release-0.6.15.md) brings Check device firmware, Check for updates and About to the top level. Separate groups keep active requests, devices, integrations, updates, application controls and Quit in stable positions. Settings keeps the automatic update preference. AI Passport 0.3.57 and Waveshare 0.3.43 handle duplicate USB discovery packets before a proof arrives. The [release checklist](release-checklist.md) covers acceptance and publishing.

The unreleased [0.6.14 build 61](release-0.6.14.md) was installed on the test Mac before integration with email verification. Build 62 uses a new service version so the normal updater can replace that build. Existing account keys and approvals remain valid. Both firmware packages are unchanged from the menu candidate.

0.6.15 整合邮箱验证和铃铛主菜单改动。已安装未公开的 0.6.14 开发版也能正常升级。已有账户密钥和加入审批方式不变。两款固件与菜单候选版一致。

## SmartReminder 0.6.13 · Email verification for new Hub accounts

The integrated candidate passed a real Mac upgrade from the released 0.6.10 (57) to 0.6.13 (60) in a separate installation. The 0.6.10 updater read an isolated signed feed and four verified cached chunks. Later preserved the two running processes. Install started a new bell and service and recorded the one-time upgrade notice. The signature, language, settings, two test pairings, one unread test notification and existing user profile were preserved. Both installed help files matched the CLI and app resources. Signed previews, the upgrade notice and About matched in both languages across two starting versions and four board combinations. The migration test now compares the full English installer text with the release metadata.

The integrated AppKit client and a loopback Hub used simulated Turnstile and mail responses. They passed cancellation, wrong-code recovery, duplicate submission, Keychain reload, rejected replay, portable key decryption, join approval and sign-out. The production registration below used the registration branch before integration. The six firmware binaries and both manifests match the service-driven hardware upgrades recorded below. Both boards reconnected by Bluetooth. The integrated upgrade used isolated test pairings and did not reflash either board.

整合版在独立安装目录完成了真实 Mac 升级，从正式版 0.6.10（57）升至 0.6.13（60）。验收使用本地签名清单和四个已校验的缓存分块。「稍后」保留原进程，安装后铃铛和服务重启接管，已记录一次性升级提示。签名、语言、设置、两条测试配对、一条未读测试通知和原用户配置均保留。应用和命令行帮助一致。两个起始版本、四种设备组合下的双语预览、升级说明和「关于」均已核对。

整合版使用本机 Hub 和模拟邮件、Turnstile 响应，验证了取消、错误验证码重试、重复提交、钥匙串重读、拒绝复用验证码、解密设备密钥、加入确认和退出。下文记录的正式注册在整合前的注册分支完成。两款板的六个固件文件和两份清单与此前通过铃铛升级的版本一致，两块板均已通过蓝牙重连。隔离升级使用测试配对，未重复刷机。

The bell opens a browser page for email and Cloudflare Turnstile, accepts a six-digit code on the originating Mac and preserves the account-key workflow. HTTP 202 on an existing user's sign-in now enters the pending approval flow. The browser, native AppKit client and a loopback Hub completed an isolated registration with simulated provider responses. Incorrect codes and cancellation left no account. The Mac reloaded its test key from Keychain and checked the enrolled manager and approval preference. No firmware or radio behavior changed.

In a second isolated run, Resend accepted one registration message. Outlook delivered it to Junk about nine seconds after the request. The code from that message completed registration on the initiating Mac. The Hub rejected replay and kept one account and one device after an enrollment retry. Existing login, approval for a second Mac and withdrawal worked. The test used a local Turnstile fixture. The Mac now uses a stable Keychain identifier when the account marker first appears under a temporary path.

The Tokyo Hub now requires email verification for new accounts. A separate local installation of the registration branch completed the public Turnstile check and received one registration message in the Outlook inbox. The originating Mac completed enrollment, joined its own network and saw only itself. Sign-out removed its test device and network node. The verified account remains in the registration count. The original accounts and device records matched the backup, and the previously online devices reconnected.

The 0.6.10 client can still sign in with an existing key. New users need the email code window in 0.6.13. During verification the bell blocks both manual and USB key sign-in, including sign-in from the setup guide.

隔离验收覆盖了错误验证码、取消、重试、已用验证码失效、旧账户登录和新电脑加入确认。第一次真实邮件投递进入了 Outlook 垃圾邮件。Mac 在临时目录首次创建账户标记前后使用同一个钥匙串标识。

东京 Hub 已对新注册启用邮箱验证。注册分支的独立 Mac 实例通过正式域名的 Turnstile 验证，Outlook 收件箱收到一封注册邮件。原 Mac 完成注册并独立入网，只看到自身。退出后测试设备和网络节点均已撤销，已验证账户保留在注册统计中。原有账户和设备记录与备份一致，原在线设备已重连。

0.6.10 仍可用原密钥登录。新注册需要 0.6.13 的邮箱验证码窗口。验证期间，铃铛和设置向导暂停手动密钥登录和 USB 密钥登录。

## SmartReminder 0.6.13 · Public update summaries

[Build 60](release-0.6.13.md) uses one bilingual public summary for the signed preview, installed notice and About window. The firmware check retains device-specific information and flashing controls. On startup, a duplicate USB discovery can rotate the challenge before the first host proof arrives. The service retries a fresh challenge once for the same device, without allowing notifications or key transfers before authentication.

The original 0.6.12 updater on a real Mac used a local signed feed and four verified chunks from `1f3b321`. Choosing Later kept the running version. Installation started a new daemon and showed the 0.6.13 notice. The signature, both pairings, all seven notification groups, unread state, settings, language, Hub identity and Codex configuration were preserved. The installed notice offered a separate firmware check. A client running the older code still controls its own pre-install layout.

With the new code, the signed preview matched the installed summary for two starting versions and four device sets in both languages. About and What’s new used that same text. A separate firmware check still showed both test versions. All 182 Node tests, AppKit and migration checks, package verification and all three installation paths passed. The two firmware images are unchanged from build 58.

The installed approval bridge was tested against the App Servers in ChatGPT and the standalone Codex CLI. A local test tool requested access to a fictional application. Simulated Waveshare and Passport inputs exercised approval, denial and handoff. Both servers returned the expected one-time decisions, including the two OpenAI form spellings. This test used isolated profiles and did not access a real application. An existing ChatGPT process must be reopened to load the updated bridge.

With only AI Passport connected by USB, Settings → Check device firmware confirmed the target, change summary and upgrade from 0.3.55 to 0.3.56. The original Mac authenticated over USB on the first reconnect. Bluetooth reconnected two seconds later. The board reported the original pairing as active, two saved networks, Wi-Fi still off, landscape orientation, a healthy font and an empty Hub key slot. The service dispatched one targeted Bluetooth test. The USB session and radio state were stable across 17 samples in 48 seconds. Both updated boards were then connected to the same Mac over Bluetooth. Waveshare also had a working Wi-Fi service link. Two newer notifications replaced the latest cards in their own conversations. Both earlier cards were still in history.

After Wi-Fi was switched on at the Passport, it joined a saved network and authenticated with the service without another sync. The only Mac configuration change was the cached LAN address for that board. Both boards maintained Wi-Fi service and Bluetooth connections over 13 samples in 48 seconds. Bluetooth remained the preferred transport. This check did not identify or change the selected network.

The volume check initially flagged a difference from an earlier snapshot. A manual change from low to mute was confirmed. Both USB and Bluetooth reported the intended mute setting. A regression test now checks that migrating, adding and removing Macs preserve low volume. A separate simulation with the firmware volume loader and a simulated settings store preserved all three volume values across 142 operations per value on each board, including four restarts.

Physical checks remain open for display and button behavior, key transfers, switching between two real Macs and roaming between two reachable access points. See the [release checklist](release-checklist.md). This build is local and unpublished.

## SmartReminder 0.6.12 · Device permission decisions and bell access

[Development build 59](release-0.6.12.md) keeps both firmware images from build 58. The Codex desktop bridge can now show one-time tool consent and turn-scoped file or network permissions on either board. A second bell in Wi-Fi settings opens the existing menu when macOS hides its status item. The feature branch and all checks below are local. No release has been published.

The original 0.6.11 AppKit updater opened a signed local preview for build 59. Later preserved the running service. Installation changed the service PID, showed the post-update notice and retained both pairings, seven notification groups, settings, language, signing identity, Hub account and Codex configuration. Both radios reconnected. A missing Chinese menu label in the original candidate was corrected and the update and migration checks passed. The final archive passed all three installation paths.

On a real Mac, the second bell opened Settings → Check device firmware. With only Waveshare attached over USB, the menu confirmed the upgrade from 0.3.41 to 0.3.42. The first USB challenge expired, causing a reconnect delay of about 32 seconds. The board then reported its original Mac as active, two saved networks, an authenticated Wi-Fi link, the original sound and orientation and a healthy font. One targeted BLE test was dispatched. The authenticated USB session and radio state remained stable across 17 samples in 48 seconds. No Hub key was written.

## SmartReminder 0.6.11 · Multiple Macs and a portable Hub key

[Development build 58](release-0.6.11.md) targets upgrades from 0.6.10 build 57, AI Passport 0.3.55 → 0.3.56 and Waveshare 0.3.41 → 0.3.42. Each board remembers four Macs and selects one for USB, Bluetooth and LAN traffic. Pairing compares six digits. The four verified Wi-Fi profiles stay with the board. An optional, passphrase-encrypted Hub key lets a newly paired Mac sign in through the normal account approval flow.

All 172 Node tests passed, along with the bilingual AppKit menu, setup guide, Wi-Fi forms, key encryption vectors, session handoff, both firmware builds, native tests, fonts and package checks. A subsequent dual-board regression brought the total to 173. All 42 tests in the affected pairing, Bluetooth and Wi-Fi suites passed, including isolation of USB consent and delivery when one board changes Macs. The CLI and simulated board agreed on the pairing code for both models. The original 0.6.10 updater accepted an isolated signed test feed. Migration, rollback and source, archive and download installation checks passed.

Additional local simulations used the production firmware protocol and Mac service with synthetic credentials. Each board passed 142 USB and radio interactions, including rejection, replay, restart, slot limits and removal. In a separate run, the firmware Wi-Fi transport switched between simulated home and office access points 24 times per model, reauthenticated on the LAN and accepted Bluetooth only for the selected Mac. Each run wrote exactly two network profiles. The native simulations ran with address and undefined behavior sanitizers.

A local Teneva Hub, the menu’s transfer and sign-in code, isolated Keychain entries and a simulated USB board exercised a wrong passphrase, denied join, approved retry, direct login and erasure. On each model, three independent sessions exchanged nine local notification deliveries and synchronized dismissal. These checks used loopback networking and simulated device input.

On a real Mac, a separate AppKit driver built from the 0.6.10 sources exercised the menu’s normal update flow with a locally signed test feed for `47ddc3c` and four verified cached chunks. The preview showed the service and both firmware changes. Choosing Later left the installed version and daemon PID unchanged. Installing 0.6.11 opened the new bell, changed the daemon PID and displayed the upgrade notice. The app signature, settings digest, language, pairing keys, Hub marker and Codex configuration matched the originals. All seven conversation groups survived. One received a newer notification just before handoff and its previous card remained in history. Both bundled help files matched Git and the installed CLI returned the new topics in English and Chinese.

Both original firmware versions authenticated over USB, reconnected over BLE and showed two saved Wi-Fi profiles each with the new service. After a network change, the Hub reported two nodes online. Waveshare reconnected to the service over Wi-Fi. Wi-Fi was switched off on Passport, which continued using Bluetooth. These observations do not identify which saved network was used. With both boards attached, the service reported one BLE dispatch per targeted test. Both connections stayed active and the inbox count was unchanged. Both bilingual board manuals and the hardware guides were checked against all twelve Settings rows, including the two after Bluetooth.

At this stage both boards were still on their original firmware. The later build entries above record the separate bell-driven upgrades and remaining hardware checks.

## SmartReminder 0.6.10 · Published build and documentation

[Version 0.6.10](https://github.com/Teneva-ai/smartreminder/releases/tag/v0.6.10) is available on GitHub and the signed update feed. [PR #10](https://github.com/Teneva-ai/smartreminder/pull/10) records the public 0.6.9 upgrade, hardware checks and distribution verification. The [English](../README.md) and [Chinese](../README.zh.md) quick starts now link to matching guides for [board controls and Wi-Fi](hardware-and-buttons.md), [the menu and updates](menu-and-updates.md) and [troubleshooting](troubleshooting.md). These guides describe the shipped build. The service, bundled help and firmware remain unchanged.

## SmartReminder 0.6.10 · Wi-Fi verification and roaming release validation

The [candidate](release-0.6.10.md) pairs Mac build 57 with AI Passport 0.3.55 and Waveshare 0.3.41. Both firmware builds and native checks cover profile order, legacy reads, write failures, timeouts, automatic switching and a sleeping Mac. The C3 font uses smaller glyph records with the same bitmaps to stay within the existing application partition.

All 169 Node tests passed, as did the bilingual menu, pairing and USB prompt forms, firmware version checks, isolated migration and source, archive and download installation checks. The original 0.6.9 updater accepted a locally signed test site for 0.6.10 and checked repair files for both models. A separate native simulation used the actual Wi-Fi transport with simulated radio events, storage and service state. Both board variants rejected an incorrect password and a mismatched SSID, preserved the old profile after a failed write, switched after service loss, and retained four networks after a fifth successful save. A second local simulation with address and undefined behavior sanitizers ran 12 cycles per board with the Wi-Fi switch stored as Off across restart. It discarded the pending profile, re-enabled Wi-Fi, fell back when the preferred AP was missing and restored a service link without rewriting the saved slots. These simulations did not exercise RF, real credentials or the cryptographic handshake.

On a real Mac the local installer replaced 0.6.9 with the 0.6.10 candidate. The updated build kept the app signing identity, language, two pairings and all six original notifications. Both boards were updated individually through the bell. AI Passport went from 0.3.54 to 0.3.55 and Waveshare from 0.3.40 to 0.3.41. Each retained one network, authenticated over USB, reconnected over BLE and received one targeted test dispatch according to the Mac. Screen receipt was not checked. With the old network absent, the Waveshare USB attachment produced the optional sync window. It selected the Mac’s exact SSID on a compatible WPA2/WPA3 transition access point and offered the normal device firmware check on the older build.

With a randomly generated unavailable network, Passport returned verification failure over Bluetooth after 21.1 s. The first Waveshare USB attempt timed out at 26 s. A repeat showed testing on both transports, returned verification failure at 20.0 s and cleared the testing flag. Both boards retained the original count and metadata. No cause has been verified for the first timeout. USB and BLE tests confirm that late replies cannot complete another request and timeouts do not resend credentials.

A live sync used a single macOS Keychain authorization and the installed service’s authenticated setup API. The Mac was on 5 GHz with WPA3 Personal. A same-name 2.4 GHz AP advertised WPA2/WPA3 transition mode. The USB prompt was observed on Waveshare. Waveshare saved the validated network over USB in 6.6 s and Passport over Bluetooth in 7.5 s. Each went from one saved network to two. Both showed an authenticated Wi-Fi service link over successive heartbeats, kept BLE as the preferred transport and dispatched one targeted connection test each without changing the inbox. All six grouped records from immediately before the latest service install were retained. Installed CLI and app help matched Git in both languages.

Each online board then tried a different, randomly generated unavailable network. Both reported verification failure after about 20 seconds, kept two profiles and automatically returned to the saved working network. Measured from the Wi-Fi session drop, authenticated service connections were restored in 26.1 s on Waveshare and 23.1 s on Passport. Both remained linked for another heartbeat. The target’s Bluetooth and the other board’s Wi-Fi service stayed online throughout each test.

A separate acceptance run on the same Mac used an isolated 0.6.9 installation. A private AppKit driver selected the normal updater actions against a temporary signed feed and four verified cached chunks. The preview included the service and both firmware summaries. Choosing Later left the original process, installation, settings and unread notification intact. Installing 0.6.10 launched the new bell, changed the daemon PID and triggered the upgrade notice. Both fixture pairings, the settings digest, language and unread ID survived. The installed application passed signature verification. All 39 archive entries matched Git and the six firmware binaries matched the hardware candidate. Both languages passed offline Help checks for all ten topics, search, clearing, copying to a private pasteboard, the setup question mark, About and CLI topic 06.

Two working access points were not available simultaneously. Switching between two reachable networks, retaining Wi-Fi Off across a power cycle and a sleeping Mac have simulation coverage. Physical tests covered a changed network and automatic recovery after an unsuccessful alternative. Screen receipt remains unobserved. Investigate the first USB timeout if it recurs.

## SmartReminder 0.6.9 · release validation

The release candidate includes AI Passport 0.3.54 and Waveshare 0.3.40. Both expose independent radio switches, Wi-Fi sync over paired Bluetooth or USB, Status and Retry. On a sync request the Mac looks for an exact 2.4 GHz match, checks security and offers one Keychain prompt for missing personal credentials in the visible form. An unchanged connected profile keeps its connection. The public firmware omits experimental board enrollment. A test bell with a different signing identity exposed a blocking Keychain read during Hub startup. The new menu loads that account in the background and keeps local functions available, with manual retry after failure. See [the release notes](release-0.6.9.md).

The 0.6.9 candidate bell upgraded a paired Waveshare AMOLED 2.16 from the experimental 0.3.39 to public firmware 0.3.40. The first pass cancelled at confirmation. After installation the service verified the same board, version and pairing, both radios reconnected and one targeted Bluetooth test was dispatched. The Mac found a compatible 2.4 GHz network without prompting. The Mac did not supply the password silently. Automated form checks used synthetic credentials. The subsequent fix for network names that look like helper flags leaves all six firmware files unchanged. Follow [PR #9](https://github.com/Teneva-ai/smartreminder/pull/9) for the final checks on both models.

## Development history · independent radios and paired MicroLink

AI Passport 0.3.54 and Waveshare 0.3.39 support separate Wi-Fi and Bluetooth switches, paired sync and immediate retry. English and Simplified Chinese instructions cover the independent switches and the difference between Wi-Fi sync, Status and Retry. The final menu labels passed the Waveshare hardware checks below. The published Mac release is unchanged.

Waveshare AMOLED 2.16 was upgraded through an isolated SmartReminder bell from 0.3.38 to 0.3.39. The first integrated image received provisioning but failed to join. The second build moved large TLS allocations to PSRAM and reduced the display strip. After restart it joined with the same sealed profile. A separate tsnet peer with a synthetic inbox sent four cards. Each had one delivery and one read receipt. The second card arrived while Wi-Fi was still connected. With Wi-Fi confirmed off, the third stayed queued until automatic reconnection, then arrived once about 17 seconds after connection startup. The fourth arrived with Bluetooth disconnected. Bluetooth reconnected while Wi-Fi stayed up. USB remained attached throughout. No test payload used the USB, Bluetooth or LAN card sender. This tests the private data path with a paired Mac, not battery-only startup or different physical sites.

Both temporary Hub sessions were revoked. The bell restored 0.3.38. Readback matched the original app digest, pairing and Wi-Fi data. No active test profile remained. The installed service verified the paired USB connection and reconnected via BLE. See [the paired validation procedure](../experiments/waveshare-microlink/README.md).

On 2026-12-18 a temporary SmartReminder bell with the current pairing and the installed 0.6.6 service upgraded the Waveshare again from 0.3.38 to the final 0.3.39 menu build at `2feea99`. The service checked the paired target before the application-only write. Readback verified the firmware digest, unchanged pairing and Wi-Fi profile, and absence of a test network token. The board was left on 0.3.39 after that run.

On the Chinese settings screen, Status hid the middle action when connected and when Wi-Fi was off. Pressing the middle key while connected left the link up. With Wi-Fi off, Wi-Fi sync showed the expected Update Mac prompt on the older service. After enabling Wi-Fi, the user pressed Retry and confirmed it disappeared upon connection. Touch controls worked. The first single-board notification arrived via Bluetooth. With Bluetooth off, the Mac briefly selected USB, then Wi-Fi. The second test notification was sent over authenticated local Wi-Fi and arrived once. Bluetooth resumed priority with Wi-Fi still connected. This run did not use MicroLink or exercise a successful device-initiated credential sync with a newer service.

On 2026-12-18 the local Mac upgraded from 0.6.6 to the 0.6.7 development build at `b91ad10` using the checkout installer. This was a source installation, not a public update test. Both pairing keys, preferences and five notifications survived handoff. The 0.3.39 Waveshare reconnected over verified USB, Bluetooth and authenticated local Wi-Fi. No board was flashed in this run.

The user pressed Wi-Fi sync on the board. The Mac received one Bluetooth request and returned Check Mac. The user confirmed the matching Wi-Fi window opened. The Mac was on 5 GHz with a same-name 2.4 GHz network available. The service required network selection and the form needed additional credentials. After the user completed the form, the board reported Saved and Connected. The host updated the same network metadata, observed the local Wi-Fi socket close, and authenticated the same board again five seconds later. Bluetooth remained available. This validated the assisted flow with USB attached. A fully automatic credential transfer was not tested.

The follow-up local build `8665cf1` found a compatible 2.4 GHz network with the same SSID as the 5 GHz Mac association. After a new board request over Bluetooth the user confirmed the correct network was preselected. A subsequent configuration update and authenticated Wi-Fi reconnect were observed. These do not establish that Keychain supplied the password.

The next local test used development build `f9cb9e1` with one interactive Keychain lookup for an explicit board request. The replacement daemon retained both pairings and reconnected to the Waveshare. All 159 Node tests, the bilingual menu, Wi-Fi presentation tests, installed help and package checks passed. An isolated AppKit exercise with simulated service responses and window visibility saved once on consent, did not save on denial or a changed Mac network, and made no interactive request on reconnect. No live Keychain consent or automatic credential transfer was verified. The 5 GHz observation covers a same-name 2.4 GHz network, not a 6 GHz association.

Before the autofill change, the 158 Node tests, English and Chinese menu checks, device setup checks and isolated source, archive and simulated download installs passed. The update test initially expected the old Wi-Fi wording. It now checks the actual Wi-Fi sync, Status and Retry labels in both languages on both boards and passes.

Before distributing the MicroLink experiment, restrict board credentials, test new-account enrollment and revocation and check low-memory behavior with concurrent audio. The local-only public build has separate Mac and firmware acceptance gates. A temporary reduced MicroLink build exceeded its existing app partition and was never flashed.

## SmartReminder 0.6.7 build 54 · Release candidate

## SmartReminder 0.6.8 build 55 · Hub session compatibility

Keep the original local session address on short paths and select a private address when it exceeds the macOS limit. Test real Swift to Node connections across the UTF-8 boundary, separate installations, stale files and logout. Both device firmwares remain unchanged.

保留原有短路径。路径超过 macOS 限制时，铃铛和后台改用私有短地址。验证中英文路径边界、多实例隔离、残留文件和退出登录。两款设备固件保持不变。

## SmartReminder 0.6.7 build 54 · Released

Mac changes only. The firmware versions remain AI Passport 0.3.53 and Waveshare 0.3.38. Two Macs ran the pre-release bell on the 0.6.6 service. On the second Mac both hooks went from pending to trusted after manual review. Recheck showed both trusted and the reminder disappeared. The real Mac bell upgrade from 0.6.6 to 0.6.7 passed in an isolated home with a temporary signed feed and cached chunks. After cancellation the old bell stayed available. Installation restarted the bell and service, showed the release notes and preserved the settings, two test pairings and one unread notification. Both languages passed the offline help, setup and firmware menu checks. All six firmware files match v0.6.6. The owner approved reusing the earlier service-driven upgrades without flashing again.

真实 Mac 已在独立目录使用临时签名源和缓存分块完成 0.6.6 到 0.6.7 的铃铛升级。取消后旧版继续可用。安装后铃铛和服务重启并显示版本说明，设置、两条测试配对和一条未读通知均保留。中英文离线帮助、设置向导和固件检查入口通过验收。六个固件文件与 v0.6.6 一致，按用户确认沿用两款设备此前通过服务升级的记录，未重复刷写。

Codex hook trust and incoming Hub requests now use a brief in-app banner and a persistent menu entry. Opening an informational window leaves the bell usable. A manual update check during an automatic fetch displays the shared result. A paired board waiting for reconnection no longer gets a new pairing prompt in the upgrade summary.

Review in Codex is available in the submenu and in the pending trust report. It targets the selected desktop app. Desktop build 26.1212.42035 accepted the link but opened Account. In a Simplified Chinese desktop test, searching for 钩子 found the section, while Hooks returned no results. Opening 用户配置 and expanding the two entries confirmed the SmartReminder permission and stop commands. Recheck reported both trusted with the original configuration unchanged. No new trust was granted. The app never approves commands on the user’s behalf.

The Codex Hooks submenu separates the local switch from trust for task notifications and approval requests. Manual checks show progress and a modeless report even when joining a background check or receiving the same result. English and Chinese AppKit tests covered both pending hooks, a retry from the report, successful review, missing or disabled hooks and a failed read.

English and Chinese AppKit tests exercised the upgrade sequence with the hook instructions and summary left open. They verified one fetch, visible update feedback and no modal window. The new behavior has not yet been tested through a live upgrade on a locked Mac.

## SmartReminder 0.6.6 build 53 · Released

Combined per-Mac unpairing with system proxy support, resumable signed downloads and fallback sources. The firmware binaries remain unchanged from 0.6.5. PR #5 merged and both Macs upgraded from 0.6.5 through the public bell updater.

- Local checks passed on macOS for 153 Node tests, English and Chinese menus, migration and rollback, both firmware builds, control and font checks, packaging, and checkout, extracted archive and pinned download installation parity.
- The two Mac archives share SHA-256 prefix `e2b74c572666`. The six shipped board images match the published 0.6.5 archive byte for byte. For this release the owner approved reusing the earlier service-driven upgrades (Passport 0.3.52 → 0.3.53 and Waveshare 0.3.37 → 0.3.38) with a fresh check of both menu entries instead of reflashing identical firmware.
- The candidate URLSession helper fetched identical signed 0.6.5 metadata from both production domains. Starting 10 KiB short, it recovered the first chunk from each host with the expected SHA-256. Local fault injection covered the GitHub archive fallback.
- On a real Mac the isolated 0.6.5 bell used a temporary verification key, local signed metadata and local chunk responses. Cancel downloaded nothing. The retry skipped one verified object, resumed another at 1 MiB and used the mirror after two injected resets on the third. The unmodified 0.6.6 installer and service preserved the language, two test pairings and one unread notification. The post-upgrade notice appeared. Cancelling offline unpair kept the row, confirming removed only the selected test record.
- The same verified candidate archive temporarily replaced the 0.6.5 app on the hardware Mac. Both real pairings, all four notifications and the language survived handoff. Both English and Chinese bell help searches found the pairing and update topics, showed the empty state and recovered after clearing the search. CLI topic 06 opened in both languages. The initial summary preceded BLE reconnection and showed a connection prompt for the already paired Passport. Reopening Settings → Check device firmware after reconnection showed both models up to date.
- On Waveshare 0.3.38, unpairing from the bell rejected further delivery while the Passport remained connected. The service requested a fresh pairing over USB. Device confirmation rotated the key, verified USB and restored BLE delivery. The tester saw the targeted connection notification.
- With Passport 0.3.53 as the only USB board, the firmware check again showed both versions current. Unpairing stopped delivery to Passport and kept Waveshare online. An expired first pairing request left the board available in Continue pairing. The retry and physical confirmation created a new key, verified USB and reconnected over BLE. The service reported one targeted BLE delivery.
- After restoring the official 0.6.5 app and service, both boards reconnected over BLE with their new keys. All four original inbox records, the language, hook configuration and prior upgrade notice marker were preserved. The test app and temporary update site were removed.
- During the subsequent production rollout, a Codex hook trust dialog on one Mac blocked manual update feedback until dismissed. The bell then confirmed 0.6.6 was current.

## Unreleased · Online and offline unpairing

The bell can revoke an AI Passport or Waveshare pairing from this Mac. Both languages passed menu checks. Isolated tests cover active USB, offline removal, late radio approvals, last-device removal, persistence and fresh USB confirmation. Those isolated checks used test pairings.

## Production follow-up · 0.6.5

The public 0.6.4 → 0.6.5 bell update completed on two Macs. One Mac first returned from a candidate to its signed 0.6.4 backup. Both had two pairings before and after, unchanged config and language, the correct main revision and no repeat update. The Mac with both boards reconnected over BLE and retained all four inbox items. The second inbox was empty throughout.

## Unreleased · System proxy for package downloads

The Mac installer uses system network settings by default. The native transfer helper downloaded the published 0.6.5 manifest and four chunks through a local proxy. The 29,358,080-byte archive matched the release digest. A first trial with a 30-second idle timeout stalled. Large transfers now allow 120 seconds of inactivity. Signed service chunks get two attempts per Cloudflare hostname, followed by a digest-pinned official archive only on failure of both. Other downloads retain three attempts.

The production Pages mirror returned the same manifest and installer as the primary. A local cache seeded with three complete objects and all but 10 KiB of the last object needed one request to reproduce the published digest. Offline tests cover cancellation, incorrect Content-Range, full responses, interrupted restarts, corrupt backups and redirect rejection. No production changes were made.

## SmartReminder 0.6.5 build 52 · 2026-12-17 · Release preparation

The release branch combines the menu responsiveness, About, public installation, networking, approval routing and board input changes. The Mac tar has digest prefix `a75d43c4bb48`. Both firmware ZIPs and the main tar use SmartReminder. The legacy tar is identical.

- The signed production feed, GitHub assets, installer, ordered chunks and both firmware repair sets passed anonymous checks for 0.6.4. On an Apple silicon Mac, a separate 0.6.3 installation found the public 0.6.4 update. Later retained the running menu and service. Reopening the preview and installing replaced both processes and displayed the new features.
- For 0.6.4 → 0.6.5 the 0.6.4 test menu used a temporary signing key, local metadata and local chunk transport. The service and installer ran on the Mac. Later fetched no chunks. The second attempt verified all four chunks, replaced the menu and service and showed the bilingual catalog's selected Chinese summary. Both upgrades preserved the test configuration, two offline pairing records, both notification IDs and their unread count. No public 0.6.5 feed was deployed.
- The assembled update, checked-out installer, archive and installed helpers matched. Source, extracted archive and pinned download installs passed on macOS with fixture transport and launch in the parity test. Both packaged CLI languages passed topic 06. An offscreen AppKit check loaded the installed English and Chinese resources, found ten topics, cleared a failed search, selected Updates, copied text to a private pasteboard and opened Pairing. In the installed bell we opened Help and About in both languages, selected topic 08 from ten entries, confirmed version 0.6.5 and restored Chinese. The temporary processes were closed. The daily daemon, desktop bridge and both physical boards stayed online. The Mac menu, setup, scheduling, migration, failed-launch rollback and both firmware builds passed locally. The six firmware binaries match those used in the earlier bell-driven hardware tests below.
- Release gates still include GitHub PR checks, a reviewed commit and validation of the live signed distribution after rollout. The two actual board updates used the earlier approval candidate. They were not repeated on the combined host. The public updater on 0.6.4 remains unchanged until release.

## 2026-12-17 · Codex approval routing (unreleased)

The permission hook defers to automatic review. The bell checks for a live desktop bridge and explicitly passes its launch path on a confirmed restart. Synthetic tests cover the native prompt, bell, two simultaneous boards and delayed answers.

Local acceptance on macOS used the candidate archive installer from 0.6.4 to 0.6.5, with the approval key changes included. The installed menu and daemon took over, preserved the signing identity, settings, both pairings, two notifications and hook definitions, and displayed the upgrade notes. The pre-prompt hook stopped creating device requests during automatic review. No public update was published.

An isolated ephemeral client used the bundled Codex App Server, a loopback model fixture, the installed bridge and the real menu and Waveshare. A client refusal cancelled the device request. A device approval completed the print command once. A refusal from the bell closed the native request and restored the device summary. Zero pending requests remained.

With AI Passport 0.3.53 and Waveshare 0.3.38 simultaneously connected over BLE, the 0.6.5 service and native App Server test client verified one Passport approval, a Waveshare denial, a Passport denial and a handoff. Each ID had one device decision. Two queued requests advanced together without a carried-over press approving the second. Both boards cleared the handed-off request while the native request stayed open until the client declined it. Zero pending requests remained.

After restarting ChatGPT, we tested three print-only requests in a separate Codex desktop conversation with manual review enabled. The Codex window and both boards showed the same requests for the first two tests. One short press on Passport approved the first command, which ran once and cleared all three prompts. Rejecting the second in the Codex window cleared both boards without executing or retrying the command. The bridge recorded a Waveshare approval for the third command, which ran once. We restored automatic review and confirmed that the bridge was running, both boards were connected and no requests were pending.

The service upgrade checks above used a separate installation. The daily installation and its live pairings were left in place.

## 2026-12-17 · Approval keys (unreleased)

Both firmware targets highlight middle while pressed on a request. Passport keeps 40 ms press debounce and 120 ms rearming, with 55 ms release debounce for the middle key on requests. Waveshare requires a fresh PWR down edge plus short-press interrupt, or a short in-place touch. The reported missed tap did not recur in these checks. The original press timing remains unknown.

Local acceptance with the 0.6.5 candidate used the bell’s Settings → Check device firmware flow on Waveshare ESP32-S3 Touch AMOLED 2.16 from 0.3.37 to 0.3.38. USB and BLE confirmed the target version and the existing pairing. The user verified the connection notification, blue border, ignored long touch and slide-off, and single PWR tap. Codex App Server received one approval. The bell’s refusal of the next test cleared the card.

AI Passport upgraded from 0.3.52 to 0.3.53 through the same 0.6.5 bell while Waveshare stayed online over BLE. USB and BLE reported the new version, the pairing configuration was unchanged and the user confirmed the targeted notification and blue press outline. Holding middle did not approve. One short tap submitted once. While Passport middle was held, a Waveshare touch denial advanced both boards to the next request. Releasing middle kept that request pending until Passport left denied it. Passport right returned a separate request to Codex without granting permission. Both boards cleared the cards and the final pending count was zero.

## Unreleased — Public installation and update checks

The candidate includes a local prerequisites check, firmware validation without Python, bounded download retries and firmware repair by hash for installs without Git metadata. The bell, setup guide and terminal identify failing download hosts without displaying signed URLs. A macOS job compares three installation paths against the packaged artifact. Both Mac architectures are checked for the pinned tsnet SDK, OS minimum and system libraries. Installed helpers get an offline launch probe. The Hub menu distinguishes local component, authentication and connectivity failures. See the combined build verification above. GitHub PR checks and publication are pending.

Local validation on Apple silicon covered the three install paths, including a simulated pinned download with the real package. The installed helpers detected an unreachable hub.teneva.ai through a local proxy. The Intel helper passed the same connection failure test under Rosetta. The isolated service reported a missing helper to the authenticated menu and cleared the issue at logout. Native Intel hardware remains unverified.

### Two-Mac discovery follow-up · f416e89b165e

The embedded service probes when the listener or peer set becomes ready. Missing identity proofs retry after 0.75, 1.5, 3 and 5 seconds. A changed peer set cancels stale checks. Successful peers retain the normal cache and every notification still requires authentication.

Two Apple silicon Macs using Node 20 and 22 ran the isolated candidate with system Tailscale access restricted. The online count converged in 8.7 s at first connection and in 5.7 s and 13.4 s after the second Mac rejoined. The two departures took 7.1 s and 1.4 s. Six notifications arrived exactly once with matching IDs, and clearing on the receiving Mac synchronized each time. Delivery checks took 0.06–0.15 s. Both sessions were revoked. The Node 25 Mac was offline. The same two Macs on the prior candidate took 31.9 s initially and 30.2 s and 34.7 s on rejoin. These are individual samples including network and polling delay.

### Live Mac networking · 2026-12-17

Three Apple silicon Macs ran isolated headless installs of candidate archive `87c95855968a` with Node.js 20, 22 and 25. The production Hub coordinated a dedicated test account. The test harness supplied the session through the normal local socket. The sandbox blocked access to the system Tailscale app, CLI, daemon socket and direct TCP connections to port 47323. Each service used the bundled smart-mesh Unix sockets and an address distinct from the system interfaces. The system VPN stayed active for SSH.

All three pairs passed in both directions. Each Mac also sent one notification to both peers. Across nine sends, all twelve remote inbox deliveries had the expected ID, with one copy per recipient. Clearing each notification on a receiving Mac removed it from every participating inbox. Measured delivery checks took 0.10–0.29 seconds. All Macs agreed on the online count after 38.9 seconds for the first pair, 30.1 seconds when the third joined and 38.1 seconds after a node left and rejoined. Investigate the delay before changing discovery or retry behavior. All test sessions were revoked and both test runs left zero registered devices and zero control nodes. This check did not exercise GUI sign-in or hardware upgrades.

## Unreleased — About in the bell menu

Settings → About (设置 → 关于) shows the installed version, change summary and firmware requirements. About stays last in Settings, directly below Check for updates when that action is in Settings. The one-time notice after an upgrade keeps its original title. Both views retain the device firmware check.

## 2026-12-17 — Published 0.6.4 upgrade checks and menu responsiveness

Two Macs upgraded from 0.6.1 to 0.6.4 through the bell. Both retained their configuration and pairings and switched between English and Simplified Chinese. The first retained all six notification IDs, with the unread count changing from two to zero before the test notification. The cause is unconfirmed. The second retained both notification IDs and both unread flags. The first Mac updated AI Passport from 0.3.51 to 0.3.52 and Waveshare from 0.3.36 to 0.3.37 through the bell. Both reconnected and passed language switching on the devices.

On the second Mac, repeated samples of the unresponsive 0.6.1 menu showed the main thread waiting for CoreWLAN to return the SSID. Restarting only the menu restored update discovery. After installation, a manual check reported 0.6.4 as current.

The development branch moves the association read off the main thread and allows one outstanding read. Both menu languages passed a simulated stall, repeated polls and network changes. This fix is outside the published 0.6.4 build and still needs a real sleep and wake test.

## 0.6.4 candidate · 2026-12-16

English-first documentation, persistent Mac and device languages, automated PR checks, draft packaging and public download verification. Firmware targets are AI Passport 0.3.52 and Waveshare 0.3.37. Pending before merge are a normal service update on a real Mac and both physical upgrades through the bell, including portrait, landscape and touch checks in both languages.

## 0.6.3 release preparation — 2026-12-16

Rebuilt the install archive from the PR branch after both hardware runs. The package SHA-256 begins with `523caac8ba52`. Migration tests passed with isolated downloads and simulated app launch. A separate handoff between the real 0.6.1 and 0.6.3 daemons retained all six synthetic notification IDs and exactly three unread flags with device transports disabled. The earlier read-state difference with connected hardware remains unexplained.

Before switching the update service, verified the public archive manifest, four chunks, complete tar, installer and six firmware files against the retained 0.6.1 site. Keep that release directory and all old chunks when publishing. Verify public updates with both client generations after publication.

## 0.6.3 hardware acceptance — 2026-12-16

The candidate retains the unreleased Waveshare 0.3.36 and Passport 0.3.51 versions. Both builds put power at the right of the host row.

### Passport

- Backed up the attached board’s factory application partition and verified it against flash. The partition spans `0x10000` to `0x800000` (exclusive). The 3 MiB figure in earlier testing was the application budget. Through the temporary 0.6.3 menu (`523caac8ba52`), updated one authenticated Passport from 0.3.50 to 0.3.51. The service wrote 3,118,432 bytes at `0x10000` and verified the hash. USB and BLE reconnected with the expected firmware, pairing, font self-test, voice streaming and message history capabilities.
- The board reported no percentage before the upgrade. On 0.3.51 the tester saw the USB icon and `--%`. A RAM diagnostic found all 80 CW2017 profile bytes blank, the update flag clear, about 4.15 V and invalid SOC. The cause of the profile loss is unknown.
- With the owner's approval, restored the previously verified Wanli profile on this board alone after rechecking identity and blank status. Verified all 80 bytes and the update flag. A separate read after restart yielded five samples at 97.37% and about 4.145 V. The public firmware remained unchanged. The tester confirmed USB, battery and 97% on both the landscape home screen and a BLE test card. Long-term retention after loss of battery power and charge accuracy remain unverified.
- The tester confirmed opening details, returning to the list and home, navigating settings and reopening notifications. Five native tests passed for the gauge, keys, menu, history and voice controls. Voice recording was outside this run.
- All six notifications were present after switching to the candidate, but the read-state comparison differed and all six appeared read. A displayed card can become read after two seconds. The exact cause was not isolated. Restoring the installed 0.6.1 service preserved the candidate's six IDs and read states, pairing records and preference. Verified both BLE connections, Passport USB authentication, 97% on both links and the Tailnet listener.

### Waveshare

- Verified one authenticated Waveshare 0.3.35 over USB. The application partition backup matched the chip and differed from another preview carrying the same version. Retain the device backup for recovery. The bootloader, partition table and boot_app0 matched the candidate.
- Used the temporary 0.6.3 menu to update Waveshare to 0.3.36. The same paired board returned on authenticated USB and BLE, passed the font self-test and reported charging. The tester confirmed the percentage and green lightning bolt on the host row. Wi-Fi was not tested.
- The temporary daemon enabled voice only for Waveshare in memory. The first test thread had an active Codex writer and received no turn. A second existing thread received one 3.84-second clip and one 27.92-second clip. Each added exactly one turn. The long clip measured 111,680 bytes of ADPCM on the board and 27.92 seconds in the stored WAV. The response included the final number. The release timing is uncertain. The 30-second limit remains unverified on this board.
- Restored the installed 0.6.1 menu and daemon. Verified the original pairing records, voice preference, all six notification IDs and read states, BLE on both boards, authenticated USB on Waveshare and the Tailnet listener. The installed version does not enable local voice replies.
- The tested menu package digest began with `1ac7f340f15b`. The follow-up candidate (`523caac8ba52`) maps an active writer at resume to the busy hint. Its regression test checks that the service does not start a turn. This change was tested in software only. All 131 Node tests passed. Both device builds, 15 native C++ programs, font rendering, Swift updates, bilingual AppKit fixtures and isolated migration passed before the busy hint change.

### Final acceptance follow-up

- A real, isolated 0.6.2 menu and daemon used the 0.6.3 installer with local substitutes for the network downloads. Verified the pre-install summary and Later, then Install Update. Launch Services opened the replacement app, the new daemon reported 0.6.3 and the bilingual package showed the Chinese post-upgrade summary. The isolated configuration was unchanged. Public discovery must be verified after publishing.
- The tester verified touch alignment after rotating Waveshare and returned to landscape. Two initial approval tests on host 0.6.1 both returned allow. With the physical positions called out, the right key and the on-screen handoff both returned skip, and left returned deny. Repeating the original middle-then-right sequence on host 0.6.3 returned allow then skip over BLE. The initial result did not recur and its cause was not established.
- Sliding off the touchscreen recording control cancelled without adding a turn. Physical right-key recording reached 120,000 ADPCM bytes (30 seconds). The existing conversation was held by the desktop process, the device displayed the busy hint, and no audio turn was added. The longest clip verified inside a Waveshare destination conversation remains 27.92 seconds. The temporary voice test was restricted to one board and one existing test thread. The installed service, pairing, notification state, BLE and Tailnet listener were restored.
- The release package and both independent firmware bundles passed checksum verification. The final release checks passed for 131 Node tests, 15 native firmware tests, bilingual AppKit menus and migration.

## 0.6.3 build 50 release candidate before hardware acceptance — 2026-12-16

[Release notes in both languages](release-0.6.3.md) · [Feature acceptance criteria](product.md) · [Upgrade checks](smartreminder-migration.md)

- [Help and release review](release-checklist.md) cover ten topics in each language. Offline Help is accessible from the bell during a service outage. The setup guide opens pairing instructions, and a local firmware check with no paired device offers setup. The AppKit fixture detected two physical USB attachments and exercised simulated setup states. CLI output for all 20 topic translations matched the Git-tracked manuals in the archive.
- The live 0.6.1 archive signature, four chunks, installer and six firmware downloads matched the original release. The original AgentReminder 0.5.46 update checker and the candidate checker skipped this archive and produced identical installer arguments against a separate ephemeral-key 0.6.3 test site. Both firmware repair packages were restored into a temporary folder. This checked the 0.5.46 client code path without installing or publishing a new app.
- Mac upgrades show bilingual changes before replacement and once the matching service responds. Settings can reopen the summary and check firmware offline. A paired firmware write now waits for the same device, model and exact version to return over USB.
- The revised candidate bundles Passport 0.3.51 and Waveshare 0.3.36. Both show “进入详情可回复” for eligible local cards. Waveshare now shares the ten-card history, automatic read state, five settings, confirmation layout and local voice protocol. The wizard accounts for the old Waveshare right-button confirmation through 0.3.35.
- Passed 131 Node tests, 15 native C++ tests, both PlatformIO builds, packed font checks with both text sizes, Swift update and setup checks and bilingual AppKit fixtures. The first draft archive reproduced with digest prefix `8f04c16e6121`. Both firmware manifests and all 20 packaged help topics matched the working tree. Isolated migration exercised original 0.6.1 and 0.6.2 update checkers, a test-key Pages feed, simulated download and launch, rollback and the 0.6.2 upgrade.
- A local LVGL harness used simulated input, audio and acknowledgements. On Waveshare it exercised touch wake, all three approval actions, rotation, disabling details, automatic and immediate reads, and a single commit on release. On Passport it checked portrait and landscape hints, both text sizes and offline/read-only states. The two attached devices still reported Passport 0.3.50 and Waveshare 0.3.35 during inspection. Check real touch alignment, PWR short press, audio levels, a full clip and one reply to the original thread on Waveshare before release.
- Remaining release checks include a live menu upgrade with both prompts, a paired USB upgrade from older firmware and confirmation after reboot. Verify a release built from the final commit and its published signed feed before announcing availability. This candidate has not been published. No device was flashed during this check.

## 0.6.3 scope — 2026-12-16

Ship voice replies for local Codex completions on the paired Mac. Cross-computer voice moves to the following release. The menu omits the peer switch, the service ignores old peer consent and peer cards use the existing read-only hint. Remote voice testing and cleanup verification on the offline Mac are deferred follow-up items. They do not block the local-only release. Cross-computer notifications and approval policy stay in scope.

## Legacy USB firmware guidance — 2026-12-16

Paired pre-Wi-Fi Passports can open a guided upgrade from the device row, update results or setup guide. The guide waits for authenticated Bluetooth, requires confirmation and checks the version reported after restart. Simulated 0.3.21, mismatch, incompatible partition and bilingual AppKit checks passed. Released 0.6.2 (49). Restored the local Passport from preview 0.3.37 to public 0.3.33. USB authentication and BLE reconnection passed. Physical 0.3.21 migration remains pending.

## AI Passport controls — 2026-12-16

Passport 0.3.50 and the temporary local service support hold-to-talk for up to 30 seconds. Updated the service first, retained both menu entries and paired devices, then wrote only the Passport app partition. Verified the image hash, font self-test, landscape setting, USB pairing, BLE reconnection, streaming negotiation and a targeted BLE test render. No public release, Waveshare update or installed remote service change.

128 Node tests, ten native firmware tests, Swift checks, both menu languages, font checks and package validation passed. The native encoder and Mac decoder produced a 30-second WAV from a synthetic tone. LVGL simulations exercised both orientations, the full interval, one final commit on release, short and silent input, ADC errors, buffer overflow and approval interruption. Isolated processes on two Macs sent two 30-second synthetic clips over an existing Tailnet to the same simulated destination. Dropping one response led to a status check without re-upload. The revoked request was rejected. This did not test 30 seconds of physical microphone capture over BLE, actual Codex model acceptance or live remote enrollment.

### Voice acceptance on Passport 0.3.50

The paired Passport recorded 3.616, 11.08 and 30 seconds. Each release added exactly one audio input and one completed turn to the original Codex test conversation. The full-length capture reached 120,000 encoded bytes and 240,000 decoded samples. The speaker continued through the hard stop. The last requested digits were absent from the stored waveform. A separate 30-second synthetic recording with spoken markers near the beginning, middle and end returned all three markers. Short, silent, cancelled and duplicate submissions were rejected in the host harness.

An isolated pair of SmartReminder processes on the existing private Tailnet tested the remote Mac's installed Codex against a dedicated, previously initialized conversation. Its app-server reported text and image input only. The receiver got `unsupported` and the conversation stayed unchanged. Revoking the test grant blocked the next upload at preflight. The installed SmartReminder 0.6.1 service and account settings were left in place. Live Teneva enrollment and a physical Passport reply to the remote Mac remain separate checks.

The follow-up SSH transfer of an audio-capable Codex to the remote Mac timed out before verification or execution. The first partial transfer was cleaned up. The second transfer used a private temporary directory with an exit handler and timeout, but its removal has not been confirmed. Verify cleanup and remote connectivity before resuming the existing test conversation. No successful remote audio turn has been demonstrated yet.

### Earlier Passport previews

Preview 0.3.49 ran on the paired Passport. Updated the temporary Mac service first and checked the inbox handoff, then wrote only the Passport application partition. The installed Mac app, stored opt-in, pairing, three grouped messages and orientation were preserved. The write hash and font self-test passed. USB and BLE reported the new firmware, ten-card history and session reply support. A single-board connection test triggered the render log over BLE without changing the Mac inbox.

The earlier preview supported local and remote replies to previous cards, repeated confirmations and recovery of trusted mappings across restarts. Remote replies in that preview required a fresh opt-in on both computers and authorization for the receiving Mac. The second Mac ran 0.6.1 without SmartReminder networking configured. Its installation and account were left unchanged. The local preview enables voice for the test Passport only. Cross-computer voice remains off in the live services.

Two isolated services on separate Macs used the existing private Tailnet with synthetic six-second recordings, a controlled authorization response and a simulated Codex destination. Two confirmations from the older of two notifications reached the same simulated thread. Dropping the first successful response recovered the receipt without another upload. Revocation blocked a third submission. This did not exercise the live Teneva enrollment, a physical microphone reply or a real Codex turn on this revision.

127 Node tests, Swift device and upgrade checks, bilingual AppKit menu checks, nine firmware unit tests, font and layout checks, LVGL simulations for both orientations and local package checks passed. No public release or Waveshare update.

Preview 0.3.48 ran on the paired Passport with a temporary Mac service. The board keeps ten messages by UUID. Home opens the newest unread card or the newest card if all have been read. A two-second preview or opening Details marks the message read in place. The separate open count and hold-to-read action are gone. The Mac menu still groups conversations. Old messages already collapsed by a previous host cannot be restored.

Application-only write and hash verification passed. Authenticated USB and BLE reported 0.3.48 with ten-card per-ID history. The Mac inbox, paired devices and landscape orientation were preserved. The font self-test passed. LVGL simulation covered twelve turns in one conversation, both orientations, 1,999 and 2,000 ms, quick skips, interruptions, immediate detail reads, reply controls, silent replay and all-read fallback. Nine native firmware tests, font checks, Swift upgrade and device tests and 125 Node tests passed. Physical button timing and the ten-message display still need user observation. No public release or Waveshare change.

Preview 0.3.47 added automatic display of live arrivals and a light blue count of unopened notifications. Approval and voice flows defer the switch until they finish.

A targeted Bluetooth test on 0.3.46 triggered the board's card render log and left the Mac inbox unchanged. The follow-up 0.3.47 application write verified, and USB authentication, font self-test, landscape orientation, BLE reconnection and the existing unread inbox count were confirmed. LVGL simulation checked zero, one and ten, both orientations, silent replay, duplicate arrivals, deferred display, and the distinction between opening and marking read. Seven targeted native firmware tests, font checks, Swift version and guide checks and 123 Node tests passed. Color and readability on the actual display await user feedback. No public release or Waveshare update.

Flashed local preview 0.3.45 to the Passport application partition. Verified the write hash, pairing, font self-test, landscape setting and history capacity of ten over USB and BLE. The temporary Mac service now supports synchronized read state and quiet history replay. Saved voice preferences and pairings were preserved. The installed app and Waveshare firmware remain unchanged.

Settings is now on Home only. Notifications opens the ten latest grouped cards, including read cards. LVGL simulation covered both orientations, eleven arrivals, silent replay, read status, disabled details and a simulated original-thread reply after marking read. All 123 host tests, Swift device and update checks, Passport build, font checks and native button and history tests passed. The physical inbox was empty, so on-device read synchronization and reply from a read card still need a live notification. No public release.

Local preview 0.3.44 was flashed to the paired Passport application partition. The write hash, USB authentication, font self-test and BLE reconnection passed. Landscape and the unread card were preserved. Middle opens Settings from Idle or Notifications. Left opens and closes a card, right advances and all settings are changed on the Settings screen. Removed the left hold. Approval and pairing taps are unchanged.

Both board builds, font checks, all 12 native firmware tests, 121 Node tests and Swift device and update checks passed. A local LVGL simulation exercised both orientations, page navigation, the disabled details path, wake, cancel, replacement during dismissal and simulated recording and review. The button feel and on-device reading experience still need a physical check. No new Codex conversation or public release was created.

Flashed local preview 0.3.43 over 0.3.42 on the paired Passport. The application write verified, USB authentication and boot font checks passed, and BLE reconnected in landscape. The inbox retained all three unread cards. Settings now uses 调整 / 下一条 / 返回. The five saved items include 显示详情 and a 15/30/60-second screen timeout. With details off, the list offers confirmed clearing and suppresses voice. The 12 native firmware tests, font checks and both board builds passed. A local LVGL run with simulated buttons exercised both orientations, wake, approval interruption, card replacement during confirmation and disabling and restoring details. Physical button feel and layout still need user verification.

Flashed preview 0.3.42 to the Passport app partition. Verified USB pairing, boot font checks, BLE reconnection and preserved landscape orientation. The list uses 下一条. Fixed hints follow the button edge in both orientations. The idle screen and Settings share volume, rotation and persistent 21/24 px text controls. Native button tests and host glyph rendering checks passed. Physical layout and size toggling need user verification.

## Codex voice replies — 2026-12-16

The two microphone test threads were created explicitly by the integration fixtures. Local records placed the recorded reply in the original thread. Mock app-server tests now check the complete request sequence for missing, mismatched, busy and changed threads, unsuccessful resumes and interrupted sends. Notification delivery, replay and dismissal do not submit any Codex input.

Local, opt-in preview. After the legacy upgrade checks, flashed the connected Passport from public 0.3.33 to preview 0.3.38 using the application partition only. Verified the image, USB pairing and BLE reconnection. The board now has visible settings, read-only card labels and a pointer to an available voice card. With the isolated USB host, a forced 40-second timeout disabled the card and the next authenticated hello restored its voice offer. The follow-up 0.3.39 app was flashed and verified over paired USB and BLE. The top detail key now always shows Reply, Settings is on the list and clearing a card requires confirmation. Labels and key actions share their mappings, including the approval and question screens.

A temporary local service enabled voice for the test Passport in memory. The installed 0.6.1 client, persistent voice preference, device pairings and existing inbox were preserved. The account network resumed listening. A real read-only Codex task triggered the installed completion hook. The inbox retained the exact thread ID and the Passport reported an eligible card over the normal BLE delivery path. On 0.3.39, two confirmed hardware uploads reached the Mac but were silent. The ES8311 ADC interface still had the playback mute bit set. Passport 0.3.40 enables the ADC output only for recording, displays input level and checks for silence before upload. Verified the 0.3.40 app write, USB authentication, BLE reconnection and physical capture. A 2.39-second clip reached the original test thread via BLE and Codex produced a second completed turn. A follow-up fix allows a new completion card to offer Reply before the previous app-server turn finishes closing, while rejecting overlapping uploads.

Simulated frames with synthetic Mandarin audio reached an isolated Codex thread using the bundled ChatGPT runtime. The standalone CLI accepted the audio shape but failed the listening test. Older cards imported at service handoff are read-only. No public voice release.

## Device notification details

Waveshare 0.3.35 and Passport 0.3.49 include a reader for detail text supplied by the host. Viewing or leaving a card preserves it. The voice builds are local.

## Update service

Cloudflare Pages serves the original 0.6.1 archive at updates.teneva.ai. Verified the production signature, installer and six firmware files. Both Macs independently downloaded all four chunks and reproduced the original archive digest. The next client uses signed metadata and retries failed chunks. Client changes remain local and unreleased. Existing clients still require the GitHub bridge. Release instructions are in [the migration guide](smartreminder-migration.md).

## SmartReminder 0.6.1

The 0.6.1 release adds optional Teneva networking to the public 0.6.0 build. The firmware versions are unchanged. The 113 client tests, bilingual menu checks and update checks passed. Published v0.6.1 at 1c9e303. Verified all four attachment digests, the public tag and the latest release. Both physical Macs upgraded through the installed revisions’ Swift update checks and installer routines. One followed 0.5.43 → 0.5.45 → 0.6.1 and the other 0.5.45 → 0.6.1. Both running daemons and signed applications matched the release. The existing configuration hashes were unchanged.

One slow connection exceeded the 120-second download limit. The checksum rejected the incomplete retry. A process-local retry with an extended timeout and file-backed download succeeded. Improve slow-download handling in a future installer.

An isolated account on the two Macs verified bidirectional notifications, join approval on and off, directional approval grants, denial, revocation, reconnect after helper restart, remote removal and key rotation. Tests used installed modules with simulated endpoints. Both test sessions ended. Sleep/wake and physical hardware interaction were outside this run.

## Inherited AgentReminder work

- Install app updates directly from the menu bar using the GitHub revision shown by the update check.

- Distinguish Codex CLI hooks from desktop approval mirroring in the menu.
  Detect native CLI installs and remember custom Codex and Claude settings directories.
- Ship a host and firmware installer that uses the same Git commit for both.
- Verify the five-minute approval deadline, physical device queue and source metadata.
- Keep one local daemon. Use a CoreBluetooth helper only for a paired macOS device and the Codex bridge only for the desktop session.
- Provide Chinese and English setup and removal instructions.
- Route supported human-input events to the shared device queue with an explicit desktop handoff.

USB and macOS Bluetooth have passed a physical device round trip. Codex desktop command approvals, physical queue counts, two-choice rendering and desktop handoff have been exercised. A logged-in Claude session, a real dsh profile, Linux hardware, and managed cloud approvals remain outside the verified matrix.

Host v0.4.4 and firmware v0.3.5 add receipt times and group completion cards
by host, project, and conversation. The new firmware was flashed and connected
over USB and Bluetooth. Visual layout and physical controls in this build
still await manual confirmation.

The multi-host branch adds automatic Tailnet discovery and peer fan-out to the
daemon. Integration tests cover three daemons with simulated device links.
Two Macs discovered each other without configured addresses and sent a test
notification and approval to physical devices over USB and Bluetooth. Approving
on the USB device cleared the same card on the Bluetooth device, as confirmed
on its screen.

The macOS installer places the signed bundle in the user’s Applications folder
and opens it through Launch Services. The bell starts or connects to the local
daemon. The menu offers a local test notification and optional Codex Desktop
approval setup. On a Mac with two
paired boards, the menu showed two unread notifications and one pending
approval. Opening a notification reduced the unread count to one, and settling
the approval on a board cleared the pending count. Re-pairing the Waveshare
through the menu saved its new key and authenticated a Bluetooth reconnect. The
Passport enrollment was retained.

Menu bar v0.5.2 was installed and tested on the Mac. The completion entry showed
the host, project, conversation, and completion status. Clearing only
notifications left the pending approval in place. Clearing both reset the two
counts, withdrew the card from the physical device, and returned the approval
to its originating client.

Dismissed notifications now clear by card ID across boards and Mac inboxes
on the same host or Tailnet group. This keeps newer cards from the same
conversation visible and lets reconnecting boards catch up on recent clears.

The macOS daemon defaults to preventing idle sleep while retaining normal
display sleep. The bell remembers an explicit off preference, and the
assertion follows the daemon's lifetime.

The bell participates in the same approval queue as devices and Tailnet peers.
It can keep an approval open through a board disconnect. Codex Desktop
resolution removes the card from the bell and connected devices.
Reconnecting Bluetooth boards receive those outstanding approvals and up to
20 unread notifications from the current inbox.

The Agent integrations menu shows Codex Desktop approvals alongside the hook
integrations, with shared status labels and enable/disable controls. Changing
the Codex setting offers to reopen ChatGPT now or later.
Codex Desktop can be discovered through macOS or selected from the menu.
The installer retains the Claude executable found on the shell's PATH so
menu setup can detect hook support after login.

The Tailnet service menu provides separate Initialize, Join, and View shared
key actions. The installer can open Initialize with `--init-tailnet`. A Mac
already in a group can view and copy its saved key. Two isolated daemons
exercise group setup and preserve their inboxes and service processes.

The installer and menu support WorkBuddy Desktop. Its Stop hook forwards
completion, and a command safety audit event produces a reminder to confirm
in WorkBuddy. The menu switch controls both paths independently of other agents.
WorkBuddy 5.11.3 on macOS delivered both cards to a physical AI Passport.

The SmartReminder login item now restores Codex Dock configuration and
removes the legacy shell LaunchAgent managed by the app during migration.
The migration and restoration of the GUI environment were verified on the Mac.

The menu notification list retains the latest entry and receipt time per host,
project, and conversation. Unread counts and clear actions use the displayed
entries. Clearing an older snapshot cannot clear a replacement notification.

The menu bar uses one entry for firmware setup and updates. Waveshare can be
flashed before it can pair, while Passport requires its compatible factory
partition layout. The installer verifies both firmware sets. The daemon keeps
its inbox and releases the USB port until the flasher exits.

See [Chinese setup](../README.zh.md), [English setup](../README.md), [protocol](protocol.md), and [progress](progress.md).

The FoloToy branch adds AI Passport community-play and application-only images.
On a Passport with identities and assets adjacent to the factory app, the
application-only install kept the original partition table, NVS and assets
byte-for-byte before boot. The board booted, passed its font self-test and
accepted USB traffic. Passport firmware v0.3.6 puts key hints along the right
edge at the three side-key positions. The layout coordinates were checked with
LVGL and the new firmware passed its USB handshake. The center side key
confirmed USB enrollment. With USB disabled in the test daemon, the Passport
reconnected over Bluetooth after a daemon restart, returned an approval
and displayed the completion notice.
See [FoloToy feasibility](folotoy-feasibility.md).

Passport v0.3.13 adds a short doorbell chime for new cards with steady screen brightness.
Holding the lower right button on the idle or notification screen toggles the chime
and saves the setting to device storage.

Passport v0.3.14 adds landscape. Holding the middle button rotates the current
screen. Landscape puts the three action labels along the top edge, and the
selected orientation is saved on the device. On the Passport, the landscape
approval labels lined up with the physical buttons and a short middle press
approved the test card. After a restart, USB and Bluetooth reported landscape.

Passport v0.3.15 uses the landscape idle screen width for the host and parallel
Bluetooth and USB status. Its two-note alert is about 0.1 seconds long.

Passport v0.3.16 displays sound state on the landscape idle and notification
screens. A silent playback test was clean. On the device, the former
98 ms tone took 638 ms to synthesize and feed through I2S. The new 72 ms single
tone is synthesized before I2S starts, and its peak PCM level is 3 dB higher
than the single-tone sample played during the audition.

Passport v0.3.17 places sound state below the two connection indicators on the
landscape idle screen and moves the content up to keep the final line visible.
The device reported 87 ms for PCM output including the drain wait. The listener
confirmed both a complete status line and clean sound.

Passport v0.3.18 centers the landscape idle footer and raises the alert's PCM
level by 6 dB while retaining headroom.

Passport v0.3.19 aligns the landscape idle footer with the host name at the left.

Passport v0.3.20 gives the host and project separate full-width lines on
landscape cards.

The installer accepts `--flash --board folotoy-passport`. It stages the Passport
package from the same revision as the host, validates the existing partition
layout, and writes only the factory application. Uninstall removes the staged
images and keeps pairing data.

Host v0.4.5 keeps multiple enrollments in one daemon. Automated tests cover
two paired boards receiving the same message and the first decision clearing
both cards. Passport has also reconnected to this version of the main daemon.

Waveshare uses the shared ES8311 chime for new cards and controls its
onboard speaker amplifier during playback. The listener heard v0.3.7 in an
isolated USB test. Waveshare v0.3.8 keeps the 80 ms amplifier wake delay and
uses a quieter 140 ms cue with a gentler envelope. The board reconnected over
USB and Bluetooth and reported playback for both isolated USB test cards.
Waveshare v0.3.9 lowers the PCM peak by about 3 dB while retaining the cue
length and envelope. It was flashed and logged one isolated USB playback.
Waveshare v0.3.10 halves the PCM amplitude again and passes an isolated USB
playback test.
Waveshare v0.3.12 uses two 40 ms tones separated by 120 ms. The first tone
starts after 70 ms of silence following DAC unmute. The listener heard both
tones during an isolated USB test.
Waveshare v0.3.13 reduces each tone to 30 ms and its PCM peak by about 2 dB.
An isolated USB test logged playback on the board.
Waveshare v0.3.15 reduces the PCM peak to 1500 after a further volume
reduction, keeps the two 30 ms tones and passes an isolated USB playback test.
The listener approved this cue after a Waveshare-only replay.

Waveshare v0.3.16 shares the Passport-style idle view, one-card notification
paging and approval reading behavior. The Waveshare touch controls and
physical keys support muting, and the device stores the sound and orientation
settings. The host suite, both firmware builds and the package checks pass.
A headless LVGL check verified paging, mute, rotation and rotated touch hit
testing. On the Waveshare board, the listener confirmed the Passport-style
idle layout and physical paging and clearing. After a single touchscreen tap
to mute, a device reboot preserved the setting. Two test notifications and
one approval rendered without an audible cue.

The Codex Hooks menu reports the desktop or CLI trust status for Stop and
PermissionRequest. Unchanged upgrades retain their original entries and
trust. A test with an isolated Codex configuration confirmed that changing
the approval timeout marks only PermissionRequest for review. A local upgrade
preserved both trusted hooks. On November 26, a real Codex completion at 21:21
reached the other Mac's menu bar and its Bluetooth-connected AI Passport
over Tailnet.

## 2026-12-14: Passport Wi-Fi pairing branch

Branch `feat/passport-wifi-priority` adds host 0.5.15 and Passport 0.3.22.
USB pairing syncs current macOS Wi-Fi and Keychain credentials, with a native
Location permission path and manual USB fallback. Passport uses authenticated
Wi-Fi and USB, omitting BLE to fit the original 3 MiB app partition. Unique
hostnames support multiple boards; Wi-Fi takes priority for cards.

Host tests cover credential reads, validation, USB acknowledgements, encrypted
TCP, transport preference, replay, installation and existing behavior. Both
firmware builds, Swift typecheck and Passport packaging pass.

The physical Passport was flashed on December 14 after saving a complete
8 MiB Flash backup and the prior host installation locally. Application-only
write verification passed. Separate device digest checks confirmed the original
partition table and the identity/assets region at 0x310000 remained unchanged.
The board rebooted into 0.3.22, passed its font check and reconnected over USB;
host 0.5.15 is installed and the board reports Bluetooth disabled. USB pairing
was confirmed on the device. The connected Mac uses WPA2-Enterprise, which
this build does not implement, and automatic password retrieval was unavailable.
Wi-Fi association, unplugged approvals and battery life remain unverified.
Prior Bluetooth acceptance records refer to earlier firmware.

## 2026-12-14: Company Wi-Fi and menu fallback delivered

Passport 0.3.23 and host/menu 0.5.18 implement the observed company network's
PEAP/MSCHAPv2 authentication with a CA chain and a Mac-accepted server leaf pin.
A separate 2.4 GHz SSID is selectable without changing the Mac's association.
The owner confirmed the enterprise login flow. Current-session metadata,
network-specific Keychain credentials and server trust were read through native
APIs; no account/password values were saved in the repository or host config.

Physical acceptance: the board associated with the company 2.4 GHz network,
reported pinMatched=true and tlsFlags=0, and established an encrypted service
connection using its USB-learned IP. The service then paused its USB transport:
a local test notification was delivered over Wi-Fi, authenticated heartbeats
continued, and the USB configuration channel was restored. The final service
stayed connected across multiple ordinary heartbeat intervals. Bluetooth stayed
off. The USB serial device was later absent while the authenticated Wi-Fi
service remained online. USB was available again in a later check.
Battery life and cold-start acceptance remain open.

The bell now includes Wi-Fi settings with device/network selection, native
secure password fields, CA/pin fallback and live association/service status.
The installed window was visually inspected. Ordinary approvals no longer block
Wi-Fi configuration; pairing/flashing still does. A bounded connection deadline,
per-socket callbacks and less aggressive kernel keepalive support recovery on
enterprise LANs. Host tests cover stalled lookups and stale socket errors.

Final host suite: 66 passed. Passport packaging, Swift compilation and package
range/hash checks pass; Waveshare's shared-code regression build is also checked.

## 2026-12-14: Automatic setup and stable completion (0.5.20)

The installed host/menu now reads available service and Mac profiles first and
asks only for missing fields. For a new enterprise network, macOS performs login
and the user's server-trust confirmation; pending setup retries discovery and
continues when authenticated trust is available. It never bypasses certificate
verification. Credentials stay in a bounded 20-minute process-memory cache;
only nonsecret network/trust metadata is persisted.

A live authenticated Wi-Fi service connection now ends setup immediately, even
when Mac credential discovery reports a missing session. The window displays a
stable completion state and stops profile reads; only explicit Change network
reopens setup. Temporary disconnection after success displays reconnection,
without restarting onboarding. Background certificate checks no longer toggle
busy controls, and late profile responses cannot overwrite completion.

Chinese and English privacy purpose resources now explain that macOS requires
Location authorization for Wi-Fi names/scanning; the app does not request location
coordinates. Both resources are included in the installed app.

The installed completion screen was inspected with the physical device connected.
First-login/certificate transitions are covered by host tests; this update did
not disconnect the working company network to repeat first-login acceptance.

Validation for 0.5.20: 73 host tests passed; Swift completion/reconnection/edit
presentation checks passed; the installer compiled the native app successfully.
Repeated native window snapshots retained the completed state, and the local
service reported version 0.5.20 with Wi-Fi as the active device transport.

## 2026-12-14: Follow Mac network changes (0.5.21)

The menu's existing two-second timer observes the current SSID and radio band,
including while the setup window is closed. An association change invalidates
loaded form secrets and any outstanding profile response. Automatic discovery
uses the current Mac network instead of a saved form target or the device's last
network; explicit user-selected targets stay scoped to that network. A live
working device connection still remains a completed setup.

Native discovery checks 2.4 GHz availability before any credential lookup. A
network seen only on 5/6 GHz gets a dedicated compatibility message and never
enters Keychain lookup. A unique matching 2.4 GHz SSID remains auto-selectable.
While the window is waiting for a compatible access point, bounded discovery
retries every 15 seconds; scan also triggers a profile refresh.

Automatic profile reads disable Keychain interaction in the isolated helper.
The helper has an independent 25-second watchdog (including synchronous native
calls), the host kills an unresponsive profile helper after 30 seconds, and the
window's request deadline is 35 seconds. Timeout has a distinct user message.
No Wi-Fi credentials are printed or persisted by this change.

Validation: the full host suite passed 75 tests; the final timeout-classification
change then passed all 10 setup tests. Swift presentation checks and installer
compilation passed. On the installed 0.5.21 app, current-network discovery returned
unsupported-band in about 2.3 seconds; the native settings window displayed the
current SSID rather than the old company SSID and its 2.4 GHz requirement.
Actual association with a newly enabled 2.4 GHz access point remains pending.

## 2026-12-14: USB-first setup with minimal interaction (0.5.22)

Each USB attachment now starts one fresh setup attempt. Unknown devices receive
one on-device pairing confirmation; the menu still supports manual pairing.
Enrolled compatible devices skip repeated pairing and re-read the current Mac
network before syncing. A replug creates a fresh attempt even if discovery for
the previous attachment is still running. Old/disconnected links cannot send or
save the new result. Manual pairing can retry a completed attempt on the same
attachment, while concurrent retries share the active operation.

If the Mac is using 2.4 GHz, available settings sync automatically. If it is
using another band, the owner chooses a 2.4 GHz SSID from the detected list;
settings are then loaded and synced without another Connect click when complete.
Only missing credentials require input. The normal window hides the single-device
selector and inferred authentication settings; technical fallback stays Advanced.
Pairing and Wi-Fi setup notices focus the affected USB device.

Validation: all 82 host tests passed, including per-attachment deduplication,
replug refresh, network choice without partial sends, stale-result rejection,
wireless/unpaired exclusion, and manual retry. Native compilation and Swift
presentation checks passed. The installed minimal window hides the single-device
and inferred authentication selectors. Live acceptance stopped at macOS Wi-Fi
read authorization on this build; it did not establish a new 2.4 GHz connection.
The visible app now requests Location authorization when needed; permission-wait
states retry automatically after authorization. System Settings inspection was
unavailable, so the final OS permission flow still needs user confirmation.

## 2026-12-15: USB recovery and discoverable setup windows (0.5.24)

The Mac reported a secured personal network while older metadata marked the
same SSID open. The Passport had returned reason 15. Fresh discovery now
requires current evidence of an open network before sending an empty password.
USB setup can request Keychain access once when silent reading fails.

The installed service detected the board, obtained a USB save acknowledgement,
and established authenticated Wi-Fi. A controlled five-second serial pause kept
Wi-Fi online. After the port reopened, detection and saving took roughly three
seconds. Reapplying settings restarted the device radio and Wi-Fi returned
about five seconds later. This checks the serial lifecycle with the cable
attached. Earlier physical disconnects lacked a recorded close reason.

USB heartbeats refresh the on-device host identification and probe a stale port
before closing it. Serial closure reasons are logged without credentials.
User-facing windows enable the Dock while the menu remains available. The
completion layout detaches the single-device form grid and sets an explicit
width so no hidden column can compress the heading or buttons.

The host suite passed 86 tests. Swift presentation checks passed.

## 2026-12-15: Passport reconnect and same-network checks (0.5.26)

Replacing the menu bundle without changing its version left the running
daemon reporting EPIPE and repeated EHOSTUNREACH while a separate local
process could still reach the device server. The precise OS cause remains
unconfirmed. An installer replacement now uses the existing local daemon
handoff for Wi-Fi pairings, including the inbox and pending approval checks.
Ordinary menu startup and connection retries do not trigger this handoff.

On the connected Passport, the replacement daemon authenticated in about
300 ms. A controlled serial pause reopened USB and fresh discovery reported
already-connected in under three seconds. No settings were rewritten.
The Mac helper now returns the current SSID on successful reads and discards
results if the association changes during the scan.

Verified compact reconnect and connected windows in the installed app.
Reconnection uses a neutral Close button without a Return shortcut.
Successful authentication changes it to the default Done button.

## 2026-12-15: Bluetooth LE first on AI Passport

Host 0.5.27 and firmware 0.3.24 support authenticated Bluetooth LE with
optional personal or PEAP/MSCHAPv2 Wi-Fi backup, USB enrollment and fallback.
The bell shows the active transport and USB attachment. Bluetooth permission
and power issues link to macOS settings. Automatic dual-radio setup leaves
missing Wi-Fi details in the menu. The settings window distinguishes a saved
backup from a live Wi-Fi session.

The C3 requests controller modem sleep with the main crystal, 0 dBm transmit
power, 500–750 ms advertising, 60–90 ms connection intervals and peripheral
latency 3. Actual parameters depend on the central. CPU frequency is 80 MHz.
After 30 seconds without a pending approval the display backlight turns off.
New cards and physical input wake it. A wake tap does not dismiss a card.

Both firmware targets built. The packaged Passport application fits the
3 MiB partition. Both SHA-256 checks passed. The build-time font comparison
verified all 21,703 glyphs including metrics and pixels. The 92 host tests,
Swift presentation tests and native firmware logic tests passed. Physical
BLE authentication, fallback, display, sound and current draw on this build
still require a device run.

## 2026-12-15 — Passport pairing and double notification tone

Host 0.5.28 combines USB pairing with optional backup Wi-Fi. On a newly
approved enrollment or explicit menu pairing, missing settings open one
device-specific form with Skip. Reattachments remain silent on dual-radio
boards. The bell distinguishes a saved backup from the active transport.

Passport 0.3.25 plays two 72 ms tones 100 ms apart with a 2.9 dB increase
in digital amplitude. Reusing one PCM buffer preserves memory. Mute and the
one-second cooldown remain in effect. The published board interfaces do
not document a vibration motor.

Both firmware builds and Passport SHA-256 checks passed. Native tests
covered both waveforms and the cooldown. All 21,703 glyphs matched.
The Mac menu built, the Swift presentation checks passed, and 93 host
tests passed with loopback enabled.

Installed host 0.5.28 and verified an app-only USB update from 0.3.23
to 0.3.25 on a paired Passport. Both enrollments and the stored Wi-Fi
settings were retained. The board connected via Wi-Fi during BLE discovery.
Two BLE handshakes disconnected before the third authenticated. The menu
reported BLE delivery and the board reported modem sleep and Wi-Fi standby.
One local test notification went over BLE and the USB log confirmed 264 ms
of PCM playback. Fresh Mac network discovery returned `permissions-required`.
First-time enrollment, BLE loss after connection, speaker loudness and
current draw remain unverified on this build.

## 2026-12-15 — Compact Passport links and Mac pairing permissions

Passport 0.3.26 keeps all three link names in one row in either orientation.
Green indicates a connected service channel. Gray includes standby Wi-Fi.
The labels use 167 of the 178 available portrait pixels including spacing.
Both targets built, the app and full image digests passed, the packaged
app contains no connection suffixes, and the glyph comparison passed.

Mac 0.5.29 handles manual pairing consent in one flow. It offers one
interactive Keychain lookup per selected network, distinguishes radio and
probe errors from Location permissions, and shows the Dock icon only for
a dialog or visible/minimized settings window. The installer supports a
verified, opt-in signing identity. All 95 host tests, Swift presentation
checks and the optimized menu build passed. The Keychain suppression API
still emits a deprecation warning.

Verified an app-only USB flash to 0.3.26. The board rejoined over BLE
and reported playback of a test notification. Both device registrations
and their saved network settings survived the update. The new display
and perceived sound level still need physical confirmation.

Installed Mac 0.5.30 with the same local signing identity as 0.5.29.
The running menu passed signature verification. Silent profile reads
now wait up to two seconds for an existing Location grant. The service
identified the saved network twice. A new password lookup still needed
Keychain consent and the existing backup remained in place.

AppKit checks covered the default Done button, Return key, reconnect,
reopening and editing in both languages. The host suite passed 95 tests.

## 2026-12-15 — Passport 0.3.27 and Mac 0.5.31

The board uses a 30-second fast advertising window and delays its idle
connection request until after authentication. The Mac retries a lost
authenticated helper on the next poll. The PCM comparison
measured +7.16 dB RMS across the synthesized cue relative to 0.3.26.
The two 1175 Hz beeps last 100 ms each with 85 ms of silence between them.
Speaker loudness and long-term battery life remain unmeasured.

Both board targets built. The radio, BLE timing, cooldown, and both cue
tests passed, as did 96 host tests and the release image checksums.
Verified the app-only flash, same-identity Mac update and saved pairings.
With 0.3.27 and USB attached, stopping only the paired BLE helper three
times took 17.05–17.71 seconds to restore BLE on host 0.5.30. On host
0.5.31 the same test took 2.38–2.49 seconds with one attempt each.
The new daemon started and authenticated BLE in 1.99 seconds. One BLE
test card was delivered and the device logged 298 ms of PCM playback.
The trials covered local recovery. Range and interference remain untested.

## 2026-12-15 — Passport 0.3.28 audible double beep

The listener heard only one beep on 0.3.27 despite a successful PCM
write. The exact cause was not isolated. Passport now streams 200 ms
of silence after unmute, two 120 ms tones separated by 208 ms, and
64 ms of silence before draining the DMA buffers. Frequency and peak
amplitude are unchanged. The worker counts separate groups of nonzero
blocks after successful I2S writes.

Both board builds and cue tests passed. The application-only update and
the local menu firmware package passed verification. After BLE reconnect,
one test notification produced two logged PCM bursts in 722 ms. The
listener confirmed two distinct beeps on the physical Passport.

## 2026-12-15 — Passport 0.3.29 local volume

Holding the bottom button on idle or notification screens cycles Loud,
Soft and Mute. Both audible levels preview the same double beep. The
11,392 samples of the loud waveform matched 0.3.28 exactly. Soft
measured 6.02 dB lower in PCM. Key, cooldown, volume, radio and font
checks passed. Both firmware targets built and the Passport release
checksums passed. The app-only flash restored BLE with Wi-Fi on standby
and the prior enabled setting reported Loud. The local menu's package
also matches the flashed release.

## 2026-12-15 — Release verification for 0.3.29 and 0.5.31

The USB log recorded Soft, Mute, Loud and Soft in order. Each audible
selection wrote two PCM bursts. Mute produced no preview. The last observed
selection was Soft, while the original hello still reported Loud. Treat
the handshake value as a snapshot. Soft after a cold boot and battery
runtime still need hardware checks.

All 96 host tests passed, including a simulated GitHub install verifying
the Wi-Fi helper, localized permission strings and default signing behavior.
The AppKit button checks passed. Repackaging produced byte-identical images
in the checkout and the Mac menu. The application has 75,680 bytes left in
the factory partition. The Mac detected the saved SSID without prompting.
The silent lookup did not return a password. The existing backup remained
configured. A fresh enterprise login on this build remains unverified.

**Resolved below in 0.3.30 and 0.5.32** — A simulated return to Mac A after pairing on
Mac B reached Wi-Fi setup with no fresh approval. The board reports only
whether it has a key. A's stored key can be stale. Check that the pairing
still matches before automatic provisioning and provide a confirmed USB
re-pair path. Preserve silent reattachment for a matching pair. No real
pairing keys were changed in this check.

## 2026-12-15 — Passport 0.3.30 and Mac 0.5.32 USB re-pairing

The Mac checks the device's saved key on each USB attachment. A stale
pairing triggers one on-device request showing the computer name and the
effect of replacing the old pairing. A manual retry remains available.
Wi-Fi setup waits for verification and drops stale cached lookups on a
confirmed switch. Updating a paired board preserves the enrollment.

All 100 host tests passed, including two isolated Mac configurations and
a simulated Passport switching A → B → A. Tests cover denial, timeout,
manual retry, a bad acknowledgement, an old challenge, a late credential
lookup, preserving another device, and silent reattachment. Both boards
built. Passport key, radio, sound, font and Mac AppKit checks passed.

Installed 0.5.32 with the existing development identity and verified the
running app's signature. Flashed only the 0.3.30 application partition
after checking the table and image. The device verified the write hash.
The existing Passport passed USB verification on restart, reconnected over
BLE and retained its soft sound level and Wi-Fi standby configuration.
After a heartbeat the menu still showed BLE with USB attached, with no
pending setup. Both local enrollment keys and network metadata matched
the backup. The real Passport stayed paired to the same Mac throughout.

## 2026-12-15 — Waveshare 0.3.31 and Mac 0.5.33

Waveshare now uses the verified USB pairing flow, authenticated BLE
with controller sleep and delayed Wi-Fi fallback. The Wi-Fi backup
supports personal networks and PEAP/MSCHAPv2. The menu identifies the
board model alongside the last four ID digits. Touch or hold the right
key to cycle volume. Loud and soft use the same double beep. The first
tap after display sleep only wakes the screen.

Both firmware targets built. All 101 host tests, the AppKit checks,
hardware key and radio timing tests, and stereo waveform tests passed.
Verified 4,233 Waveshare metadata glyphs and 21,703 Passport glyphs.
The S3 image leaves 52,384 bytes in its application slot. The signed
Mac update preserved both enrollment records. On a 16 MB S3, verified
the chip ID and partition layout, backed up the old 6 MiB app slot and
wrote only the application at 0x10000. The image hash and partition
table verified. The board reported font and BLE modem sleep success.
The new USB check detected a stale enrollment on this computer.

After physical confirmation the S3 verified its new pairing and connected
over BLE. The user distinguished both notes of a targeted test. Serial
diagnostics recorded two PCM bursts on loud and on the soft preview.
The Mac supplied the current 2.4 GHz personal network over USB. An initial
live failover revealed that learning an IP from an authenticated mDNS
connection caused the manager to unnecessarily close that same socket.

Mac 0.5.34 keeps that socket and pauses futile wireless retries during
a confirmed USB mismatch. All 102 host tests passed. The signed upgrade
retained both pairings and networks. In a second test with only the S3 BLE
helper interrupted, encrypted Wi-Fi took over after 13.2 seconds, stayed
online across a heartbeat, and yielded to BLE when the helper resumed.
USB reported Wi-Fi standby again. The Passport stayed online during the
test. S3 enterprise association and battery runtime still need field tests.

## 2026-12-15 — Waveshare 0.3.32 local font optimization

Both firmware targets built. The first S3 candidate was 5,199,920 bytes, leaving
1,091,536 bytes in the existing slot. Static RAM grew by 336 bytes.
The host comparison matched LVGL metrics and pixels for 21,703 body
glyphs, ten additional aliases and 4,233 metadata glyphs. Both 24 px
font and label checks passed. Bootloader and partition bytes match
0.3.31. The packaged image is still 0.3.31.

An instrumented 0.3.32 build on the S3 scrolled the same synthetic
notification by 6 px per step. Across 100 frame intervals per run,
top-key mode improved from 7.41 to 18.51 fps with glyph caching.
Side-key mode improved from 7.15 to 15.88 fps. All four start/end
framebuffers matched byte for byte across builds. This measures LVGL
through the last panel write. Physical touch latency remains unmeasured.
Native font comparison passed with caching and simulated PSRAM failure.
Backed up 0.3.31 and installed the uninstrumented cached 0.3.32
(5,200,160 bytes) on the S3. Verified the write and partition table,
font self-test, BLE reconnection, USB key proof and saved Wi-Fi.

## 2026-12-15 — Local battery indicator builds

Waveshare 0.3.33 reads the AXP2101 battery-present flag and SOC.
Passport 0.3.32 uses the optional CW2017 on the existing audio I2C
bus. Poll while awake without reloading the card. Hide missing or
invalid readings, including a gauge reporting zero cell voltage at
startup. Keep the existing calibration. Both builds and reading
boundary tests passed.

Verified the 0.3.32 rollback image against the S3 before writing only
the Waveshare 0.3.33 application. The image hash and partition table
verified. USB and BLE reported 9% after reboot. Four USB heartbeat
replies over 32 seconds and a fresh handshake also reported 9%. The
temporary test card was dismissed. This checks reporting on USB power.
Charge calibration and discharge behavior remain unverified.

## 2026-12-15 — Passport battery verification and power icons

The first 0.3.32 test found an asleep CW2017. Wake alone restored voltage
but SOC remained invalid. All 80 profile bytes were zero. The original
application referenced an older 520 mAh profile. With the owner's choice
of FoloToy's current Wanli profile, installed the opt-in Passport 0.3.33
application. Verified the flash write and unchanged regions below
0x10000 and above the 3 MiB application budget. The live factory partition
extends to 0x800000, so the write was deliberately capped at 0x310000.

Gauge readback matched the vendor file. Five samples yielded 4.146 V
and 97.40625% SOC. USB and BLE reported 97% and USB host presence after
restart. Four direct USB heartbeats over 32 seconds agreed. The test card
produced two PCM bursts. This demonstrates readout, not cell calibration.

## 2026-12-15 — Waveshare charging indicator

Backed up the Waveshare board’s 0.3.33 application and verified its digest against flash.
With USB power, the instrumented 0.3.34 build read 11% and AXP2101
STATUS2 = 0x20. Both 480 × 480 framebuffer captures of the test notification
showed a green bolt, battery and percentage without clipping in either
orientation. These captures cover the rendered pixels before panel output.

Installed the uninstrumented 0.3.34 application at 0x10000 and verified
the flash digest. The bootloader, partition table and NVS were unchanged
by the write. USB pairing verification and BLE reconnection succeeded.
Both transports reported 11% and `charging` after restart.
Four USB heartbeats over 32 seconds and a new handshake agreed. The test
card was dismissed. Unplugging and charge termination remain untested.
No released package changed.

## 2026-12-15 — AgentReminder 0.5.35 release checks

During charging the USB status reached 12% while the BLE status still
showed 11%. The host now refreshes its battery sample from heartbeats
and clears stale charging indicators. All 103 host tests passed,
including the USB, BLE and Wi-Fi sample regression and isolated macOS
install and upgrade tests. The menu compiled and AppKit checks passed.

Packaged Waveshare 0.3.34 and Passport 0.3.33. Both image manifests
verified. The S3 application is byte-identical to the tested image
and leaves 1,090,432 bytes free. The C3 public build excludes the
device-specific cell profile and leaves 69,680 bytes free. It differs
from the opt-in build tested on hardware. All seven native test
programs and glyph comparisons passed, including the S3 fallback
without a PSRAM cache.

## 2026-12-15 — Local Mac 0.5.36 device menu and setup guide

The bell lists per-device connections, battery readings and confirmed
charging. Setup detects a raw Espressif attachment or an existing USB
handshake and follows pairing through Wi-Fi sync. Backup Wi-Fi is
optional for BLE devices. Both board packages were fetched and verified
from GitHub in temporary storage. Tests covered rejecting corrupt data,
first-launch policy, model choice, retry, pairing and AppKit controls.

The signed local update preserved both pairing keys, Wi-Fi hosts and
Codex hooks. An offscreen AppKit menu using the live inbox showed two
BLE connections and the Waveshare USB and charging indicators. The guide
recognized the enrolled USB board. The first flash path used simulated
writes. Neither device was reflashed. No new public release.

## 2026-12-15 — Local Mac 0.5.37 update detection

The signed local build completed its first background check against
GitHub main (0.5.35). Both live board versions matched the bundled
images. The menu showed no upgrade prompt. An isolated AppKit test
displayed a simulated higher version, retained it across a failed
check and verified the opt-out. Time-based tests covered daily checks
and retries with a simulated clock. All 105 host tests passed. Both
pairings and the Codex hook file were preserved. No device was flashed.

## 2026-12-15 — Local Mac 0.5.38 menu

Compared both AppKit menus with the same live two-board snapshot and
an empty inbox. The main menu went from 19 rows to 8, excluding separators.
The signed local update retained the two pairings, Wi-Fi host names and
Codex hook file. Both boards reconnected over BLE with backup Wi-Fi on
standby. Subsequent battery changes reached the service and the offscreen
menu. No USB board was attached during this check.

All 105 host tests passed. The Chinese and English menu fixtures covered
setup, updates, approvals, changing notifications, charging and disconnects.
Guide transitions, Wi-Fi presentation and update policy checks also passed.
No firmware was written or release published.

## 2026-12-15 — Local Mac 0.5.39 device menus

Installed the signed local build with a rollback copy of 0.5.38.
Both boards reconnected via Bluetooth LE. A menu rendered from their
live status showed seven top-level rows with an empty inbox, two device
submenus, the online count on the bell tooltip and the test in Settings.
Isolated preferences verified rename and reset without changing user names.

All 105 host tests, both firmware checksum checks and the bilingual
AppKit menu, setup and Wi-Fi tests passed. Simulated USB tests checked
wrong IDs, models and ports. No USB hardware was attached, and no board
was flashed. Pairings and Codex hooks were unchanged. No public release.

## 2026-12-15 — Local Mac 0.5.40 service menus

The signed local update preserved pairings, Wi-Fi hosts, Tailnet settings
and Codex hooks. Both BLE boards reconnected. The live service and an
offscreen AppKit menu agreed on two nodes including the local listener
and one authenticated remote computer among 11 discovery candidates.
No notification or approval was sent for the check.

All 106 host tests and bilingual AppKit menu, guide and Wi-Fi checks
passed. Loopback tests covered wrong keys, expiry, disconnect and
concurrent checks. No board was flashed or release published.

## 2026-12-15 — 0.5.40 release verification

Re-ran all 106 host tests and the Swift menu, guide, Wi-Fi and
update checks. The signed local service matched the release sources.
Both boards were connected over BLE. Two later membership checks
returned only the local listener, with the same 11 Tailscale candidates.
The loopback tests separately verified inclusion of same-key services
and exclusion of different keys. USB target checks used simulated boards.

The Waveshare 0.3.34 and AI Passport 0.3.33 ZIP checksums, image bytes
and manifests matched the previous release. No firmware change or
device flash is required for this host update.

## 2026-12-15 — Local relay patch for 0.5.40

The stock build missed a notification on a high-latency Tailnet relay.
Both Macs now run daemon 0.5.40-local.1 with the signed 0.5.40 menu
bundles unchanged. Backups were made before replacement. Both hosts
retained their configurations, pairings and existing inbox entries.

All 107 host tests passed, including a 2.15-second simulated handshake.
Both menus reported two authenticated nodes. A live notification from
the Mac without boards reached the other inbox with the same ID. The
synchronous call returned two BLE links after 6.02 seconds. Clearing
that ID on the receiving Mac removed it on the sender and preserved
an unrelated card. Physical display and audio were not verified.
This verification preceded inclusion in the 0.5.41 release.

## 2026-12-15 — 0.5.41 release verification

Mac and board versions now share one manual check and one background
schedule. The result identifies offline devices, distinguishes package
installation from USB flashing and retains local firmware checks when
GitHub is unreachable. Both models keep the verified 0.5.40 images.
The release includes the relay timeout and background hook changes above.

All 107 host tests passed, including the slow relay and installation
from a pinned revision. Swift menu, guide, Wi-Fi and update tests passed.
Bilingual AppKit fixtures cover package-only releases, concurrent app
and device updates, disconnected devices, single and multiple USB targets,
pending approvals, changed targets and refusal to downgrade. No hardware
was flashed for this release.

## 2026-12-15 — 0.5.42 Wi-Fi window

A single-device completion view now identifies the device and the active
transport without a USB selector. Network changes use a separate action.
When the selected device is wireless, the window waits for its USB
connection and offers cancellation. Ordinary reconnects and stale setup
notices for an already saved Bluetooth backup stay quiet. Bilingual AppKit
tests cover completion, cancellation, cable changes and reconnection.
A regression test reproduced a stale Change Network button after a
background lookup. The button now follows the lookup state independently
of layout caching. Tests also cover cancellation followed by attachment
and waiting for the selected device when another board is connected.
Both firmware archives match the 0.5.41 release byte for byte.

## 2026-12-15 — 0.5.43 USB firmware detection

The Mac menu and setup guide show USB firmware versions on connection.
An older device shows the available version. Missing versions block
device-specific flashing. All 108 host tests and the Swift update, guide,
Wi-Fi and bilingual menu checks passed. Simulations covered both boards,
Bluetooth delivery during USB detection, repeated handshakes, unplugging,
and catalog refresh throttling.

Hardware verification used a development build based on 0.5.42.
A physical AI Passport reported 0.3.33 at startup and again after unplugging and reconnecting USB without a daemon
restart. Switching the same USB port to a physical Waveshare identified
its firmware as 0.3.34 and verified its pairing automatically. Both
devices retained Bluetooth as the notification route. AppKit tests
with live daemon data showed the correct version for each USB attachment
and disabled flashing for the wireless-only Passport. No firmware was
written.

The 0.5.43 release also checks the confirmed version when the daemon
releases the USB port. Simulated handshakes on both models reproduced
the previous acceptance of a changed version. The fix rejects changed
or missing versions. A simulated serial port and flasher verified the
matching and mismatched paths through the menu's shell script. The
release menu also rendered the connected Waveshare's live 0.3.34 report.

## 2026-12-15 — 0.5.44 migration preparation

The bridge is ready for review. The signed menu prefers SmartReminder
and can fall back to the original repository. No firmware changes.
An isolated Mac test installed v0.5.43, upgraded through the original
arguments, restored the bridge after simulated launch failure, then
installed a simulated SmartReminder 0.6.0. It used real compilation,
signing and CLI calls with fixture downloads and a stand-in for open.
Live cutover, login permissions and physical devices remain unverified.
See the [migration contract](smartreminder-migration.md).

## 2026-12-15 — 0.5.45 Release package preparation

The installer now fetches a commit-pinned checksum and one Release
archive anonymously. Test fixtures cover v0.5.43 and v0.5.44 upgrades,
SmartReminder handoff, failed downloads, checksum and installer
mismatches, and rollback. Rebuild with `python3 host/tools/release-package.py`
from the publishing commit. Upload the exact returned file as described
in the [handoff](smartreminder-migration.md). The previous version's real
CDN assets passed anonymous download and digest checks. The new package
still requires verification against its published Release after approval.

## 2026-12-15 — Local service connection recovery

The installer records the Node runtime behind temporary shell wrappers.
The menu bounds startup attempts and distinguishes local startup errors
from Tailnet status. The 0.5.45 log confirmed local startup and a later
approval, with failed Tailscale discovery. It did not record the menu's
inbox request outcome. Legacy CLI discovery changes were tested separately
from the Hub migration. This fix shipped in v0.6.0.

## 2026-12-15 — Teneva Hub registration and presence

The local macOS menu supports registration, sign-in, key viewing, retry and sign-out under Settings → Teneva Hub. The hosted Hub exposes authenticated aggregate statistics at `/admin`. An isolated Swift client test with two accounts and three devices reported two online users and three online devices. Both menu languages passed AppKit checks. The Tokyo Hub and Headscale now use an outbound Cloudflare Tunnel with an authenticated WebSocket for control traffic. The local candidate requires a Teneva account for networking and bundles tsnet for both Mac architectures. Legacy configuration alone no longer enables networking. Three independent nodes on one Mac verified same-account notification and approval delivery and cross-account isolation. A Linux peer in Tokyo received a notification from the packaged Mac helper. Cross-network approval return and two physical Macs remain unverified. Client distribution is pending.

## 2026-12-15 — Legacy Passport identification

A paired Passport running 0.3.21 can report its model over BLE or USB
without a Wi-Fi enrollment. The host now uses that model for the menu.
Conflicting models remain unknown. Host and bilingual menu fixtures passed.
Physical verification on legacy hardware remains pending.

## 2026-12-15 — First USB setup

The bilingual guide now allows early selection, handles late handshakes,
resets the choice when boards change and guides reconnection after a slow
restart. Menu fixtures cover unsupported legacy Wi-Fi and direct updates.
AppKit tests simulate these transitions. A first flash on hardware remains
unverified.

## 2026-12-15 — First security pass

Tokyo runs Node 26 LTS with root-owned code and policy. Access gates the admin paths. Enrollment and control connections have limits. A temporary tsnet node joined an isolated Headscale instance and was removed on revocation. The local client passed Keychain migration, bilingual menu checks and Swift-to-Node session handoff. Client distribution and administrator verification with a real email PIN are pending.

## 2026-12-15 — Local service and device onboarding

Add device remains available during startup. The guide displays local
connection failures, supports retry and resumes USB detection on recovery.
Opening it manually counts as the first visit. The optional test after
pairing targets only the selected device. Settings retains the all-device test.

## 2026-12-15 — New Mac approvals

Tokyo enforces existing-device approval. The local menu build shows a matching code, prompts for approval and supports withdrawal. Nine Hub tests and nine network tests passed, along with both menu languages. Two physical Macs and client distribution remain pending.

## 2026-12-15 — Approval preference

The registration dialog and Teneva Hub menu expose the account-wide switch. Both menu languages and all ten Hub tests passed. The client is a local build pending distribution and two-Mac verification.


## 2026-12-15 — SmartReminder 0.6.0 published

GitHub main and v0.6.0 matched 0b04541381bd074527a68ea754e33947d6c16f5c
at release. All four uploaded digests matched. The original 0.5.45 checker
resolved the public update anonymously. A temporary installation downloaded
the release, verified both firmware sets, compiled and passed codesign checks.
App launch was stubbed. The separate Teneva Hub changes remain unpublished.

## 2026-12-15 — Device management and approvals

Tokyo Hub now supports a roster, remote removal, directional remote approvals and account key rotation. All 11 Hub tests passed. Two temporary tsnet processes on an isolated Tokyo Headscale server verified one-way grant resolution and zero remaining nodes after removal and rotation. All 113 client tests and both menu languages passed. The local archive has been rebuilt and verified. Distribution and testing on two physical Macs are pending.

## 2026-12-15 — Public update paths on two Macs

The installed revisions' Swift checkers resolved the published updates from GitHub. Isolated copies on the two Macs installed 0.5.43 → 0.5.45 → 0.6.0 and 0.5.45 → 0.6.0 using the public release assets. Versions, ad hoc app signatures and fixture configuration checks passed. Launch was stubbed. The local migration suite also passed its rollback and downgrade cases. Neither daily installation was updated.

The published 0.6.0 updater skips the same-version Teneva candidate with unchanged firmware. A temporary 0.6.1 build using simulated release metadata upgraded an isolated public 0.6.0 installation, preserved the fixture configuration and passed app and embedded helper signature checks. No release or repository version change was made.

Two isolated processes on the same Mac also exercised the public Hub using synthetic messages and simulated approval endpoints. Join denial and approval, bidirectional delivery, grant and revoke, process restart, remote removal, disabling join confirmation, and rotation all passed. The other Mac went offline after its upgrade test. Physical cross-network delivery and wake recovery remain unverified.
