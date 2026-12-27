import AppKit
import CryptoKit
import IOKit

// Display names belong to this Mac. The board identity stays unchanged across transports.
struct DeviceNames {
    let statePath: String
    var defaults: UserDefaults = .standard

    private func key(_ id: String) -> String { "AgentReminder.deviceName.\(statePath).\(id)" }

    func name(for id: String) -> String? { defaults.string(forKey: key(id)) }

    func save(_ value: String, for id: String) -> Bool {
        let name = value.trimmingCharacters(in: .whitespacesAndNewlines)
        guard name.count <= 24, name.utf8.count <= 256,
              name.rangeOfCharacter(from: .controlCharacters.union(.newlines)) == nil else { return false }
        if name.isEmpty { defaults.removeObject(forKey: key(id)) }
        else { defaults.set(name, forKey: key(id)) }
        return true
    }
}

struct WirelessBoardStatus: Decodable {
    let board: String?
    let id: String
    let transport: String
    let usb: Bool
    let bluetooth: Bool
    let bluetoothState: String
    let wifiSaved: Bool
    var wifiSupported: Bool? = nil
    var wifiProfiles: Int? = nil
    var wifiConnected: Bool? = nil
    var wifiService: Bool? = nil
    var wifiChecking: Bool? = nil
    var wifiEnabled: Bool? = nil

    func wifiSummary(english: Bool) -> String? {
        guard let count = wifiProfiles, (0...4).contains(count), needsPairing != true else { return nil }
        let state: String
        if wifiEnabled == false {
            if wifiChecking == true {
                return english ? "Turn on Wi-Fi to verify the pending network before restarting." : "网络已暂存，请在重启前打开 Wi-Fi 验证。"
            }
            state = english ? "Wi-Fi off" : "Wi-Fi 已关闭"
        } else if wifiChecking == true {
            state = english ? "Testing Wi-Fi" : "正在验证 Wi-Fi"
        } else if wifiService == true {
            state = english ? "Wi-Fi linked to Mac" : "Wi-Fi 已连到本机服务"
        } else if wifiConnected == true {
            state = english ? "Wi-Fi joined, waiting for Mac" : "已连接 Wi-Fi，等待本机服务"
        } else {
            state = english ? "Wi-Fi disconnected" : "Wi-Fi 未连接"
        }
        return state + (english ? " · \(count)/4 saved" : " · 已保存 \(count)/4")
    }
    var usbUpdateSupported: Bool? = nil
    var legacyUpgrade: String? = nil
    var offersLegacyUpgrade: Bool {
        guard model == .passport, usb, usbUpdateSupported == false, needsPairing != true,
              legacyUpgrade == "ready" || legacyUpgrade == "bluetooth", let fw, UpdateCheck.valid(fw) else { return false }
        return UpdateCheck.newer(FirmwareBoard.passport.version, than: fw)
    }
    var macStandby: Bool? = nil
    let needsPairing: Bool?
    let batteryPercent: Int?
    let batteryPower: String?
    var fw: String?

    var model: FirmwareBoard? { FirmwareBoard(rawValue: board ?? FirmwareBoard.passport.rawValue) }

    func displayName(english: Bool, alias: String? = nil) -> String {
        let name = model == .waveshare ? (english ? "Waveshare" : "微雪")
            : model == nil ? (english ? "Device" : "设备") : "AI Passport"
        return (alias ?? name) + " " + id.suffix(4)
    }

    func title(english: Bool, alias: String? = nil) -> String {
        var parts = [displayName(english: english, alias: alias)]
        if macStandby == true {
            parts.append(english ? "Select this Mac on the board" : "请在设备上选择本机")
        } else if needsPairing == true {
            parts.append(english ? "USB · Pair again" : "USB · 需重新配对")
        } else {
            switch transport {
            case "ble": parts.append(english ? "Bluetooth LE" : "低功耗蓝牙")
            case "wifi": parts.append(bluetooth ? (english ? "Backup Wi-Fi" : "备用 Wi-Fi") : "Wi-Fi")
            case "usb": parts.append("USB")
            default: return parts[0] + (english ? "    Offline" : "    离线")
            }
            if transport != "usb" && (usb || batteryPower == "usb-host") {
                parts.append(english ? "USB attached" : "USB 已接入")
            }
            if let level = batteryPercent, (0...100).contains(level) {
                parts.append("\(level)%")
                if batteryPower == "charging" { parts.append(english ? "Charging" : "充电中") }
            }
        }
        return parts.joined(separator: "  ·  ")
    }

    var symbol: String {
        if needsPairing == true { return "exclamationmark.circle" }
        if transport == "offline" { return "circle.dashed" }
        guard let level = batteryPercent, (0...100).contains(level) else { return "checkmark.circle.fill" }
        if batteryPower == "charging" { return "battery.100.bolt" }
        return "battery.\(min(100, (level + 12) / 25 * 25))"
    }
}

enum FirmwareBoard: String, CaseIterable {
    case waveshare = "waveshare-amoled-2.16"
    case passport = "folotoy-passport"

    var name: String {
        self == .waveshare ? "Waveshare ESP32-S3 Touch AMOLED 2.16" : "FoloToy AI Passport"
    }
    var version: String {
        let versions = Bundle.main.object(forInfoDictionaryKey: "AgentReminderFirmwareVersions") as? [String: String]
        // Standalone Swift tools and tests run without the menu's Info.plist.
        return versions?[rawValue] ?? (self == .waveshare ? "0.3.48" : "0.3.64")
    }
    var folder: String { self == .waveshare ? rawValue : "folotoy-ai-passport" }
    var files: [String] {
        self == .waveshare ? ["bootloader.bin", "partitions.bin", "boot_app0.bin", "firmware.bin"]
            : ["AgentReminder-AI-Passport-app.bin", "AgentReminder-AI-Passport-full.bin"]
    }
}

// Recovery downloads are checked against the manifest in the signed app.
// Never accept file paths or new hashes from a network response.
struct FirmwarePackage {
    let board: FirmwareBoard
    let directory: URL
    let manifest: Data
    private let hashes: [String: String]

    init(board: FirmwareBoard, root: URL, manifest: Data) throws {
        self.board = board
        directory = root.appendingPathComponent("firmware/release/" + board.folder)
        self.manifest = manifest
        var values: [String: String] = [:]
        for line in String(decoding: manifest, as: UTF8.self).split(separator: "\n") {
            let pair = line.split(separator: " ").map(String.init)
            guard pair.count == 2, board.files.contains(pair[1]), values[pair[1]] == nil,
                  pair[0].range(of: "^[0-9a-f]{64}$", options: .regularExpression) != nil else {
                throw CocoaError(.fileReadCorruptFile)
            }
            values[pair[1]] = pair[0]
        }
        guard values.count == board.files.count else { throw CocoaError(.fileReadCorruptFile) }
        hashes = values
    }

    // An extracted release has no Git checkout. Its signed manifest still
    // pins every repair byte, including when a newer release is available.
    func repairPath(_ path: String, revision: String?) throws -> String {
        let name = (path as NSString).lastPathComponent
        guard let hash = hashes[name], path == "firmware/release/\(board.folder)/\(name)" else {
            throw URLError(.badURL)
        }
        guard let revision else { return "objects/\(hash).bin" }
        guard revision.range(of: #"^[0-9a-f]{40}\z"#, options: .regularExpression) != nil else {
            throw URLError(.badURL)
        }
        return "releases/\(revision)/\(path)"
    }

    func matches(_ data: Data, _ file: String) -> Bool {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined() == hashes[file]
    }

    var ready: Bool {
        guard (try? Data(contentsOf: directory.appendingPathComponent("SHA256SUMS"))) == manifest else { return false }
        return board.files.allSatisfy { file in
            guard let data = try? Data(contentsOf: directory.appendingPathComponent(file)) else { return false }
            return matches(data, file)
        }
    }

    func restore(fetch: (String) async throws -> Data) async throws {
        var files: [String: Data] = [:]
        for file in board.files {
            let data = try await fetch("firmware/release/\(board.folder)/\(file)")
            guard matches(data, file) else { throw CocoaError(.fileReadCorruptFile) }
            files[file] = data
        }
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        for (file, data) in files { try data.write(to: directory.appendingPathComponent(file), options: .atomic) }
        try manifest.write(to: directory.appendingPathComponent("SHA256SUMS"), options: .atomic)
    }
}

struct SetupDevice: Decodable {
    var wifiOffer: String? = nil
    var macCount: Int? = nil
    var pairCode: String? = nil
    var standby: Bool? = nil
    var keyAttachment: String? = nil
    var hubKeySaved: Bool? = nil
    let id: String
    let board: String
    let fw: String?
    let phase: String
}

// Both supported boards expose the same Espressif USB Serial/JTAG ID.
// Count physical devices, never infer S3 vs C3 from a serial port name.
func attachedEspressifIDs() -> [UInt64] {
    var iterator: io_iterator_t = 0
    guard IOServiceGetMatchingServices(kIOMainPortDefault, IOServiceMatching("IOUSBHostDevice"), &iterator) == KERN_SUCCESS else { return [] }
    defer { IOObjectRelease(iterator) }
    var ids: [UInt64] = []
    while true {
        let device = IOIteratorNext(iterator)
        if device == 0 { break }
        defer { IOObjectRelease(device) }
        func number(_ key: String) -> Int? {
            IORegistryEntryCreateCFProperty(device, key as CFString, kCFAllocatorDefault, 0)?.takeRetainedValue() as? Int
        }
        if number("idVendor") == 0x303a && number("idProduct") == 0x1001 {
            var id: UInt64 = 0
            guard IORegistryEntryGetRegistryEntryID(device, &id) == KERN_SUCCESS else { return [] }
            ids.append(id)
        }
    }
    return ids
}

func attachedEspressifBoards() -> Int { attachedEspressifIDs().count }

enum GuideStage: Equatable {
    case connecting, unplugged, multiple, detecting, choose, flashing, restarting, reconnect, waiting, confirm, retry, syncing, done

    static let detectionTime: TimeInterval = 9

    static func resolve(devices: [SetupDevice]?, count: Int, elapsed: TimeInterval,
                        writing: Bool, restarting: Bool, restartTimedOut: Bool = false) -> Self {
        if writing { return .flashing }
        guard let devices else { return .connecting }
        if devices.count > 1 || count > 1 { return .multiple }
        if let device = devices.first {
            switch device.phase {
            case "paired": return .done
            case "syncing": return .syncing
            case "confirm": return .confirm
            case "retry": return .retry
            default: return .waiting
            }
        }
        if restarting { return .restarting }
        if restartTimedOut { return .reconnect }
        if count == 0 { return .unplugged }
        return elapsed < detectionTime ? .detecting : .choose
    }

    static func autoStart(marker: URL, paired: Bool, skip: Bool) -> Bool {
        guard !skip || paired else { return false }
        return markShown(marker) && !paired
    }

    static func markShown(_ marker: URL) -> Bool {
        guard !FileManager.default.fileExists(atPath: marker.path) else { return false }
        do { try Data().write(to: marker, options: .withoutOverwriting) }
        catch { return false }
        return true
    }
}

@MainActor
final class DeviceGuideController: NSWindowController, NSWindowDelegate {
    enum Action: Equatable { case download(FirmwareBoard), install(FirmwareBoard), retryService, pair, finish }
    var onAction: ((Action) -> Void)?
    var onHelp: (() -> Void)?
    var onClose: (() -> Void)?
    var deviceName: ((String) -> String?)?
    var onLegacyUpgrade: ((WirelessBoardStatus) -> Void)?
    var onBackup: ((String) -> Void)?
    var onHubLogin: ((String, String) -> Void)?
    var onTest: ((String) async -> Bool)?
    private var testTask: Task<Void, Never>?
    private var testMessage: String?
    private var serviceIssue: String?
    private let testButton = NSButton()
    private let loginButton = NSButton()
    private var canSignIn = false
    var packageReady: ((FirmwareBoard) -> Bool)?
    var firmwareTarget: ((WirelessBoardStatus) -> String?)?
    private var pairedBoard: WirelessBoardStatus?
    private let english: Bool
    private let heading = NSTextField(labelWithString: "")
    private let detail = NSTextField(wrappingLabelWithString: "")
    private let caption = NSTextField(wrappingLabelWithString: "")
    private let picker = NSPopUpButton()
    private let primary = NSButton()
    private let later = NSButton()
    private let steps = (0..<3).map { _ in NSTextField(labelWithString: "") }
    private var selected: FirmwareBoard?
    private var ready = false
    private var detectedAt: Date?
    private(set) var attachmentID: UInt64?
    private var remaining = 0
    private var migrationID: String?
    private var restartUntil = Date.distantPast
    private(set) var stage = GuideStage.connecting
    private(set) var action: Action?
    private var firmwareMessage: String?
    var downloading = false
    private var serialDevice: SetupDevice?
    private var offerBackup = false

    init(english: Bool) {
        self.english = english
        let panel = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 508, height: 322),
                             styleMask: [.titled, .closable, .miniaturizable], backing: .buffered, defer: false)
        super.init(window: panel)
        panel.isReleasedWhenClosed = false
        panel.title = text("设备设置向导", "Device setup")
        panel.delegate = self
        panel.center()
        let help = NSButton(title: "", target: self, action: #selector(openHelp))
        help.bezelStyle = .helpButton
        help.frame = NSRect(x: 460, y: 264, width: 28, height: 28)
        help.toolTip = text("查看配对与固件帮助", "Help with pairing and firmware")
        help.setAccessibilityLabel(help.toolTip)
        panel.contentView?.addSubview(help)
        for (index, step) in steps.enumerated() {
            step.frame = NSRect(x: 24 + index * 144, y: 269, width: 136, height: 19)
            step.font = .systemFont(ofSize: 13, weight: .medium)
            step.alignment = .center
            step.stringValue = (english ? ["1   USB", "2   Firmware", "3   Pairing"] : ["1   连接 USB", "2   安装固件", "3   配对"])[index]
            step.wantsLayer = true
            step.layer?.cornerRadius = 6
            panel.contentView?.addSubview(step)
        }
        heading.frame = NSRect(x: 26, y: 209, width: 456, height: 33)
        heading.font = .systemFont(ofSize: 22, weight: .semibold)
        detail.frame = NSRect(x: 26, y: 132, width: 456, height: 72)
        detail.font = .systemFont(ofSize: 14)
        picker.frame = NSRect(x: 24, y: 112, width: 460, height: 28)
        picker.addItem(withTitle: text("选择设备型号…", "Choose board model…"))
        picker.addItems(withTitles: FirmwareBoard.allCases.map(\.name))
        picker.target = self
        picker.action = #selector(pick)
        caption.frame = NSRect(x: 26, y: 56, width: 456, height: 48)
        caption.textColor = .secondaryLabelColor
        caption.font = .systemFont(ofSize: 12)
        for button in [primary, later, testButton] { button.bezelStyle = .rounded; button.target = self }
        later.title = text("稍后设置", "Set up later")
        later.action = #selector(dismissGuide)
        later.keyEquivalent = "\u{1b}"
        later.frame = NSRect(x: 18, y: 16, width: 182, height: 32)
        primary.frame = NSRect(x: 260, y: 16, width: 228, height: 32)
        primary.action = #selector(proceed)
        testButton.title = text("发送测试通知", "Send test notification")
        testButton.action = #selector(testDevice)
        testButton.frame = NSRect(x: 200, y: 16, width: 186, height: 32)
        loginButton.title = text("从此设备登录 Teneva Hub…", "Sign in to Teneva Hub from this board…")
        loginButton.bezelStyle = .inline
        loginButton.target = self
        loginButton.action = #selector(loginFromBoard)
        loginButton.sizeToFit()
        loginButton.setFrameOrigin(NSPoint(x: 24, y: 107))
        for view in [heading, detail, picker, caption, primary, later, testButton, loginButton] as [NSView] { panel.contentView?.addSubview(view) }
        render()
    }

    @objc private func loginFromBoard() {
        guard stage == .done, canSignIn, testTask == nil, let device = serialDevice,
              device.hubKeySaved == true, let token = device.keyAttachment else { return }
        onHubLogin?(device.id, token)
    }

    required init?(coder: NSCoder) { fatalError() }
    private func text(_ zh: String, _ en: String) -> String { english ? en : zh }
    func windowWillClose(_ notification: Notification) {
        testTask?.cancel()
        onClose?()
    }
    @objc private func openHelp() { onHelp?() }
    @objc private func testDevice() {
        guard stage == .done, let id = serialDevice?.id, let onTest, testTask == nil else { return }
        testMessage = text("正在发送测试通知…", "Sending a test notification…")
        testTask = Task {
            let sent = await onTest(id)
            guard !Task.isCancelled else { return }
            testTask = nil
            testMessage = sent ? text("已发送，请查看设备屏幕。", "Sent. Check the device screen.")
                               : text("未能发送，请检查连接后重试。", "Could not send. Check the connection and retry.")
            render()
        }
        render()
    }
    @objc private func dismissGuide() {
        if stage == .done, let board = pairedBoard, board.offersLegacyUpgrade {
            if board.legacyUpgrade == "ready", !downloading { onLegacyUpgrade?(board) }
        } else if stage == .done, offerBackup, let device = serialDevice { onBackup?(device.id) }
        else { window?.close() }
    }
    @objc private func proceed() { if let action { onAction?(action) } }
    @objc private func pick() {
        let index = picker.indexOfSelectedItem - 1
        selected = index < 0 ? nil : FirmwareBoard.allCases[index]
        firmwareMessage = nil
        ready = selected.flatMap { packageReady?($0) } ?? false
        render()
    }
    func downloaded(_ success: Bool, failure: UpdateFetchFailure? = nil) {
        let problem = failure?.message(english: english) ??
            text("固件校验或保存失败，请重试。", "Firmware verification or save failed. Try again.")
        downloading = false
        ready = success
        if pairedBoard?.offersLegacyUpgrade == true {
            testMessage = success ? text("固件已校验，请再次点「升级旧固件」。", "Firmware verified. Click Upgrade firmware again.")
                                  : problem
        }
        firmwareMessage = success ? nil : problem
        render()
    }
    func flashed(migrationID: String? = nil) {
        self.migrationID = migrationID
        restartUntil = Date().addingTimeInterval(25)
        detectedAt = nil
        update(devices: [], count: 0, writing: false)
    }

    func update(devices: [SetupDevice]?, count: Int, writing: Bool, offerBackup: Bool = false,
                progress: String? = nil, now: Date = Date(), attachmentID: UInt64? = nil,
                serviceIssue: String? = nil, board: WirelessBoardStatus? = nil, canSignIn: Bool = false) {
        self.serviceIssue = serviceIssue
        self.canSignIn = canSignIn
        let changed = self.attachmentID != attachmentID
        if changed {
            detectedAt = nil
            self.attachmentID = attachmentID
        }
        self.offerBackup = offerBackup
        if count != 1 || devices?.isEmpty != true { detectedAt = nil }
        else if detectedAt == nil { detectedAt = now }
        if changed || serialDevice?.id != devices?.first?.id || devices?.count != 1 || devices?.first?.phase != "paired" || writing {
            testTask?.cancel()
            testTask = nil
            testMessage = nil
        }
        if writing || (devices?.first != nil && devices?.first?.id != migrationID) { migrationID = nil }
        serialDevice = devices?.first
        if serialDevice != nil && !writing { restartUntil = .distantPast }
        let elapsed = now.timeIntervalSince(detectedAt ?? now)
        remaining = Int(ceil(max(0, GuideStage.detectionTime - elapsed)))
        let next = GuideStage.resolve(devices: devices, count: count, elapsed: elapsed,
                                      writing: writing, restarting: now < restartUntil,
                                      restartTimedOut: restartUntil != .distantPast && now >= restartUntil)
        if changed || (next != .choose && next != .detecting) {
            selected = nil
            picker.selectItem(at: 0)
            firmwareMessage = nil
        }
        if next == .done, let device = serialDevice, let board, board.id == device.id,
           board.model?.rawValue == device.board, board.usb, board.needsPairing != true {
            pairedBoard = board
        } else {
            pairedBoard = nil
        }
        stage = next
        render()
        if writing, let progress { caption.stringValue = String(progress.prefix(120)) }
    }

    private func render() {
        var title: String
        var message: String
        var hint = ""
        var button = ""
        action = nil
        let device = serialDevice
        let model = device.flatMap { FirmwareBoard(rawValue: $0.board) }
        if let device {
            hint = [deviceName?(device.id) ?? model?.name, String(device.id.suffix(4))].compactMap { $0 }.joined(separator: "  ·  ")
            if let version = device.reportedFirmware {
                hint += text("  ·  固件 \(version)", "  ·  Firmware \(version)")
                if let board = pairedBoard, board.usbUpdateSupported != false,
                   board.onlineFirmware == version, let target = firmwareTarget?(board) {
                    hint += text("  ·  可更新至 \(target)", "  ·  Update to \(target)")
                }
            } else {
                hint += text("  ·  未读到固件版本", "  ·  Firmware version unknown")
            }
        }
        switch stage {
        case .connecting:
            title = text("正在连接 Mac 服务", "Connecting to the Mac service")
            message = text("服务就绪后会自动检测 USB 设备。", "USB detection starts when the service is ready.")
            if let serviceIssue {
                title = text("本机服务尚未就绪", "Local service unavailable")
                message = serviceIssue
                hint = text("连接恢复后会自动继续，无需重新打开向导。", "Setup resumes automatically when the service reconnects.")
                action = .retryService
                button = text("重试连接", "Retry connection")
            }
        case .unplugged:
            title = text("用 USB 数据线连接设备", "Connect your device by USB")
            message = text("本机服务已就绪，单机使用无需登录。请接入一台微雪 2.16 英寸屏或 AI Passport，向导会自动检查固件。",
                           "Local service ready. No sign-in needed. Connect one Waveshare 2.16″ or AI Passport to check its firmware.")
            hint = text("没有反应？请换用支持数据传输的线。微雪可按住 BOOT/− 接入，再松开。", "No response? Try another data cable. On Waveshare, hold BOOT/− while connecting, then release.")
        case .multiple:
            title = text("检测到多台 USB 设备", "Multiple USB boards detected")
            message = text("请仅保留要设置的那一台，向导会自动继续。", "Leave only the board you want to set up connected. Setup will continue automatically.")
        case .restarting:
            title = text("固件已写入，等待设备重启", "Waiting for the board to restart")
            message = text("保持 USB 连接，设备启动后会自动进入配对。", "Keep USB connected. Pairing starts when the board restarts.")
        case .reconnect:
            title = text("固件已写入，请重新连接 USB", "Firmware written. Reconnect USB")
            message = text("尚未收到设备的启动响应。请拔下再插回 USB 数据线，向导会继续检测并自动进入配对。", "The board has not responded yet. Reconnect the USB data cable. Setup will keep checking and continue to pairing.")
        case .waiting:
            title = text("已识别设备，等待配对", "Device detected. Waiting to pair")
            message = text("无需安装固件。请先处理待审批请求，或点击下方按钮发起配对。", "Firmware detected. Finish pending approvals or start pairing below.")
            action = .pair
            button = text("开始配对", "Start pairing")
        case .detecting:
            title = text("已接入 USB，正在检查固件", "USB connected. Checking firmware")
            message = text("首次安装可以先选型号。若检测到已有固件，向导会自动进入配对。", "For a first installation, choose your model now. If firmware responds, setup switches to pairing.")
            hint = text("还需约 \(remaining) 秒。检测期间不会写入设备。", "About \(remaining) seconds left. Nothing is written during detection.")
        case .choose:
            title = text("首次安装固件", "First firmware installation")
            message = text("未检测到 SmartReminder 固件。请核对型号并备份原固件。已安装过？请先重插 USB。", "No SmartReminder response. Check the model and back up the original firmware. Already installed? Reconnect USB first.")
            hint = text("请选择设备型号。两个型号的 USB 标识相同，无法自动区分。", "Choose the model. Both boards use the same USB identifier.")
            if let selected {
                hint = firmwareMessage ?? (ready ? text("固件 \(selected.version) 已下载并通过校验。安装前会再次确认。", "Firmware \(selected.version) is downloaded and verified. You’ll confirm before flashing.")
                     : text("本机固件缺失或校验失败，请从 updates.teneva.ai 下载 \(selected.version)。", "Local firmware missing or damaged. Download \(selected.version) from updates.teneva.ai."))
                button = ready ? text("安装固件…", "Install firmware…") : text("下载并校验固件", "Download and verify")
                action = ready ? .install(selected) : .download(selected)
            }
        case .flashing:
            title = text("正在安装固件", "Installing firmware")
            message = text("请勿拔线。写入完成后设备会重启并自动进入配对。", "Keep USB connected. The board will restart and begin pairing after flashing.")
        case .confirm, .retry:
            title = stage == .retry ? text("配对未完成", "Pairing incomplete") : text("请在设备上确认配对", "Confirm on your device")
            let key: String
            if model == .waveshare, let fw = device?.reportedFirmware {
                key = UpdateCheck.newer("0.3.36", than: fw) ? text("右键", "the right button") : text("中键", "the middle button")
            } else if model == .passport {
                key = text("中键", "the middle button")
            } else {
                key = text("屏幕上的「同意」键", "the button marked Accept")
            }
            if let code = device?.pairCode {
                title = text("核对配对码  ", "Compare code  ") + code
                message = text("请核对设备上的六位码和电脑名称。相同才按\(key)同意。原电脑配对会保留。",
                               "Check the code and Mac name on the board. Press \(key) only if both match. Previous Macs stay paired.")
            } else if device?.macCount != nil {
                message = text("请在设备上核对电脑名称和配对码。已有的电脑配对会保留。", "Compare the Mac name and code on the board. Existing pairings will be kept.")
            } else {
                message = text("核对设备上的电脑名称，按\(key)同意。换电脑配对会替换原配对。", "Check the Mac name and press \(key) to accept. Pairing to another Mac replaces the previous pairing.")
            }
            if stage == .retry { action = .pair; button = text("重新配对", "Retry pairing") }
        case .syncing:
            title = text("已配对，正在同步 Wi-Fi", "Paired. Syncing Wi-Fi")
            message = text("请保持 USB 连接。低功耗蓝牙优先，Wi-Fi 用作备用。", "Keep USB connected. Bluetooth LE takes priority and Wi-Fi is optional.")
        case .done:
            title = text("设备已配对", "Device paired")
            message = text("可以发送一条测试通知，在设备屏幕上确认。蓝牙或 Wi-Fi 连上后就可以拔线。", "Send a test notification and check the device screen. Unplug after Bluetooth or Wi-Fi connects.")
            if pairedBoard?.wifiSupported == false {
                message = pairedBoard?.bluetooth == true
                    ? text("可发送测试通知。蓝牙连上后再拔线。", "Send a test notification. Unplug once Bluetooth connects.")
                    : text("请保持 USB 连接，可发送测试通知。", "Keep USB connected to send a test notification.")
            } else if let summary = pairedBoard?.wifiSummary(english: english), !offerBackup || pairedBoard?.wifiChecking == true {
                message = summary + "\n" + message
            } else if offerBackup {
                message = text("蓝牙连上后就可以拔线。备用 Wi-Fi 尚未配置，可现在设置，也可稍后在主菜单设置。",
                               "Unplug once Bluetooth connects. You can set up backup Wi-Fi now or later in the main menu.")
            }
            if let migrationID, let board = pairedBoard, board.id == migrationID, board.model == .passport,
               board.usbUpdateSupported != false, device?.reportedFirmware == FirmwareBoard.passport.version {
                title = text("固件已升级，设备已配对", "Firmware updated and device paired")
            }
            if let board = pairedBoard, board.offersLegacyUpgrade {
                let version = FirmwareBoard.passport.version
                message = board.legacyUpgrade == "ready"
                    ? text("可通过蓝牙验证这台设备，然后用 USB 升级至 \(version)。请保持连接。也可以点「完成」稍后升级。",
                           "Bluetooth verifies this device for a USB upgrade to \(version). Keep it connected, or choose Done to upgrade later.")
                    : text("要升级旧固件，请保持 USB 连接，打开 Mac 蓝牙并等待这台设备连上。连接后即可升级。",
                           "Leave USB connected and enable Bluetooth on this Mac. The upgrade will be available when this device connects.")
            } else if pairedBoard?.usbUpdateSupported == false {
                message += text("\n当前固件不支持 USB 验证，无法直接更新。", "\nUSB verification unavailable. Direct update disabled.")
            }
            if let testMessage { hint += "\n" + testMessage }
            action = .finish
            button = text("完成", "Done")
        }
        if stage == .waiting || stage == .retry {
            if device?.standby == true {
                title = text("已配对，等待切换", "Paired, waiting to switch")
                message = text("先完成设备上的请求。在「设置 → 电脑」选择此电脑或自动，无需再次配对。", "Finish pending requests on the board. In Settings → Mac select this Mac or Auto. No need to pair again.")
                action = nil
            } else if device?.macCount == 4 {
                title = text("已保存 4 台电脑", "Four Macs already paired")
                message = text("在设备「设置 → 电脑」选择不用的电脑，选择「移除电脑」并确认，再重试配对。", "On the board, select an unused Mac in Settings → Mac. Choose Forget Mac and confirm, then retry pairing.")
                action = nil
            }
        }
        let step = [.connecting, .unplugged, .multiple, .detecting].contains(stage) ? 0 :
            [.choose, .flashing, .restarting, .reconnect].contains(stage) ? 1 : 2
        steps[1].stringValue = step == 2 ? text("2   已检测到固件", "2   Firmware found") : text("2   安装固件", "2   Firmware")
        for (index, label) in steps.enumerated() {
            label.textColor = index < step || stage == .done ? .systemGreen : (index == step ? .controlAccentColor : .secondaryLabelColor)
            label.layer?.backgroundColor = label.textColor?.withAlphaComponent(0.10).cgColor
        }
        if downloading { hint = text("正在从 updates.teneva.ai 下载并校验固件…", "Downloading and verifying firmware…"); action = nil }
        if heading.stringValue != title { heading.stringValue = title }
        if detail.stringValue != message { detail.stringValue = message }
        if caption.stringValue != hint { caption.stringValue = hint }
        picker.isHidden = stage != .choose && stage != .detecting
        picker.isEnabled = !downloading
        loginButton.isHidden = stage != .done || !canSignIn || onHubLogin == nil ||
            device?.hubKeySaved != true || device?.keyAttachment == nil
        loginButton.isEnabled = testTask == nil
        testButton.isHidden = stage != .done || onTest == nil
        testButton.isEnabled = testTask == nil
        primary.frame = stage == .done ? NSRect(x: 390, y: 16, width: 98, height: 32)
                                       : NSRect(x: 260, y: 16, width: 228, height: 32)
        primary.title = button
        primary.isHidden = action == nil
        primary.keyEquivalent = action != nil ? "\r" : ""
        (primary.window ?? window)?.defaultButtonCell = action == nil ? nil : primary.cell as? NSButtonCell
        let legacy = stage == .done && pairedBoard?.offersLegacyUpgrade == true
        later.isHidden = stage == .done && !offerBackup && !legacy
        later.isEnabled = !legacy || (attachmentID != nil && pairedBoard?.legacyUpgrade == "ready" && !downloading && testTask == nil)
        later.keyEquivalent = stage == .done ? "" : "\u{1b}"
        later.title = legacy ? text("升级旧固件…", "Upgrade firmware…") : stage == .done ? text("设置备用 Wi-Fi…", "Set up backup Wi-Fi…") :
            stage == .flashing ? text("后台运行", "Run in background") : text("稍后设置", "Set up later")
    }
}
