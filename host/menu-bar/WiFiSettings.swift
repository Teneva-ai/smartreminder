import AppKit
import Foundation
import UniformTypeIdentifiers
import Security

enum WifiSetupViewMode: Equatable {
    case configuration, connected, reconnecting

    func dismissAction(optionalBackup: Bool, saving: Bool, waiting: Bool) -> WifiDismissAction {
        if saving || waiting { return .disabled }
        if self == .connected { return .done }
        return self == .configuration && optionalBackup ? .skip : .disabled
    }
}

enum WifiDismissAction {
    case disabled, skip, done, cancelChange

    @MainActor func apply(to button: NSButton, save: NSButton, window: NSWindow?, allowSaveKey: Bool) {
        window?.defaultButtonCell = nil
        button.isEnabled = self != .disabled
        save.keyEquivalent = allowSaveKey ? "\r" : ""
        button.keyEquivalent = self == .done ? "\r" : self == .cancelChange ? "\u{1b}" : ""
        button.bezelColor = self == .done ? .controlAccentColor : nil
        if self == .done { window?.defaultButtonCell = button.cell as? NSButtonCell }
    }
}
// Manual pairing may prompt once per network. A board request may prompt
// only for the Mac's current personal network. Reconnects stay silent.
struct PairingKeychain {
    let deviceID: String?
    private var attempted = Set<String>()

    let deviceSync: Bool

    init(deviceID: String? = nil, deviceSync: Bool = false) {
        self.deviceID = deviceID
        self.deviceSync = deviceSync
    }

    mutating func begin(id: String, ssid: String, phase: String, attached: Bool, edited: Set<String>,
                        currentSSID: String = "", enterprise: Bool = false, background: Bool = false) -> Bool {
        if deviceSync {
            guard !background, attempted.isEmpty, !enterprise, !edited.contains("network"),
                  ssid.utf8.elementsEqual(currentSSID.utf8) else { return false }
        }
        guard id == deviceID, attached, !ssid.isEmpty, phase == "credentials-required",
              edited.isDisjoint(with: ["password", "username", "auth", "identity", "trust"]) else { return false }
        return attempted.insert(ssid).inserted
    }
}

struct WifiSetupPresentation {
    static func boardName(_ model: String?, english: Bool) -> String? {
        switch model {
        case "waveshare-amoled-2.16": return english ? "Waveshare" : "微雪"
        case "folotoy-passport": return "AI Passport"
        default: return nil
        }
    }

    static func showDock(modal: Bool, visible: Bool, minimized: Bool) -> Bool {
        modal || visible || minimized
    }

    static func shouldPresent(bluetooth: Bool, enrollment: Bool, attached: Bool,
                              saved: Bool = false, usingWifi: Bool = false) -> Bool {
        attached && !usingWifi && (!bluetooth || (enrollment && !saved))
    }

    static func backupReady(bluetooth: Bool, saved: Bool) -> Bool {
        bluetooth && saved
    }

    static func mode(serviceConnected: Bool, hasConnected: Bool, editing: Bool) -> WifiSetupViewMode {
        if editing { return .configuration }
        if serviceConnected { return .connected }
        return hasConnected ? .reconnecting : .configuration
    }
}

@MainActor
final class WifiSettingsController: NSWindowController, NSWindowDelegate, NSComboBoxDelegate {
    private let endpoint: URL
    private let tokenFile: URL
    private let helper: URL
    private let english: Bool
    private let session: URLSession
    private let device = NSPopUpButton()
    private let network = NSComboBox()
    private let auth = NSPopUpButton()
    private let username = NSTextField()
    private let identity = NSTextField()
    private let password = NSSecureTextField()
    private let fingerprint = NSTextField()
    private let certificate = NSTextField(wrappingLabelWithString: "")
    private let status = NSTextField(wrappingLabelWithString: "")
    private let feedback = NSTextField(wrappingLabelWithString: "")
    private let scanButton = NSButton()
    private let readButton = NSButton()
    private let certificateButton = NSButton()
    private let saveButton = NSButton()
    private let advancedButton = NSButton()
    private let doneButton = NSButton()
    private let changeButton = NSButton()
    private let firmwareButton = NSButton()
    var onCheckFirmware: (() -> Void)?
    private let bellButton = NSButton()
    var onShowBell: ((NSButton) -> Void)? {
        didSet { bellButton.isHidden = onShowBell == nil }
    }
    private let checkmark = NSImageView()
    private var changeRequestedID: String?
    private var headerLabel: NSTextField?
    private var descriptionLabel: NSTextField?
    private var noteLabel: NSTextField?
    private var editingConfiguration = false
    private var hasConnected = false
    private var serviceConnected = false
    private var bluetoothConnected = false
    private var wifiOff = false
    private var wifiDetail: String?
    private var verifiesNetworks = false
    private var backupSaved = false
    private var awaitingConnection = false
    private var renderedViewMode: WifiSetupViewMode?
    private var preparing = false
    private var networkGeneration = 0
    private var viewMode: WifiSetupViewMode { WifiSetupPresentation.mode(serviceConnected: serviceConnected, hasConnected: hasConnected, editing: editingConfiguration) }
    private var formGrid: NSGridView?
    private var gridWidth: NSLayoutConstraint?
    private var renderedDeviceCount = -1
    private var renderedTarget: String?
    private var renderedUSB = false
    private var contentWidth: NSLayoutConstraint?
    private var advanced = false
    private var profilePhase = "loading"
    private var missingFields: Set<String> = []
    private var edited: Set<String> = []
    private var applyingProfile = false
    private var prepareKey = ""
    private var lastPrepare = Date.distantPast
    private var lastNetworkEdit = Date.distantPast
    private var pendingConnect: Date?
    private var usbOffer: String?
    private var usbIds: Set<String> = []
    private var syncBleIds: Set<String> = []
    private var provisionIds: Set<String> { usbIds.union(syncBleIds) }
    private var ids: [String] = []
    private var boardNames: [String: String] = [:]
    var deviceName: ((String) -> String?)?
    private var selectedDeviceID: String?

    func closeIfSelected(_ id: String) {
        if selectedDeviceID == id { window?.close() }
    }

    private var requestedDeviceID: String?
    private var pairingDeviceID: String?
    private var keychain = PairingKeychain()
    private var caPem = ""
    private var country: String?
    private var loadedSSID = ""
    private var saving = false
    private var busy = false
    private var refreshing = false
    private var timer: Timer?
    var onPageSize: ((NSWindow, NSSize) -> Void)?
    private var formVisible: Bool { network.window?.isVisible == true }

    init(endpoint: URL, tokenFile: URL, helper: URL, language: String) {
        self.endpoint = endpoint; self.tokenFile = tokenFile; self.helper = helper
        english = language == "en"
        let config = URLSessionConfiguration.ephemeral
        config.connectionProxyDictionary = [:]
        session = URLSession(configuration: config)
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 640, height: 390),
                              styleMask: [.titled, .closable, .miniaturizable], backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.contentMinSize = NSSize(width: 460, height: 180)
        super.init(window: window)
        window.title = text("Wi-Fi 设置", "Wi-Fi settings")
        window.delegate = self
        // Reopening the app can be the only way to reach the bell on a
        // crowded or notched display. Keep the network form and its defaults.
        bellButton.image = NSImage(systemSymbolName: "bell", accessibilityDescription: "SmartReminder")
        bellButton.imagePosition = .imageOnly
        bellButton.bezelStyle = .texturedRounded
        bellButton.toolTip = text("打开 SmartReminder 菜单", "Open the SmartReminder menu")
        bellButton.setAccessibilityLabel("SmartReminder")
        bellButton.target = self
        bellButton.action = #selector(openBell)
        bellButton.isHidden = true
        bellButton.frame = NSRect(x: 0, y: 2, width: 36, height: 24)
        let accessory = NSTitlebarAccessoryViewController()
        accessory.layoutAttribute = .right
        accessory.view = NSView(frame: NSRect(x: 0, y: 0, width: 44, height: 28))
        accessory.view.addSubview(bellButton)
        window.addTitlebarAccessoryViewController(accessory)
        window.center()
        build()
        let args = ProcessInfo.processInfo.arguments
        let target = args.firstIndex(of: "--wifi-target").flatMap { $0 + 1 < args.count ? args[$0 + 1] : nil }
        network.stringValue = target ?? ""
    }
    required init?(coder: NSCoder) { fatalError("init(coder:) is unsupported") }
    private func text(_ zh: String, _ en: String) -> String { english ? en : zh }

    @objc private func openBell() {
        guard !busy, !saving else { return }
        onShowBell?(bellButton)
    }

    override func showWindow(_ sender: Any?) {
        super.showWindow(sender)
        beginPresentation()
    }

    func beginPresentation() {
        fitWindow()
        if timer == nil {
            timer = Timer(timeInterval: 2, repeats: true) { [weak self] _ in
                Task { @MainActor in await self?.refresh() }
            }
            if let timer { RunLoop.main.add(timer, forMode: .common); RunLoop.main.add(timer, forMode: .modalPanel) }
        }
        prepareKey = ""
        if !editingConfiguration && usbOffer == nil { pendingConnect = Date() }
        updateFields()
        Task { await refresh() }
    }
    func selectDevice(_ id: String, optionalBackup: Bool, manualPairing: Bool, deviceSync: Bool = false, usbOffer: String? = nil) {
        self.usbOffer = usbOffer
        keychain = PairingKeychain(deviceID: manualPairing || deviceSync || usbOffer != nil ? id : nil,
                                    deviceSync: deviceSync || usbOffer != nil)
        networkGeneration += 1
        changeRequestedID = nil
        selectedDeviceID = id
        refreshDeviceTitle()
        requestedDeviceID = id
        ids.removeAll()
        device.removeAllItems()
        saveButton.isEnabled = false
        pairingDeviceID = optionalBackup ? id : nil
        hasConnected = false; serviceConnected = false; editingConfiguration = optionalBackup
        wifiDetail = nil; verifiesNetworks = false
        bluetoothConnected = false; backupSaved = false; awaitingConnection = false
        advanced = false
        applyingProfile = true; network.stringValue = ""; applyingProfile = false
        clearLoadedSecrets()
        pendingConnect = usbOffer == nil ? Date() : nil
    }
    func refreshDeviceTitle() {
        var title = text("Wi-Fi 设置", "Wi-Fi settings")
        if let id = selectedDeviceID {
            let name = deviceName?(id) ?? boardNames[id]
            title += " · " + (name.map { $0 + " " } ?? "") + id.suffix(4)
        }
        if window?.title != title { window?.title = title }
    }
    func macNetworkChanged() {
        // A new association invalidates the old form and all loaded secrets.
        // A board requested the previous network. Do not silently save the
        // next association or ask again, even if another change follows.
        if keychain.deviceSync { keychain = PairingKeychain(deviceID: usbOffer == nil ? nil : selectedDeviceID, deviceSync: true) }
        networkGeneration += 1
        if changeRequestedID != nil {
            applyingProfile = true; network.stringValue = ""; applyingProfile = false
            clearLoadedSecrets()
            return
        }
        hasConnected = false; serviceConnected = false; editingConfiguration = pairingDeviceID != nil; awaitingConnection = false
        applyingProfile = true; network.stringValue = ""; applyingProfile = false
        clearLoadedSecrets()
        if !keychain.deviceSync { pendingConnect = Date() }
        if formVisible { Task { await refresh() } }
    }
    var onClose: (() -> Void)?
    func windowWillClose(_ notification: Notification) {
        networkGeneration += 1
        // This controller is reused. Keep the compact layout after success, but
        // require a fresh status response before offering Done on the next open.
        serviceConnected = false; editingConfiguration = false; awaitingConnection = false
        profilePhase = "loading"
        renderedViewMode = nil
        requestedDeviceID = nil
        selectedDeviceID = nil
        usbOffer = nil
        changeRequestedID = nil
        refreshDeviceTitle()
        keychain = PairingKeychain()
        if pairingDeviceID != nil {
            pairingDeviceID = nil
            applyingProfile = true; network.stringValue = ""; applyingProfile = false
            username.stringValue = ""; identity.stringValue = ""
        }
        onClose?()
        timer?.invalidate(); timer = nil
        pendingConnect = nil; prepareKey = ""; edited.removeAll()
        password.stringValue = ""; caPem = ""; fingerprint.stringValue = ""; loadedSSID = ""
        certificate.stringValue = text("尚未读取服务器信任信息", "Server trust has not been loaded")
        status.textColor = .secondaryLabelColor
        status.stringValue = text("正在读取设备状态…", "Reading device status…")
        updateFields()
    }

    private func build() {
        guard let content = window?.contentView else { return }
        let title = NSTextField(labelWithString: text("给设备配置 Wi-Fi", "Set up device Wi-Fi"))
        headerLabel = title
        title.font = .systemFont(ofSize: 21, weight: .semibold)
        let description = NSTextField(wrappingLabelWithString: text(
            "通过 USB 或蓝牙连接已配对的设备。设备可连接与电脑不同的 2.4 GHz 接入点。",
            "Use USB or paired Bluetooth on supported firmware. The board can use a different 2.4 GHz access point from this Mac."))
        descriptionLabel = description
        network.isEditable = true; network.completes = true; network.delegate = self
        network.placeholderString = text("选择或输入 Wi-Fi 名称", "Choose or enter the Wi-Fi name")
        network.setAccessibilityLabel("Wi-Fi SSID")
        for field in [username, identity, password, fingerprint] { field.delegate = self }
        username.placeholderString = text("公司 Wi-Fi 用户名", "Enterprise Wi-Fi username")
        identity.placeholderString = text("留空时使用用户名", "Leave empty to use the username")
        password.placeholderString = text("Wi-Fi 密码", "Wi-Fi password")
        password.setAccessibilityLabel(text("Wi-Fi 密码", "Wi-Fi password"))
        fingerprint.placeholderString = text("已信任服务器证书的 SHA-256 指纹", "Trusted server certificate SHA-256 fingerprint")
        auth.addItems(withTitles: [text("个人 Wi-Fi", "Personal Wi-Fi"), text("企业 Wi-Fi · PEAP/MSCHAPv2", "Enterprise · PEAP/MSCHAPv2")])
        auth.target = self; auth.action = #selector(authChanged)
        device.target = self; device.action = #selector(deviceChanged)
        configure(scanButton, text("扫描网络", "Scan"), #selector(scan))
        configure(readButton, text("从 Mac 读取配置", "Read from Mac"), #selector(readProfile))
        configure(certificateButton, text("选择 CA 证书…", "Choose CA…"), #selector(chooseCertificate))
        configure(saveButton, text("连接设备", "Connect device"), #selector(save))
        configure(advancedButton, text("高级设置…", "Advanced…"), #selector(toggleAdvanced))
        configure(doneButton, text("完成", "Done"), #selector(finish))
        let networkRow = NSStackView(views: [network, scanButton]); networkRow.spacing = 8
        network.widthAnchor.constraint(greaterThanOrEqualToConstant: 320).isActive = true
        let certificateRow = NSStackView(views: [certificate, certificateButton]); certificateRow.spacing = 8
        certificate.widthAnchor.constraint(greaterThanOrEqualToConstant: 280).isActive = true
        let grid = NSGridView(views: [
            [NSTextField(labelWithString: text("设备", "Device")), device],
            [NSTextField(labelWithString: text("Wi-Fi 名称", "Wi-Fi name")), networkRow],
            [NSTextField(labelWithString: text("认证方式", "Authentication")), auth],
            [NSTextField(labelWithString: text("用户名", "Username")), username],
            [NSTextField(labelWithString: text("外层身份", "Outer identity")), identity],
            [NSTextField(labelWithString: text("密码", "Password")), password],
            [NSTextField(labelWithString: text("服务器 CA", "Server CA")), certificateRow],
            [NSTextField(labelWithString: text("服务器指纹", "Server pin")), fingerprint]
        ])
        formGrid = grid
        grid.rowSpacing = 14; grid.columnSpacing = 14
        grid.column(at: 0).width = 88
        grid.column(at: 0).xPlacement = .trailing
        grid.column(at: 1).xPlacement = .fill
        let note = NSTextField(wrappingLabelWithString: text(
            "优先读取服务和 Mac 已有信息，缺少的内容才需要填写。企业网络可先在 Mac 登录并信任服务器，证书取得后会自动继续。密码只通过已配对的 USB 或加密蓝牙连接发送。",
            "Existing service and Mac settings are read first. Fill in only missing fields. For enterprise networks, sign in and trust the server on the Mac first; setup continues when its certificate is available. Passwords use paired USB or encrypted Bluetooth only."))
        noteLabel = note
        note.font = .systemFont(ofSize: 12); note.textColor = .secondaryLabelColor
        status.font = .systemFont(ofSize: 13, weight: .medium)
        feedback.font = .systemFont(ofSize: 12); feedback.textColor = .secondaryLabelColor
        status.stringValue = text("正在读取设备状态…", "Reading device status…")
        certificate.stringValue = text("尚未读取服务器信任信息", "Server trust has not been loaded")
        let spacer = NSView()
        spacer.setContentHuggingPriority(.defaultLow, for: .horizontal)
        configure(changeButton, text("更换网络…", "Change network…"), #selector(changeNetwork))
        changeButton.isBordered = false
        changeButton.contentTintColor = .secondaryLabelColor
        changeButton.setContentHuggingPriority(.required, for: .horizontal)
        configure(firmwareButton, text("检查设备固件…", "Check device firmware…"), #selector(checkFirmware))
        firmwareButton.isHidden = true
        let buttons = NSStackView(views: [advancedButton, readButton, firmwareButton, changeButton, spacer, saveButton, doneButton])
        buttons.spacing = 10
        for button in [advancedButton, readButton, saveButton, doneButton] {
            button.setContentCompressionResistancePriority(.required, for: .horizontal)
        }
        doneButton.widthAnchor.constraint(greaterThanOrEqualToConstant: 76).isActive = true
        checkmark.image = NSImage(systemSymbolName: "checkmark.circle.fill", accessibilityDescription: nil)
        checkmark.symbolConfiguration = .init(pointSize: 22, weight: .medium)
        checkmark.contentTintColor = .systemGreen
        let heading = NSStackView(views: [checkmark, title])
        heading.alignment = .centerY
        let layout = NSStackView(views: [heading, description, grid, note, status, feedback, buttons])
        layout.orientation = .vertical; layout.alignment = .leading; layout.spacing = 18
        layout.translatesAutoresizingMaskIntoConstraints = false
        content.addSubview(layout)
        gridWidth = grid.widthAnchor.constraint(equalTo: layout.widthAnchor)
        gridWidth?.isActive = true
        contentWidth = content.widthAnchor.constraint(equalToConstant: 640)
        contentWidth?.isActive = true
        NSLayoutConstraint.activate([
            layout.leadingAnchor.constraint(equalTo: content.leadingAnchor, constant: 22),
            layout.trailingAnchor.constraint(equalTo: content.trailingAnchor, constant: -22),
            layout.topAnchor.constraint(equalTo: content.topAnchor, constant: 24),
            layout.bottomAnchor.constraint(lessThanOrEqualTo: content.bottomAnchor, constant: -20),
            buttons.widthAnchor.constraint(equalTo: layout.widthAnchor),
            note.widthAnchor.constraint(equalTo: layout.widthAnchor),
            description.widthAnchor.constraint(equalTo: layout.widthAnchor),
            status.widthAnchor.constraint(equalTo: layout.widthAnchor),
            feedback.widthAnchor.constraint(equalTo: layout.widthAnchor)
        ])
        applyingProfile = true; authChanged(); applyingProfile = false
    }
    private func configure(_ button: NSButton, _ title: String, _ action: Selector) {
        button.title = title; button.bezelStyle = .rounded; button.target = self; button.action = action
    }
    @objc private func authChanged() {
        if !applyingProfile { edited.insert("auth") }
        updateFields()
    }
    private func fitWindow() {
        guard let window else { return }
        let compact = viewMode != .configuration
        let width: CGFloat = compact ? 460 : 640
        let needsAccount = formGrid?.row(at: 3).isHidden == false || formGrid?.row(at: 5).isHidden == false
        let summaryHeight: CGFloat = viewMode == .connected ? 180 : 202
        let height: CGFloat = compact ? summaryHeight + (ids.count > 1 ? 48 : 0) : (advanced ? 640 : needsAccount ? 446 : 390)
        let old = window.frame
        contentWidth?.constant = width
        window.contentMinSize = NSSize(width: width, height: 180)
        let size = NSSize(width: width, height: height)
        if let onPageSize {
            onPageSize(window, size)
            return
        }
        guard let content = window.contentView else { return }
        if abs(content.frame.width - width) < 1 && abs(content.frame.height - height) < 1 { return }
        var frame = window.frameRect(forContentRect: NSRect(origin: .zero, size: size))
        frame.origin = NSPoint(x: round(old.midX - frame.width / 2), y: round(old.midY - frame.height / 2))
        window.setFrame(window.constrainFrameRect(frame, to: window.screen), display: true)
    }

    private var dismissAction: WifiDismissAction {
        if changeRequestedID != nil && viewMode != .configuration { return .cancelChange }
        return viewMode.dismissAction(optionalBackup: pairingDeviceID != nil, saving: saving, waiting: awaitingConnection)
    }
    private func updateFields() {
        let id = ids.indices.contains(device.indexOfSelectedItem) ? ids[device.indexOfSelectedItem] : nil
        let attached = id.map { usbIds.contains($0) } == true
        let target = device.titleOfSelectedItem
        // A profile lookup can finish after the compact layout is already visible.
        changeButton.isEnabled = id != nil && !busy
        if viewMode != .configuration && renderedViewMode == viewMode && renderedDeviceCount == ids.count &&
            renderedUSB == attached && renderedTarget == target { return }
        let waitingForUSB = dismissAction == .cancelChange
        let complete = viewMode == .connected
        checkmark.isHidden = !complete || waitingForUSB
        status.isHidden = complete || waitingForUSB
        firmwareButton.isHidden = usbOffer == nil || verifiesNetworks || !attached || advanced || viewMode != .configuration || onCheckFirmware == nil
        firmwareButton.isEnabled = !busy
        saveButton.isHidden = viewMode != .configuration
        changeButton.isHidden = viewMode == .configuration || waitingForUSB
        doneButton.title = waitingForUSB ? text("取消更换", "Cancel change")
            : dismissAction == .skip ? text("跳过", "Skip") : text("完成", "Done")
        dismissAction.apply(to: doneButton, save: saveButton, window: doneButton.window ?? window,
                            allowSaveKey: viewMode == .configuration && !saving && !awaitingConnection)
        if usbOffer != nil && dismissAction == .skip { doneButton.keyEquivalent = "\u{1b}" }
        if viewMode != .configuration {
            renderedViewMode = viewMode
            renderedDeviceCount = ids.count
            renderedUSB = attached
            renderedTarget = target
            // A grid with every row hidden collapses to the label column's width.
            // Detach it entirely instead of letting it size the completion window.
            gridWidth?.isActive = false
            formGrid?.row(at: 0).isHidden = false
            noteLabel?.isHidden = true
            feedback.isHidden = true
            for row in 1...7 { formGrid?.row(at: row).isHidden = true }
            advancedButton.isHidden = true; readButton.isHidden = true
            formGrid?.isHidden = ids.count <= 1
            changeButton.title = bluetoothConnected ? text("更换备用网络…", "Change backup network…") : text("更换网络…", "Change network…")
            let name = target ?? text("设备", "the device")
            if waitingForUSB {
                headerLabel?.stringValue = text("请连接 USB", "Connect USB to change networks")
                descriptionLabel?.stringValue = text("请用 USB 数据线将 \(name) 接到这台 Mac。\n连接后即可选择新的 2.4 GHz 网络。",
                    "Connect \(name) to this Mac with a USB data cable. Then choose a new 2.4 GHz network.")
            } else if complete {
                headerLabel?.stringValue = bluetoothConnected ? text("备用 Wi-Fi 已保存", "Backup Wi-Fi saved")
                    : text("Wi-Fi 已连接", "Wi-Fi connected")
                let channel = bluetoothConnected ? text("蓝牙", "Bluetooth") : "Wi-Fi"
                let subject = ids.count == 1 ? name : text("设备", "The device")
                let active = text("\(subject) 正通过\(channel)接收通知。", "\(subject) is receiving notifications over \(channel).")
                let detail = wifiOff ? text("设备 Wi-Fi 已关闭，请在设备设置中开启。", "Wi-Fi is off. Enable it in device settings.")
                    : attached ? text("现在可以拔掉 USB 线。", "You can unplug USB now.")
                    : bluetoothConnected ? text("优先使用蓝牙，断开后可通过已连接的 Wi-Fi 接收通知。", "Bluetooth takes priority. Connected Wi-Fi can take over if Bluetooth disconnects.")
                    : text("可以关闭此窗口。", "You can close this window.")
                descriptionLabel?.stringValue = active + "\n" + (wifiDetail ?? detail)
            } else {
                headerLabel?.stringValue = text("正在重新连接", "Reconnecting")
                descriptionLabel?.stringValue = text("关闭窗口后，服务仍会在后台重试。", "The service keeps retrying after you close this window.")
            }
            fitWindow()
            return
        }
        renderedViewMode = .configuration
        contentWidth?.constant = 640
        formGrid?.isHidden = false
        gridWidth?.isActive = true
        noteLabel?.isHidden = false
        feedback.isHidden = false
        formGrid?.row(at: 0).isHidden = ids.count == 1
        formGrid?.row(at: 1).isHidden = false; formGrid?.row(at: 2).isHidden = !advanced
        advancedButton.isHidden = false; readButton.isHidden = !advanced
        headerLabel?.stringValue = text("给设备配置 Wi-Fi", "Set up device Wi-Fi")
        descriptionLabel?.stringValue = text("优先读取已有设置，只需补填缺少的信息。", "Existing settings are read first. Fill in only missing information.")
        noteLabel?.stringValue = text("自动监测 Mac 网络变化；仅支持 2.4 GHz。公司网络首次使用时需先在 Mac 登录并确认服务器证书。", "Mac network changes are detected automatically; 2.4 GHz is required. For a new enterprise network, first sign in and confirm server trust on the Mac.")
        if bluetoothConnected {
            headerLabel?.stringValue = hasConnected && editingConfiguration
                ? text("更换备用 Wi-Fi", "Change backup Wi-Fi")
                : text("设置备用 Wi-Fi", "Set up backup Wi-Fi")
            descriptionLabel?.stringValue = text("通知优先通过蓝牙投递，Wi-Fi 可作为备用连接。", "Notifications prefer Bluetooth. Wi-Fi provides a backup connection.")
        }
        if usbOffer != nil {
            headerLabel?.stringValue = text("要同步 Wi-Fi 吗？", "Sync Wi-Fi to this board?")
            descriptionLabel?.stringValue = text("Mac 的网络已变化。请核对设备和 2.4 GHz 网络。点「同步」后才会发送，跳过会保留原配置。",
                "The Mac network has changed. Check the board and 2.4 GHz network. Choose Sync to send settings or Skip to keep the saved networks.")
        } else if keychain.deviceSync {
            headerLabel?.stringValue = text("同步网络", "Sync Wi-Fi")
            descriptionLabel?.stringValue = text("请核对设备和 2.4 GHz 网络。可允许钥匙串填入当前网络的密码，也可手动输入。",
                "Check the board and 2.4 GHz network. Allow Keychain to fill the current password or enter it manually.")
        } else if let id = pairingDeviceID {
            headerLabel?.stringValue = text("设备已配对", "Device paired")
            let target = (deviceName?(id).map { $0 + " " } ?? "") + id.suffix(4)
            descriptionLabel?.stringValue = text("为设备 " + target + " 设置备用 Wi-Fi（可选）。优先使用蓝牙，也可以跳过，稍后从主菜单设置。",
                                                  "Set up optional backup Wi-Fi for " + target + ". Bluetooth takes priority. You can skip this and use the main menu later.")
        }
        if !firmwareButton.isHidden {
            noteLabel?.stringValue = text("当前固件只保存一个网络。建议先更新固件，验证成功后再保存，并保留原网络。",
                "This firmware stores only one network. Update it first to test new networks before saving and keep the previous one.")
        }
        let enterprise = auth.indexOfSelectedItem == 1
        auth.isEnabled = advanced
        for control in [username, identity, fingerprint] { control.isEnabled = enterprise }
        certificateButton.isEnabled = enterprise && !busy
        certificate.textColor = enterprise ? .labelColor : .secondaryLabelColor
        let systemLogin = ["loading", "login-required", "certificate-pending"].contains(profilePhase)
        formGrid?.row(at: 3).isHidden = !enterprise || (!advanced && (systemLogin || (!missingFields.contains("username") && !username.stringValue.isEmpty)))
        let unavailableNetwork = ["wifi-unavailable", "read-failed", "unsupported-band", "network-not-found", "read-timeout", "choose-network", "permissions-required"].contains(profilePhase)
        formGrid?.row(at: 5).isHidden = !advanced && (unavailableNetwork || systemLogin || (!missingFields.contains("password") && (profilePhase == "ready" || !password.stringValue.isEmpty)))
        for row in [4, 6, 7] { formGrid?.row(at: row).isHidden = !enterprise || !advanced }
        if profilePhase == "unsupported-band" { saveButton.isEnabled = false }
        saveButton.title = profilePhase == "permissions-required" ? text("允许读取 Wi-Fi…", "Allow Wi-Fi access…") : profilePhase == "unsupported-band" ? text("需要 2.4 GHz", "2.4 GHz required") : ["login-required", "certificate-pending"].contains(profilePhase) ? text("先在 Mac 登录", "Sign in on Mac first") : (bluetoothConnected || pairingDeviceID != nil) ? text("保存备用网络", "Save backup") : text("连接设备", "Connect device")
        if usbOffer != nil && ["ready", "credentials-required"].contains(profilePhase) {
            saveButton.title = text("同步", "Sync")
        }
        if ["read-failed", "read-timeout", "wifi-unavailable"].contains(profilePhase) {
            saveButton.title = text("重新读取", "Retry")
        }
        advancedButton.title = advanced ? text("收起高级设置", "Hide advanced") : text("高级设置…", "Advanced…")
        fitWindow()
    }
    @objc private func checkFirmware() {
        guard !busy, !saving, !firmwareButton.isHidden, let onCheckFirmware else { return }
        close()
        onCheckFirmware()
    }
    @objc private func finish() {
        guard dismissAction != .disabled else { return }
        if dismissAction == .cancelChange {
            changeRequestedID = nil
            renderedViewMode = nil
            updateFields()
            return
        }
        close()
    }
    private func finishConnection() {
        if profilePhase == "complete" && !editingConfiguration && !awaitingConnection { return }
        keychain = PairingKeychain()
        usbOffer = nil
        serviceConnected = true; hasConnected = true; editingConfiguration = false; awaitingConnection = false
        pendingConnect = nil; advanced = false
        profilePhase = "complete"; missingFields.removeAll()
        password.stringValue = ""; caPem = ""; fingerprint.stringValue = ""
        updateFields()
    }
    @objc private func toggleAdvanced() { advanced.toggle(); updateFields() }
    func openLocationSettings() { openSettings(location: true) }
    @objc private func openLoginSettings() { openSettings(location: profilePhase == "permissions-required") }
    private func openSettings(location: Bool) {
        let link = location ? "x-apple.systempreferences:com.apple.preference.security?Privacy_LocationServices" : "x-apple.systempreferences:com.apple.wifi-settings-extension"
        if let url = URL(string: link), NSWorkspace.shared.open(url) { return }
        NSWorkspace.shared.open(URL(fileURLWithPath: "/System/Applications/System Settings.app"))
    }
    @objc private func deviceChanged() {
        changeRequestedID = nil
        networkGeneration += 1
        keychain = PairingKeychain()
        hasConnected = false; serviceConnected = false; editingConfiguration = false
        wifiDetail = nil; verifiesNetworks = false
        bluetoothConnected = false; backupSaved = false; awaitingConnection = false
        pendingConnect = nil; prepareKey = ""; clearLoadedSecrets()
        applyingProfile = true; network.stringValue = ""; applyingProfile = false
        Task { await refresh() }
    }
    func controlTextDidChange(_ obj: Notification) {
        guard !applyingProfile else { return }
        if obj.object as? NSComboBox === network {
            if !loadedSSID.utf8.elementsEqual(network.stringValue.utf8) { clearLoadedSecrets() }
            edited.insert("network"); lastNetworkEdit = Date()
        } else if let field = obj.object as? NSTextField {
            if field === username { edited.insert("username") }
            if field === password { edited.insert("password") }
            if field === identity { edited.insert("identity") }
            if field === fingerprint { edited.insert("trust") }
        }
    }
    func comboBoxSelectionDidChange(_ notification: Notification) {
        guard !applyingProfile else { return }
        if !loadedSSID.utf8.elementsEqual(network.stringValue.utf8) { clearLoadedSecrets() }
        if usbOffer == nil { pendingConnect = Date() }
        Task { await prepareProfile(refresh: false) }
    }
    private func clearLoadedSecrets() {
        pendingConnect = nil; prepareKey = ""; edited.removeAll()
        password.stringValue = ""; username.stringValue = ""; identity.stringValue = ""
        caPem = ""; fingerprint.stringValue = ""; loadedSSID = ""
        profilePhase = "loading"; missingFields = ["username", "password"]
        certificate.stringValue = text("等待自动读取服务器信任信息", "Waiting to read server trust")
        feedback.stringValue = text("将自动检查所选网络。", "The selected network will be checked automatically.")
        updateFields()
    }
    private func setBusy(_ value: Bool) {
        busy = value; scanButton.isEnabled = !value; readButton.isEnabled = !value
        bellButton.isEnabled = !value
        saveButton.isEnabled = !value && !ids.isEmpty; updateFields()
    }

    private func request(_ route: String, body: [String: Any]? = nil) async throws -> [String: Any] {
        var request = URLRequest(url: endpoint.appendingPathComponent(route))
        request.timeoutInterval = body?["allowKeychain"] as? Bool == true ? 125 : body == nil ? 3 : 35
        if var body {
            if let usbOffer, route == "wifi/prepare" { body["wifiOffer"] = usbOffer }
            request.httpMethod = "POST"; request.httpBody = try JSONSerialization.data(withJSONObject: body)
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            let token = try String(contentsOf: tokenFile, encoding: .utf8).trimmingCharacters(in: .whitespacesAndNewlines)
            request.setValue(token, forHTTPHeaderField: "X-AgentReminder-Setup")
        }
        let (data, _) = try await session.data(for: request)
        let response = try JSONSerialization.jsonObject(with: data) as? [String: Any] ?? [:]
        return response
    }
    private func wifiSummary(_ radio: [String: Any]) -> String? {
        guard let count = radio["profiles"] as? Int, (0...4).contains(count) else { return nil }
        let state: String
        if radio["enabled"] as? Bool == false {
            if radio["checking"] as? Bool == true {
                return text("网络已暂存，请在重启前打开设备 Wi-Fi 验证。", "Turn on Wi-Fi before restarting to verify this network.")
            }
            state = text("设备 Wi-Fi 已关闭", "Device Wi-Fi is off")
        } else if radio["checking"] as? Bool == true {
            state = text("正在验证网络", "Checking Wi-Fi")
        } else if radio["connected"] as? Bool != true {
            state = text("Wi-Fi 未连接", "Wi-Fi disconnected")
        } else if radio["service"] as? Bool == true {
            state = text("Wi-Fi 服务在线", "Wi-Fi linked to Mac")
        } else {
            state = text("已连接 Wi-Fi，等待服务", "Wi-Fi joined, waiting for Mac")
        }
        return state + text(" · 已保存 \(count)/4", " · \(count)/4 saved")
    }
    private func refresh() async {
        guard !refreshing else { return }; refreshing = true; defer { refreshing = false }
        let generation = networkGeneration
        do {
            let response = try await request("status")
            guard generation == networkGeneration, formVisible, !saving else { return }
            let devices = response["devices"] as? [[String: Any]] ?? []
            let usb = response["usbDevices"] as? [[String: Any]] ?? devices.filter { $0["kind"] as? String == "usb" }
            let previous = ids.indices.contains(device.indexOfSelectedItem) ? ids[device.indexOfSelectedItem] : nil
            usbIds = Set(usb.compactMap { ($0["info"] as? [String: Any])?["id"] as? String })
            syncBleIds = Set(devices.compactMap { entry -> String? in
                guard entry["kind"] as? String == "ble", let info = entry["info"] as? [String: Any],
                      info["wifiSync"] as? Int == 1 else { return nil }
                return info["id"] as? String
            })
            if usbOffer != nil, !awaitingConnection, let selectedDeviceID {
                let attached = usb.compactMap { $0["info"] as? [String: Any] }
                    .filter { $0["id"] as? String == selectedDeviceID && $0["usbPairVerified"] as? Bool == true }
                guard attached.count == 1 else { close(); return }
                let radio = attached[0]["wifiStatus"] as? [String: Any]
                if radio?["enabled"] as? Bool == false || radio?["service"] as? Bool == true {
                    close()
                    return
                }
            }
            var seen: Set<String> = []
            let selected = (usb + devices).filter { item in
                guard let info = item["info"] as? [String: Any], let id = info["id"] as? String,
                      let name = WifiSetupPresentation.boardName(info["board"] as? String, english: english) else { return false }
                if let selectedDeviceID, id != selectedDeviceID { return false }
                boardNames[id] = name
                return seen.insert(id).inserted
            }
            var newIds = selected.compactMap { ($0["info"] as? [String: Any])?["id"] as? String }
            if let previous, hasConnected, !editingConfiguration, !newIds.contains(previous) { newIds.append(previous) }
            refreshDeviceTitle()
            let titles = newIds.map { (deviceName?($0) ?? boardNames[$0] ?? "") + " · " + $0.suffix(4) }
            if ids != newIds || device.numberOfItems == 0 || (!titles.isEmpty && titles != device.itemTitles) {
                ids = newIds; device.removeAllItems()
                if ids.isEmpty { device.addItem(withTitle: text("请连接已配对的设备", "Connect a paired device")) }
                else {
                    device.addItems(withTitles: titles)
                    if let previous, let index = ids.firstIndex(of: previous) { device.selectItem(at: index) }
                }
            }
            if let requested = requestedDeviceID {
                guard let index = ids.firstIndex(of: requested) else {
                    saveButton.isEnabled = false
                    status.stringValue = text("请通过蓝牙或 USB 连接所选设备。", "Connect the selected device via Bluetooth or USB.")
                    return
                }
                device.selectItem(at: index); requestedDeviceID = nil
            }
            saveButton.isEnabled = !busy && !ids.isEmpty && profilePhase != "unsupported-band"
            guard ids.indices.contains(device.indexOfSelectedItem) else {
                status.stringValue = text("请连接已配对的蓝牙或 USB。", "Connect via paired Bluetooth or USB."); return
            }
            let id = ids[device.indexOfSelectedItem]
            let all = usb + devices
            let info = all.first { ($0["info"] as? [String: Any])?["id"] as? String == id }?["info"] as? [String: Any] ?? [:]
            if info["usbPairVerified"] as? Bool == false {
                if profilePhase != "pair-first" {
                    networkGeneration += 1
                    changeRequestedID = nil
                    serviceConnected = false; hasConnected = false; awaitingConnection = false
                    clearLoadedSecrets()
                    profilePhase = "pair-first"
                    updateFields()
                }
                saveButton.isEnabled = false
                status.textColor = .secondaryLabelColor
                status.stringValue = text("请先在设备上确认重新配对。", "Confirm pairing on your device first.")
                feedback.stringValue = text("若设备没有提示，请从主菜单重新配对。", "If you see no prompt, pair again from the main menu.")
                return
            }
            if profilePhase == "pair-first" { clearLoadedSecrets() }
            let radio = info["wifiStatus"] as? [String: Any] ?? [:]
            verifiesNetworks = info["wifiVerify"] as? Int == 1
            let summary = wifiSummary(radio)
            if summary != wifiDetail { wifiDetail = summary; renderedViewMode = nil }
            let off = radio["enabled"] as? Bool == false
            if wifiOff != off { wifiOff = off; renderedViewMode = nil }
            let service = devices.contains { $0["kind"] as? String == "wifi" && ($0["info"] as? [String: Any])?["id"] as? String == id }
            let bluetooth = devices.contains { $0["kind"] as? String == "ble" && ($0["info"] as? [String: Any])?["id"] as? String == id }
            if bluetoothConnected != bluetooth {
                bluetoothConnected = bluetooth
                renderedViewMode = nil
                if bluetooth && pairingDeviceID == nil { pendingConnect = nil }
                if !hasConnected || editingConfiguration { updateFields() }
            }
            if !awaitingConnection { backupSaved = radio["configured"] as? Bool ?? false }
            let backup = WifiSetupPresentation.backupReady(bluetooth: bluetooth, saved: backupSaved)
            serviceConnected = service || backup
            if serviceConnected && (!editingConfiguration || awaitingConnection) { finishConnection() }
            if viewMode != .configuration {
                if resumeNetworkChange() {
                    await prepareProfile(refresh: false)
                    return
                }
                let value: String
                if backup { value = text("备用 Wi-Fi 已保存，当前通过蓝牙接收通知。", "Backup saved. Notifications use Bluetooth.") }
                else if service { value = text("Wi-Fi 和服务已连接 ✓", "Wi-Fi and service connected ✓") }
                else if radio["connected"] as? Bool == true { value = text("设备已接入 Wi-Fi，正在重连服务…", "Wi-Fi connected. Reconnecting to the service…") }
                else if radio["connected"] as? Bool == false { value = text("设备正在重连 Wi-Fi…", "Reconnecting to Wi-Fi…") }
                else { value = text("正在等待设备重新连接…", "Waiting for the device to reconnect…") }
                if status.stringValue != value { status.stringValue = value }
                status.textColor = serviceConnected ? .systemGreen : .secondaryLabelColor
                updateFields()
                return
            }
            status.textColor = .labelColor
            if off {
                if awaitingConnection && !bluetooth { awaitingConnection = false }
                status.stringValue = wifiDetail ?? text("设备 Wi-Fi 已关闭，可在设备设置中开启。", "Wi-Fi is off. Enable it in device settings.")
            } else if radio["checking"] as? Bool == true {
                status.stringValue = text("设备正在验证 Wi-Fi，请稍候。", "The board is testing Wi-Fi. Please wait.")
            } else if bluetooth && hasConnected && editingConfiguration && !awaitingConnection {
                status.stringValue = provisionIds.contains(id)
                    ? text("请选择或输入新的 2.4 GHz 网络。", "Choose or enter a new 2.4 GHz network.")
                    : text("请重新连接 USB 后再保存。", "Reconnect USB before saving.")
            } else if bluetooth {
                status.stringValue = provisionIds.contains(id)
                    ? text("蓝牙已连接。备用网络可稍后设置。", "Bluetooth connected. Backup Wi-Fi is optional.")
                    : text("蓝牙已连接。设置备用网络需要接入 USB。", "Bluetooth connected. Attach USB to set up backup Wi-Fi.")
            } else if info["bluetooth_enabled"] as? Bool == false && !awaitingConnection {
                status.stringValue = text("设备蓝牙已关闭。请保持 USB 连接，直至 Wi-Fi 连通。", "Bluetooth is off on the board. Keep USB connected until Wi-Fi connects.")
            } else if pairingDeviceID != nil && !awaitingConnection {
                status.stringValue = provisionIds.contains(id)
                    ? text("正在连接蓝牙。请保持 USB 连接以保存备用网络。", "Connecting Bluetooth. Keep USB connected to save a backup network.")
                    : text("请接入 USB 以保存备用网络。", "Connect USB to save a backup network.")
            } else if radio["connected"] as? Bool == true || service {
                let ip = info["ip"] as? String ?? ""
                status.stringValue = service ? (editingConfiguration ? text("当前连接正常；正在准备修改配置。", "The current connection is healthy; preparing changes.") : text("Wi-Fi 和服务已连接", "Wi-Fi and service connected")) : text("已接入 Wi-Fi，正在连接服务", "Wi-Fi joined; connecting to service")
                if advanced && !ip.isEmpty { status.stringValue += " · " + ip }
            } else if radio["pinRejected"] as? Bool == true {
                status.stringValue = text("服务器证书不匹配，已拒绝认证。请核实后重新读取信任配置。", "Server certificate mismatch; authentication refused. Verify and reload trust settings.")
            } else if radio["tlsFlags"] as? Int ?? 0 != 0 {
                status.stringValue = text("服务器证书校验失败，尚未连接。", "Server certificate verification failed; not connected.")
            } else if radio["reason"] as? Int == 201 {
                status.stringValue = text("未找到接入点，请选择正确的 2.4 GHz 网络。", "Access point not found. Choose the correct 2.4 GHz network.")
            } else if radio["reason"] as? Int == 15 {
                status.stringValue = text("Wi-Fi 握手超时，请检查密码和热点设置。", "Wi-Fi handshake timed out. Check the password and access point settings.")
            } else if radio["reason"] as? Int == 202 {
                status.stringValue = text("认证未通过，请检查账号、密码和网络设置。", "Authentication failed. Check the account, password and network settings.")
            } else { status.stringValue = text("USB 已连接，Wi-Fi 尚未连接。", "USB connected; Wi-Fi not connected yet.") }
            let key = id + "\0" + network.stringValue
            let waiting = ["login-required", "certificate-pending", "permissions-required", "wifi-unavailable", "unsupported-band", "network-not-found"].contains(profilePhase)
            let retryInterval: TimeInterval = ["unsupported-band", "network-not-found"].contains(profilePhase) ? 15 : 6
            let canPrepare = !edited.contains("network") || (!network.stringValue.isEmpty && Date().timeIntervalSince(lastNetworkEdit) > 0.8)
            if !awaitingConnection && !busy && canPrepare && (prepareKey != key || (waiting && Date().timeIntervalSince(lastPrepare) >= retryInterval)) {
                await prepareProfile(refresh: waiting, background: waiting)
            }
            if let intent = pendingConnect, Date().timeIntervalSince(intent) > 300 { pendingConnect = nil }
            if pendingConnect != nil && !busy && profilePhase == "ready" && provisionIds.contains(id) { save() }
        } catch {
            guard generation == networkGeneration, formVisible else { return }
            serviceConnected = false
            status.textColor = .secondaryLabelColor
            status.stringValue = text("无法连接本机服务，请从菜单重试连接。", "Cannot reach the local service. Retry from the menu.")
            if viewMode == .reconnecting { updateFields() }
        }
    }

    private func probe(_ mode: String, target: String) async throws -> [String: Any] {
        let executable = helper
        let args = [mode] + (target.isEmpty ? [] : ["--wifi-target", target])
        let data: Data = try await withCheckedThrowingContinuation { continuation in
            let process = Process(); let output = Pipe()
            process.executableURL = executable; process.arguments = args
            process.standardOutput = output; process.standardError = FileHandle.nullDevice
            process.terminationHandler = { task in
                let data = output.fileHandleForReading.readDataToEndOfFile()
                if task.terminationStatus == 0 { continuation.resume(returning: data) }
                else { continuation.resume(throwing: URLError(.cannotLoadFromNetwork)) }
            }
            do { try process.run() } catch { continuation.resume(throwing: error) }
        }
        return (try JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
    }
    private func showNetworks(_ names: [String], selected: String) {
        let previous = applyingProfile
        applyingProfile = true
        defer { applyingProfile = previous }
        if !(network.objectValues as? [String] ?? []).elementsEqual(names, by: { $0.utf8.elementsEqual($1.utf8) }) {
            network.removeAllItems()
            network.addItems(withObjectValues: names)
        }
        if let index = names.firstIndex(where: { $0.utf8.elementsEqual(selected.utf8) }) {
            if network.indexOfSelectedItem != index { network.selectItem(at: index) }
        } else if network.indexOfSelectedItem >= 0 {
            network.deselectItem(at: network.indexOfSelectedItem)
        }
        if !network.stringValue.utf8.elementsEqual(selected.utf8) { network.stringValue = selected }
    }

    @objc private func scan() {
        guard !busy else { return }; setBusy(true)
        feedback.stringValue = text("正在扫描 2.4 GHz 网络…", "Scanning 2.4 GHz networks…")
        Task {
            defer { setBusy(false) }
            do {
                let result = try await probe("--wifi-radio", target: network.stringValue)
                guard formVisible else { return }
                if result["phase"] as? String == "read-timeout" {
                    feedback.stringValue = text("扫描超时，已停止等待。请重试或手动输入 2.4 GHz 网络名称。", "Scan timed out. Retry or enter a 2.4 GHz network name manually."); return
                }
                prepareKey = ""
                let nearby = result["networks"] as? [[String: Any]] ?? []
                let names = Set(nearby.filter { (1...14).contains($0["channel"] as? Int ?? 0) }.compactMap { $0["name"] as? String }).sorted()
                let current = network.stringValue
                showNetworks(names, selected: current)
                if let ssid = result["currentSSID"] as? String, (result["currentBand"] as? Int ?? 0) > 1, !names.contains(ssid) {
                    feedback.stringValue = text("当前 Mac 网络仅检测到 5/6 GHz。设备只支持 2.4 GHz，请开启路由器或热点的 2.4 GHz，或选择其他接入点。", "The Mac network was detected only on 5/6 GHz. This device requires 2.4 GHz. Enable it on the router/hotspot or choose another access point.")
                    return
                }
                feedback.stringValue = text("找到 \(names.count) 个 2.4 GHz 网络，也可手动输入名称。", "Found \(names.count) 2.4 GHz networks. You can also enter a name.")
            } catch { feedback.stringValue = text("扫描失败。可手动输入名称，并检查定位权限。", "Scan failed. Enter the name manually and check Location permission.") }
        }
    }
    @objc private func readProfile() { Task { await prepareProfile(refresh: true) } }
    private func prepareProfile(refresh: Bool, background: Bool = false) async {
        guard viewMode == .configuration, profilePhase != "pair-first", !busy, !preparing, ids.indices.contains(device.indexOfSelectedItem) else { return }
        let id = ids[device.indexOfSelectedItem]
        var target = network.stringValue
        let generation = networkGeneration
        preparing = true; lastPrepare = Date()
        if !background {
            setBusy(true)
            feedback.stringValue = text("正在自动读取服务、账号和证书信息…", "Reading service, account and certificate information…")
        }
        defer { preparing = false; if !background { setBusy(false) } }
        do {
            func stillSelected() -> Bool {
                generation == networkGeneration && viewMode == .configuration && formVisible &&
                    ids.indices.contains(device.indexOfSelectedItem) && ids[device.indexOfSelectedItem] == id &&
                    network.stringValue.utf8.elementsEqual(target.utf8)
            }
            var result = try await request("wifi/prepare", body: ["deviceId": id, "ssid": target, "refresh": refresh])
            guard stillSelected() else { return }
            if result["error"] as? String == "wifi-offer-expired" { close(); return }
            if let intent = pendingConnect, Date().timeIntervalSince(intent) <= 300,
               let profile = result["config"] as? [String: Any], let ssid = profile["ssid"] as? String,
               keychain.begin(id: id, ssid: ssid, phase: result["phase"] as? String ?? "",
                              attached: provisionIds.contains(id), edited: edited,
                              currentSSID: result["currentSSID"] as? String ?? "",
                              enterprise: profile["auth"] as? String == "wpa2-enterprise", background: background) {
                // Identify the network in the visible form before the system asks for consent.
                if target.isEmpty {
                    target = ssid
                    showNetworks([ssid], selected: ssid)
                }
                if background { setBusy(true) }
                defer { if background { setBusy(false) } }
                feedback.stringValue = text("如 macOS 提示，请允许读取此网络的钥匙串密码。", "If macOS asks, allow Keychain access for this network.")
                let approved = try await request("wifi/prepare", body: ["deviceId": id, "ssid": ssid,
                    "refresh": true, "allowKeychain": true, "currentOnly": keychain.deviceSync])
                guard stillSelected() else { return }
                if approved["error"] as? String == "wifi-offer-expired" { close(); return }
                let approvedSSID = (approved["config"] as? [String: Any])?["ssid"] as? String
                let current = approved["currentSSID"] as? String ?? ""
                if approvedSSID?.utf8.elementsEqual(ssid.utf8) == true,
                   !keychain.deviceSync || current.utf8.elementsEqual(ssid.utf8) {
                    result = approved
                } else if keychain.deviceSync {
                    // Never apply a stale response or a response for another network.
                    pendingConnect = nil
                    feedback.stringValue = text("未能确认当前网络，请核对网络后重试。", "Check the current network and try again.")
                    return
                }
            }
            guard let config = result["config"] as? [String: Any] else {
                feedback.stringValue = text("请先配对设备，再自动读取设置。", "Pair the device before loading settings."); return
            }
            applyingProfile = true; defer { applyingProfile = false }
            let desiredSSID = config["ssid"] as? String ?? target
            let names = Set((result["networks"] as? [[String: Any]] ?? []).compactMap { $0["name"] as? String }).sorted()
            showNetworks(names, selected: desiredSSID)
            loadedSSID = network.stringValue
            prepareKey = id + "\0" + network.stringValue
            country = config["country"] as? String
            if !edited.contains("auth") { auth.selectItem(at: config["auth"] as? String == "wpa2-enterprise" ? 1 : 0) }
            if let eap = config["eap"] as? [String: Any] {
                if !edited.contains("username"), let value = eap["username"] as? String, !value.isEmpty { username.stringValue = value }
                if !edited.contains("identity"), let value = eap["identity"] as? String, !value.isEmpty { identity.stringValue = value }
                if !edited.contains("password"), let value = eap["password"] as? String, !value.isEmpty { password.stringValue = value }
                if !edited.contains("trust"), let value = eap["caPem"] as? String, !value.isEmpty {
                    caPem = value; fingerprint.stringValue = eap["serverSha256"] as? String ?? ""
                    certificate.stringValue = text("已自动取得并确认服务器信任", "Server trust obtained automatically")
                }
            } else if !edited.contains("password"), let value = config["pass"] as? String { password.stringValue = value }
            missingFields = Set(result["missing"] as? [String] ?? [])
            if !username.stringValue.isEmpty { missingFields.remove("username") }
            if !password.stringValue.isEmpty { missingFields.remove("password") }
            if !caPem.isEmpty && fingerprint.stringValue.count == 64 { missingFields.remove("certificate") }
            profilePhase = result["phase"] as? String ?? "credentials-required"
            if missingFields.isEmpty && ["credentials-required", "login-required", "certificate-pending"].contains(profilePhase) { profilePhase = "ready" }
            switch profilePhase {
            case "unsupported-band": feedback.stringValue = text("Mac 当前使用的网络仅检测到 5/6 GHz。请从上方选择一个 2.4 GHz 网络；配置可读取时会自动连接。也可开启路由器或热点的 2.4 GHz，系统会自动重试。", "The Mac network was detected only on 5/6 GHz. Choose a 2.4 GHz network above; available settings will be synced automatically. You can also enable 2.4 GHz on the router/hotspot; setup will retry automatically.")
            case "read-timeout": feedback.stringValue = text("系统读取 Wi-Fi 信息超时，已停止等待。可重试读取或手动填写，已有输入会保留。", "Reading Wi-Fi information timed out. Retry or enter settings manually; your entries are preserved.")
            case "ready": feedback.stringValue = result["source"] as? String == "service" ? text("已有设置已从服务读取，无需重复填写。", "Existing settings loaded from the service; no re-entry needed.") : text("已有设置已自动读取，正在准备连接。", "Existing settings loaded; preparing to connect.")
            case "login-required": feedback.stringValue = text("首次使用此公司网络：先在 Mac 登录，并按系统提示信任认证服务器。完成后这里会自动取得证书并继续，无需找证书文件。", "First sign in to this enterprise network on the Mac and confirm its server trust. The certificate is then obtained automatically; no certificate file is needed.")
            case "certificate-pending": feedback.stringValue = text("正在等待 Mac 的证书确认。请完成系统登录/信任提示；确认后将自动继续。", "Waiting for Mac certificate confirmation. Complete the system sign-in/trust prompt; setup will then continue.")
            case "certificate-invalid": feedback.stringValue = text("认证服务器证书已过期或尚未生效，请联系网络管理员更新；不会跳过校验。", "The authentication server certificate is expired or not yet valid. Ask your administrator to update it; verification remains enabled.")
            case "permissions-required": feedback.stringValue = text("读取 Wi-Fi 名称需要定位权限。更新后可能需要重新允许 SmartReminder，授权后将自动继续。", "Allow Location access for SmartReminder to read Wi-Fi names. macOS may ask again after an update. Setup resumes automatically.")
            case "wifi-unavailable": feedback.stringValue = text("请打开 Mac 的 Wi-Fi，设置会自动继续。", "Turn on Mac Wi-Fi. Setup will resume automatically.")
            case "read-failed": feedback.stringValue = text("无法读取 Mac 的 Wi-Fi 信息，请重试读取。", "Could not read Mac Wi-Fi settings. Retry the lookup.")
            case "choose-network": feedback.stringValue = text("请选择一个 2.4 GHz 网络。可读取的配置会自动同步，只需补填缺少的信息。", "Choose a 2.4 GHz network. Available settings will sync automatically; fill in only missing information.")
            case "network-not-found": feedback.stringValue = text("未发现这个 2.4 GHz 接入点。请检查名称或点击扫描网络。", "This 2.4 GHz access point was not found. Check its name or scan again.")
            case "unsupported-auth": feedback.stringValue = text("此网络的认证方式暂不支持。目前支持个人 Wi-Fi 和 PEAP/MSCHAPv2；请联系网络管理员确认。", "This authentication method is unsupported. Personal Wi-Fi and PEAP/MSCHAPv2 are supported; check with your administrator.")
            default: feedback.stringValue = text("可读取的信息已填好，请只补填下面缺少的账号或密码。", "Available information is filled in. Enter only the missing account or password.")
            }
            if usbOffer != nil && profilePhase != "ready" { pendingConnect = nil }
            if usbOffer != nil && pendingConnect == nil {
                if profilePhase == "ready" {
                    feedback.stringValue = text("已读取设置，请核对后点「同步」。", "Review the settings, then choose Sync.")
                } else if ["unsupported-band", "choose-network"].contains(profilePhase) {
                    feedback.stringValue = text("未找到同名且认证方式匹配的 2.4 GHz 网络，请手动选择。", "No 2.4 GHz network with a matching name and security was found. Choose a network manually.")
                }
            }
            updateFields()
            if profilePhase == "ready", pendingConnect != nil, provisionIds.contains(id) {
                Task { @MainActor in
                    // prepareProfile's defer releases its busy flag before this task runs.
                    if !self.busy && self.pendingConnect != nil && self.formVisible && generation == self.networkGeneration { self.save() }
                }
            }
        } catch {
            guard generation == networkGeneration, viewMode == .configuration else { return }
            if usbOffer != nil { pendingConnect = nil }
            feedback.stringValue = text("服务读取暂未完成，请重试；已填写的内容会保留。", "The service could not finish reading settings. Retry; your entries are preserved.")
        }
    }
    @objc private func chooseCertificate() {
        guard let parent = certificateButton.window, parent.attachedSheet == nil else { return }
        let panel = NSOpenPanel(); panel.allowsMultipleSelection = false; panel.canChooseDirectories = false
        let generation = networkGeneration
        panel.beginSheetModal(for: parent) { [weak self] result in
            guard let self, result == .OK, let url = panel.url, self.networkGeneration == generation,
                  self.formVisible else { return }
            self.loadCertificate(url)
        }
    }
    private func loadCertificate(_ url: URL) {
        guard let data = try? Data(contentsOf: url), data.count <= 4096 else { return }
        if let pem = String(data: data, encoding: .utf8), pem.contains("-----BEGIN CERTIFICATE-----") { caPem = pem }
        else if SecCertificateCreateWithData(nil, data as CFData) != nil {
            caPem = "-----BEGIN CERTIFICATE-----\n" + data.base64EncodedString(options: [.lineLength64Characters, .endLineWithLineFeed]) + "\n-----END CERTIFICATE-----\n"
        } else { feedback.stringValue = text("请选择有效的 PEM 或 DER CA 证书。", "Choose a valid PEM or DER CA certificate."); return }
        edited.insert("trust")
        certificate.stringValue = url.lastPathComponent
    }
    @objc private func changeNetwork() {
        guard viewMode != .configuration, !busy, ids.indices.contains(device.indexOfSelectedItem) else { return }
        changeRequestedID = ids[device.indexOfSelectedItem]
        guard resumeNetworkChange() else {
            renderedViewMode = nil
            updateFields()
            return
        }
        Task { await prepareProfile(refresh: false) }
    }

    private func resumeNetworkChange() -> Bool {
        guard let id = changeRequestedID, !busy, provisionIds.contains(id),
              ids.indices.contains(device.indexOfSelectedItem), ids[device.indexOfSelectedItem] == id else { return false }
        changeRequestedID = nil
        pairingDeviceID = nil
        editingConfiguration = true
        applyingProfile = true; network.stringValue = ""; applyingProfile = false
        status.textColor = .labelColor
        status.stringValue = text("请选择或输入新的 2.4 GHz 网络。", "Choose or enter a new 2.4 GHz network.")
        clearLoadedSecrets()
        return true
    }
    @objc private func save() {
        guard viewMode == .configuration else { return }
        guard !busy, ids.indices.contains(device.indexOfSelectedItem) else { return }
        if ["login-required", "certificate-pending"].contains(profilePhase) && caPem.isEmpty {
            pendingConnect = Date(); openLoginSettings(); return
        }
        if profilePhase == "permissions-required" { openLocationSettings(); return }
        if ["read-failed", "read-timeout", "wifi-unavailable"].contains(profilePhase) && !edited.contains("auth") {
            readProfile(); return
        }
        if ["unsupported-auth", "certificate-invalid", "unsupported-band", "network-not-found", "read-timeout"].contains(profilePhase) && !edited.contains("auth") { return }
        let selected = ids[device.indexOfSelectedItem]
        if usbOffer != nil && !usbIds.contains(selected) { close(); return }
        if usbOffer != nil && (!network.stringValue.utf8.elementsEqual(loadedSSID.utf8) || profilePhase == "loading" || preparing) {
            if !preparing { Task { await prepareProfile(refresh: true) } }
            return
        }
        if usbOffer != nil, profilePhase == "credentials-required", password.stringValue.isEmpty,
           !edited.contains("password"), auth.indexOfSelectedItem == 0, keychain.deviceID == selected,
           !network.stringValue.isEmpty, pendingConnect == nil {
            // Only the user pressing Sync may initiate interactive Keychain access.
            pendingConnect = Date()
            Task { await prepareProfile(refresh: true) }
            return
        }
        guard provisionIds.contains(selected) else {
            pendingConnect = Date()
            feedback.stringValue = text("请插入 USB 以更新备用网络，连接后将自动继续。", "Connect USB to save the network. Setup will continue automatically."); return
        }
        pendingConnect = nil
        let id = ids[device.indexOfSelectedItem], ssid = network.stringValue
        guard !ssid.isEmpty, ssid.utf8.count <= 32 else { feedback.stringValue = text("请输入有效的 Wi-Fi 名称。", "Enter a valid Wi-Fi name."); return }
        var config: [String: Any] = ["ssid": ssid]
        if let country { config["country"] = country }
        if auth.indexOfSelectedItem == 1 {
            guard !username.stringValue.isEmpty, !password.stringValue.isEmpty, !caPem.isEmpty,
                  fingerprint.stringValue.count == 64 else {
                feedback.stringValue = text("请填写账号密码，并读取或填写 CA 和服务器指纹。", "Enter the account/password and load a CA and server pin."); return
            }
            config["auth"] = "wpa2-enterprise"; config["unixTime"] = Int(Date().timeIntervalSince1970)
            config["eap"] = ["method": "peap-mschapv2", "username": username.stringValue,
                "identity": identity.stringValue.isEmpty ? username.stringValue : identity.stringValue,
                "password": password.stringValue, "caPem": caPem, "serverSha256": fingerprint.stringValue.lowercased()]
        } else { config["pass"] = password.stringValue }
        networkGeneration += 1
        let generation = networkGeneration
        saving = true; editingConfiguration = true
        setBusy(true)
        feedback.stringValue = verifiesNetworks
            ? text("正在验证网络，取得地址后自动保存…", "Testing Wi-Fi. The board will save the network after it gets an IP address…")
            : text("正在保存 Wi-Fi 配置…", "Saving Wi-Fi settings…")
        let offerAtConfirmation = usbOffer
        Task {
            defer {
                saving = false; setBusy(false)
                if formVisible { Task { await refresh() } }
            }
            do {
                var body: [String: Any] = ["deviceId": id, "config": config]
                if let offerAtConfirmation { body["wifiOffer"] = offerAtConfirmation }
                let result = try await request("wifi/configure", body: body)
                guard generation == networkGeneration, formVisible else { return }
                if result["ok"] as? Bool == true {
                    backupSaved = true
                    awaitingConnection = true
                    UserDefaults.standard.set(ssid, forKey: "AgentReminder.WifiTargetSSID")
                    password.stringValue = ""; edited.removeAll(); prepareKey = ""
                    feedback.stringValue = wifiOff
                        ? text("已保存。Wi-Fi 仍关闭，可在设备设置中开启。", "Saved. Wi-Fi stays off until enabled on the board.")
                        : bluetoothConnected ? text("备用 Wi-Fi 已保存，蓝牙仍在使用中。", "Backup saved. Bluetooth is still active.")
                        : text("设置已保存，请等待无线连接。", "Saved. Waiting for a wireless connection.")
                } else {
                    let code = result["error"] as? String ?? ""
                    switch code {
                    case "wifi-offer-expired":
                        feedback.stringValue = text("USB 连接状态已变，请关闭窗口后从「设备」重新选择。", "USB connection changed. Close this window and choose the board under Devices again.")
                    case "wifi-deferred":
                        password.stringValue = ""
                        feedback.stringValue = text("请在重启前打开设备 Wi-Fi。验证结果见设备「同步网络」。", "Enable Wi-Fi before restarting the board. Check Wi-Fi sync on the board for the result.")
                    case "wifi-verify-failed":
                        feedback.stringValue = text("网络验证失败，已保留原配置。请检查密码、信号和路由器地址分配。", "Wi-Fi verification failed. Saved networks are unchanged. Check the password, signal and DHCP.")
                    case "wifi-sync-in-progress":
                        feedback.stringValue = text("设备正在验证其他网络，请稍后重试。", "Another network is being tested. Try again shortly.")
                    case "wifi-save-failed":
                        feedback.stringValue = text("设备无法保存网络，原配置已保留。", "The board could not save the network. Saved networks are unchanged.")
                    case "wifi-sync-timeout":
                        feedback.stringValue = text("未收到设备确认，请先查看设备网络状态。", "No confirmation received. Check Status on the board before retrying.")
                    case "wifi-password-required": feedback.stringValue = text("未能确认这是免密网络，请输入 Wi-Fi 密码。", "The network could not be confirmed as open. Enter its Wi-Fi password.")
                    case "pair-first": feedback.stringValue = text("请先从主菜单重新配对。", "Pair again from the main menu first.")
                    case "paired-usb-required": feedback.stringValue = text("请连接选中的已配对设备。", "Connect the selected paired device via Bluetooth or USB.")
                    case "wifi-setup-busy": feedback.stringValue = text("请先完成审批、配对或刷机，再保存 Wi-Fi。", "Finish pending approvals, pairing or flashing before saving Wi-Fi.")
                    case "wifi-firmware-update-required": feedback.stringValue = text("请先更新设备固件以支持企业 Wi-Fi。", "Update the device firmware for enterprise Wi-Fi first.")
                    default: feedback.stringValue = text("配置未保存，请检查输入、设备连接和固件。", "Settings were not saved. Check the fields, connection and firmware.")
                    }
                }
            } catch {
                guard generation == networkGeneration, formVisible else { return }
                feedback.stringValue = text("保存失败，请检查本机服务和设备连接。", "Save failed. Check the service and device connection.")
            }
        }
    }
}
