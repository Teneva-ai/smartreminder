import AppKit
import ServiceManagement
import UniformTypeIdentifiers
import CoreWLAN
import CoreLocation
import CoreBluetooth
import CryptoKit
import Security

private struct Installation: Decodable {
    static func bundled() -> Installation? {
        guard let config = Bundle.main.url(forResource: "Installation", withExtension: "json"),
              let data = try? Data(contentsOf: config) else { return nil }
        return try? JSONDecoder().decode(Installation.self, from: data)
    }

    var previousVersion: String? = nil
    let node: String
    let python: String?
    let revision: String?
    var repository: String?
    let statePath: String
    var language: String
    var languageFile: URL { stateDirectory.appendingPathComponent("app/language") }

    mutating func loadLanguage() {
        if let code = try? String(contentsOf: languageFile, encoding: .utf8).trimmingCharacters(in: .whitespacesAndNewlines),
           ["en", "zh"].contains(code) { language = code }
        if language != "zh" { language = "en" }
    }

    var stateDirectory: URL { URL(fileURLWithPath: statePath, isDirectory: true) }

    var usesDefaultStateDirectory: Bool {
        let standard = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".agentreminder")
        return stateDirectory.resolvingSymlinksInPath().path == standard.resolvingSymlinksInPath().path
    }

    var loginItemMarker: URL { stateDirectory.appendingPathComponent("login-item-registered") }
    var savedCodexSync: Bool {
        FileManager.default.fileExists(atPath: stateDirectory.appendingPathComponent("codex-dock-enabled").path)
    }
    var configFile: URL { stateDirectory.appendingPathComponent("config.json") }
    var host: URL { stateDirectory.appendingPathComponent("app/host/smartreminder.js") }
    var flashScript: URL { stateDirectory.appendingPathComponent("app/flash.sh") }
    var legacyApp: URL { stateDirectory.appendingPathComponent("app/AgentReminder.app") }
    var codexSetup: URL { stateDirectory.appendingPathComponent("app/host/configure-codex-dock.js") }

    static let codexBundleIDs = ["com.openai.codex", "com.openai.chat"]
    private var codexAppPreference: String { "CodexAppPath:" + statePath }

    func supportsCodexApp(_ app: URL) -> Bool {
        guard let id = Bundle(url: app)?.bundleIdentifier, Self.codexBundleIDs.contains(id) else { return false }
        let cli = app.appendingPathComponent("Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex")
        return FileManager.default.isExecutableFile(atPath: cli.path)
    }

    func selectCodexApp(_ app: URL) {
        UserDefaults.standard.set(app.path, forKey: codexAppPreference)
    }

    var codexApp: URL? {
        if let path = UserDefaults.standard.string(forKey: codexAppPreference) {
            let selected = URL(fileURLWithPath: path)
            if supportsCodexApp(selected) { return selected }
        }
        let running = Self.codexBundleIDs.flatMap {
            NSRunningApplication.runningApplications(withBundleIdentifier: $0).compactMap(\.bundleURL)
        }
        let registered = Self.codexBundleIDs.flatMap { NSWorkspace.shared.urlsForApplications(withBundleIdentifier: $0) }
        let standard = [URL(fileURLWithPath: "/Applications/ChatGPT.app"),
                        FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Applications/ChatGPT.app")]
        return (running + registered + standard).first(where: supportsCodexApp)
    }

    var processEnvironment: [String: String] {
        var environment = ProcessInfo.processInfo.environment
        let nodeDirectory = URL(fileURLWithPath: node).deletingLastPathComponent().path
        environment["AGENTREMINDER_HOME"] = stateDirectory.path
        if let python { environment["AGENTREMINDER_BOOTSTRAP_PYTHON"] = python }
        let localBin = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".local/bin").path
        environment["PATH"] = [nodeDirectory, environment["PATH"] ?? "", localBin, "/opt/homebrew/bin", "/usr/local/bin",
                               "/usr/bin", "/bin", "/usr/sbin", "/sbin"].joined(separator: ":")
        return environment
    }

    var endpoint: URL {
        let settings = (try? Data(contentsOf: configFile))
            .flatMap { try? JSONDecoder().decode(Settings.self, from: $0) }
        var url = URLComponents()
        url.scheme = "http"
        url.host = "127.0.0.1"
        let port = settings?.httpPort ?? 47321
        url.port = (1...65535).contains(port) ? port : 47321
        return url.url!
    }

    private struct Settings: Decodable {
        let httpPort: Int?
    }
}

private struct HubAccess: Decodable {
    struct Device: Decodable, Equatable {
        let id: UUID
        let name: String
        let online, manager, revoking, canApprove: Bool
    }
    let devices: [Device]
    var isManager: Bool { devices.contains { $0.id == deviceId && $0.manager } }
    struct Join: Decodable, Equatable { let id: UUID; let name: String }
    let deviceId: UUID
    var requests: [Join]
    let requireApproval: Bool
}

// Never resend an enrollment body or bearer credential to a redirect target.
private final class HubTransport: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

private struct HubAccount: Codable {
    let key: String
    let deviceToken: String
    var pending: String?
    var requestId: UUID?
    var registrationApproval: Bool?
    var nextKey: String?

    private struct Waiting: Decodable { let requestId: UUID }

    mutating func awaitApproval(_ data: Data) throws -> UUID {
        guard pending == "login" else { throw URLError(.badServerResponse) }
        let id = try JSONDecoder().decode(Waiting.self, from: data).requestId
        pending = "approval"
        requestId = id
        return id
    }

    func stillWaiting(_ data: Data) throws -> Bool {
        guard pending == "approval" else { return false }
        return try JSONDecoder().decode(Waiting.self, from: data).requestId == requestId
    }

    static func secret() -> String {
        SymmetricKey(size: .bits256).withUnsafeBytes { bytes in
            bytes.map { String(format: "%02x", $0) }.joined()
        }
    }

    private static func query(_ file: URL) -> [String: Any] {
        // Foundation can drop /private only once a path exists. The directory
        // already exists on first save, while the account marker does not.
        let account = file.deletingLastPathComponent().standardizedFileURL
            .appendingPathComponent(file.lastPathComponent, isDirectory: false).path
        return [kSecClass as String: kSecClassGenericPassword,
                kSecAttrService as String: "ai.teneva.smartreminder.hub",
                kSecAttrAccount as String: account]
    }

    static func load(from file: URL) throws -> HubAccount? {
        guard FileManager.default.fileExists(atPath: file.path) else { return nil }
        let marker = try Data(contentsOf: file)
        if let legacy = try? JSONDecoder().decode(Self.self, from: marker) {
            try legacy.save(to: file)
            return legacy
        }
        var lookup = query(file)
        lookup[kSecReturnData as String] = true
        var result: CFTypeRef?
        let status = SecItemCopyMatching(lookup as CFDictionary, &result)
        guard status == errSecSuccess, let data = result as? Data else {
            throw NSError(domain: NSOSStatusErrorDomain, code: Int(status))
        }
        return try JSONDecoder().decode(Self.self, from: data)
    }

    func save(to file: URL) throws {
        let directory = file.deletingLastPathComponent()
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true,
                                                attributes: [.posixPermissions: 0o700])
        try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: directory.path)
        let lookup = Self.query(file)
        let values = [kSecValueData as String: try JSONEncoder().encode(self)]
        var status = SecItemUpdate(lookup as CFDictionary, values as CFDictionary)
        if status == errSecItemNotFound {
            status = SecItemAdd(lookup.merging(values) { _, new in new } as CFDictionary, nil)
        }
        guard status == errSecSuccess else { throw NSError(domain: NSOSStatusErrorDomain, code: Int(status)) }
        try Data((pending == nil ? "ready:" + UUID().uuidString : "pending").utf8).write(to: file, options: .atomic)
    }

    static func remove(from file: URL) throws {
        let status = SecItemDelete(query(file) as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else {
            throw NSError(domain: NSOSStatusErrorDomain, code: Int(status))
        }
        try FileManager.default.removeItem(at: file)
    }

    // Keep the legacy address whenever it fits, including its terminating NUL.
    // For longer paths, match watchAccount in tailnet.js without moving account.json.
    private static func sessionSocket(in directory: URL) -> String? {
        func ownedSocket(_ path: String) -> Bool {
            var endpoint = stat()
            return lstat(path, &endpoint) == 0 && endpoint.st_uid == getuid()
                && (endpoint.st_mode & S_IFMT) == S_IFSOCK
        }
        let legacy = directory.appendingPathComponent("session.sock").path
        let limit = MemoryLayout.size(ofValue: sockaddr_un().sun_path)
        if legacy.utf8.count < limit && ownedSocket(legacy) { return legacy }
        // Foundation can decompose an accent, pushing a working old address over the limit.
        let composed = legacy.precomposedStringWithCanonicalMapping
        if composed.utf8.count < limit && ownedSocket(composed) { return composed }
        var state = stat()
        guard lstat(directory.path, &state) == 0, state.st_uid == getuid(),
              (state.st_mode & S_IFMT) == S_IFDIR else { return nil }
        let short = "/tmp/sr-hub-\(getuid())-\(UInt32(bitPattern: state.st_dev))-\(state.st_ino)"
        var parent = stat()
        guard lstat(short, &parent) == 0, parent.st_uid == getuid(),
              (parent.st_mode & S_IFMT) == S_IFDIR, (parent.st_mode & 0o777) == 0o700 else { return nil }
        let socket = short + "/session.sock"
        return ownedSocket(socket) ? socket : nil
    }

    // Only the daemon's private Unix socket receives the scoped session.
    func connect(in directory: URL) {
        guard pending == nil, key.utf8.count == 64 else { return }
        let digits = Array(key.utf8)
        let bytes = Data(stride(from: 0, to: 64, by: 2).compactMap {
            UInt8(String(decoding: digits[$0...($0 + 1)], as: UTF8.self), radix: 16)
        })
        guard bytes.count == 32 else { return }
        let peer = HMAC<SHA256>.authenticationCode(for: Data("teneva-peer-v1".utf8), using: SymmetricKey(data: bytes))
            .map { String(format: "%02x", $0) }.joined()
        guard let generation = try? String(contentsOf: directory.appendingPathComponent("account.json")),
              let data = try? JSONEncoder().encode(["key": peer, "deviceToken": deviceToken, "generation": generation]) else { return }
        guard let path = Self.sessionSocket(in: directory)?.utf8CString else { return }
        var address = sockaddr_un()
        guard path.count <= MemoryLayout.size(ofValue: address.sun_path) else { return }
        address.sun_family = sa_family_t(AF_UNIX)
        address.sun_len = UInt8(MemoryLayout<sockaddr_un>.size)
        withUnsafeMutableBytes(of: &address.sun_path) { ptr in
            path.withUnsafeBytes { src in ptr.copyMemory(from: src) }
        }
        let fd = socket(AF_UNIX, SOCK_STREAM, 0)
        guard fd >= 0 else { return }
        defer { Darwin.close(fd) }
        var one: Int32 = 1
        setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &one, socklen_t(MemoryLayout<Int32>.size))
        let connected = withUnsafePointer(to: &address) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                Darwin.connect(fd, $0, socklen_t(MemoryLayout<sockaddr_un>.size))
            }
        }
        var uid: uid_t = 0
        var gid: gid_t = 0
        guard connected == 0, getpeereid(fd, &uid, &gid) == 0, uid == getuid() else { return }
        _ = data.withUnsafeBytes { Darwin.send(fd, $0.baseAddress, $0.count, MSG_DONTWAIT) }
    }

    private var loginCredential: String {
        SHA256.hash(data: Data(("teneva-login-v1:" + key).utf8)).map { String(format: "%02x", $0) }.joined()
    }

    // Only a commitment to both credentials leaves the app for the browser.
    // The Hub recomputes it from the native request, including the approval choice.
    func verificationPage(english: Bool) -> URL {
        let tuple = "teneva-email-v1:" + loginCredential + ":" + deviceToken + (registrationApproval == true ? ":1" : ":0")
        let binding = SHA256.hash(data: Data(tuple.utf8)).map { String(format: "%02x", $0) }.joined()
        return URL(string: "https://hub.teneva.ai/register#" + (english ? "en." : "zh.") + binding)!
    }

    static func isEnrollmentResponse(_ status: Int, operation: String) -> Bool {
        (200...201).contains(status) || (operation == "login" && status == 202)
    }

    func request(_ operation: String, code: String? = nil) throws -> URLRequest {
        let enrolling = operation == "register" || operation == "login"
        let verifying = operation == "register/verify"
        guard verifying ? code.map(RegistrationWindow.valid) == true : code == nil else { throw URLError(.badURL) }
        var request = URLRequest(url: URL(string: "https://hub.teneva.ai/v1/")!.appendingPathComponent(operation))
        request.timeoutInterval = 12
        request.httpMethod = operation == "session" ? "DELETE" : operation == "access" ? "GET" : "POST"
        // Derive a separate login credential. The key used for peer proofs stays on the Macs.
        let login = loginCredential
        request.setValue("Bearer " + (enrolling || verifying ? login : deviceToken), forHTTPHeaderField: "Authorization")
        if verifying, let code {
            struct Verification: Encodable {
                let deviceToken, code: String
                let requireApproval: Bool
            }
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONEncoder().encode(Verification(
                deviceToken: deviceToken, code: code, requireApproval: registrationApproval ?? false))
        }
        if operation == "rotate", let nextKey {
            let nextLogin = SHA256.hash(data: Data(("teneva-login-v1:" + nextKey).utf8))
                .map { String(format: "%02x", $0) }.joined()
            request.timeoutInterval = 90
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONEncoder().encode(["currentLogin": login, "nextLogin": nextLogin])
        }
        if operation == "access", let name = Host.current().localizedName {
            request.setValue(Data(name.utf8).base64EncodedString(), forHTTPHeaderField: "X-Teneva-Device-Name")
        }
        if enrolling {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            struct Enrollment: Encodable {
                let deviceToken: String
                let name: String?
                let requireApproval: Bool?
            }
            request.httpBody = try JSONEncoder().encode(Enrollment(
                deviceToken: deviceToken, name: Host.current().localizedName ?? "Mac",
                requireApproval: operation == "register" ? registrationApproval ?? false : nil))
        }
        return request
    }
}

private struct WifiSetupNotice: Decodable {
    let id: String
    let deviceId: String
    let enrollment: Bool?
    let requested: Bool?
}
private struct Inbox: Decodable {
    var serviceVersion: String? = nil
    let desktopInbox: DesktopInboxStatus?
    let wifiSetupNotice: WifiSetupNotice?
    let passports: [WirelessBoardStatus]?
    let setupDevices: [SetupDevice]?

    // The notification link can stay on Bluetooth while USB provides a newer
    // handshake. Never use a different device's version for a flash decision.
    var boards: [WirelessBoardStatus]? {
        passports?.map { status in
            let matches = setupDevices?.filter { $0.id == status.id } ?? []
            guard let usb = matches.first else { return status }
            var board = status
            board.fw = matches.count == 1 && usb.board == status.model?.rawValue ? usb.reportedFirmware : nil
            return board
        }
    }
    let notifications: [Card]
    let unread: Int
    let approvals: [Card]
    let devices: Int
    let canClear: Bool?
    let canResolveApprovals: Bool?
    let canUpdateFirmware: Bool?
    let canSendTest: Bool?
    let canInitializeTailnet: Bool?
    let tailnetConfigured: Bool?
    let tailnetListening: Bool?
    let tailnetNodeCount: Int?
    let tailnetError: Bool?
    let tailnetIssue: String?
    let canManageIntegrations: Bool?
    var agentIntegrations: [String: String]?
    var antigravityApprovals: Bool? = nil
    var codexVoiceReplies: Bool? = nil
    let canManageSleepPrevention: Bool?
    let sleepPrevention: SleepPrevention?
}

private struct SleepPrevention: Decodable {
    let supported: Bool
    let enabled: Bool
    let active: Bool
}

private struct WifiSync: Decodable {
    let ok: Bool
    let error: String?
}

private struct Pairing: Decodable {
    let wifi: WifiSync?
    let deviceId: String?
    let bluetoothPaired: Bool?
    let error: String?
}

private struct ReadResult: Decodable { let ok: Bool }
private struct TestResult: Decodable { let delivered: Int }
private struct CodexDockStatus: Decodable {
    let dockOverrideActive: Bool
    let bridgeRunning: Bool?
    var bridgeNeedsRestart: Bool? = nil
    var directDesktop: Bool? = nil
    let shim: String

    var needsReopen: Bool { dockOverrideActive && bridgeRunning == false && directDesktop == true }
}

private enum HookTrust: String, Decodable {
    case trusted, modified, untrusted, disabled, missing, unavailable

    var needsReview: Bool { self == .modified || self == .untrusted }
}

private struct CodexHookStatus: Decodable {
    let source: String?
    let stop: HookTrust
    let permissionRequest: HookTrust
}
private struct AgentIntegrationResult: Decodable { let status: String; let installedHooks: Bool? }
private enum AgentIntegration: String, CaseIterable {
    case codex, claude, dsh, workbuddy, antigravity

    struct Action {
        let agent: AgentIntegration
        let enabled: Bool
    }
}

private enum IntegrationStatus: String { case enabled, disabled, unconfigured, unavailable, notInstalled }

private final class AccountKeyField: NSSecureTextField {
    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        let modifiers = event.modifierFlags.intersection([.command, .option, .control, .shift])
        if modifiers == .command, event.charactersIgnoringModifiers == "v", let editor = currentEditor() {
            // The menu bar app has no Edit menu to dispatch the paste shortcut.
            editor.paste(self)
            return true
        }
        return super.performKeyEquivalent(with: event)
    }
}

// The email page remains modeless while the user switches to a browser or mail.
@MainActor
private final class RegistrationWindow: NSObject, NSWindowDelegate {
    let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 420, height: 294),
                          styleMask: [.titled, .closable, .miniaturizable], backing: .buffered, defer: false)
    let input = AccountKeyField()
    let status = NSTextField(wrappingLabelWithString: "")
    let submit = NSButton()
    let reopen = NSButton()
    private let english: Bool
    private let openPage: () -> Bool
    private let verify: (String) async -> String?
    private let finish: (Bool) -> Void
    private var task: Task<Void, Never>?
    private var verified = false
    private func t(_ en: String, _ zh: String) -> String { english ? en : zh }

    nonisolated static func valid(_ code: String) -> Bool {
        code.utf8.count == 6 && code.utf8.allSatisfy { $0 >= 48 && $0 <= 57 }
    }

    init(english: Bool, openPage: @escaping () -> Bool, verify: @escaping (String) async -> String?,
         finish: @escaping (Bool) -> Void) {
        self.english = english
        self.openPage = openPage
        self.verify = verify
        self.finish = finish
        super.init()
        window.title = "SmartReminder · Teneva Hub"
        window.isReleasedWhenClosed = false
        window.delegate = self
        let title = NSTextField(labelWithString: t("Enter your email code", "输入邮箱验证码"))
        title.font = .systemFont(ofSize: 20, weight: .semibold)
        let note = NSTextField(wrappingLabelWithString: t(
            "Request a code in your browser. Enter the latest six digits here within 10 minutes. Never share the code.",
            "请在浏览器中填写邮箱并发送验证码，10 分钟内在此输入最新的六位数字。请勿将验证码告知他人。"))
        note.textColor = .secondaryLabelColor
        input.placeholderString = t("Six-digit code", "六位验证码")
        input.setAccessibilityLabel(input.placeholderString)
        input.font = .monospacedDigitSystemFont(ofSize: 18, weight: .medium)
        input.alignment = .center
        input.bezelStyle = .roundedBezel
        status.font = .systemFont(ofSize: 12)
        status.textColor = .systemRed
        let cancel = NSButton(title: t("Cancel", "取消"), target: self, action: #selector(cancelRegistration))
        cancel.keyEquivalent = "\u{1b}"
        submit.title = t("Register", "注册")
        submit.keyEquivalent = "\r"
        submit.target = self
        submit.action = #selector(sendCode)
        submit.bezelStyle = .rounded
        reopen.title = t("Reopen email page", "重新打开验证页")
        reopen.target = self
        reopen.action = #selector(open)
        reopen.bezelStyle = .rounded
        let buttons = NSStackView(views: [reopen, NSView(), cancel, submit])
        buttons.orientation = .horizontal
        buttons.spacing = 8
        let stack = NSStackView(views: [title, note, input, status, buttons])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 13
        stack.translatesAutoresizingMaskIntoConstraints = false
        let content = window.contentView!
        content.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: content.leadingAnchor, constant: 24),
            stack.trailingAnchor.constraint(equalTo: content.trailingAnchor, constant: -24),
            stack.centerYAnchor.constraint(equalTo: content.centerYAnchor),
            note.widthAnchor.constraint(equalTo: stack.widthAnchor),
            status.widthAnchor.constraint(equalTo: stack.widthAnchor),
            status.heightAnchor.constraint(greaterThanOrEqualToConstant: 36),
            input.widthAnchor.constraint(equalTo: stack.widthAnchor),
            input.heightAnchor.constraint(equalToConstant: 34),
            buttons.widthAnchor.constraint(equalTo: stack.widthAnchor),
        ])
        window.initialFirstResponder = input
        window.center()
    }

    func show() {
        DialogDock.present(window)
        input.window?.makeFirstResponder(input)
    }

    @objc func open() {
        if !openPage() {
            status.stringValue = t("Could not open hub.teneva.ai. Check your default browser and retry.",
                                   "无法打开 hub.teneva.ai，请检查默认浏览器后重试。")
        } else { status.stringValue = "" }
    }

    @objc private func cancelRegistration() { window.close() }

    @objc func sendCode() {
        guard task == nil else { return }
        let code = input.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
        guard Self.valid(code) else {
            status.stringValue = t("Enter the six digits from the email.", "请输入邮件中的六位数字。")
            input.selectText(nil)
            return
        }
        input.isEnabled = false
        submit.isEnabled = false
        reopen.isEnabled = false
        status.textColor = .secondaryLabelColor
        status.stringValue = t("Verifying…", "正在验证…")
        task = Task { [weak self, verify] in
            let error = await verify(code)
            guard !Task.isCancelled, let self else { return }
            task = nil
            if let error {
                status.textColor = .systemRed
                status.stringValue = error
                input.isEnabled = true
                submit.isEnabled = true
                reopen.isEnabled = true
                input.selectText(nil)
            } else {
                verified = true
                window.close()
            }
        }
    }

    func windowWillClose(_ notification: Notification) {
        task?.cancel()
        input.stringValue = ""
        finish(verified)
    }
}

private struct FirmwareUpdate {
    var migrationID: String? = nil
    let targetID: String?
    let previous: String?
    let board: FirmwareBoard
    let directory: URL
    let process: Process

    var logFile: URL { directory.appendingPathComponent("flash.log") }

    var latestLines: [String] {
        guard let log = try? FileHandle(forReadingFrom: logFile) else { return [] }
        defer { try? log.close() }
        guard let end = try? log.seekToEnd() else { return [] }
        let start = end > 4096 ? end - 4096 : 0
        try? log.seek(toOffset: start)
        guard let tail = try? log.read(upToCount: 4096) else { return [] }
        return String(decoding: tail, as: UTF8.self).split(whereSeparator: \.isNewline).map(String.init)
    }
}

// Only informational messages use these modeless pages. Decisions stay on
// explicit sheets with their original controls and cancellation behavior.
@MainActor
private final class InformationWindow: NSObject, NSWindowDelegate {
    private(set) static var open: [InformationWindow] = []
    let alert: NSAlert
    private let secondary: (() -> Void)?

    private init(_ alert: NSAlert, secondary: (() -> Void)?) {
        self.alert = alert
        self.secondary = secondary
    }

    static func show(_ alert: NSAlert, activate: Bool = true, secondary: (() -> Void)? = nil) {
        if let existing = open.first(where: {
            $0.alert.messageText == alert.messageText && $0.alert.informativeText == alert.informativeText
        }) {
            if activate { existing.bringForward() }
            return
        }
        let controller = InformationWindow(alert, secondary: secondary)
        open.append(controller)
        precondition(alert.buttons.count == (secondary == nil ? 1 : 2))
        alert.layout()
        let window = alert.window
        window.title = alert.messageText
        window.delegate = controller
        for button in alert.buttons {
            button.target = controller
            button.action = #selector(dismiss(_:))
        }
        DialogDock.present(window, activate: activate && NSApp.modalWindow == nil)
    }

    func bringForward() {
        DialogDock.present(alert.window)
    }

    @objc private func dismiss(_ button: NSButton) {
        let action = button === alert.buttons.first ? nil : secondary
        alert.window.close()
        action?()
    }

    func windowWillClose(_ notification: Notification) {
        Self.open.removeAll { $0 === self }
    }
}

// Passive hints never request notification permission or take keyboard focus.
// The corresponding bell entry remains available after the banner disappears.
@MainActor
private final class BellBanner {
    enum Topic { case hooks, checkingHooks, hookSettings, join, codexReopen }
    private final class Hint: NSVisualEffectView {
        override func hitTest(_ point: NSPoint) -> NSView? { nil }
    }
    private(set) var topic: Topic?
    private(set) var panel: NSPanel?
    private(set) weak var inline: NSView?
    private var expiry: Task<Void, Never>?

    func hide(_ expected: Topic? = nil) {
        guard expected == nil || topic == expected else { return }
        topic = nil
        expiry?.cancel()
        expiry = nil
        panel?.orderOut(nil)
        panel = nil
        inline?.removeFromSuperview()
        inline = nil
    }

    func show(_ topic: Topic, title: String, detail: String) {
        hide()
        guard let frame = NSScreen.main?.visibleFrame else { return }
        let background = Hint()
        background.material = .popover
        background.state = .active
        background.wantsLayer = true
        background.layer?.cornerRadius = 14
        background.layer?.masksToBounds = true
        let heading = NSTextField(wrappingLabelWithString: title)
        heading.font = .boldSystemFont(ofSize: 13)
        let body = NSTextField(wrappingLabelWithString: detail)
        body.font = .systemFont(ofSize: 12)
        let stack = NSStackView(views: [heading, body])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 4
        let width = min(320, frame.width - 64)
        for field in [heading, body] { field.preferredMaxLayoutWidth = width }
        background.addSubview(stack)
        stack.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: background.leadingAnchor, constant: 16),
            stack.topAnchor.constraint(equalTo: background.topAnchor, constant: 12),
            stack.widthAnchor.constraint(equalToConstant: width)
        ])
        let size = NSSize(width: width + 32, height: stack.fittingSize.height + 24)
        if let host = DialogDock.desktop, host.window.isVisible, let root = host.window.contentView {
            background.blendingMode = .withinWindow
            background.frame = NSRect(x: root.bounds.width - size.width - 16, y: root.bounds.height - size.height - 56,
                                      width: size.width, height: size.height)
            background.autoresizingMask = [.minXMargin, .minYMargin]
            root.addSubview(background)
            inline = background
        } else {
            // A brief, noninteractive hint still works in menu-only mode.
            let panel = NSPanel(contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel],
                                backing: .buffered, defer: false)
            panel.level = .floating
            panel.hidesOnDeactivate = false
            panel.ignoresMouseEvents = true
            panel.isOpaque = false
            panel.backgroundColor = .clear
            panel.hasShadow = true
            panel.contentView = background
            panel.setContentSize(size)
            panel.setFrameTopLeftPoint(NSPoint(x: frame.maxX - panel.frame.width - 12, y: frame.maxY - 12))
            panel.orderFrontRegardless()
            self.panel = panel
        }
        self.topic = topic
        expiry = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 9_000_000_000)
            if !Task.isCancelled { self?.hide() }
        }
    }
}

// Only the main desktop can promote the menu process to the Dock. Short-lived
// Wi-Fi probes and installation diagnostics must remain accessory processes.
@MainActor
private enum DialogDock {
    static var keepVisible = false
    static weak var desktop: DesktopWorkspace?
    static var makeDesktop: (() -> DesktopWorkspace?)?
    static var minimized = false

    private static let bellIcon: NSImage = {
        if let file = Bundle.main.url(forResource: "SmartReminder", withExtension: "icns"),
           let icon = NSImage(contentsOf: file) { return icon }
        let image = NSImage(size: NSSize(width: 512, height: 512))
        image.lockFocus()
        NSColor(calibratedRed: 0.21, green: 0.30, blue: 0.77, alpha: 1).setFill()
        NSBezierPath(roundedRect: NSRect(x: 30, y: 30, width: 452, height: 452),
                     xRadius: 108, yRadius: 108).fill()
        let symbol = NSImage(systemSymbolName: "bell.fill", accessibilityDescription: "SmartReminder")?
            .withSymbolConfiguration(.init(paletteColors: [.white]))
        symbol?.draw(in: NSRect(x: 122, y: 112, width: 268, height: 288))
        image.unlockFocus()
        return image
    }()

    static func shouldShowIcon(wantsIcon: Bool, otherOwnsDock: Bool) -> Bool {
        wantsIcon && !otherOwnsDock
    }

    private static var otherOwnsDock: Bool {
        // A side-by-side preview can coexist with a separately installed bell.
        // The primary application always has precedence while it is in the Dock.
        let primary = "io.github.popomars.agentreminder.menu"
        guard let id = Bundle.main.bundleIdentifier, id.hasPrefix(primary + ".") else { return false }
        return NSRunningApplication.runningApplications(withBundleIdentifier: primary).contains {
            !$0.isTerminated && $0.activationPolicy == .regular
        }
    }

    static func update(presenting: Bool = false) {
        // A headless AppKit test must not promote its command-line process to a Dock app.
        guard NSApp.activationPolicy() != .prohibited else { return }
        let window = desktop?.window
        let wanted = keepVisible || presenting || minimized || window?.isVisible == true ||
            window?.isMiniaturized == true || (window != nil && NSApp.isHidden)
        let visible = shouldShowIcon(wantsIcon: wanted, otherOwnsDock: otherOwnsDock)
        let policy: NSApplication.ActivationPolicy = visible ? .regular : .accessory
        if NSApp.activationPolicy() != policy {
            if visible { NSApp.applicationIconImage = bellIcon }
            NSApp.setActivationPolicy(policy)
        }
        if presenting { NSApp.activate(ignoringOtherApps: true) }
    }

    static func reveal(_ window: NSWindow, activate: Bool = true) {
        guard activate else {
            if !window.isVisible && !window.isMiniaturized && !minimized && !NSApp.isHidden {
                window.orderFront(nil)
                update()
            }
            return
        }
        minimized = false
        if NSApp.isHidden { NSApp.unhide(nil) }
        update(presenting: true)
        if window.isMiniaturized { window.deminiaturize(nil) }
        window.makeKeyAndOrderFront(nil)
    }

    static func present(_ page: NSWindow, activate: Bool = true, flexible: Bool = false) {
        guard let host = desktop ?? makeDesktop?() else { return }
        // Background results stay available without stealing a draft or form.
        let foreground = activate && NSApp.modalWindow == nil && host.window.attachedSheet == nil
        host.present(page, flexible: flexible, selectNow: foreground || !host.window.isVisible)
        reveal(host.window, activate: foreground)
    }

    @discardableResult
    static func run(_ alert: NSAlert) -> NSApplication.ModalResponse {
        // Helpers with no menu owner must never start a second desktop.
        guard let host = desktop ?? makeDesktop?() else { return alert.runModal() }
        return sheet(alert.window, on: host.window) { finish in
            alert.beginSheetModal(for: host.window, completionHandler: finish)
        }
    }

    private static func sheet(_ panel: NSWindow, on parent: NSWindow,
                              start: (@escaping (NSApplication.ModalResponse) -> Void) -> Void) -> NSApplication.ModalResponse {
        guard parent.attachedSheet == nil, NSApp.modalWindow == nil else { return .abort }
        reveal(parent)
        desktop?.onLeaveInbox?()
        start { response in
            if NSApp.modalWindow === panel { NSApp.stopModal(withCode: response) }
        }
        let response = NSApp.runModal(for: panel)
        if panel.sheetParent === parent { parent.endSheet(panel, returnCode: .abort) }
        return response
    }
}

// CoreWLAN may block on a synchronous system call after wake. Keep at most
// one association read outstanding, even when several menu timers fire.
@MainActor
private final class WifiAssociationObserver {
    private var previous: String?
    private(set) var reading = false

    func poll(read: @escaping @Sendable () -> String? = {
        guard let radio = CWWiFiClient.shared().interface(), let ssid = radio.ssid(), !ssid.isEmpty else { return nil }
        return ssid + "\0" + String(radio.wlanChannel()?.channelBand.rawValue ?? 0)
    }, onChange: @escaping @MainActor () -> Void) {
        guard !reading else { return }
        reading = true
        DispatchQueue.global(qos: .utility).async { [weak self] in
            let signature = read()
            DispatchQueue.main.async { [weak self] in
                guard let self else { return }
                self.reading = false
                guard let signature else { return }
                let previous = self.previous
                self.previous = signature
                if let previous, previous != signature { onChange() }
            }
        }
    }
}

@MainActor
private final class MenuBar: NSObject, NSApplicationDelegate, NSMenuDelegate, NSMenuItemValidation {
    private var installation: Installation
    private lazy var item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
    private let menu = NSMenu()
    private var shortcutView: NSMenu?
    private var shortcutInbox: NSMenu?
    private var shortcutWindow: NSMenuItem?
    private var updateMenuItem: NSMenuItem?
    private var appMenu = NSMenu()
    private var fileMenu = NSMenu()
    private var viewMenu = NSMenu()
    private var filterMenu = NSMenu()
    private var hostMenu = NSMenu()
    private var pagesMenu = NSMenu()
    private var inboxCommandCount = 0
    private var applicationSections: [DesktopWorkspace.Menu: NSMenu] = [:]
    private var settingsController: DesktopSettingsController?
    private var inboxMenu = NSMenu()
    private var desktop: DesktopWorkspace?
    private var windowCommands: [DesktopWorkspace.Menu: NSMenu] = [:]
    private var dockPreference: String { "InboxInDock:" + installation.statePath }
    private var groupingPreference: String { "InboxGroupProjects:" + installation.statePath }
    private var savedGrouping: DesktopInboxModel.Grouping {
        .init(preference: UserDefaults.standard.object(forKey: groupingPreference))
    }
    private var openAtLaunch = false
    private let session: URLSession
    private var inbox: Inbox?
    private var timer: Timer?
    private var refreshing = false
    private var starting: Process?
    private var startupFailure: String?
    private var connectionFailure: String?

    private var connectionTitle: String {
        startupFailure ?? connectionFailure ?? label("正在连接服务", "Connecting to service")
    }
    private var serviceNeedsStartup = true
    private var lastStart = Date.distantPast
    private enum PairingOperation { case pair, unpair }
    private var pairingOperation: PairingOperation?
    private var pairing: Bool { pairingOperation != nil }
    private var wifiSettings: WifiSettingsController?
    private let wifiAssociation = WifiAssociationObserver()
    private let wifiLocationManager = CLLocationManager()
    private var shownWifiSetupNotice: String?
    private var shownUSBWifiOffers: [String: String] = [:]
    private var setupUsb = ProcessInfo.processInfo.arguments.contains("--setup-usb")
    private var configuringCodex = false
    private var changingVoiceReplies = false
    private var changingSleepPrevention = false
    private var codexDockStatus: CodexDockStatus?
    private var codexStatusCheck: Task<Void, Never>?
    private var codexLaunchCheck: Task<Void, Never>?
    private var codexLoginUnavailable = false
    private var showedCodexReopen = false
    private var codexSettings: CodexSettingsWindow?
    private weak var codexIntegrationItem: NSMenuItem?
    private var codexHookStatus: CodexHookStatus?
    private var codexHookCheck: Task<Void, Never>?
    private var showHookCheckResult = false
    private weak var hookReport: NSWindow?
    private var lastCodexHookCheck = Date.distantPast
    private let banner = BellBanner()
    private var showCodexHookReviewOnInstall = ProcessInfo.processInfo.arguments.contains("--replace-existing")
    private var notificationMenuItem: NSMenuItem?
    private var approvalMenuItem: NSMenuItem?
    private var activeApproval: (id: String, alert: NSAlert)?
    private var hubFile: URL { installation.stateDirectory.appendingPathComponent("teneva/account.json") }
    private enum HubRestore { case idle, loading, unavailable }
    private var hubRestore = HubRestore.idle
    private var hubAccount: HubAccount? {
        didSet {
            if oldValue?.deviceToken != hubAccount?.deviceToken { requireApproval = nil; hubAccess = nil; hubPollFailure = nil; nextHubPoll = .distantPast }
        }
    }
    private var hubAccess: HubAccess? {
        didSet {
            if hubAccess?.requests.isEmpty != false { banner.hide(.join) }
        }
    }
    private var requireApproval: Bool?
    private var pollingHub = false
    private var hubPollFailure: String?
    private var nextHubPoll = Date.distantPast
    private var hubBusy = false
    private var transferringKey = false
    private var registrationWindow: RegistrationWindow?
    private let hubSession = URLSession(configuration: .ephemeral, delegate: HubTransport(), delegateQueue: nil)
    private var tailnetMenuItem: NSMenuItem?
    private var updatingHookAgents: Set<AgentIntegration> = []
    private enum UpdateRequest { case automatic, manual }
    private var updateRequest: UpdateRequest?
    private var checkingUpdates: Bool { updateRequest != nil }
    private var updates: UpdateCheck
    private var installingUpdate = false
    private var initTailnetOnLaunch = ProcessInfo.processInfo.arguments.contains("--init-tailnet")
    private var trackingMenu = false
    private var firmwareUpdate: FirmwareUpdate?
    private var verifyingFirmware: FirmwareVerification?
    private var guide: DeviceGuideController?
    private var helpController: HelpController?
    private var desktopInbox: DesktopInboxController?
    private var readTask: Task<Void, Never>?
    private var changingRetention = false
    private var checkedGuide = false
    private var guideHint: NSMenuItem?
    private var downloadingFirmware = false
    private var boardRows: [String: NSMenuItem] = [:]
    private var deviceNames: DeviceNames
    private var bellSymbol = ""

    init(installation: Installation) {
        self.installation = installation
        self.installation.loadLanguage()
        deviceNames = DeviceNames(statePath: installation.statePath)
        updates = UpdateCheck(installed: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "",
                              statePath: installation.statePath)
        let config = URLSessionConfiguration.ephemeral
        config.connectionProxyDictionary = [:]
        config.timeoutIntervalForResource = 75
        session = URLSession(configuration: config)
    }

    private func label(_ chinese: String, _ english: String) -> String {
        installation.language == "en" ? english : chinese
    }

    static func launchesInbox(arguments: [String], background: Bool) -> Bool {
        if arguments.contains("--show-inbox") { return true }
        let serviceFlags = ["--replace-existing", "--register-login", "--setup-usb", "--init-tailnet", "--wifi-setup"]
        return !background && !arguments.contains(where: serviceFlags.contains)
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let event = NSAppleEventManager.shared().currentAppleEvent
        let launch = event?.paramDescriptor(forKeyword: AEKeyword(keyAEPropData))?.enumCodeValue
        let background = [keyAELaunchedAsLogInItem, keyAELaunchedAsServiceItem].contains {
            launch == OSType($0) || event?.paramDescriptor(forKeyword: AEKeyword($0)) != nil
        }
        openAtLaunch = Self.launchesInbox(arguments: ProcessInfo.processInfo.arguments, background: background)
        guard ProcessInfo.processInfo.arguments.contains("--replace-existing"),
              let bundleID = Bundle.main.bundleIdentifier else {
            showMenu()
            return
        }
        let current = NSRunningApplication.current
        let bundle = Bundle.main.bundleURL.resolvingSymlinksInPath()
        let legacy = installation.legacyApp.resolvingSymlinksInPath()
        // A separate profile may use the same bundle identifier. Do not
        // terminate it or follow an unrelated alias when replacing the app.
        let ownsLegacy = legacy != bundle &&
            (try? installation.legacyApp.resourceValues(forKeys: [.isSymbolicLinkKey]).isSymbolicLink) == false &&
            Bundle(url: legacy)?.bundleIdentifier == bundleID &&
            (try? Data(contentsOf: legacy.appendingPathComponent("Contents/Resources/Installation.json")))
                .flatMap { try? JSONDecoder().decode(Installation.self, from: $0) }?
                .stateDirectory.resolvingSymlinksInPath() == installation.stateDirectory.resolvingSymlinksInPath()
        let paths = ownsLegacy ? [bundle, legacy] : [bundle]
        let previous = NSRunningApplication.runningApplications(withBundleIdentifier: bundleID).filter {
            $0.processIdentifier != current.processIdentifier &&
                $0.bundleURL.map { paths.contains($0.resolvingSymlinksInPath()) } == true &&
                ($0.launchDate ?? .distantPast) <= (current.launchDate ?? .distantFuture)
        }
        previous.forEach { _ = $0.terminate() }
        Task {
            for _ in 0..<40 {
                let stopped = previous.allSatisfy { application in
                    application.isTerminated || (kill(application.processIdentifier, 0) == -1 && errno == ESRCH)
                }
                if stopped {
                    if ownsLegacy {
                        try? FileManager.default.removeItem(at: installation.legacyApp)
                    }
                    showMenu()
                    return
                }
                try? await Task.sleep(nanoseconds: 100_000_000)
            }
            // This instance must exit after the warning. Keep the warning visible until acknowledged.
            let warning = NSAlert()
            warning.messageText = label("新版已安装", "Update installed")
            warning.informativeText = label("旧版 SmartReminder 仍在运行。设备操作结束后，退出旧版，再从访达打开 SmartReminder。",
                            "The previous SmartReminder app is still running. When device operations finish, quit it and reopen SmartReminder from Finder.")
            DialogDock.run(warning)
            NSApp.terminate(nil)
        }
    }

    private func showMenu() {
        item.menu = menu
        menu.autoenablesItems = false
        menu.delegate = self
        DialogDock.keepVisible = UserDefaults.standard.bool(forKey: dockPreference)
        NSWorkspace.shared.notificationCenter.addObserver(self, selector: #selector(dockOwnerChanged),
            name: NSWorkspace.didActivateApplicationNotification, object: nil)
        installApplicationMenus()
        DialogDock.update()
        redraw()
        Task {
            if installation.usesDefaultStateDirectory {
                do {
                    let result = try await runCodexCommand("restore", app: installation.codexApp)
                    if result.exitCode != 0 {
                        NSLog("SmartReminder could not restore Codex Dock configuration: %@",
                              String(decoding: result.output, as: UTF8.self))
                    }
                } catch { NSLog("SmartReminder could not run Codex Dock setup: %@", error.localizedDescription) }
                syncCodexLogin()
                let center = NSWorkspace.shared.notificationCenter
                for event in [NSWorkspace.didLaunchApplicationNotification, NSWorkspace.didTerminateApplicationNotification] {
                    center.addObserver(self, selector: #selector(codexApplicationChanged(_:)), name: event, object: nil)
                }
                if installation.savedCodexSync, let app = installation.codexApp,
                   NSWorkspace.shared.runningApplications.contains(where: { $0.bundleURL == app }) {
                    checkCodexAfterLaunch()
                }
            }
            refreshCodexStatus()
        }
        if ProcessInfo.processInfo.arguments.contains("--register-login"),
           !UserDefaults.standard.bool(forKey: "AgentReminderLoginItemOptOut") {
            registerAtLogin()
        }
        startService(force: true)
        if FileManager.default.fileExists(atPath: hubFile.path) { restoreHub() }
        refresh()
        timer = Timer(timeInterval: 2, repeats: true) { [weak self] _ in
            Task { @MainActor in
                self?.refresh()
            }
        }
        if let timer {
            RunLoop.main.add(timer, forMode: .common)
            RunLoop.main.add(timer, forMode: .modalPanel)
        }
        if ProcessInfo.processInfo.arguments.contains("--wifi-setup") { showWifiSettings() }
        if openAtLaunch { openInbox() }
    }

    private func request<T: Decodable>(
        _ path: String, method: String = "GET", body: Data? = nil, timeout: TimeInterval = 2, requireSetup: Bool = false,
        historyRevision: String? = nil
    ) async throws -> T {
        var request = URLRequest(url: installation.endpoint.appendingPathComponent(path))
        request.httpMethod = method
        request.timeoutInterval = timeout
        request.httpBody = body
        if let historyRevision { request.setValue(historyRevision, forHTTPHeaderField: "X-AgentReminder-History") }
        if method == "POST" { request.setValue("application/json", forHTTPHeaderField: "Content-Type") }
        let tokenFile = installation.stateDirectory.appendingPathComponent("menu-setup.token")
        if path == "inbox" {
            if let token = try? String(contentsOf: tokenFile, encoding: .utf8) {
                request.setValue(token.trimmingCharacters(in: .whitespacesAndNewlines), forHTTPHeaderField: "X-AgentReminder-Setup")
                request.setValue(String(ProcessInfo.processInfo.processIdentifier), forHTTPHeaderField: "X-AgentReminder-Menu-Pid")
                if trackingMenu { request.setValue("1", forHTTPHeaderField: "X-AgentReminder-Menu-Open") }
            }
        } else if requireSetup || ["pair", "agent-integrations", "codex-voice", "sleep-prevention", "inbox/decision"].contains(path) {
            let token = try String(contentsOf: tokenFile, encoding: .utf8)
            request.setValue(token.trimmingCharacters(in: .whitespacesAndNewlines), forHTTPHeaderField: "X-AgentReminder-Setup")
        }
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse,
              (200..<300).contains(http.statusCode) || ((path == "pair" || path == "unpair" || path == "hub/key") && http.statusCode == 409)
        else { throw URLError(.badServerResponse) }
        return try JSONDecoder().decode(T.self, from: data)
    }

    private func refresh() {
        pollHubAccess()
        // A window can be ordered out without receiving windowWillClose.
        DialogDock.update()
        // Read association only: no active scan or Keychain lookup in the menu timer.
        wifiAssociation.poll { [weak self] in self?.wifiSettings?.macNetworkChanged() }

        if !FileManager.default.fileExists(atPath: installation.host.path) {
            NSApp.terminate(nil)
            return
        }
        // The menu timer also runs after wake. Reuse it instead of waking
        // the Mac or starting a separate polling service.
        if updates.due(at: Date()) && !installingUpdate { checkUpdates(manual: false) }
        guard !refreshing else { return }
        refreshing = true
        Task {
            defer { refreshing = false }
            do {
                let verification = verifyingFirmware
                inbox = try await request("inbox")
                if inbox?.tailnetConfigured == false {
                    hubAccount?.connect(in: hubFile.deletingLastPathComponent())
                }
                startupFailure = nil
                connectionFailure = nil
                if updates.shouldRefreshOnUSB(inbox?.setupDevices, at: Date()), firmwareUpdate == nil {
                    checkUpdates(manual: false)
                }
                refreshGuide()
                notifyHookReviewIfNeeded()
                if verification != nil { checkFirmwareRestart() }
                presentUpgradeNoticeIfReady()
                if let notice = inbox?.wifiSetupNotice, notice.id != shownWifiSetupNotice, firmwareUpdate == nil {
                    shownWifiSetupNotice = notice.id
                    let board = inbox?.boards?.first { $0.id == notice.deviceId }
                    if let board, board.wifiSupported != false, !pairing, !(guide != nil && board.bluetooth), board.needsPairing != true,
                       (notice.requested == true || WifiSetupPresentation.shouldPresent(bluetooth: board.bluetooth, enrollment: notice.enrollment == true,
                                                           attached: board.usb, saved: board.wifiSaved, usingWifi: board.transport == "wifi")),
                       desktop?.contains(wifiSettings?.window) != true {
                        presentWifiSettings(deviceID: notice.deviceId, optionalBackup: board.bluetooth,
                                            deviceSync: notice.requested == true)
                    }
                }
                presentUSBWifiOfferIfReady()
                if serviceNeedsStartup || inbox?.canManageIntegrations == nil || inbox?.canInitializeTailnet == nil {
                    startService()
                }
                if initTailnetOnLaunch && hubRestore == .idle && inbox?.canInitializeTailnet == true {
                    initTailnetOnLaunch = false
                    Task {
                        if hubAccount != nil { showHubKey() }
                        else { registerHub() }
                    }
                }
            }
            catch {
                inbox = nil
                checkFirmwareRestart()
                if error is DecodingError || (error as? URLError)?.code == .badServerResponse {
                    let port = installation.endpoint.port ?? 47321
                    connectionFailure = label("本机端口 \(port) 响应异常，请检查端口占用或服务版本",
                                              "Unexpected response on port \(port). Check port usage or service version.")
                } else if starting == nil || Date().timeIntervalSince(lastStart) >= 10 {
                    connectionFailure = label("无法连接本机服务，正在自动重试", "Local service unreachable. Retrying automatically.")
                }
                refreshGuide()
                startService()
            }
            redraw()
        }
    }

    private func startService(force: Bool = false) {
        guard !installingUpdate, firmwareUpdate == nil, starting == nil,
              force || Date().timeIntervalSince(lastStart) >= 10 else { return }
        let process = Process()
        lastStart = Date()
        let executable = URL(fileURLWithPath: installation.node)
        guard FileManager.default.isExecutableFile(atPath: executable.path) else {
            startupFailure = label("找不到可执行的 Node.js，请重新安装 SmartReminder",
                                   "Node.js unavailable. Reinstall SmartReminder.")
            return
        }
        process.executableURL = executable
        var arguments = [installation.host.path, "start", "--menu"]
        if setupUsb { arguments.append("--setup-usb") }
        if serviceNeedsStartup && ProcessInfo.processInfo.arguments.contains("--replace-existing") {
            arguments.append("--replace-existing")
        }
        process.arguments = arguments
        process.environment = installation.processEnvironment
        process.standardOutput = FileHandle.nullDevice
        process.standardError = FileHandle.nullDevice
        process.terminationHandler = { [weak self] completed in
            let succeeded = completed.terminationStatus == 0
            Task { @MainActor in
                guard let self, self.starting === completed else { return }
                if succeeded {
                    self.setupUsb = false
                    self.serviceNeedsStartup = false
                    self.startupFailure = nil
                } else if self.inbox == nil && self.connectionFailure == nil {
                    self.startupFailure = self.label("本机服务启动失败，请检查 daemon.log",
                                                     "Local service failed to start. Check daemon.log.")
                }
                self.starting = nil
                self.refresh()
            }
        }
        do {
            try process.run()
            starting = process
            // Bound the CLI handoff only. The detached daemon owns pending approvals.
            DispatchQueue.main.asyncAfter(deadline: .now() + 45) { [weak self, weak process] in
                guard let self, let process, self.starting === process else { return }
                self.expireStartup()
            }
        } catch {
            startupFailure = label("无法启动 Node.js，请重新安装 SmartReminder",
                                   "Cannot launch Node.js. Reinstall SmartReminder.")
        }
    }

    private func expireStartup() {
        guard let process = starting, process.isRunning else { return }
        starting = nil
        process.terminate()
        startupFailure = label("本机服务启动超时，正在自动重试", "Local service startup timed out. Retrying automatically.")
        redraw()
    }

    private func action(_ title: String, _ selector: Selector? = nil, enabled: Bool = true,
                        symbol: String? = nil) -> NSMenuItem {
        let entry = NSMenuItem(title: title, action: selector, keyEquivalent: "")
        entry.target = self
        entry.isEnabled = enabled
        if let symbol { entry.image = NSImage(systemSymbolName: symbol, accessibilityDescription: nil) }
        return entry
    }

    // The menu bar and toolbar present the same device and agent commands.
    // Copy items only as a menu opens, retaining the live targets and payloads.
    private func copyCommands(_ section: DesktopWorkspace.Menu, to target: NSMenu) {
        let entries = windowCommands[section]?.items ?? Array(menu.items.prefix(1))
        target.autoenablesItems = false
        target.removeAllItems()
        for entry in entries { target.addItem(entry.copy() as! NSMenuItem) }
        // The pull-down cell behind NSMenuToolbarItem hides the first item
        // when a live menu is refilled. Our button already has its own label.
        if let first = entries.first { target.items.first?.isHidden = first.isHidden }
    }

    // The Dock takes a snapshot and doesn't ask us to populate each submenu.
    // Resolve desktop selections on open, without fetching history or opening
    // a window. The status item keeps its menu stable while it's being tracked.
    private func updateShortcuts() {
        updateInboxToggle(in: menu)
        guard !trackingMenu, let shortcutView, let shortcutInbox, let shortcutWindow else { return }
        menuNeedsUpdate(viewMenu)
        menuNeedsUpdate(filterMenu)
        menuNeedsUpdate(hostMenu)
        shortcutView.removeAllItems()
        for entry in viewMenu.items.prefix(while: { !$0.isSeparatorItem }) {
            shortcutView.addItem(entry.copy() as! NSMenuItem)
        }
        shortcutView.addItem(.separator())
        for entry in viewMenu.items where entry.action == #selector(resizeInboxText(_:)) {
            shortcutView.addItem(entry.copy() as! NSMenuItem)
        }
        shortcutInbox.removeAllItems()
        for entry in inboxMenu.items.prefix(inboxCommandCount) {
            let copy = entry.copy() as! NSMenuItem
            // Refresh already has a shortcut at the top level.
            if copy.action != #selector(refreshInbox) { shortcutInbox.addItem(copy) }
        }
        updateInboxSelection(in: shortcutInbox)
        shortcutWindow.isHidden = (desktop?.pageCount ?? 0) == 0
        if let pages = shortcutWindow.submenu {
            pages.removeAllItems()
            if !shortcutWindow.isHidden { desktop?.populatePages(pages) }
        }
    }

    func applicationDockMenu(_ sender: NSApplication) -> NSMenu? {
        updateShortcuts()
        let dock = NSMenu()
        dock.autoenablesItems = false
        // macOS supplies Quit, Hide and Options itself.
        for entry in menu.items where !entry.isHidden && entry.action != #selector(quit) {
            dock.addItem(entry.copy() as! NSMenuItem)
        }
        if dock.items.last?.isSeparatorItem == true { dock.removeItem(at: dock.numberOfItems - 1) }
        return dock
    }

    func validateMenuItem(_ item: NSMenuItem) -> Bool {
        switch item.action {
        case #selector(quit): return applicationShouldTerminate(NSApp) == .terminateNow
        case #selector(checkForUpdates):
            return !installingUpdate && updateRequest != .manual
        case #selector(showSettings): return !installingUpdate
        case #selector(closeCurrentPage): return desktop?.window.isVisible == true
        case #selector(hideInbox): return inboxVisible
        case #selector(resizeInboxText(_:)):
            return inboxAvailable && desktopInbox?.model.canResizeDetail(by: item.tag) == true
        default: return true
        }
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        if menu === self.menu {
            updateShortcuts()
        } else if let section = applicationSections.first(where: { $0.value === menu })?.key {
            copyCommands(section, to: menu)
        } else if menu === appMenu {
            if let status = updateMenuItem,
               let check = menu.items.first(where: { $0.action == #selector(checkForUpdates) }) {
                check.title = status.title
                check.toolTip = status.toolTip
            }
        } else if menu === fileMenu {
            let page = desktop?.isInbox == false
            menu.items.first { $0.action == #selector(closeCurrentPage) }?.title =
                page ? label("关闭页面", "Close Page") : label("关闭窗口", "Close Window")
            menu.items.first { $0.action == #selector(NSWindow.performClose(_:)) }?.isHidden = !page
        } else if menu === viewMenu {
            let grouping = desktopInbox?.model.grouping ?? savedGrouping
            for item in menu.items {
                if item.action == #selector(resizeInboxText(_:)) { item.isEnabled = validateMenuItem(item) }
                if let mode = item.representedObject as? DesktopInboxModel.Grouping {
                    item.state = mode == grouping ? .on : .off
                }
            }
            let toolbarVisible = desktop?.window.toolbar?.isVisible == true
            menu.items.first { $0.action == #selector(NSWindow.toggleToolbarShown(_:)) }?.title =
                toolbarVisible ? label("隐藏工具栏", "Hide Toolbar") : label("显示工具栏", "Show Toolbar")
            let fullScreen = desktop?.window.styleMask.contains(.fullScreen) == true
            menu.items.first { $0.action == #selector(NSWindow.toggleFullScreen(_:)) }?.title =
                fullScreen ? label("退出全屏幕", "Exit Full Screen") : label("进入全屏幕", "Enter Full Screen")
        } else if menu === filterMenu {
            for entry in menu.items {
                guard let filter = entry.representedObject as? DesktopInboxModel.Filter else { continue }
                entry.keyEquivalent = inboxAvailable ? filter.shortcut : ""
                entry.state = filter == (desktopInbox?.model.filter ?? .all) ? .on : .off
            }
        } else if menu === hostMenu {
            menu.removeAllItems()
            let model = desktopInbox?.model
            let all = action(label("全部主机", "All Hosts"), #selector(filterHost(_:)))
            all.state = model?.hostFilter == nil ? .on : .off
            menu.addItem(all)
            // With no window the grouped status cards are already available.
            var hosts = model?.hosts ?? Set(((inbox?.approvals ?? []) + (inbox?.notifications ?? [])).map(\.hostKey))
                .sorted { $0.localizedStandardCompare($1) == .orderedAscending }
            if let current = model?.hostFilter, !hosts.contains(current) { hosts.append(current) }
            if !hosts.isEmpty { menu.addItem(.separator()) }
            for host in hosts {
                let name = host.isEmpty ? label("未知主机", "Unknown host") : host
                let item = action(name, #selector(filterHost(_:)))
                item.state = model?.hostFilter == host ? .on : .off
                item.representedObject = host
                menu.addItem(item)
            }
        } else if menu === pagesMenu {
            menu.removeAllItems()
            desktop?.populatePages(menu)
        } else if menu === inboxMenu {
            updateInboxCommands()
        }
    }

    private var inboxAvailable: Bool {
        inboxVisible && (desktopInbox?.window as? InboxWindow)?.acceptsInboxKeys == true
    }

    private func updateInboxSelection(in commands: NSMenu) {
        let model = desktopInbox?.model
        let active = inboxAvailable
        let list = active && (desktopInbox?.window as? InboxWindow)?.listFocused == true
        let target = active ? model?.selectionTargets : nil
        // Keep the selection-specific commands separate from the grouped
        // notifications, which can include other hosts and older services.
        for entry in commands.items {
            switch entry.action {
            case #selector(replyToSelection):
                entry.isEnabled = active && model?.canCompose == true
                entry.keyEquivalent = list && model?.canFocusTextReply == true ? "\r" : ""
                entry.keyEquivalentModifierMask = []
            case #selector(editInboxSelection(_:)):
                guard let id = entry.identifier, let action = DesktopInboxModel.ItemAction(rawValue: id.rawValue) else { continue }
                entry.isEnabled = target?.allows(action) == true && (action != .delete || model?.dictation.active == false)
                entry.representedObject = entry.isEnabled ? target?.cards : nil
                entry.keyEquivalent = list ? action.shortcut : ""
                entry.keyEquivalentModifierMask = action.modifiers
            case #selector(readAllInHost):
                entry.isEnabled = inboxVisible && model?.canMarkAllRead == true
                entry.representedObject = entry.isEnabled ? model?.counts.unread : nil
                entry.title = model?.hostFilter == nil ? label("全部标为已读", "Mark All as Read")
                    : label("将所选主机的通知标为已读", "Mark Selected Host as Read")
            case #selector(clearAllHistory):
                entry.isEnabled = inboxVisible && model?.canClearHistory == true
                entry.representedObject = entry.isEnabled ? model?.revision : nil
            case #selector(sendTest):
                entry.isEnabled = canSendTest
            default: break
            }
        }
    }

    private func updateInboxCommands() {
        while inboxMenu.numberOfItems > inboxCommandCount { inboxMenu.removeItem(at: inboxMenu.numberOfItems - 1) }
        updateInboxSelection(in: inboxMenu)
        var live: [NSMenuItem] = []
        if let approvalMenuItem { live.append(approvalMenuItem) }
        if let notificationMenuItem { live.append(notificationMenuItem) }
        if inbox == nil { live = Array(menu.items.prefix(2)) }
        if !live.isEmpty {
            inboxMenu.addItem(.separator())
            for item in live { inboxMenu.addItem(item.copy() as! NSMenuItem) }
        }
    }

    private func bringInboxForward() {
        if !inboxVisible { openInbox() }
        else if let window = desktop?.window, !window.isKeyWindow { DialogDock.reveal(window) }
    }

    @objc private func resizeInboxText(_ item: NSMenuItem) {
        guard inboxAvailable else { return }
        desktopInbox?.model.resizeDetail(by: item.tag)
    }

    @objc private func editInboxSelection(_ item: NSMenuItem) {
        guard inboxAvailable, let model = desktopInbox?.model, let id = item.identifier,
              let action = DesktopInboxModel.ItemAction(rawValue: id.rawValue),
              let cards = item.representedObject as? [Card], Set(cards.map(\.key)) == model.selectedKeys else { return }
        if let event = NSApp.currentEvent, event.type == .keyDown,
           event.isARepeat || (desktopInbox?.window as? InboxWindow)?.listFocused != true { return }
        model.perform(action, on: cards)
    }

    @objc private func filterHost(_ item: NSMenuItem) {
        bringInboxForward()
        desktopInbox?.model.hostFilter = item.representedObject as? String
    }

    @objc private func filterInbox(_ item: NSMenuItem) {
        guard let filter = item.representedObject as? DesktopInboxModel.Filter else { return }
        if NSApp.currentEvent?.type == .keyDown && !inboxAvailable { return }
        bringInboxForward()
        desktopInbox?.model.filter = filter
    }

    @objc private func replyToSelection() {
        guard inboxVisible, desktopInbox?.model.canCompose == true else { return }
        bringInboxForward()
        desktopInbox?.model.focusReply()
    }

    @objc private func groupInbox(_ item: NSMenuItem) {
        guard let grouping = item.representedObject as? DesktopInboxModel.Grouping else { return }
        bringInboxForward()
        desktopInbox?.model.setGrouping(grouping)
    }

    @objc private func searchInbox() {
        bringInboxForward()
        DispatchQueue.main.async { [weak self] in self?.desktopInbox?.model.findRequest += 1 }
    }

    @objc private func refreshInbox() { refresh() }
    @objc private func readAllInHost(_ item: NSMenuItem) {
        guard inboxVisible, let model = desktopInbox?.model, model.canMarkAllRead,
              let ids = item.representedObject as? [String] else { return }
        model.onRead?(ids)
    }

    @objc private func clearAllHistory(_ item: NSMenuItem) {
        guard inboxVisible, let model = desktopInbox?.model, model.canClearHistory,
              let revision = item.representedObject as? String else { return }
        model.onClear?(revision)
    }

    @objc private func closeCurrentPage() {
        if let desktop, !desktop.isInbox { desktop.closePage() }
        else { desktop?.window.performClose(nil) }
    }

    @objc private func dockOwnerChanged() { DialogDock.update() }

    private func installApplicationMenus() {
        DialogDock.makeDesktop = { [weak self] in self?.ensureDesktop() }
        let main = NSMenu()
        func section(_ title: String) -> NSMenu {
            let group = NSMenu(title: title)
            let item = main.addItem(withTitle: title, action: nil, keyEquivalent: "")
            item.submenu = group
            return group
        }
        func command(_ menu: NSMenu, _ title: String, _ selector: Selector, _ key: String = "") {
            let item = action(title, selector)
            item.keyEquivalent = key
            menu.addItem(item)
        }
        func standard(_ menu: NSMenu, _ title: String, _ selector: Selector, _ key: String,
                      _ modifiers: NSEvent.ModifierFlags = .command) {
            menu.addItem(withTitle: title, action: selector, keyEquivalent: key).keyEquivalentModifierMask = modifiers
        }

        appMenu = section("SmartReminder")
        appMenu.delegate = self
        command(appMenu, label("关于 SmartReminder", "About SmartReminder"), #selector(showAbout))
        appMenu.addItem(.separator())
        command(appMenu, label("设置…", "Settings…"), #selector(showSettings), ",")
        command(appMenu, label("检查更新…", "Check for Updates…"), #selector(checkForUpdates))
        appMenu.addItem(.separator())
        let services = submenu(action(label("服务", "Services")), in: appMenu)
        services.autoenablesItems = true
        NSApp.servicesMenu = services
        appMenu.addItem(.separator())
        standard(appMenu, label("隐藏 SmartReminder", "Hide SmartReminder"), #selector(NSApplication.hide(_:)), "h")
        standard(appMenu, label("隐藏其他", "Hide Others"), #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option])
        standard(appMenu, label("全部显示", "Show All"), #selector(NSApplication.unhideAllApplications(_:)), "")
        appMenu.addItem(.separator())
        command(appMenu, label("退出 SmartReminder", "Quit SmartReminder"), #selector(quit), "q")

        fileMenu = section(label("文件", "File"))
        fileMenu.delegate = self
        command(fileMenu, label("打开收件箱", "Open Inbox"), #selector(openInbox), "o")
        fileMenu.addItem(.separator())
        command(fileMenu, label("关闭窗口", "Close Window"), #selector(closeCurrentPage), "w")
        standard(fileMenu, label("关闭窗口", "Close Window"), #selector(NSWindow.performClose(_:)), "w", [.command, .shift])
        menuNeedsUpdate(fileMenu)

        let edit = section(label("编辑", "Edit"))
        standard(edit, label("撤销", "Undo"), Selector(("undo:")), "z")
        standard(edit, label("重做", "Redo"), Selector(("redo:")), "z", [.command, .shift])
        edit.addItem(.separator())
        standard(edit, label("剪切", "Cut"), #selector(NSText.cut(_:)), "x")
        standard(edit, label("拷贝", "Copy"), #selector(NSText.copy(_:)), "c")
        standard(edit, label("粘贴", "Paste"), #selector(NSText.paste(_:)), "v")
        standard(edit, label("全选", "Select All"), #selector(NSText.selectAll(_:)), "a")
        edit.addItem(.separator())
        command(edit, label("搜索通知", "Find Notifications"), #selector(searchInbox), "f")

        viewMenu = section(label("显示", "View"))
        viewMenu.delegate = self
        for mode in DesktopInboxModel.Grouping.allCases {
            let choice = action(mode.title(english: installation.language == "en"), #selector(groupInbox(_:)))
            choice.representedObject = mode
            viewMenu.addItem(choice)
        }
        filterMenu = submenu(action(label("筛选", "Filter")), in: viewMenu)
        filterMenu.delegate = self
        for filter in DesktopInboxModel.Filter.allCases {
            let choice = action(filter.title(english: installation.language == "en"), #selector(filterInbox(_:)))
            choice.representedObject = filter
            filterMenu.addItem(choice)
        }
        hostMenu = submenu(action(label("主机", "Host")), in: viewMenu)
        hostMenu.delegate = self
        menuNeedsUpdate(hostMenu)
        viewMenu.addItem(.separator())
        for (step, key, title) in [(1, "+", label("放大详情文字", "Increase Detail Text Size")),
                                   (-1, "-", label("缩小详情文字", "Decrease Detail Text Size")),
                                   (0, "0", label("还原详情字号", "Reset Detail Text Size"))] {
            let zoom = action(title, #selector(resizeInboxText(_:)))
            zoom.keyEquivalent = key
            zoom.tag = step
            viewMenu.addItem(zoom)
        }
        viewMenu.addItem(.separator())
        standard(viewMenu, label("隐藏工具栏", "Hide Toolbar"), #selector(NSWindow.toggleToolbarShown(_:)), "t", [.command, .option])
        viewMenu.addItem(.separator())
        standard(viewMenu, label("进入全屏幕", "Enter Full Screen"), #selector(NSWindow.toggleFullScreen(_:)), "f", [.control, .command])

        inboxMenu = section(label("收件箱", "Inbox"))
        inboxMenu.autoenablesItems = false
        inboxMenu.delegate = self
        command(inboxMenu, label("刷新收件箱", "Refresh Inbox"), #selector(refreshInbox), "r")
        command(inboxMenu, label("回复", "Reply"), #selector(replyToSelection))
        inboxMenu.addItem(.separator())
        for (edit, title) in [(DesktopInboxModel.ItemAction.read, label("标记为已读", "Mark as Read")),
                              (.unread, label("标记为未读", "Mark as Unread")),
                              (.delete, label("删除所选通知…", "Delete Selected Notifications…"))] {
            let item = action(title, #selector(editInboxSelection(_:)))
            item.identifier = NSUserInterfaceItemIdentifier(edit.rawValue)
            inboxMenu.addItem(item)
        }
        inboxMenu.addItem(.separator())
        command(inboxMenu, label("全部标为已读", "Mark All as Read"), #selector(readAllInHost))
        command(inboxMenu, label("清除所有主机的通知历史…", "Clear History for All Hosts…"), #selector(clearAllHistory))
        inboxMenu.addItem(.separator())
        inboxMenu.addItem(testNotificationCommand())
        inboxCommandCount = inboxMenu.numberOfItems
        updateInboxCommands()

        applicationSections.removeAll()
        for part in DesktopWorkspace.Menu.allCases {
            let target = section(part.title(english: installation.language == "en"))
            target.delegate = self
            applicationSections[part] = target
            copyCommands(part, to: target)
        }

        let windows = section(label("窗口", "Window"))
        standard(windows, label("最小化", "Minimize"), #selector(NSWindow.performMiniaturize(_:)), "m")
        standard(windows, label("缩放", "Zoom"), #selector(NSWindow.performZoom(_:)), "")
        windows.addItem(.separator())
        command(windows, label("隐藏收件箱", "Hide Inbox"), #selector(hideInbox))
        pagesMenu = submenu(action(label("打开的页面", "Open Pages")), in: windows)
        pagesMenu.delegate = self
        windows.addItem(.separator())
        standard(windows, label("前置全部窗口", "Bring All to Front"), #selector(NSApplication.arrangeInFront(_:)), "")

        let help = section(label("帮助", "Help"))
        command(help, label("SmartReminder 帮助", "SmartReminder Help"), #selector(openHelp), "?")
        command(help, label("收件箱快捷键", "Inbox Keyboard Shortcuts"), #selector(openInboxShortcuts))
        NSApp.mainMenu = main
        NSApp.windowsMenu = windows
        NSApp.helpMenu = help
    }

    private func oneLine(_ text: String, limit: Int) -> String {
        let line = text.split(whereSeparator: \.isNewline).joined(separator: " ")
        return line.count > limit ? String(line.prefix(limit - 1)) + "…" : line
    }

    private func cardTitle(_ card: Card, notification: Bool) -> String {
        guard notification else { return card.title }
        return card.kind == "done" ? label("任务完成", "Task completed") : card.title
    }

    private func clearAction(_ title: String, notifications: [Card], approvals: [Card] = []) -> NSMenuItem {
        let entry = action(title, #selector(clearInbox(_:)),
                           enabled: inbox?.canClear == true && (!notifications.isEmpty || !approvals.isEmpty))
        entry.representedObject = ["notifications": notifications.map(\.id), "approvals": approvals.map(\.id)]
        return entry
    }

    private func addCards(_ cards: [Card], notifications: Bool = false) {
        guard notifications || !cards.isEmpty else { return }
        let title = cardListTitle(cards, notifications: notifications)
        let entry = action(title, enabled: !cards.isEmpty, symbol: notifications ? "envelope" : "checkmark.shield")
        if notifications { notificationMenuItem = entry }
        else { approvalMenuItem = entry }
        if !cards.isEmpty {
            let list = NSMenu(title: title)
            list.autoenablesItems = false
            for card in cards {
                let subject = oneLine(cardTitle(card, notification: notifications), limit: notifications ? 32 : 72)
                let context = notifications ? [card.host, card.project, card.conversation].compactMap { $0 }
                    .map { oneLine($0, limit: 24) }.filter { !$0.isEmpty } : []
                let time = notifications ? card.receivedTime.flatMap { $0.isEmpty ? nil : $0 } : nil
                let caption = (context + [subject] + [time].compactMap { $0 }).joined(separator: " · ")
                let row = action((card.unread == true ? "● " : "") + caption,
                                 notifications ? #selector(showCard(_:)) : #selector(showApproval(_:)))
                row.representedObject = card
                list.addItem(row)
            }
            let unread = cards.filter { $0.unread == true }.map(\.id)
            if notifications && !unread.isEmpty {
                let read = action(label("全部标为已读", "Mark all as read"), #selector(markAll(_:)))
                read.representedObject = unread
                list.insertItem(read, at: 0)
                list.insertItem(.separator(), at: 1)
            }
            if inbox?.canClear == true {
                list.addItem(.separator())
                if notifications {
                    list.addItem(clearAction(label("清除所有通知", "Clear all notifications"), notifications: cards))
                } else {
                    list.addItem(clearAction(label("交回全部审批并清除通知…", "Hand back all approvals and clear notifications…"),
                                             notifications: inbox?.notifications ?? [], approvals: cards))
                }
            }
            entry.submenu = list
        }
        menu.addItem(entry)
        if notifications, let read = entry.submenu?.items.first, read.action == #selector(markAll(_:)) {
            // Both shortcuts keep the exact group IDs present at open time.
            let quick = action(label("将所有通知组标为已读", "Mark All Groups as Read"), #selector(markAll(_:)),
                               symbol: "envelope.open")
            quick.representedObject = read.representedObject
            menu.addItem(quick)
        }
    }

    private func cardListTitle(_ cards: [Card], notifications: Bool) -> String {
        guard notifications else { return label("待审批（\(cards.count)）", "Pending approvals (\(cards.count))") }
        if cards.isEmpty { return label("暂无通知", "No notifications") }
        let unread = cards.filter { $0.unread == true }.count
        return unread == 0 ? label("通知", "Notifications")
            : label("通知（\(unread) 未读）", "Notifications (\(unread) unread)")
    }

    // Leave the menu under the pointer stable. Newly arrived cards appear on the next open.
    private func refreshCards(_ entry: NSMenuItem?, cards: [Card], notifications: Bool = false) {
        guard let entry else { return }
        let byID = Dictionary(cards.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        var visible: [Card] = []
        for row in entry.submenu?.items ?? [] {
            guard let snapshot = row.representedObject as? Card else { continue }
            guard let current = byID[snapshot.id] else { row.isHidden = true; continue }
            if snapshot.unread == true && current.unread != true && row.title.hasPrefix("● ") {
                row.title.removeFirst(2)
            }
            visible.append(current)
        }
        entry.title = cardListTitle(visible, notifications: notifications)
        entry.isEnabled = !visible.isEmpty
        entry.isHidden = !notifications && visible.isEmpty
        if let read = entry.submenu?.items.first, read.action == #selector(markAll(_:)) {
            read.isEnabled = visible.contains { $0.unread == true }
            menu.items.first { $0.action == #selector(markAll(_:)) }?.isEnabled = read.isEnabled
        }
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        firmwareUpdate == nil && !downloadingFirmware && !pairing && !configuringCodex &&
            !changingVoiceReplies && updatingHookAgents.isEmpty && !hubBusy ? .terminateNow : .terminateCancel
    }

    func menuWillOpen(_ menu: NSMenu) {
        guard menu === self.menu else { return }
        updateShortcuts()
        trackingMenu = true
        if inbox?.tailnetConfigured == true { refresh() }
        refreshCodexStatus()
    }

    func menuDidClose(_ menu: NSMenu) {
        guard menu === self.menu else { return }
        trackingMenu = false
        Task { redraw() }
    }

    private func updateBoardRow(_ row: NSMenuItem, _ board: WirelessBoardStatus) {
        updateDeviceActions(row, board)
        var title = board.title(english: installation.language == "en", alias: deviceNames.name(for: board.id))
        if board.usb, board.needsPairing != true {
            if let version = board.onlineFirmware {
                title += label("  ·  固件 \(version)", "  ·  Firmware \(version)")
                if let target = updates.target(for: board) { title += " → \(target)" }
            } else {
                title += label("  ·  未读到固件版本", "  ·  Firmware version unknown")
            }
        } else if let version = updates.target(for: board) {
            title += label("  ·  可更新至 \(version)", "  ·  Update to \(version)")
        }
        if row.title != title {
            row.title = title
            let color: NSColor = board.needsPairing == true ? .systemOrange :
                board.transport == "offline" ? .secondaryLabelColor :
                board.batteryPower != "charging" && (board.batteryPercent ?? 100) <= 15 ? .systemOrange : .systemGreen
            row.image = NSImage(systemSymbolName: board.symbol, accessibilityDescription: nil)?
                .withSymbolConfiguration(.init(paletteColors: [color]))
        }
        var details: [String] = []
        if let fw = board.fw { details.append(label("固件 \(fw)", "Firmware \(fw)")) }
        if board.bluetoothState == "board-off" { details.append(label("设备蓝牙已关闭", "Bluetooth is off on the board")) }
        if let summary = board.wifiSummary(english: installation.language == "en") { details.append(summary) }
        else if board.bluetooth && board.wifiSaved { details.append(label("已保存备用 Wi-Fi", "Backup Wi-Fi saved")) }
        row.toolTip = details.isEmpty ? nil : details.joined(separator: " · ")
    }

    private var deviceBusy: Bool { transferringKey || pairing || downloadingFirmware || firmwareUpdate != nil || verifyingFirmware != nil }

    private func addDevices(_ inbox: Inbox, to menu: NSMenu) {
        let boards = inbox.boards ?? []
        for board in boards {
            let row = action("")
            boardRows[board.id] = row
            let options = submenu(row, in: menu)
            func add(_ title: String, _ selector: Selector) {
                let entry = action(title, selector)
                entry.representedObject = board.id
                options.addItem(entry)
            }
            options.addItem(action("", enabled: false))
            add(label("重命名…", "Rename…"), #selector(renameDevice(_:)))
            add(label("解绑…", "Unpair…"), #selector(unpairDevice(_:)))
            options.addItem(.separator())
            add(label("配对设备并同步 Wi-Fi…", "Pair device and sync Wi-Fi…"), #selector(pairDevice(_:)))
            add(board.bluetooth ? label("备用 Wi-Fi 设置…", "Backup Wi-Fi settings…")
                                : label("Wi-Fi 设置…", "Wi-Fi settings…"), #selector(deviceWifi(_:)))
            add("", #selector(updateFirmware(_:)))
            updateBoardRow(row, board)
        }
        if !deviceBusy { addBluetoothHelp(boards, to: menu) }
        if boards.isEmpty && inbox.setupDevices?.isEmpty == true {
            let hint = action(newDeviceHint, enabled: false)
            guideHint = hint
            menu.addItem(hint)
        }
        menu.addItem(action(guideTitle(inbox), #selector(showGuide), enabled: !deviceBusy))
        if let update = firmwareUpdate {
            menu.addItem(action(label("正在更新固件", "Updating firmware"), enabled: false))
            if let line = update.latestLines.last {
                menu.addItem(action(String(line.prefix(100)), enabled: false))
            }
        } else if let pending = verifyingFirmware {
            menu.addItem(action(label("等待设备重启并核对固件 \(pending.model.version)",
                                      "Waiting for restart to verify firmware \(pending.model.version)"), enabled: false))
        } else if pairingOperation == .unpair {
            menu.addItem(action(label("正在解绑…", "Unpairing…"), enabled: false))
        } else if pairing {
            menu.addItem(action(label("配对中，请按设备提示确认", "Pairing… Check your device"), enabled: false))
        }
    }

    private var newDeviceHint: String {
        label("本机服务已就绪 · 用 USB 连接新设备", "Local service ready · Connect a device by USB")
    }

    private func guideTitle(_ inbox: Inbox) -> String {
        pairingPrompt(inbox) ?? label("添加设备…", "Add device…")
    }

    private func pairingPrompt(_ inbox: Inbox) -> String? {
        let pending = inbox.setupDevices?.filter { ["confirm", "retry", "waiting"].contains($0.phase) } ?? []
        guard !pending.isEmpty else { return nil }
        var title = label("继续配对…", "Continue pairing…")
        if let target = pending.first(where: { $0.pairCode != nil }), let code = target.pairCode {
            return label("核对配对码 · ", "Compare pairing code · ") + code + "  ·  " + target.id.suffix(4)
        }
        if pending.count == 1, pending[0].standby == true {
            return label("已配对 · 在设备上选择本机…", "Paired · Select this Mac on the board…")
        }
        if pending.count == 1, let device = pending.first, let version = device.reportedFirmware {
            title += "  ·  \(device.id.suffix(4))" + label("  ·  固件 \(version)", "  ·  Firmware \(version)")
        }
        return title
    }

    private func updateDeviceActions(_ row: NSMenuItem, _ board: WirelessBoardStatus) {
        guard let options = row.submenu else { return }
        let info = board.displayName(english: installation.language == "en")
        options.items.first?.title = [info, board.fw.map { label("固件 \($0)", "Firmware \($0)") }]
            .compactMap { $0 }.joined(separator: " · ")
        let attached = inbox?.setupDevices?.contains { $0.id == board.id } == true
        for entry in options.items {
            switch entry.action {
            case #selector(unpairDevice(_:)):
                entry.isEnabled = !deviceBusy && !installingUpdate
            case #selector(pairDevice(_:)):
                entry.title = board.wifiSupported == false ? label("配对设备…", "Pair device…")
                    : label("配对设备并同步 Wi-Fi…", "Pair device and sync Wi-Fi…")
                entry.isHidden = !attached
                entry.isEnabled = !deviceBusy && attached && board.macStandby != true
            case #selector(deviceWifi(_:)):
                entry.isHidden = board.wifiSupported == false
                entry.isEnabled = !deviceBusy && board.needsPairing != true
            case #selector(updateFirmware(_:)):
                guard let model = board.model else {
                    entry.title = label("无法识别固件型号", "Unknown firmware model")
                    entry.isEnabled = false
                    continue
                }
                if board.offersLegacyUpgrade {
                    entry.title = label("升级旧固件…", "Upgrade legacy firmware…")
                    entry.isEnabled = !deviceBusy && firmwareTargetMatches(board.id, model: model)
                    continue
                }
                if board.usbUpdateSupported == false && board.needsPairing != true {
                    entry.title = label("当前固件不支持 USB 验证，无法直接更新", "USB verification unavailable. Direct update disabled.")
                    entry.isEnabled = false
                    continue
                }
                if let version = updates.packageUpdate(for: model), updates.target(for: board) != nil {
                    entry.title = label("获取固件包 \(version)…", "Get firmware package \(version)…")
                    entry.isEnabled = !deviceBusy && !checkingUpdates
                    continue
                }
                if board.transport == "offline" {
                    entry.title = label("连接设备后检查固件", "Reconnect to check firmware")
                    entry.isEnabled = false
                    continue
                }
                guard let version = board.onlineFirmware else {
                    entry.title = board.needsPairing == true ? label("请先完成配对", "Finish pairing first")
                        : label("未读到固件版本，请重插 USB", "Reconnect USB to read firmware version")
                    entry.isEnabled = false
                    continue
                }
                let newer = UpdateCheck.newer(version, than: model.version)
                let title = board.fw == model.version
                    ? label("重新刷写固件 \(model.version)…", "Reinstall firmware \(model.version)…")
                    : label("更新固件至 \(model.version)…", "Update firmware to \(model.version)…")
                let ready = firmwareTargetMatches(board.id, model: model)
                let hint = !attached ? label("需接入 USB", "Connect USB")
                    : inbox?.setupDevices?.count != 1 ? label("仅连接此设备", "Connect only this device")
                    : label("请先完成配对", "Finish pairing first")
                entry.title = newer ? label("设备固件版本更高", "Newer firmware installed")
                    : ready ? title : title + "  ·  " + hint
                entry.isEnabled = ready && !newer && !deviceBusy && inbox?.canUpdateFirmware == true
            default: break
            }
        }
    }

    private func firmwareTargetMatches(_ id: String, model: FirmwareBoard) -> Bool {
        guard let devices = inbox?.setupDevices, devices.count == 1, let usb = devices.first else { return false }
        return usb.id == id && usb.board == model.rawValue && usb.phase == "paired"
    }

    private func selectedBoard(_ sender: NSMenuItem) -> WirelessBoardStatus? {
        guard let id = sender.representedObject as? String else { return nil }
        return inbox?.boards?.first { $0.id == id }
    }

    private func unpairConfirmation(_ board: WirelessBoardStatus) -> NSAlert {
        let name = board.displayName(english: installation.language == "en", alias: deviceNames.name(for: board.id))
        let alert = NSAlert()
        alert.alertStyle = .warning
        alert.messageText = label("从这台 Mac 解绑 \(name)？", "Unpair \(name) from this Mac?")
        alert.informativeText = label(
            "设备编号 \(board.id)\n这台 Mac 将停止向它发送通知和审批。设备上的历史消息和 Wi-Fi 设置会保留。再次使用时，请通过 USB 重新配对。",
            "Device ID \(board.id)\nThis Mac will stop sending notifications and approvals to this device. Its history and Wi-Fi settings will remain on the device. Pair again over USB to reconnect.")
        if inbox?.setupDevices?.contains(where: { $0.id == board.id && $0.macCount != nil }) == true {
            alert.informativeText += label("\n设备仍会记住本机。要释放名额，请在设备上选中本机，再选「移除电脑」。联机密钥需在 Teneva Hub 单独删除。",
                                           "\nTo free a slot, select this Mac on the board and choose Forget Mac. Erase any stored key separately in Teneva Hub.")
        }
        alert.addButton(withTitle: label("取消", "Cancel")).keyEquivalent = "\r"
        alert.addButton(withTitle: label("解绑", "Unpair")).hasDestructiveAction = true
        return alert
    }

    @objc private func unpairDevice(_ sender: NSMenuItem) {
        guard !deviceBusy, !installingUpdate, let board = selectedBoard(sender),
              DialogDock.run(unpairConfirmation(board)) == .alertSecondButtonReturn,
              !deviceBusy, !installingUpdate, selectedBoard(sender)?.id == board.id else { return }
        pairingOperation = .unpair
        redraw()
        Task {
            defer { pairingOperation = nil; redraw(); refresh() }
            do {
                let body = try JSONEncoder().encode(["deviceId": board.id])
                let result: Pairing = try await request("unpair", method: "POST", body: body, requireSetup: true)
                guard result.deviceId == board.id else {
                    let busy = result.error == "device-busy"
                    showAlert(label("未能解绑", "Could not unpair"),
                              busy ? label("请等配对或固件升级完成后重试。", "Wait for pairing or the firmware update to finish and try again.")
                                   : label("配对已变化，请重新打开「设备」菜单核对设备。", "Pairing changed. Reopen Devices and check the device."))
                    return
                }
                _ = deviceNames.save("", for: board.id)
                wifiSettings?.closeIfSelected(board.id)
            } catch {
                showAlert(label("无法确认解绑结果", "Could not confirm unpairing"),
                          label("请检查本机服务，重新打开「设备」菜单查看设备列表。", "Check the local service and reopen Devices to review paired devices."))
            }
        }
    }

    @objc private func renameDevice(_ sender: NSMenuItem) {
        guard let board = selectedBoard(sender) else { return }
        let original = board.displayName(english: installation.language == "en")
        let alert = NSAlert()
        alert.messageText = label("重命名 \(original)", "Rename \(original)")
        alert.informativeText = label("名称仅在这台 Mac 上显示，最多 24 个字符。留空可恢复默认名称。",
                                     "Use up to 24 characters on this Mac. Leave blank to restore the default name.")
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 300, height: 24))
        field.placeholderString = original
        field.stringValue = deviceNames.name(for: board.id) ?? ""
        alert.accessoryView = field
        alert.window.initialFirstResponder = field
        alert.addButton(withTitle: label("保存", "Save"))
        alert.addButton(withTitle: label("取消", "Cancel"))
        while DialogDock.run(alert) == .alertFirstButtonReturn {
            if deviceNames.save(field.stringValue, for: board.id) {
                redraw()
                wifiSettings?.refreshDeviceTitle()
                refreshGuide()
                return
            }
            alert.informativeText = label("请输入不超过 24 个字符的单行名称。", "Enter a single line of up to 24 characters.")
        }
    }

    @objc private func deviceWifi(_ sender: NSMenuItem) {
        guard let board = selectedBoard(sender), !deviceBusy else { return }
        presentWifiSettings(deviceID: board.id)
    }

    @objc private func pairDevice(_ sender: NSMenuItem) {
        guard let board = selectedBoard(sender), !deviceBusy else { return }
        pair(deviceID: board.id)
    }

    private func addBluetoothHelp(_ boards: [WirelessBoardStatus], to menu: NSMenu) {
        let fallback = boards.filter { $0.bluetooth && $0.transport != "ble" && $0.needsPairing != true && $0.bluetoothState != "board-off" }
        let permission = fallback.contains { $0.bluetoothState == "bluetooth-permission" }
        if permission || fallback.contains(where: { $0.bluetoothState == "bluetooth-off" }) {
            let entry = action(permission ? label("允许蓝牙访问…", "Allow Bluetooth access…") : label("打开蓝牙设置…", "Open Bluetooth settings…"), #selector(openBluetoothSettings(_:)))
            entry.representedObject = permission
            menu.addItem(entry)
        } else if let board = fallback.first(where: { $0.transport == "usb" }) {
            let unavailable = ["unavailable", "helper-failed", "bluetooth-unavailable"].contains(board.bluetoothState)
            let hint = unavailable
                ? label("蓝牙暂不可用，正在使用 USB", "Bluetooth unavailable. Using USB.")
                : label("正在连接蓝牙，请暂时保留 USB", "Connecting Bluetooth. Keep USB attached.")
            menu.addItem(action(hint, enabled: false))
        }
    }

    private func submenu(_ entry: NSMenuItem, in parent: NSMenu) -> NSMenu {
        let options = NSMenu(title: entry.title)
        options.autoenablesItems = false
        entry.submenu = options
        parent.addItem(entry)
        return options
    }

    private func updateBell() {
        guard let button = item.button else { return }
        var parts: [String] = []
        if let inbox {
            if inbox.unread > 0 { parts.append(String(inbox.unread)) }
            let count = inbox.approvals.count
            if count > 0 { parts.append(label("待审批 \(count)", count == 1 ? "1 approval" : "\(count) approvals")) }
        }
        let hasNotice = hooksNeedReview || codexDockStatus?.needsReopen == true || hubAccess?.requests.isEmpty == false
        let symbol = parts.isEmpty && !hasNotice ? "bell" : "bell.badge"
        if bellSymbol != symbol {
            bellSymbol = symbol
            button.image = NSImage(systemSymbolName: symbol, accessibilityDescription: "SmartReminder")
        }
        if updates.available != nil || updates.hasPackageUpdate || inbox?.boards?.contains(where: { updates.target(for: $0) != nil }) == true {
            parts.append("↑")
        }
        if inbox == nil { parts.append("…") }
        let title = parts.joined(separator: "  ")
        if button.title != title { button.title = title }
        button.imagePosition = title.isEmpty ? .imageOnly : .imageLeading
        button.toolTip = inbox.map { "SmartReminder · " + connectedTitle($0) }
            ?? connectionTitle
    }

    @objc private func openBluetoothSettings(_ sender: NSMenuItem) {
        let permission = sender.representedObject as? Bool == true
        let section = permission ? "com.apple.preference.security?Privacy_Bluetooth" : "com.apple.BluetoothSettings"
        if let url = URL(string: "x-apple.systempreferences:" + section) { NSWorkspace.shared.open(url) }
    }

    private func redraw() {
        updateBell()
        refreshDesktopInbox()
        if trackingMenu || installingUpdate { updateCodexSettings() }
        if let inbox, let activeApproval, !inbox.approvals.contains(where: { $0.id == activeApproval.id }),
           NSApp.modalWindow === activeApproval.alert.window {
            let sheet = activeApproval.alert.window
            if let parent = sheet.sheetParent { parent.endSheet(sheet, returnCode: .abort) }
            else { NSApp.abortModal() }
        }
        if trackingMenu {
            updateTailnetMenu()
            if let guideHint {
                guideHint.title = inbox == nil ? connectionTitle : newDeviceHint
                guideHint.isHidden = inbox != nil && (inbox?.boards?.isEmpty != true || inbox?.setupDevices?.isEmpty != true)
            }
            // Keep the open menu stable while the first service request completes.
            if let retryItem = menu.items.first(where: { $0.action == #selector(retry) }) {
                menu.items.first?.title = inbox == nil ? connectionTitle : label("本机服务已连接", "Local service connected")
                retryItem.isHidden = inbox != nil
            }
            guard let inbox else {
                for row in boardRows.values { row.isHidden = true }
                notificationMenuItem?.isEnabled = false
                approvalMenuItem?.isEnabled = false
                menu.items.first { $0.action == #selector(markAll(_:)) }?.isEnabled = false
                menu.items.first { $0.action == #selector(showGuide) }?.isHidden = true
                return
            }
            windowCommands[.devices]?.items.first { $0.action == #selector(showGuide) }?.title = guideTitle(inbox)
            if let prompt = menu.items.first(where: { $0.action == #selector(showGuide) }) {
                prompt.title = pairingPrompt(inbox) ?? ""
                prompt.isHidden = prompt.title.isEmpty
                prompt.isEnabled = !deviceBusy
            }
            for board in inbox.boards ?? [] {
                if let row = boardRows[board.id] {
                    row.isHidden = false
                    updateBoardRow(row, board)
                }
            }
            refreshCards(notificationMenuItem, cards: inbox.notifications, notifications: true)
            refreshCards(approvalMenuItem, cards: inbox.approvals)
            return
        }
        buildShortcuts()
    }

    private func buildShortcuts() {
        menu.removeAllItems()
        shortcutView = nil
        shortcutInbox = nil
        shortcutWindow = nil
        updateMenuItem = nil
        windowCommands.removeAll()
        boardRows.removeAll()
        guideHint = nil
        tailnetMenuItem = nil
        notificationMenuItem = nil
        approvalMenuItem = nil
        if installingUpdate {
            menu.addItem(action(label("正在安装 SmartReminder 更新…", "Installing SmartReminder update…"), enabled: false))
            return
        }
        if inbox == nil {
            menu.addItem(action(connectionTitle, enabled: false, symbol: "exclamationmark.triangle"))
            menu.addItem(action(label("重试连接", "Retry connection"), #selector(retry), symbol: "arrow.clockwise"))
            menu.addItem(.separator())
        }
        menu.addItem(inboxToggle())
        menu.addItem(action(label("搜索通知", "Find Notifications"), #selector(searchInbox), symbol: "magnifyingglass"))
        if let inbox {
            menu.addItem(action(label("刷新收件箱", "Refresh Inbox"), #selector(refreshInbox), symbol: "arrow.clockwise"))
            menu.addItem(.separator())
            addCards(inbox.approvals)
            addCards(inbox.notifications, notifications: true)
        }
        // Keep a live slot for a pairing code that arrives with the menu open.
        let prompt = action(inbox.flatMap(pairingPrompt) ?? "", #selector(showGuide), enabled: !deviceBusy,
                            symbol: "link")
        prompt.isHidden = prompt.title.isEmpty
        menu.addItem(prompt)
        let attentionIndex = menu.numberOfItems
        menu.addItem(.separator())
        addShortcutCategories()
        addAttentionShortcuts(at: attentionIndex)
        menu.addItem(.separator())
        menu.addItem(action(label("设置…", "Settings…"), #selector(showSettings), symbol: "gearshape"))
        menu.addItem(action(label("SmartReminder 帮助", "SmartReminder Help"), #selector(openHelp), symbol: "questionmark.circle"))
        menu.addItem(.separator())
        menu.addItem(action(label("退出 SmartReminder", "Quit SmartReminder"), #selector(quit),
                            enabled: applicationShouldTerminate(NSApp) == .terminateNow, symbol: "power"))
    }

    private func addShortcutCategories() {
        let app = submenu(action("SmartReminder", symbol: "app"), in: menu)
        app.addItem(action(label("关于 SmartReminder", "About SmartReminder"), #selector(showAbout)))
        let check = updateCheck()
        updateMenuItem = check
        app.addItem(check)
        app.addItem(.separator())
        let controls = addSettings(to: app)
        settingsController?.update(english: installation.language == "en", commands: controls)

        shortcutView = submenu(action(label("显示", "View"), symbol: "rectangle.split.2x1"), in: menu)
        shortcutInbox = submenu(action(label("收件箱", "Inbox"), symbol: "tray.full"), in: menu)
        let devices = shortcutSection(.devices, symbol: "externaldrive")
        if let inbox {
            addDevices(inbox, to: devices)
        } else {
            devices.addItem(action(label("添加设备…", "Add device…"), #selector(showGuide), enabled: !deviceBusy))
        }
        devices.addItem(.separator())
        devices.addItem(action(label("Wi-Fi 设置…", "Wi-Fi Settings…"), #selector(showWifiSettings), enabled: !deviceBusy))
        let firmware = action(label("检查设备固件…", "Check device firmware…"), #selector(checkDeviceFirmware),
                              enabled: !deviceBusy)
        devices.addItem(firmware)
        devices.addItem(.separator())
        addTailnetMenu(to: devices)

        let agents = shortcutSection(.agents, symbol: "terminal")
        if hooksNeedReview {
            let review = action(hookReviewTitle + "…", #selector(showHookInstructions))
            review.toolTip = hookReviewDetail
            agents.addItem(review)
            agents.addItem(.separator())
        }
        addAgentIntegrations(to: agents)
        let windows = action(label("窗口", "Window"), symbol: "macwindow")
        shortcutWindow = windows
        _ = submenu(windows, in: menu)
        windows.isHidden = (desktop?.pageCount ?? 0) == 0
    }

    // Keep stable copies in the normal categories. Only promote a specific
    // review or update while there is something for the user to act on.
    private func addAttentionShortcuts(at index: Int) {
        func highlight(_ source: NSMenuItem, symbol: String) {
            let shortcut = source.copy() as! NSMenuItem
            shortcut.image = NSImage(systemSymbolName: symbol, accessibilityDescription: nil)
            menu.insertItem(shortcut, at: index)
        }
        if let check = updateMenuItem, updates.available != nil || updates.hasPackageUpdate {
            highlight(check, symbol: "arrow.down.circle")
        }
        if inbox?.boards?.contains(where: { updates.target(for: $0) != nil }) == true,
           let firmware = windowCommands[.devices]?.items.first(where: { $0.action == #selector(checkDeviceFirmware) }) {
            highlight(firmware, symbol: "cpu")
        }
        if codexDockStatus?.needsReopen == true {
            let notice = action(codexReopenTitle + "…", #selector(showCodexSettings), symbol: "arrow.triangle.2.circlepath")
            notice.toolTip = codexReopenDetail
            menu.insertItem(notice, at: index)
        }
        if let review = windowCommands[.agents]?.items.first, review.action == #selector(showHookInstructions) {
            highlight(review, symbol: "checkmark.shield")
        }
        let requests = tailnetMenuItem?.submenu?.items.filter { $0.action == #selector(reviewHubJoin(_:)) } ?? []
        if requests.count == 1 {
            highlight(requests[0], symbol: "person.badge.plus")
        } else if !requests.isEmpty {
            let title = label("审核加入申请（\(requests.count)）", "Review Join Requests (\(requests.count))")
            let group = action(title, symbol: "person.badge.plus")
            let list = NSMenu(title: title)
            list.autoenablesItems = false
            for request in requests { list.addItem(request.copy() as! NSMenuItem) }
            group.submenu = list
            menu.insertItem(group, at: index)
        }
    }

    private func shortcutSection(_ section: DesktopWorkspace.Menu, symbol: String) -> NSMenu {
        let title = section.title(english: installation.language == "en")
        let group = submenu(action(title, symbol: symbol), in: menu)
        windowCommands[section] = group
        return group
    }

    private var inboxVisible: Bool {
        guard let window = desktopInbox?.window else { return false }
        return desktop?.isInbox != false && window.isVisible && !window.isMiniaturized && !NSApp.isHidden
    }

    private func inboxToggle() -> NSMenuItem {
        let entry = inboxVisible
            ? action(label("隐藏收件箱", "Hide Inbox"), #selector(hideInbox))
            : action(label("打开收件箱", "Open Inbox"), #selector(openInbox))
        entry.image = NSImage(systemSymbolName: inboxVisible ? "eye.slash" : "tray", accessibilityDescription: nil)
        return entry
    }

    private func updateInboxToggle(in menu: NSMenu) {
        if let item = menu.items.first(where: { $0.action == #selector(openInbox) || $0.action == #selector(hideInbox) }) {
            let next = inboxToggle()
            item.title = next.title
            item.action = next.action
            item.image = next.image
        }
    }

    @objc private func hideInbox() {
        guard let controller = desktopInbox, let window = controller.window else { return }
        controller.model.dictation.cancel()
        guard NSApp.modalWindow == nil else { return }
        if let sheet = window.attachedSheet { window.endSheet(sheet, returnCode: .cancel) }
        DialogDock.minimized = false
        window.orderOut(nil)
        DialogDock.update()
        updateInboxToggle(in: menu)
    }

    func applicationDidBecomeActive(_ notification: Notification) {
        // Refresh after reviewing trust or restarting the desktop client outside this app.
        guard let panel = codexSettings, desktop?.current === panel.window else { return }
        panel.onFocus?()
    }

    func applicationWillHide(_ notification: Notification) { desktopInbox?.model.dictation.cancel() }

    @objc private func openInbox() { presentInbox(selecting: nil) }

    private func presentInbox(selecting card: Card?) {
        let host = ensureDesktop()
        host.showInbox()
        if let card { desktopInbox?.model.reveal(card) }
        refreshDesktopInbox()
        DialogDock.reveal(host.window)
        updateInboxToggle(in: menu)
        refresh()
    }

    private func ensureDesktop() -> DesktopWorkspace {
        if let desktop { return desktop }
        banner.hide()
        let controller = desktopInbox ?? DesktopInboxController(english: installation.language == "en")
        if desktopInbox == nil {
            controller.model.setGrouping(savedGrouping)
            controller.model.onGrouping = { [weak self] grouping in
                guard let self else { return }
                UserDefaults.standard.set(grouping.rawValue, forKey: self.groupingPreference)
            }
        }
        desktopInbox = controller
        let host = DesktopWorkspace(window: controller.window!, english: installation.language == "en")
        desktop = host
        DialogDock.desktop = host
        host.onMenu = { [weak self] in self?.copyCommands($0, to: $1) }
        host.onReveal = { [weak host] in
            if let host { DialogDock.reveal(host.window) }
        }
        host.onSettings = { [weak self] in self?.showSettings() }
        host.onRefresh = { [weak self] in self?.refreshInbox() }
        host.onReply = { [weak self] in self?.replyToSelection() }
        host.canReply = { [weak controller] in controller?.model.canCompose == true }
        host.onHelp = { [weak self] in self?.openHelp() }
        host.onInbox = { [weak self] in self?.openInbox() }
        host.onChange = { [weak self] in
            guard let self else { return }
            self.updateInboxToggle(in: self.menu)
            if let panel = self.codexSettings, self.desktop?.current === panel.window {
                panel.onFocus?()
            }
        }
        host.onLeaveInbox = { [weak controller] in controller?.model.dictation.cancel() }
        controller.isShowingInbox = { [weak host] in host?.isInbox == true }
        controller.onClosePage = { [weak self] in self?.closeCurrentPage() }
        controller.onSearch = { [weak self] in self?.searchInbox() }
        controller.onMinimize = { [weak host] in
            guard let host, host.window.attachedSheet == nil else { return }
            host.onLeaveInbox?()
            DialogDock.minimized = true
            host.window.orderOut(nil)
            DialogDock.update()
            host.onChange?()
        }
        controller.onClose = { [weak self] in
            self?.desktop?.closeAll()
            self?.desktop = nil
            self?.desktopInbox = nil
            DialogDock.desktop = nil
            DialogDock.minimized = false
            DispatchQueue.main.async {
                DialogDock.update()
                if let self { self.updateInboxToggle(in: self.menu) }
            }
        }
        let model = controller.model
        model.onRead = { [weak self] ids in self?.markRead(ids) }
        model.confirmDelete = { [weak self, weak model] cards in
            guard let self, let model else { return false }
            return self.confirmDelete(cards, draftCount: cards.filter { !model.draft($0).isEmpty }.count)
        }
        model.onItemAction = { [weak self] ids, action in
            await self?.editInboxItems(ids, action: action) ?? false
        }
        model.onClear = { [weak self] revision in self?.clearDesktopHistory(revision) }
        model.onRefresh = { [weak self] in self?.refresh() }
        model.onDays = { [weak self] days in self?.changeRetention(days) }
        model.onSubmit = { [weak self] command in await self?.submitFromInbox(command) ?? .unavailable }
        refreshDesktopInbox()
        return host
    }

    private func refreshDesktopInbox() {
        guard let model = desktopInbox?.model else { return }
        if model.english != (installation.language == "en") { model.english = installation.language == "en" }
        if model.savingDays != changingRetention { model.savingDays = changingRetention }
        guard let inbox, !installingUpdate else { model.offline(); return }
        model.update(status: inbox.desktopInbox, requests: inbox.approvals,
                     canResolve: inbox.canResolveApprovals == true, fallback: inbox.notifications)
        // Ordinary polling stays small, even after thousands of notifications.
        guard let status = inbox.desktopInbox, status.revision != model.revision,
              !model.loading, model.editing.isEmpty else { return }
        model.loading = true
        let lastEdit = model.lastEdit
        Task {
            defer { model.loading = false }
            do {
                let history: DesktopHistory = try await request("inbox/history", timeout: 10, requireSetup: true,
                                                                historyRevision: model.revision)
                // Ignore snapshots taken before a row edit was acknowledged.
                guard desktopInbox?.model === model, self.inbox?.desktopInbox != nil,
                      model.editing.isEmpty, lastEdit == model.lastEdit else { return }
                model.apply(history)
            } catch {
                if lastEdit == model.lastEdit { model.loadFailed = true }
            }
        }
    }

    private func submitFromInbox(_ command: InboxCommand) async -> InboxOutcome {
        guard inbox != nil, !installingUpdate else { return .unavailable }
        let path: String
        let payload: [String: Any]
        switch command {
        case let .decision(id, value):
            path = "inbox/decision"
            payload = ["id": id, "decision": value]
        case let .option(id, index):
            path = "inbox/answer"
            payload = ["id": id, "index": index]
        case let .answer(id, text):
            path = "inbox/answer"
            payload = ["id": id, "text": text]
        case let .reply(id, text):
            path = "inbox/reply"
            let attempt = UUID().uuidString.lowercased().replacingOccurrences(of: "-", with: "")
            payload = ["id": id, "text": text, "attempt": attempt]
        }
        do {
            let body = try JSONSerialization.data(withJSONObject: payload)
            if path == "inbox/reply" {
                struct Receipt: Decodable { let status: InboxOutcome }
                let result: Receipt = try await request(path, method: "POST", body: body, timeout: 55, requireSetup: true)
                return result.status
            }
            let result: ReadResult = try await request(path, method: "POST", body: body, requireSetup: true)
            return result.ok ? .submitted : .expired
        } catch { return .unknown }
    }

    private func confirmDelete(_ cards: [Card], draftCount: Int) -> Bool {
        guard let card = cards.first else { return false }
        let alert = NSAlert()
        if cards.count == 1 {
            alert.messageText = label("删除这条通知？", "Delete this notification?")
            let time = card.inboxTime(.detail, english: installation.language == "en")
            let subject = oneLine([time, card.conversation, card.title].compactMap { $0 }
                .filter { !$0.isEmpty }.joined(separator: " · "), limit: 110)
            alert.informativeText = subject + "\n\n" + label(
                "只删除这台 Mac 上的这条通知，并清除已连接设备上的对应卡片。同一会话的其他通知会保留。",
                "This deletes only this notification on this Mac and its matching card on connected devices. Other notifications in this conversation are kept.")
        } else {
            alert.messageText = label("删除选中的 \(cards.count) 条通知？", "Delete \(cards.count) selected notifications?")
            alert.informativeText = label(
                "只删除这台 Mac 上选中的通知，并清除已连接设备上的对应卡片。未选中的通知和待处理请求会保留。",
                "This deletes the selected notifications on this Mac and their matching cards on connected devices. Other notifications and pending requests are kept.")
        }
        if draftCount > 0 {
            alert.informativeText += "\n\n" + label("同时将删除 \(draftCount) 份未发送的草稿。",
                draftCount == 1 ? "One unsent draft will also be deleted." : "\(draftCount) unsent drafts will also be deleted.")
        }
        alert.addButton(withTitle: label("取消", "Cancel"))
        alert.addButton(withTitle: label("删除", "Delete")).hasDestructiveAction = true
        let result = DialogDock.run(alert)
        // A dismissed sheet can leave the app with no key window. Restore
        // keyboard input without activating the app or raising another window.
        if inboxAvailable && NSApp.keyWindow == nil { desktopInbox?.window?.makeKey() }
        return result == .alertSecondButtonReturn
    }

    private func editInboxItems(_ ids: [String], action: DesktopInboxModel.ItemAction) async -> Bool {
        // A read receipt from opening the first row may still be in flight.
        await readTask?.value
        guard !ids.isEmpty, inbox?.desktopInbox?.itemActions == true, !installingUpdate,
              ids.count == 1 || inbox?.desktopInbox?.batchActions == true else { return false }
        do {
            // Bound the request size without prompting again for large selections.
            for start in stride(from: 0, to: ids.count, by: 500) {
                let slice = Array(ids[start..<min(start + 500, ids.count)])
                var payload: [String: Any] = ["action": action.rawValue]
                if slice.count == 1 { payload["id"] = slice[0] }
                else { payload["ids"] = slice }
                let body = try JSONSerialization.data(withJSONObject: payload)
                let result: ReadResult = try await request("inbox/history/item", method: "POST", body: body,
                                                           timeout: 10, requireSetup: true)
                if !result.ok {
                    showAlert(label("部分通知已失效", "Some notifications are no longer available"),
                              label("请核对更新后的列表。", "Check the updated list."))
                    return false
                }
            }
            return true
        } catch {
            showAlert(label("未能完成通知操作", "Could not complete the notification action"),
                      label("请核对列表和本机存储后重试。", "Check the updated list and local storage before trying again."))
            return false
        }
    }

    private func clearDesktopHistory(_ revision: String) {
        let alert = NSAlert()
        alert.messageText = label("清除全部通知历史？", "Clear notification history?")
        alert.informativeText = label("将删除这台 Mac 的通知历史，并同步清除已连接设备上的对应通知。待处理的请求不受影响。",
            "This deletes notification history on this Mac and clears matching cards from connected devices. Pending requests stay open.")
        alert.addButton(withTitle: label("取消", "Cancel"))
        alert.addButton(withTitle: label("清除", "Clear"))
        guard DialogDock.run(alert) == .alertSecondButtonReturn else { return }
        Task {
            defer { refresh() }
            do {
                let body = try JSONEncoder().encode(["revision": revision])
                let result: ReadResult = try await request("inbox/history/clear", method: "POST", body: body, requireSetup: true)
                if !result.ok {
                    showAlert(label("通知已变化，未清除", "Notifications changed. Nothing cleared."),
                              label("请核对新列表后重试。", "Check the updated list and try again."))
                }
            } catch {
                showAlert(label("清除失败", "Could not clear the inbox"),
                          label("请检查 SmartReminder 服务后重试。", "Check the SmartReminder service and try again."))
            }
        }
    }

    @objc private func chooseRetention(_ sender: NSMenuItem) { changeRetention(sender.tag) }

    private func changeRetention(_ days: Int) {
        guard let status = inbox?.desktopInbox, status.dayChoices.contains(days),
              days != status.days, !changingRetention else { return }
        if days < status.days {
            let alert = NSAlert()
            alert.messageText = label("缩短通知保留时间？", "Shorten notification history?")
            let period = DesktopInboxModel.dayLabel(days, english: installation.language == "en")
            alert.informativeText = label("这台 Mac 上超过 \(period) 的历史通知将立即删除，之后延长保留时间也无法恢复。",
                "This Mac will immediately delete notifications older than \(period). Increasing the period later cannot restore them.")
            alert.addButton(withTitle: label("取消", "Cancel"))
            alert.addButton(withTitle: label("更改并删除", "Change and delete"))
            guard DialogDock.run(alert) == .alertSecondButtonReturn else { return }
        }
        changingRetention = true
        redraw()
        Task {
            defer { changingRetention = false; refresh(); redraw() }
            do {
                let body = try JSONEncoder().encode(["days": days])
                let _: ReadResult = try await request("inbox/retention", method: "POST", body: body, requireSetup: true)
            } catch {
                showAlert(label("无法保存通知保留时间", "Could not save notification retention"),
                          label("请检查本机服务后重试。", "Check the local service and try again."))
            }
        }
    }

    @objc private func openHelp() { presentHelp(.guide) }
    @objc private func openInboxShortcuts() { presentHelp(.shortcuts) }

    private enum HelpSection { case guide, pairing, shortcuts }

    private func presentHelp(_ section: HelpSection) {
        let controller = helpController ?? HelpController(english: installation.language == "en")
        helpController = controller
        controller.onClose = { [weak self] in self?.helpController = nil }
        if section == .pairing { controller.openPairing() }
        guard let window = controller.window else { return }
        DialogDock.present(window, flexible: true)
        if section == .shortcuts { controller.openInboxShortcuts() }
    }

    @objc private func chooseLanguage(_ sender: NSMenuItem) {
        guard let code = sender.representedObject as? String, ["en", "zh"].contains(code),
              code != installation.language, guide == nil, !deviceBusy, !installingUpdate else { return }
        do {
            try (code + "\n").write(to: installation.languageFile, atomically: true, encoding: .utf8)
        } catch {
            showAlert(label("无法保存语言设置", "Could not save language settings"), error.localizedDescription)
            return
        }
        installation.language = code
        installApplicationMenus()
        codexSettings?.localize(label)
        banner.hide()
        let showingHelp = helpController != nil && desktop?.current === helpController?.window
        helpController?.close()
        helpController = nil
        redraw()
        desktop?.localize(code == "en")
        if showingHelp { openHelp() }
    }

    @objc private func showSettings() {
        guard !installingUpdate else { return }
        let controller = settingsController ?? DesktopSettingsController()
        settingsController = controller
        controller.onClose = { [weak self] in self?.settingsController = nil }
        controller.update(english: installation.language == "en", commands: addSettings(to: NSMenu()))
        if let window = controller.window { DialogDock.present(window, flexible: true) }
    }

    private func addSettings(to menu: NSMenu) -> [DesktopSettingsController.Option: NSMenuItem] {
        var controls: [DesktopSettingsController.Option: NSMenuItem] = [:]
        let languages = submenu(action(label("语言", "Language")), in: menu)
        controls[.language] = menu.items.last
        for (code, title) in [("en", "English"), ("zh", "简体中文")] {
            let choice = action(title, #selector(chooseLanguage(_:)), enabled: guide == nil && !deviceBusy && !installingUpdate)
            choice.representedObject = code
            choice.state = installation.language == code ? .on : .off
            languages.addItem(choice)
        }
        if let status = inbox?.desktopInbox {
            let retention = submenu(action(label("通知保留时间", "Keep notifications"), enabled: !changingRetention), in: menu)
            controls[.retention] = menu.items.last
            for days in status.dayChoices {
                let option = action(DesktopInboxModel.dayLabel(days, english: installation.language == "en"),
                                    #selector(chooseRetention(_:)))
                option.tag = days
                option.state = days == status.days ? .on : .off
                retention.addItem(option)
            }
        }
        if let enabled = inbox?.codexVoiceReplies {
            let voice = action(label("Codex 语音回复（试用）", "Codex voice replies (preview)"), #selector(toggleVoiceShortcut(_:)))
            voice.isEnabled = !changingVoiceReplies && !installingUpdate
            voice.state = enabled ? .on : .off
            menu.addItem(voice)
            controls[.voice] = voice
        }
        let codex = action("Codex…", #selector(showCodexSettings))
        menu.addItem(codex)
        controls[.codex] = codex
        menu.addItem(.separator())
        let login = action(label("登录时启动", "Launch at login"), #selector(toggleLoginItem))
        switch SMAppService.mainApp.status {
        case .enabled: login.state = .on
        case .requiresApproval: login.state = .mixed
        default: break
        }
        menu.addItem(login)
        let dock = action(label("常驻程序坞", "Show in Dock when closed"), #selector(toggleDock))
        dock.state = DialogDock.keepVisible ? .on : .off
        menu.addItem(dock)
        let sleep = action(label("阻止闲置睡眠", "Prevent idle sleep"), #selector(toggleSleepPrevention),
                           enabled: inbox?.canManageSleepPrevention == true && !changingSleepPrevention)
        if let prevention = inbox?.sleepPrevention, prevention.enabled {
            sleep.state = prevention.active ? .on : .mixed
        }
        menu.addItem(sleep)
        let automatic = action(label("自动检查更新", "Automatically check for updates"), #selector(toggleAutomaticUpdates))
        automatic.state = updates.enabled ? .on : .off
        menu.addItem(automatic)
        controls[.login] = login
        controls[.dock] = dock
        controls[.sleep] = sleep
        controls[.updates] = automatic
        controls[.test] = testNotificationCommand()
        return controls
    }

    private var canSendTest: Bool { inbox?.canSendTest == true && firmwareUpdate == nil && !installingUpdate }

    private func testNotificationCommand() -> NSMenuItem {
        let test = action(label("发送测试通知", "Send test notification"), #selector(sendTest), enabled: canSendTest)
        test.toolTip = label("只发送到本机和本机连接的设备", "Only this Mac and its connected devices receive the test")
        return test
    }

    private func updateCheck() -> NSMenuItem {
        let title = updates.available.map { label("发现新版 \($0)…", "Version \($0) available…") }
            ?? (updates.hasPackageUpdate ? label("有新固件包…", "Firmware update available…") : label("检查更新…", "Check for updates…"))
        let check = action(updateRequest == .manual ? label("正在检查更新…", "Checking for updates…") : title,
                           #selector(checkForUpdates), enabled: updateRequest != .manual)
        var details: [String] = [label("本机 \(updates.installed)", "Installed \(updates.installed)")]
        if let date = updates.lastSuccess {
            let time = DateFormatter.localizedString(from: date, dateStyle: .short, timeStyle: .short)
            details.append(label("上次检查成功 \(time)", "Last successful check \(time)"))
        }
        if updates.failedAt != nil { details.append(label("最近一次检查失败", "Last attempt failed") + " · " + UpdateRepository.host) }
        check.toolTip = details.joined(separator: " · ")
        return check
    }

    @objc private func retry() {
        if Date().timeIntervalSince(lastStart) >= 10 { expireStartup() }
        startupFailure = nil
        connectionFailure = nil
        startService(force: true)
        refresh()
        redraw()
    }
    @objc private func toggleDock() {
        DialogDock.keepVisible.toggle()
        UserDefaults.standard.set(DialogDock.keepVisible, forKey: dockPreference)
        DialogDock.update()
        redraw()
    }

    @objc private func quit() { NSApp.terminate(nil) }

    @objc private func toggleVoiceShortcut(_ sender: NSMenuItem) {
        setVoiceReplies(sender.state == .off)
    }

    @objc private func toggleVoiceReplies(_ sender: NSSegmentedControl) {
        guard sender.selectedSegment >= 0 else { return }
        setVoiceReplies(sender.selectedSegment == 1)
    }

    private func setVoiceReplies(_ requestEnable: Bool) {
        // Keep the saved choice visible while confirmation or the write is pending.
        updateCodexSettings()
        guard !installingUpdate, !changingVoiceReplies, let enabled = inbox?.codexVoiceReplies,
              requestEnable != enabled else { return }
        if !enabled {
            let alert = NSAlert()
            alert.messageText = label("允许配对设备回复本机 Codex 会话？", "Allow paired devices to reply to Codex on this Mac?")
            alert.informativeText = label(
                "在设备上按住录音，松开发送到原会话。录音暂存在本机内存中，发送后可能随会话保留。回复完成通知时使用只读模式，回答进行中的提问时发回原轮次。\n\n此 Mac 保存最近 10 条通知的会话名称、编号、来源等信息，以及防止重复提交的记录。回复记录不含录音和通知正文，关闭语音回复会删除本机保存的记录。",
                "Hold to record on the device and release to send to the original chat. Audio is buffered in Mac memory and may stay in the chat. Replies to completed tasks use read-only mode. Answers to live questions go to the original turn.\n\nThis Mac saves chat details for the last ten notifications, including names, IDs and sources, plus IDs to prevent duplicate replies. The reply history excludes audio and message bodies. Turning voice off clears the saved history.")
            alert.addButton(withTitle: label("取消", "Cancel"))
            alert.addButton(withTitle: label("开启", "Turn On"))
            guard DialogDock.run(alert) == .alertSecondButtonReturn, inbox?.codexVoiceReplies == false else { return }
        }
        saveVoiceSettings(enabled: requestEnable)
    }

    private func saveVoiceSettings(enabled: Bool) {
        changingVoiceReplies = true
        updateCodexSettings()
        Task {
            defer { changingVoiceReplies = false; updateCodexSettings() }
            do {
                let body = try JSONEncoder().encode(["enabled": enabled])
                let result: ReadResult = try await request("codex-voice", method: "POST", body: body)
                guard result.ok else { throw URLError(.badServerResponse) }
                if inbox?.codexVoiceReplies != nil { inbox?.codexVoiceReplies = enabled }
                refresh()
            } catch { showAlert("Codex", error.localizedDescription) }
        }
    }

    @objc private func toggleSleepPrevention() {
        guard inbox?.canManageSleepPrevention == true, let prevention = inbox?.sleepPrevention,
              prevention.supported, !changingSleepPrevention else { return }
        changingSleepPrevention = true
        redraw()
        Task {
            defer { changingSleepPrevention = false; refresh(); redraw() }
            do {
                let body = try JSONEncoder().encode(["enabled": !prevention.enabled])
                let result: ReadResult = try await request("sleep-prevention", method: "POST", body: body)
                guard result.ok else { throw URLError(.badServerResponse) }
                inbox = try await request("inbox")
                if inbox?.tailnetConfigured == false {
                    hubAccount?.connect(in: hubFile.deletingLastPathComponent())
                }
                startupFailure = nil
                connectionFailure = nil
            } catch {
                showAlert(label("无法更改闲置睡眠设置", "Could not change the idle sleep setting"),
                          label("请检查本机 SmartReminder 服务。", "Check the local SmartReminder service."))
            }
        }
    }

    private func registerAtLogin() {
        let service = SMAppService.mainApp
        if service.status == .notRegistered || service.status == .notFound {
            do { try service.register() } catch {
                NSLog("SmartReminder login item registration failed: %@", error.localizedDescription)
            }
        }
        if service.status == .enabled || service.status == .requiresApproval {
            FileManager.default.createFile(atPath: installation.loginItemMarker.path, contents: nil)
        }
    }

    private func syncCodexLogin() {
        guard installation.usesDefaultStateDirectory else { return }
        let login = SMAppService.mainApp.status == .enabled
        let desktop = installation.savedCodexSync
        // Older installs can have an enabled login item without the uninstall marker.
        if login && desktop && !FileManager.default.fileExists(atPath: installation.loginItemMarker.path) {
            FileManager.default.createFile(atPath: installation.loginItemMarker.path, contents: nil)
        }
        do {
            let status = try CodexLogin.reconcile(launchAtLogin: login, desktopSync: desktop)
            codexLoginUnavailable = login && desktop && status != .enabled
        } catch {
            codexLoginUnavailable = login && desktop
            NSLog("SmartReminder could not update Codex login preparation: %@", error.localizedDescription)
        }
    }

    @objc private func toggleLoginItem() {
        let service = SMAppService.mainApp
        switch service.status {
        case .requiresApproval:
            SMAppService.openSystemSettingsLoginItems()
        case .enabled:
            do {
                try service.unregister()
                UserDefaults.standard.set(true, forKey: "AgentReminderLoginItemOptOut")
                try? FileManager.default.removeItem(at: installation.loginItemMarker)
            } catch {
                showAlert(label("无法关闭登录启动", "Could not disable launch at login"), error.localizedDescription)
            }
        default:
            UserDefaults.standard.removeObject(forKey: "AgentReminderLoginItemOptOut")
            registerAtLogin()
            if service.status != .enabled {
                showAlert(label("请检查登录项", "Check Login Items"),
                          label("在系统设置的「登录项与扩展」中允许 SmartReminder。",
                                "Allow SmartReminder in System Settings under Login Items & Extensions."))
            }
        }
        syncCodexLogin()
        updateCodexSettings()
        redraw()
    }

    @objc private func toggleAutomaticUpdates() {
        updates.toggle()
        redraw()
        if updates.due(at: Date()) { checkUpdates(manual: false) }
    }

    @objc private func checkForUpdates() { checkUpdates(manual: true) }

    private func presentUpgradeNoticeIfReady() {
        guard !serviceNeedsStartup, starting == nil, !trackingMenu, !deviceBusy, !installingUpdate,
              NSApp.modalWindow == nil, guide == nil, inbox?.approvals.isEmpty == true,
              updates.takeUpgradeNotice(from: installation.previousVersion, running: inbox?.serviceVersion)
        else { return }
        showVersionSummary(afterUpgrade: true)
    }

    @objc private func showAbout() { showVersionSummary(afterUpgrade: false) }

    private func showVersionSummary(afterUpgrade: Bool) {
        let alert = versionSummary(afterUpgrade: afterUpgrade)
        if afterUpgrade { showWithFirmwareShortcut(alert, activate: false) }
        else { InformationWindow.show(alert) }
    }

    private func showWithFirmwareShortcut(_ alert: NSAlert, activate: Bool = true) {
        InformationWindow.show(alert, activate: activate) { [weak self] in
            guard let self, !deviceBusy, !installingUpdate else { return }
            checkDeviceFirmware()
        }
    }

    private func aboutHighlights(_ summary: String, english: Bool) -> String {
        var points: [String] = []
        if english {
            summary.enumerateSubstrings(in: summary.startIndex..<summary.endIndex, options: .bySentences) { sentence, _, _, _ in
                if let sentence { points.append(sentence) }
            }
        } else {
            // Foundation can attach the opening 「 of the next sentence to the previous one.
            points = summary.replacingOccurrences(of: "([。！？]+[」』”’）]*)", with: "$1\n", options: .regularExpression)
                .components(separatedBy: "\n")
        }
        return points.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }.map { "• " + $0 }.joined(separator: "\n")
    }

    private func versionSummary(afterUpgrade: Bool) -> NSAlert {
        let english = installation.language == "en"
        let alert = NSAlert()
        let summary = updates.notes.text(version: updates.installed, english: english)
        alert.addButton(withTitle: label("好", "OK"))
        if afterUpgrade {
            alert.messageText = label("SmartReminder \(updates.installed) 新功能", "What’s new in SmartReminder \(updates.installed)")
            alert.informativeText = summary ?? label("可在帮助中查看使用说明。", "See Help for instructions.")
            alert.addButton(withTitle: label("检查设备固件…", "Check device firmware…"))
        } else {
            alert.messageText = "SmartReminder \(updates.installed)"
            alert.informativeText = "teneva.ai"
            if let summary {
                // Size the list independently of the narrow, centered alert text.
                let list = NSTextField(wrappingLabelWithString: aboutHighlights(summary, english: english))
                list.alignment = .left
                list.preferredMaxLayoutWidth = min(600, (NSScreen.main?.visibleFrame.width ?? 800) - 100)
                list.setFrameSize(list.fittingSize)
                alert.accessoryView = list
            }
        }
        return alert
    }

    private enum UpdateAction {
        case install(UpdateCheck.Release)
        case guide
        case flash(WirelessBoardStatus)
        case instructions(UpdateCheck.Release)
    }

    // The online preview and What’s new use the same public, version-matched
    // copy. A device can connect or change while either window is open.
    private func updateSummary(_ result: UpdateCheck.Release?,
                               failure: UpdateFetchFailure? = nil) -> (NSAlert, [UpdateAction]) {
        let alert = NSAlert()
        let english = installation.language == "en"
        if let result {
            let appUpdate = UpdateCheck.newer(result.version, than: updates.installed)
            if appUpdate || updates.hasPackageUpdate {
                if appUpdate {
                    alert.messageText = "SmartReminder \(updates.installed) → \(result.version)"
                    alert.informativeText = result.notes.text(version: result.version, english: english)
                        ?? label("有新版 SmartReminder 可供安装。", "A new version of SmartReminder is available.")
                } else {
                    alert.messageText = label("有新固件包", "Firmware update available")
                    alert.informativeText = label("可下载新版固件包。安装后，设备固件需单独更新。",
                                                  "A new firmware package is available. Update device firmware separately after installation.")
                }
                let title = appUpdate ? label("安装 Mac 更新", "Install Mac update") : label("安装固件包", "Install firmware package")
                alert.addButton(withTitle: title)
                alert.addButton(withTitle: label("查看安装说明", "View installation instructions"))
                alert.addButton(withTitle: label("稍后", "Later")).keyEquivalent = "\u{1b}"
                return (alert, [.install(result), .instructions(result)])
            }
            alert.messageText = label("未发现可用更新", "No updates found")
            alert.informativeText = label("SmartReminder \(updates.installed) 已是最新版本。", "SmartReminder \(updates.installed) is up to date.")
        } else {
            alert.messageText = label("无法检查在线更新", "Could not check online")
            alert.informativeText = failure?.message(english: english)
                ?? label("无法读取在线版本，请稍后重试。", "Update service unavailable. Try again later.")
        }
        // A failed check cannot authorize a download. The bundled firmware is
        // still available offline through a separate, explicit device check.
        alert.addButton(withTitle: label("好", "OK"))
        alert.addButton(withTitle: label("检查设备固件…", "Check device firmware…"))
        return (alert, [])
    }

    private func firmwareSummary() -> (NSAlert, [UpdateAction]) {
        let alert = NSAlert()
        var actions: [UpdateAction] = []
        var lines: [String] = []
        var buttons: [String] = []
        func add(_ title: String, _ action: UpdateAction) {
            buttons.append(title)
            actions.append(action)
        }
        let english = installation.language == "en"
        lines.append(label("对比设备当前版本和本机固件包。写入前会再次确认。",
                           "Comparing device versions with this Mac’s firmware packages. Flashing requires confirmation."))
        let boards = inbox?.boards ?? []
        var hasDeviceUpdate = false
        var needsUSB = false
        var described = Set<FirmwareBoard>()
        func describe(_ model: FirmwareBoard, _ version: String) {
            guard described.insert(model).inserted else { return }
            if let text = updates.notes.text(for: model, version: version, english: english) {
                lines.append(text)
            }
        }
        for board in boards {
            let name = board.displayName(english: english, alias: deviceNames.name(for: board.id))
            guard let version = board.onlineFirmware, let model = board.model else {
                let reason = board.needsPairing == true ? label("需重新配对", "Pair again")
                    : board.transport == "offline" ? label("离线，连接后检查", "Offline, check after reconnecting")
                    : label("无法确认固件版本", "Firmware version unknown")
                lines.append(name + "  ·  " + reason)
                continue
            }
            let current = name + "  " + version
            if board.offersLegacyUpgrade && firmwareTargetMatches(board.id, model: model) {
                hasDeviceUpdate = true
                lines.append(current + " → " + model.version + label("  ·  需蓝牙验证和 USB 连接", "  ·  Requires Bluetooth and USB"))
                describe(model, model.version)
                add(label("打开升级向导…", "Open upgrade guide…"), .guide)
                continue
            }
            if board.usbUpdateSupported == false {
                lines.append(current + label("  ·  不支持 USB 验证，无法直接更新", "  ·  USB verification unavailable. Direct update disabled."))
                continue
            }
            if let target = updates.target(for: board, localOnly: true) {
                hasDeviceUpdate = true
                lines.append(current + " → " + target)
                describe(model, target)
                if firmwareTargetMatches(board.id, model: model) {
                    if !deviceBusy && inbox?.canUpdateFirmware == true && inbox?.approvals.isEmpty == true {
                        add(label("更新 \(name) 固件…", "Update \(name) firmware…"), .flash(board))
                    } else {
                        lines.append(label("请先处理当前操作或审批。", "Finish pending actions or approvals first."))
                    }
                } else { needsUSB = true }
            } else {
                lines.append(current + "  ·  " + (UpdateCheck.newer(version, than: model.version)
                    ? label("设备版本更高", "Newer on device") : label("已是最新", "Up to date")))
            }
        }
        if inbox == nil { lines.append(label("本机服务未连接，暂时无法检查设备。", "Local service unavailable. Devices could not be checked.")) }
        else if boards.isEmpty {
            lines.append(label("暂无已配对设备。用 USB 数据线接入一台设备，从「添加设备」检查或安装固件，再确认配对。",
                               "No paired devices. Connect one board with a USB data cable. Use Add device to check or install firmware and confirm pairing."))
        }
        if let inbox, !deviceBusy, inbox.approvals.isEmpty,
           boards.isEmpty || inbox.setupDevices?.contains(where: { $0.phase != "paired" }) == true {
            add(guideTitle(inbox), .guide)
        }
        if (inbox?.setupDevices?.count ?? 0) > 1 {
            lines.append(label("检测到多台 USB 设备。可分别查看版本，刷写时请只连接目标设备。",
                               "Multiple USB devices detected. You can compare versions now. Connect only the target before flashing."))
        } else if needsUSB {
            lines.append(label("请用 USB 只连接一台待更新设备，然后从设备菜单更新。", "Connect one target by USB, then update it from its device menu."))
        }
        alert.messageText = hasDeviceUpdate ? label("有可用固件", "Firmware available") : label("设备固件检查", "Device firmware check")
        alert.informativeText = lines.joined(separator: "\n\n")
        for title in buttons { alert.addButton(withTitle: title) }
        if buttons.isEmpty {
            alert.addButton(withTitle: label("好", "OK"))
        } else {
            alert.addButton(withTitle: label("稍后", "Later")).keyEquivalent = "\u{1b}"
        }
        return (alert, actions)
    }

    private func checkUpdates(manual: Bool, query: @escaping @MainActor (String) async throws -> UpdateCheck.Release = { installed in
        try await UpdateCheck.query(installed: installed) { repository, path, accept in
            try await repository.fetch(path, accept: accept)
        }
    }) {
        guard !installingUpdate else { return }
        // A timer or USB detection can start a fetch while the menu is open.
        // A click still deserves a result, but must not start a second fetch.
        if checkingUpdates {
            if manual && updateRequest == .automatic {
                updateRequest = .manual
                redraw()
            }
            return
        }
        updateRequest = manual ? .manual : .automatic
        redraw()
        Task {
            defer { updateRequest = nil; redraw() }
            do {
                let result = try await query(updates.installed)
                updates.record(result)
                if updateRequest == .manual { await presentUpdates(result) }
            } catch {
                updates.record(nil)
                if updateRequest == .manual { await presentUpdates(nil, failure: error as? UpdateFetchFailure) }
            }
        }
    }

    @objc private func checkDeviceFirmware() {
        Task { await presentUpdates(nil, localCheck: true) }
    }

    private func presentUpdates(_ result: UpdateCheck.Release?, localCheck: Bool = false,
                                failure: UpdateFetchFailure? = nil) async {
        let (alert, actions) = localCheck ? firmwareSummary() : updateSummary(result, failure: failure)
        if actions.isEmpty {
            if localCheck { InformationWindow.show(alert) }
            else { showWithFirmwareShortcut(alert) }
            return
        }
        let index = DialogDock.run(alert).rawValue - NSApplication.ModalResponse.alertFirstButtonReturn.rawValue
        guard actions.indices.contains(index) else { return }
        switch actions[index] {
        case .install(let release): await installUpdate(release)
        case .instructions(let release):
            if let url = URL(string: "https://github.com/\(release.repository.rawValue)/tree/\(release.revision)") {
                NSWorkspace.shared.open(url)
            }
        case .guide: showGuide()
        case .flash(let board):
            guard let model = board.model, canFlash(board, model: model) else {
                showAlert(label("设备状态已变化", "Device state changed"),
                          label("请检查 USB 连接后重试。", "Check the USB connection and retry."))
                return
            }
            confirmFirmware(model, target: board)
        }
    }

    private func installUpdate(_ release: UpdateCheck.Release) async {
        guard !installingUpdate else { return }
        guard !deviceBusy, !configuringCodex, !changingVoiceReplies, !hubBusy,
              updatingHookAgents.isEmpty, inbox?.approvals.isEmpty != false else {
            showAlert(label("暂时无法安装更新", "Update is temporarily unavailable"),
                      label("请先完成当前操作和待审批事项，再重试。", "Finish active operations and pending approvals, then try again."))
            return
        }
        installingUpdate = true
        redraw()
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("smartreminder-app-update-" + UUID().uuidString, isDirectory: true)
        defer {
            try? FileManager.default.removeItem(at: directory)
            installingUpdate = false
            redraw()
        }
        do {
            guard let data = release.installer else {
                throw URLError(.cannotDecodeContentData)
            }
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: false,
                                                    attributes: [.posixPermissions: 0o700])
            let script = directory.appendingPathComponent("install.sh")
            let log = directory.appendingPathComponent("install.log")
            try data.write(to: script)
            try Data().write(to: log)
            let result = try await runAppInstaller(script: script, log: log, release: release)
            if result != 0 {
                let file = try FileHandle(forReadingFrom: log)
                defer { try? file.close() }
                let end = try file.seekToEnd()
                try file.seek(toOffset: end > 4096 ? end - 4096 : 0)
                let details = String(decoding: try file.read(upToCount: 4096) ?? Data(), as: UTF8.self)
                    .split(whereSeparator: \.isNewline).suffix(8).joined(separator: "\n")
                showAlert(label("安装更新失败", "Could not install the update"),
                          details.isEmpty ? label("安装器已退出，请稍后重试。", "The installer exited. Try again later.") : details)
            }
        } catch {
            showAlert(label("安装更新失败", "Could not install the update"), error.localizedDescription)
        }
    }

    private func runAppInstaller(script: URL, log: URL, release: UpdateCheck.Release) async throws -> Int32 {
        let output = try FileHandle(forWritingTo: log)
        defer { try? output.close() }
        var environment = installation.processEnvironment
        if release.notes.text(version: release.version, english: installation.language == "en") != nil {
            environment["SMARTREMINDER_REVIEWED_REVISION"] = release.revision
        }
        if installation.usesDefaultStateDirectory { environment.removeValue(forKey: "AGENTREMINDER_HOME") }
        return try await withCheckedThrowingContinuation { continuation in
            let process = Process()
            process.executableURL = URL(fileURLWithPath: "/bin/bash")
            // The new app can replace this process's parent before Swift gets a completion callback.
            process.arguments = ["-c", """
                script=$1
                shift
                if grep -Fq -- '--refresh-codex-hooks' "$script"; then
                    set -- "$@" --refresh-codex-hooks
                fi
                /bin/bash "$script" "$@"
                result=$?
                if [ "$result" -eq 0 ]; then rm -rf -- "${script%/*}"; fi
                exit "$result"
                """, "smartreminder-update", script.path] + release.arguments + [
                "--skip-hooks", "--no-pair", "--no-autostart", "--lang", installation.language]
            process.environment = environment
            process.standardOutput = output
            process.standardError = output
            process.terminationHandler = { completed in continuation.resume(returning: completed.terminationStatus) }
            do { try process.run() }
            catch { continuation.resume(throwing: error) }
        }
    }

    @objc private func sendTest() {
        guard canSendTest else { return }
        Task {
            do {
                let body = try JSONEncoder().encode(["lang": installation.language])
                let result: TestResult = try await request("inbox/test", method: "POST", body: body)
                refresh()
                if result.delivered == 0 {
                    showAlert(label("已发送测试通知", "Test notification sent"),
                              label("可在收件箱中查看。设备连上后可再试一次。",
                                    "View it in the inbox. Send another test after connecting a device."))
                }
            } catch {
                showAlert(label("无法发送测试通知", "Could not send the test notification"),
                          label("请检查 SmartReminder 是否已连接本机服务。", "Check SmartReminder’s connection to the local service."))
            }
        }
    }

    // The Keychain can wait for the user after a signature change or while
    // locked. Keep local delivery, approvals and device management usable.
    private func restoreHub(read: @escaping @Sendable (URL) throws -> HubAccount? = { try HubAccount.load(from: $0) }) {
        guard hubAccount == nil, !hubBusy, hubRestore != .loading else { return }
        let file = hubFile
        hubRestore = .loading
        redraw()
        Task {
            let result = await Task.detached(priority: .userInitiated) { Result { try read(file) } }.value
            switch result {
            case .success(let account):
                hubRestore = .idle
                hubAccount = account
            case .failure:
                // Keep the existing marker and credentials. Retry only on request.
                hubRestore = .unavailable
                initTailnetOnLaunch = false
            }
            redraw()
        }
    }

    @objc private func retryHubRestore() { restoreHub() }

    private func addHubActions(to options: NSMenu) {
        if hubRestore == .loading { return }
        if hubRestore == .unavailable {
            options.addItem(action(label("重新读取账户…", "Retry account access…"), #selector(retryHubRestore)))
            return
        }
        if hubAccount == nil {
            let title = registrationWindow == nil ? label("注册账户…", "Register…") : label("输入邮箱验证码…", "Enter email code…")
            options.addItem(action(title, #selector(registerHub), enabled: !hubBusy))
            options.addItem(action(label("用账户密钥登录…", "Sign in with key…"), #selector(loginHub), enabled: !hubBusy && registrationWindow == nil))
        } else {
            if hubAccount?.pending != nil && hubAccount?.pending != "approval" {
                options.addItem(action(label("重试连接", "Retry"), #selector(retryHub), enabled: !hubBusy))
            }
            if hubAccount?.pending == nil {
                for request in hubAccess?.requests ?? [] {
                    let code = request.id.uuidString.prefix(8)
                    let review = action(label("审核加入申请 · \(code)…", "Review join request · \(code)…"),
                                        #selector(reviewHubJoin(_:)), enabled: !hubBusy && !deviceBusy)
                    review.representedObject = request.id
                    options.addItem(review)
                }
                let item = action(label("新电脑加入需确认", "Require approval for new Macs"),
                                  #selector(toggleHubApproval), enabled: !hubBusy && requireApproval != nil)
                item.state = requireApproval.map { $0 ? .on : .off } ?? .mixed
                options.addItem(item)
                addHubDevices(to: options)
            }
            if hubAccount?.pending == "rotate" { return }
            options.addItem(action(label("查看账户密钥…", "View account key…"), #selector(showHubKey)))
            let title = hubAccount?.pending == "approval" ? label("撤回申请…", "Withdraw request…") : label("退出登录…", "Sign out…")
            options.addItem(action(title, #selector(logoutHub), enabled: !hubBusy))
        }
    }

    private struct KeyAction {
        let id, attachment, op: String
    }

    private var keyTargets: [SetupDevice] {
        guard hubRestore == .idle, hubAccount?.pending == nil, let inbox, let setup = inbox.setupDevices else { return [] }
        return setup.filter { device in
            device.phase == "paired" && device.keyAttachment != nil && device.hubKeySaved != nil &&
            setup.filter { $0.id == device.id }.count == 1 &&
            inbox.boards?.contains { $0.id == device.id && $0.model?.rawValue == device.board &&
                $0.usb && $0.needsPairing != true && ($0.wifiChecking != true || $0.wifiEnabled == false) } == true
        }
    }

    private var canTransferHubKey: Bool {
        registrationWindow == nil && !hubBusy && !deviceBusy && !installingUpdate && inbox?.approvals.isEmpty == true
    }

    private func addPortableKeys(to options: NSMenu) {
        if transferringKey {
            options.addItem(action(label("请在设备上确认密钥操作", "Confirm the key action on the board"), enabled: false))
            return
        }
        for device in keyTargets {
            guard let token = device.keyAttachment, let saved = device.hubKeySaved,
                  let board = inbox?.boards?.first(where: { $0.id == device.id }) else { continue }
            let name = board.displayName(english: installation.language == "en", alias: deviceNames.name(for: device.id))
            func add(_ title: String, _ op: String) {
                let row = action(title, #selector(transferHubKey(_:)), enabled: canTransferHubKey)
                row.representedObject = KeyAction(id: device.id, attachment: token, op: op)
                options.addItem(row)
            }
            if hubAccount != nil {
                if saved { add(label("替换 \(name) 上的加密密钥…", "Replace encrypted key on \(name)…"), "replace") }
                else { add(label("保存加密密钥到 \(name)…", "Save encrypted key on \(name)…"), "save") }
            } else if saved {
                add(label("从 \(name) 登录…", "Sign in from \(name)…"), "read")
            }
            if saved { add(label("删除 \(name) 上的密钥…", "Erase key on \(name)…"), "erase") }
        }
    }

    private func transferPrompt(_ action: KeyAction) -> String? {
        let alert = NSAlert()
        let save = action.op == "save" || action.op == "replace"
        let erase = action.op == "erase"
        let first = AccountKeyField(frame: NSRect(x: 0, y: save ? 34 : 0, width: 336, height: 26))
        let second = AccountKeyField(frame: NSRect(x: 0, y: 0, width: 336, height: 26))
        defer { first.stringValue = ""; second.stringValue = "" }
        if erase {
            alert.messageText = label("删除设备上的联机密钥？", "Erase the Hub key from this board?")
            alert.informativeText = label("请先确认已另存密钥。此操作不影响已登录的电脑、设备配对或 Wi-Fi。",
                                          "Keep another copy first. Existing sign-ins, Mac pairings and Wi-Fi stay intact.")
        } else {
            alert.messageText = save
                ? (action.op == "replace" ? label("替换设备上的密钥？", "Replace the key on this board?")
                                            : label("保存加密的联机密钥", "Save an encrypted Hub key"))
                : label("从设备登录 Teneva Hub", "Sign in to Teneva Hub from this board")
            alert.informativeText = save
                ? label("设置至少 12 个字符的独立口令。新电脑需要此口令才能解密。请另存账户密钥，忘记口令无法恢复设备上的副本。",
                        "Use a separate passphrase of at least 12 characters. You’ll need it on the new Mac. Keep a separate copy of the account key in case you forget it.")
                : label("输入保存密钥时设置的口令。本机将用自己的身份申请加入，账户原有的加入审批仍然有效。",
                        "Enter the passphrase used to save the key. This Mac will join with its own identity. Existing approval requirements still apply.")
            first.placeholderString = label("密钥保护口令", "Key passphrase")
            second.placeholderString = label("再次输入口令", "Repeat passphrase")
            let form = NSView(frame: NSRect(x: 0, y: 0, width: 336, height: save ? 60 : 26))
            form.addSubview(first)
            if save { form.addSubview(second); first.nextKeyView = second }
            alert.accessoryView = form
            alert.window.initialFirstResponder = first
        }
        alert.informativeText += label("\n\n继续后，请在设备 \(action.id) 上核对并确认。", "\n\nAfter continuing, check and confirm on board \(action.id).")
        alert.addButton(withTitle: label("取消", "Cancel"))
        alert.addButton(withTitle: label("继续", "Continue"))
        guard DialogDock.run(alert) == .alertSecondButtonReturn else { return nil }
        if erase { return "" }
        let passphrase = first.stringValue
        guard PortableKey.validPassphrase(passphrase), !save || (passphrase == second.stringValue &&
              passphrase.lowercased() != hubAccount?.key) else {
            showAlert("Teneva Hub", label("请输入至少 12 个字符的独立口令，保存时两次输入须一致。", "Use at least 12 characters and a separate passphrase. Both entries must match when saving."))
            return nil
        }
        return passphrase
    }

    @objc private func transferHubKey(_ sender: NSMenuItem) {
        guard let action = sender.representedObject as? KeyAction else { return }
        performHubKeyTransfer(action)
    }

    private func performHubKeyTransfer(_ action: KeyAction) {
        guard canTransferHubKey,
              let device = keyTargets.first(where: { $0.id == action.id && $0.keyAttachment == action.attachment }),
              (action.op == "save") == (device.hubKeySaved == false),
              action.op == "erase" || (action.op == "read") == (hubAccount == nil) else {
            showAlert("Teneva Hub", label("请重新检查 USB 连接和登录状态。", "Check the USB connection and account status again."))
            return
        }
        let account = hubAccount
        guard let passphrase = transferPrompt(action) else { return }
        guard canTransferHubKey,
              hubAccount?.deviceToken == account?.deviceToken,
              keyTargets.contains(where: { $0.id == action.id && $0.keyAttachment == action.attachment }) else {
            showAlert("Teneva Hub", label("设备或账户已变化，请重试。", "The device or account changed. Please retry."))
            return
        }
        transferringKey = true
        hubBusy = true
        redraw()
        Task {
            var loginKey: String?
            defer {
                hubBusy = false
                transferringKey = false
                if let loginKey { signInHub(key: loginKey) }
                redraw()
                refresh()
            }
            do {
                var payload = ["deviceId": action.id, "attachment": action.attachment, "op": action.op]
                if let account, action.op == "save" || action.op == "replace" {
                    payload["sealed"] = try await Task.detached {
                        try PortableKey.seal(account.key, deviceID: action.id, passphrase: passphrase)
                    }.value
                }
                struct Result: Decodable { let ok: Bool?; let sealed: String?; let error: String? }
                let result: Result = try await request("hub/key", method: "POST", body: JSONEncoder().encode(payload),
                                                       timeout: 68, requireSetup: true)
                guard result.ok == true else {
                    let message: String
                    switch result.error {
                    case "denied", "timeout":
                        message = label("设备未确认，密钥未更改。", "The board didn’t confirm. The key was left unchanged.")
                    case "busy":
                        message = label("请先结束审批、配对或网络同步，再重试。", "Finish approvals, pairing or Wi-Fi sync and retry.")
                    case "storage":
                        message = label("无法读写设备存储，请检查设备。", "Could not access the board’s storage.")
                    default:
                        message = label("设备或密钥状态已变化。请检查 USB 连接后重试。", "The board or key state changed. Check USB and try again.")
                    }
                    showAlert("Teneva Hub", message)
                    return
                }
                if action.op == "read", let sealed = result.sealed {
                    do {
                        loginKey = try await Task.detached {
                            try PortableKey.open(sealed, deviceID: action.id, passphrase: passphrase)
                        }.value
                    } catch {
                        showAlert("Teneva Hub", label("口令错误或副本已损坏。本机未登录。", "Incorrect passphrase or damaged copy. This Mac remains signed out."))
                    }
                } else if action.op != "read" {
                    showAlert("Teneva Hub", action.op == "erase"
                              ? label("已删除设备上的密钥副本。", "The key copy was erased from the board.")
                              : label("加密密钥已保存。用 USB 配对新 Mac 后，在「设备」→「Teneva Hub」 选择从设备登录。",
                                      "Encrypted key saved. Pair the new Mac over USB, then open Devices → Teneva Hub and sign in from this board."))
                } else { throw URLError(.badServerResponse) }
            } catch {
                showAlert("Teneva Hub", label("未能确认操作结果。请重连设备并核对密钥状态。", "Could not verify the result. Reconnect the board and check its key status."))
            }
        }
    }

    @objc private func registerHub() {
        if let registrationWindow { registrationWindow.show(); return }
        guard !hubBusy, hubRestore == .idle, hubAccount == nil else { return }
        let alert = NSAlert()
        alert.messageText = label("注册 Teneva Hub 账户", "Register a Teneva Hub account")
        alert.informativeText = label("将在浏览器中打开 hub.teneva.ai 验证邮箱，再回到此处输入验证码。其他 Mac 使用账户密钥登录。勾选后还需已登录的 Mac 同意，可随时更改。",
                                      "Verify your email at hub.teneva.ai in your browser, then enter the code here. Other Macs sign in with the account key. You can also require approval from a signed-in Mac and change this later.")
        let approval = NSButton(checkboxWithTitle: label("新电脑加入需确认", "Require approval for new Macs"), target: nil, action: nil)
        approval.state = .off
        approval.sizeToFit()
        alert.accessoryView = approval
        alert.addButton(withTitle: label("打开验证页", "Open verification page"))
        alert.addButton(withTitle: label("取消", "Cancel")).keyEquivalent = "\u{1b}"
        guard DialogDock.run(alert) == .alertFirstButtonReturn else { return }
        startRegistration(approval: approval.state == .on)
    }

    private func startRegistration(approval: Bool, open: @escaping (URL) -> Bool = { NSWorkspace.shared.open($0) }) {
        guard !hubBusy, hubRestore == .idle, hubAccount == nil, registrationWindow == nil else { return }
        let candidate = HubAccount(key: HubAccount.secret(), deviceToken: HubAccount.secret(),
                                   pending: "register", registrationApproval: approval)
        let page = candidate.verificationPage(english: installation.language == "en")
        let controller = RegistrationWindow(english: installation.language == "en", openPage: { open(page) },
            verify: { [weak self] code in
                guard let self else { return "" }
                do {
                    let request = try candidate.request("register/verify", code: code)
                    let (data, response) = try await hubSession.data(for: request)
                    return verificationError((response as? HTTPURLResponse)?.statusCode, data)
                } catch { return hubFailure(error) }
            }, finish: { [weak self] verified in
                guard let self else { return }
                registrationWindow = nil
                if verified { enrollHub(candidate) }
                redraw()
            })
        registrationWindow = controller
        redraw()
        controller.show()
        controller.open()
    }

    private func verificationError(_ status: Int?, _ data: Data) -> String? {
        struct Result: Decodable { var verified: Bool?; var error: String? }
        let result = try? JSONDecoder().decode(Result.self, from: data)
        if status == 200 && result?.verified == true { return nil }
        switch result?.error {
        case "email-code-invalid":
            return label("验证码不正确，请使用最新邮件中的六位数字。", "Incorrect code. Use the six digits from the latest email.")
        case "email-code-locked":
            return label("错误次数已达上限，请重新打开验证页并申请新验证码。", "Too many incorrect codes. Reopen the page and request a new one.")
        case "email-code-expired":
            return label("验证码已失效或尚未发送，请重新打开验证页申请。", "Code expired or not sent yet. Reopen the page to request one.")
        case "mail-sending":
            return label("邮件正在发送，请稍后输入新验证码。", "Email is being sent. Wait for the latest code.")
        default:
            if status == 429 { return label("请求过多，请一分钟后再试。", "Too many attempts. Try again in a minute.") }
            return label("hub.teneva.ai 暂时无法验证，请稍后再试。", "Verification at hub.teneva.ai is unavailable. Try again later.")
        }
    }

    @objc private func loginHub() {
        guard registrationWindow == nil else { registrationWindow?.show(); return }
        guard !hubBusy, hubRestore == .idle, hubAccount == nil else { return }
        let alert = NSAlert()
        alert.messageText = label("登录 Teneva Hub", "Sign in to Teneva Hub")
        alert.informativeText = label("粘贴账户密钥。若账户已开启加入确认，请在已登录的 Mac 上核对本机名称和核对码。", "Paste your key. If approval is enabled, check this Mac’s name and code on a signed-in Mac.")
        let input = AccountKeyField(frame: NSRect(x: 0, y: 0, width: 336, height: 26))
        alert.accessoryView = input
        alert.window.initialFirstResponder = input
        alert.addButton(withTitle: label("取消", "Cancel"))
        alert.addButton(withTitle: label("登录", "Sign in"))
        guard DialogDock.run(alert) == .alertSecondButtonReturn else { return }
        let key = input.stringValue.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard key.range(of: "^[0-9a-f]{64}$", options: .regularExpression) != nil else {
            showAlert("Teneva Hub", label("请检查账户密钥。", "Check your account key."))
            return
        }
        signInHub(key: key)
    }

    private func signInHub(key: String) {
        enrollHub(HubAccount(key: key, deviceToken: HubAccount.secret(), pending: "login"))
    }

    private func enrollHub(_ account: HubAccount) {
        guard registrationWindow == nil, !hubBusy, hubRestore == .idle, hubAccount == nil, let operation = account.pending,
              !FileManager.default.fileExists(atPath: hubFile.path) else { return }
        do {
            try account.save(to: hubFile)
            hubAccount = account
            sendHub(operation)
        } catch { showAlert("Teneva Hub", hubFailure(error)) }
    }

    @objc private func showHubKey() {
        guard let key = hubAccount?.key else { return }
        let alert = NSAlert()
        alert.messageText = label("Teneva Hub 账户密钥", "Teneva Hub account key")
        alert.informativeText = label("请妥善保存。未开启加入确认或所有电脑退出后，持有密钥的人可直接登录。", "Keep this key safe. The key alone allows sign-in when approval is off or all Macs have signed out.")
        let field = NSTextField(labelWithString: key)
        field.isSelectable = true
        field.font = .monospacedSystemFont(ofSize: 11, weight: .regular)
        field.sizeToFit()
        alert.accessoryView = field
        alert.addButton(withTitle: label("完成", "Done"))
        alert.addButton(withTitle: label("复制密钥", "Copy key"))
        if DialogDock.run(alert) == .alertSecondButtonReturn {
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setString(key, forType: .string)
        }
    }

    @objc private func logoutHub() {
        let alert = NSAlert()
        alert.messageText = label("退出 Teneva Hub？", "Sign out of Teneva Hub?")
        alert.informativeText = label("本机将移除登录信息。请先保存账户密钥，以便再次登录。",
                                      "This Mac will remove your login. Save your account key before signing out.")
        alert.addButton(withTitle: label("取消", "Cancel"))
        if let access = hubAccess, access.isManager, access.devices.count > 1 {
            alert.informativeText += label(" 退出后，最早加入的其余电脑将成为管理员。", " The earliest remaining Mac becomes manager.")
        }
        if hubAccount?.pending == "approval" {
            alert.messageText = label("撤回加入申请？", "Withdraw the request?")
            alert.informativeText = label("本机会回到单机模式。", "This Mac will return to local mode.")
            alert.addButton(withTitle: label("撤回", "Withdraw"))
        } else {
            alert.addButton(withTitle: label("退出登录", "Sign out"))
        }
        if DialogDock.run(alert) == .alertSecondButtonReturn { sendHub("session") }
    }

    @objc private func retryHub() {
        if let operation = hubAccount?.pending, ["register", "login", "rotate"].contains(operation) { sendHub(operation) }
    }

    private func addHubDevices(to options: NSMenu) {
        let list = submenu(action(label("账户设备", "Account devices")), in: options)
        guard let access = hubAccess else {
            list.addItem(action(label("等待同步…", "Waiting for sync…"), enabled: false))
            return
        }
        for device in access.devices {
            let local = device.id == access.deviceId
            let state = device.revoking ? label("移除中", "Removing") :
                device.online ? label("在线", "Online") : label("离线", "Offline")
            var title = "\(device.name) · \(device.id.uuidString.prefix(6)) · \(state)"
            if local { title += label(" · 本机", " · This Mac") }
            if device.manager { title += label(" · 管理员", " · Manager") }
            if local {
                list.addItem(action(title, enabled: false))
                continue
            }
            let controls = submenu(action(title), in: list)
            let permission = action(label("允许处理本机的审批", "Allow approvals for this Mac"),
                                    #selector(changeHubDevice(_:)), enabled: !hubBusy && !device.revoking)
            permission.state = device.canApprove ? .on : .off
            permission.representedObject = [device.id.uuidString, device.canApprove ? "revoke" : "grant"]
            controls.addItem(permission)
            if access.isManager {
                let remove = action(label("移除电脑…", "Remove Mac…"), #selector(changeHubDevice(_:)), enabled: !hubBusy)
                remove.representedObject = [device.id.uuidString, "remove"]
                controls.addItem(remove)
            }
        }
        if access.isManager {
            options.addItem(action(label("更换账户密钥…", "Rotate account key…"), #selector(rotateHubKey), enabled: !hubBusy))
        }
    }

    @objc private func changeHubDevice(_ sender: NSMenuItem) {
        guard !hubBusy, let account = hubAccount, account.pending == nil,
              let values = sender.representedObject as? [String], values.count == 2,
              let peer = hubAccess?.devices.first(where: { $0.id.uuidString == values[0] }) else { return }
        let operation = values[1]
        if operation != "revoke" {
            let alert = NSAlert()
            let remove = operation == "remove"
            alert.messageText = remove ? label("移除这台电脑？", "Remove this Mac?") : label("允许远程审批？", "Allow remote approvals?")
            let explanation = remove
                ? label("它会退出账户。若担心密钥已泄露，请同时更换账户密钥，防止重新登录。",
                        "This signs it out. Rotate the key as well if someone else may have it.")
                : label("这台电脑将能查看并处理本机发出的审批请求。仅授权你信任的电脑。",
                        "This computer can view and answer approval requests from this Mac. Only allow computers you trust.")
            alert.informativeText = "\(peer.name) · \(peer.id.uuidString.prefix(6))\n\n" + explanation
            alert.addButton(withTitle: label("取消", "Cancel"))
            alert.addButton(withTitle: remove ? label("移除", "Remove") : label("允许", "Allow"))
            guard DialogDock.run(alert) == .alertSecondButtonReturn else { return }
        }
        hubBusy = true
        Task {
            defer { hubBusy = false; nextHubPoll = .distantPast; redraw(); pollHubAccess() }
            do {
                let request = try account.request("devices/\(peer.id.uuidString.lowercased())/\(operation)")
                let (_, response) = try await hubSession.data(for: request)
                guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
                hubAccess = nil
            } catch { showAlert("Teneva Hub", hubFailure(error)) }
        }
    }

    @objc private func rotateHubKey() {
        guard !hubBusy, hubAccess?.isManager == true, var account = hubAccount, account.pending == nil else { return }
        let alert = NSAlert()
        alert.messageText = label("更换账户密钥？", "Rotate the account key?")
        alert.informativeText = label("旧密钥将失效。其他电脑将退出，待处理的加入申请和远程审批授权将清空。请保存新密钥，并更新设备上的加密副本。",
                                      "The old key will stop working. Other computers will sign out. Pending joins and remote approval permissions will be cleared. Save the new key and replace encrypted copies on your boards.")
        alert.addButton(withTitle: label("取消", "Cancel"))
        alert.addButton(withTitle: label("更换密钥", "Rotate Key"))
        guard DialogDock.run(alert) == .alertSecondButtonReturn else { return }
        account.pending = "rotate"
        account.nextKey = HubAccount.secret()
        do {
            try account.save(to: hubFile)
            hubAccount = account
            sendHub("rotate")
        } catch { showAlert("Teneva Hub", hubFailure(error)) }
    }

    @objc private func toggleHubApproval() {
        guard !hubBusy, let account = hubAccount, account.pending == nil, let current = requireApproval else { return }
        if current {
            let alert = NSAlert()
            alert.messageText = label("关闭新电脑加入确认？", "Turn off approval for new Macs?")
            alert.informativeText = label("持有账户密钥的人将能直接登录并查看通知。正在等待的申请会取消，需要重新登录。",
                                          "Anyone with the account key will be able to sign in and see notifications. Pending requests will be cancelled and must sign in again.")
            alert.addButton(withTitle: label("取消", "Cancel"))
            alert.addButton(withTitle: label("关闭确认", "Turn Off"))
            guard DialogDock.run(alert) == .alertSecondButtonReturn else { return }
        }
        hubBusy = true
        Task {
            defer { hubBusy = false; nextHubPoll = .distantPast; redraw() }
            do {
                var request = try account.request("access/approval")
                request.setValue("application/json", forHTTPHeaderField: "Content-Type")
                request.httpBody = try JSONEncoder().encode(["requireApproval": !current])
                let (data, response) = try await hubSession.data(for: request)
                guard (response as? HTTPURLResponse)?.statusCode == 200,
                      let updated = try JSONDecoder().decode([String: Bool].self, from: data)["requireApproval"]
                else { throw URLError(.badServerResponse) }
                requireApproval = updated
                if !updated { hubAccess?.requests.removeAll() }
                nextHubPoll = .distantPast
            } catch { showAlert("Teneva Hub", hubFailure(error)) }
        }
    }

    private func pollHubAccess() {
        guard let account = hubAccount, account.pending == nil || account.pending == "approval",
              !hubBusy, !pollingHub, Date() >= nextHubPoll else { return }
        pollingHub = true
        nextHubPoll = Date().addingTimeInterval(account.pending == nil ? 10 : 4)
        Task {
            defer { pollingHub = false }
            do {
                let (data, response) = try await hubSession.data(for: account.request("access"))
                guard hubAccount?.deviceToken == account.deviceToken, !hubBusy,
                      let http = response as? HTTPURLResponse else { return }
                if http.statusCode == 401 && account.pending == nil {
                    try HubAccount.remove(from: hubFile)
                    hubAccount = nil
                    redraw()
                    showAlert("Teneva Hub", label("本机已退出账户。请使用当前账户密钥重新登录。", "This Mac was signed out. Sign in with the current account key."), activate: false)
                    return
                }
                if http.statusCode == 401 && account.pending == "approval" {
                    try HubAccount.remove(from: hubFile)
                    hubAccount = nil
                    redraw()
                    showAlert("Teneva Hub", label("加入申请已被拒绝或失效。需要时请重新登录。",
                                                  "Your request was denied or expired. Sign in again to retry."), activate: false)
                    return
                }
                if http.statusCode == 202, try account.stillWaiting(data) {
                    hubPollFailure = nil
                    updateTailnetMenu()
                    return
                }
                guard http.statusCode == 200 else {
                    hubPollFailure = "hub.teneva.ai (HTTP \(http.statusCode))"
                    updateTailnetMenu()
                    return
                }
                let access = try JSONDecoder().decode(HubAccess.self, from: data)
                if hubPollFailure != nil {
                    hubPollFailure = nil
                    updateTailnetMenu()
                }
                applyHubAccess(access)
                if account.pending == "approval" {
                    var approved = account
                    approved.pending = nil
                    approved.requestId = nil
                    try approved.save(to: hubFile)
                    hubAccount = approved
                    redraw()
                }
            } catch {
                guard hubAccount?.deviceToken == account.deviceToken, !hubBusy else { return }
                hubPollFailure = error is DecodingError ? networkProblem("hub-response") : hubFailure(error)
                updateTailnetMenu()
                // Transient network failures never enroll a pending device.
                nextHubPoll = Date().addingTimeInterval(15)
            }
        }
    }

    private func applyHubAccess(_ access: HubAccess) {
        guard requireApproval != access.requireApproval || hubAccess?.devices != access.devices ||
              hubAccess?.requests != access.requests else { return }
        let prior = Set(hubAccess?.requests.map(\.id) ?? [])
        hubAccess = access
        requireApproval = access.requireApproval
        if access.requests.contains(where: { !prior.contains($0.id) }) {
            banner.show(.join, title: label("新电脑请求加入 Teneva Hub", "A new Mac wants to join Teneva Hub"),
                        detail: label("打开「设备」→「Teneva Hub」 审核申请。", "Open Devices → Teneva Hub to review the request."))
        }
        redraw()
    }

    @objc private func reviewHubJoin(_ sender: NSMenuItem) {
        guard !hubBusy, !deviceBusy, requireApproval == true, let account = hubAccount, account.pending == nil,
              let id = sender.representedObject as? UUID,
              let join = hubAccess?.requests.first(where: { $0.id == id }) else { return }
        banner.hide(.join)
        hubBusy = true
        let alert = NSAlert()
        alert.messageText = label("新电脑请求加入 Teneva Hub", "A new Mac wants to join Teneva Hub")
        let code = join.id.uuidString.prefix(8)
        alert.informativeText = label("电脑名称（由对方提供）：\(join.name)\n系统：macOS\n核对码：\(code)\n\n仅在你正在登录且两端核对码一致时允许。加入后可以查看通知。远程审批需另行授权。",
                                      "Reported name: \(join.name)\nSystem: macOS\nCode: \(code)\n\nAllow only if you started this sign-in and both codes match. This Mac will see notifications. Approval permissions are separate.")
        alert.addButton(withTitle: label("拒绝", "Deny"))
        alert.addButton(withTitle: label("允许", "Allow"))
        alert.addButton(withTitle: label("稍后", "Later")).keyEquivalent = "\u{1b}"
        let decision: String
        switch DialogDock.run(alert) {
        case .alertFirstButtonReturn: decision = "deny"
        case .alertSecondButtonReturn: decision = "allow"
        default: hubBusy = false; redraw(); return
        }
        Task {
            defer { hubBusy = false; nextHubPoll = .distantPast; redraw() }
            do {
                let request = try account.request("access/\(join.id.uuidString.lowercased())/\(decision)")
                let (_, response) = try await hubSession.data(for: request)
                let status = (response as? HTTPURLResponse)?.statusCode
                if status == 404 {
                    showAlert("Teneva Hub", label("申请已失效或已在其他电脑上处理。", "This request expired or was handled on another Mac."))
                } else if status != 200 { throw URLError(.badServerResponse) }
                hubAccess?.requests.removeAll { $0.id == id }
            } catch { showAlert("Teneva Hub", hubFailure(error)) }
        }
    }

    private func sendHub(_ operation: String) {
        guard !hubBusy, var account = hubAccount else { return }
        hubBusy = true
        Task {
            defer { hubBusy = false; redraw() }
            do {
                let (data, response) = try await hubSession.data(for: account.request(operation))
                guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
                let status = http.statusCode
                if operation == "rotate" {
                    guard status == 200, let next = account.nextKey,
                          try JSONDecoder().decode([String: Bool].self, from: data)["ok"] == true else {
                        if status == 401 {
                            try HubAccount.remove(from: hubFile)
                            hubAccount = nil
                        } else if status == 403 || status == 400 {
                            account.pending = nil
                            account.nextKey = nil
                            try account.save(to: hubFile)
                            hubAccount = account
                        }
                        throw URLError(.badServerResponse)
                    }
                    let updated = HubAccount(key: next, deviceToken: account.deviceToken, pending: nil)
                    try updated.save(to: hubFile)
                    hubAccount = updated
                    hubAccess = nil
                    nextHubPoll = .distantPast
                    showHubKey()
                    return
                }
                if operation == "session" && (status == 200 || status == 401) {
                    try HubAccount.remove(from: hubFile)
                    hubAccount = nil
                    return
                }
                guard HubAccount.isEnrollmentResponse(status, operation: operation) else {
                    if [400, 401, 409, 429].contains(status), account.pending != nil, operation != "session" {
                        try HubAccount.remove(from: hubFile)
                        hubAccount = nil
                    }
                    let verificationExpired = operation == "register" &&
                        (try? JSONDecoder().decode([String: String].self, from: data))?["error"] == "email-verification-required"
                    let message = verificationExpired ? label("邮箱验证已过期，请重新注册。", "Email verification expired. Start registration again.")
                        : status == 401 ? label("账户密钥无效。", "Invalid account key.")
                        : status == 409 ? label("账户或设备已存在，或已达设备上限。", "Account conflict or device limit reached.")
                        : label("请求失败，请稍后重试。", "Request failed. Try again later.")
                    showAlert("Teneva Hub", message + " (hub.teneva.ai HTTP \(status))")
                    return
                }
                if operation == "login" && status == 202 {
                    let id = try account.awaitApproval(data)
                    try account.save(to: hubFile)
                    hubAccount = account
                    let code = id.uuidString.prefix(8)
                    showAlert("Teneva Hub", label("核对码：\(code)\n请在 10 分钟内用已登录的 Mac 核对并允许加入。可关闭此窗口，稍后从菜单查看核对码。",
                                                  "Code: \(code)\nCompare and approve on a signed-in Mac within 10 minutes. You can close this window and find the code in the menu."))
                    return
                }
                struct Enrollment: Decodable { let deviceId: UUID }
                _ = try JSONDecoder().decode(Enrollment.self, from: data)
                account.pending = nil
                try account.save(to: hubFile)
                hubAccount = account
                requireApproval = operation == "register" ? account.registrationApproval : nil
                nextHubPoll = .distantPast
                if operation == "register" { showHubKey() }
            } catch { showAlert("Teneva Hub", hubFailure(error)) }
        }
    }

    private func hubFailure(_ error: Error) -> String {
        guard let urlError = error as? URLError else { return error.localizedDescription }
        return label("无法访问 hub.teneva.ai，请检查网络并重试", "Cannot reach hub.teneva.ai. Check the connection and retry.")
            + " (\(urlError.errorCode))"
    }

    private func networkProblem(_ issue: String?) -> String {
        switch issue {
        case "mesh-missing", "mesh-start", "mesh-invalid":
            return label("内置 smartreminder-mesh 缺失或启动异常，请重新安装 SmartReminder",
                         "Missing or faulty smartreminder-mesh. Reinstall SmartReminder.")
        case "session-socket":
            return label("无法建立本机会话，请检查数据目录和临时目录的权限，再重启 SmartReminder",
                         "Check permissions on the data and temporary folders, then restart SmartReminder.")
        case "hub-session":
            return label("hub.teneva.ai 拒绝了当前会话，请检查登录状态",
                         "Session rejected by hub.teneva.ai. Check your sign-in.")
        case "hub-limit":
            return label("hub.teneva.ai 请求过多，请稍后重试", "Too many requests to hub.teneva.ai. Try again later.")
        case "hub-response":
            return label("hub.teneva.ai 响应异常，将自动重试", "Unexpected response from hub.teneva.ai. Retrying automatically.")
        case "hub-unavailable":
            return label("无法连接 hub.teneva.ai，请检查网络", "Cannot reach hub.teneva.ai. Check the network connection.")
        case "mesh-join", "mesh-timeout":
            return label("联机失败，请检查 hub.teneva.ai 的 HTTPS 和 WebSocket 连接",
                         "Cannot join. Check HTTPS and WebSocket access to hub.teneva.ai.")
        case "mesh-failed":
            return label("联机组件运行异常，将自动重试", "Network helper failed. Retrying automatically.")
        case "mesh-disconnected":
            return label("联机已断开，将自动重连", "Disconnected. Reconnecting automatically.")
        default:
            return label("请检查网络连接和账户状态", "Check your network and account")
        }
    }

    private func updateTailnetMenu() {
        guard let entry = tailnetMenuItem else { return }
        let status: String
        var detail: String?
        if hubRestore == .loading {
            status = label("正在读取账户…", "Loading account…")
            detail = label("请检查钥匙串提示。本地功能仍可使用。", "Check for a Keychain prompt. Local features remain available.")
        } else if hubRestore == .unavailable {
            status = label("无法读取账户", "Account unavailable")
            detail = label("请解锁钥匙串后重试。原账户已保留。", "Check Keychain access and retry. Your account is preserved.")
        } else if hubAccount == nil {
            status = label("单机模式", "Local mode")
            detail = keyTargets.contains { $0.hubKeySaved == true }
                ? label("可用已配对的 USB 设备登录", "Sign in from a paired USB board")
                : label("注册或登录后可联机", "Register or sign in to connect")
        } else if hubAccount?.pending != nil {
            status = hubAccount?.pending == "rotate" ? label("密钥更换待重试", "Retry key rotation") : label("待确认", "Pending")
            if let code = hubAccount?.requestId?.uuidString.prefix(8) {
                detail = label("核对码：\(code)", "Code: \(code)")
            }
        } else if inbox?.tailnetError == true {
            status = label("状态异常", "Unavailable")
            detail = networkProblem(inbox?.tailnetIssue)
        } else if inbox?.tailnetConfigured == false {
            status = label("正在连接", "Connecting")
        } else if inbox?.tailnetConfigured != true {
            status = label("状态不可用", "Status unavailable")
            if inbox == nil { detail = connectionTitle }
        } else if inbox?.tailnetListening == false {
            status = label("离线", "Offline")
            detail = label("请检查网络连接", "Check the network connection")
        } else if let count = inbox?.tailnetNodeCount, count > 0 {
            status = label("\(count) 个节点在线", count == 1 ? "1 node online" : "\(count) nodes online")
            detail = count == 1 ? label("仅本机在线", "Only this Mac is online")
                : label("本机 1 台 · 其他电脑 \(count - 1) 台",
                        count == 2 ? "This Mac and 1 other computer" : "This Mac and \(count - 1) other computers")
        } else {
            status = label("正在检查节点…", "Checking nodes…")
            detail = label("正在确认同组电脑", "Checking other computers in this group")
        }
        if let failure = hubPollFailure, hubAccount != nil, inbox?.tailnetError != true {
            detail = [detail, failure].compactMap { $0 }.joined(separator: " · ")
        }
        let pending = hubAccess?.requests.count ?? 0
        let title = "Teneva Hub" + " · " + status + (pending > 0
            ? label(" · \(pending) 个加入申请", pending == 1 ? " · 1 join request" : " · \(pending) join requests") : "")
        if entry.title != title { entry.title = title }
        if let info = entry.submenu?.items.first {
            info.title = detail ?? ""
            info.isHidden = detail == nil
        }
    }

    private func addTailnetMenu(to menu: NSMenu) {
        let entry = action("")
        tailnetMenuItem = entry
        let options = submenu(entry, in: menu)
        options.addItem(action("", enabled: false))
        updateTailnetMenu()
        addHubActions(to: options)
        addPortableKeys(to: options)
    }

    private func integrationTitle(_ agent: AgentIntegration) -> String {
        switch agent {
        case .codex: return "Codex Hooks"
        case .claude: return "Claude Code"
        case .dsh: return "dsh"
        case .antigravity: return "Antigravity"
        case .workbuddy: return "WorkBuddy"
        }
    }

    private func integrationStatusLabel(_ state: IntegrationStatus) -> String {
        switch state {
        case .enabled: return label("已启用", "Enabled")
        case .disabled: return label("已停用", "Disabled")
        case .unconfigured: return label("正在连接", "Connecting")
        case .unavailable: return label("状态不可用", "Status unavailable")
        case .notInstalled: return label("未找到支持 Codex 的桌面应用", "No supported desktop app found")
        }
    }

    private func addAgentIntegrations(to agents: NSMenu) {
        let codex = action("Codex…", #selector(showCodexSettings))
        agents.addItem(codex)
        codexIntegrationItem = codex
        updateCodexSettings()
        for agent in AgentIntegration.allCases where agent != .codex {
            let state = inbox?.agentIntegrations?[agent.rawValue].flatMap(IntegrationStatus.init(rawValue:)) ?? .unavailable
            let ready = inbox?.canManageIntegrations == true && !updatingHookAgents.contains(agent)
            let row = action("\(integrationTitle(agent)) · \(integrationStatusLabel(state))")
            let options = submenu(row, in: agents)
            for enabled in [true, false] {
                let title = enabled ? label("启用", "Enable") : label("停用", "Disable")
                let option = action(title, #selector(toggleAgent(_:)), enabled: ready)
                option.representedObject = AgentIntegration.Action(agent: agent, enabled: enabled)
                option.state = state == (enabled ? .enabled : .disabled) ? .on : .off
                options.addItem(option)
            }
            if agent == .antigravity, let enabled = inbox?.antigravityApprovals {
                options.addItem(.separator())
                let approvals = action(label("执行前审批命令", "Review commands before execution"), #selector(toggleAntigravityApprovals),
                                       enabled: ready && state == .enabled)
                approvals.state = enabled ? .on : .off
                options.addItem(approvals)
            }
            let hint: String?
            switch agent {
            case .codex, .claude: hint = nil
            case .dsh: hint = label("需在 dsh profile 中加载 hooks 桥接", "Requires the hooks bridge in the dsh profile")
            case .antigravity: hint = label("问题和原生确认请回 Antigravity 处理", "Answer questions and native prompts in Antigravity")
            case .workbuddy: hint = label("命令审批请回 WorkBuddy 确认", "Confirm command approvals in WorkBuddy")
            }
            if let hint {
                options.addItem(.separator())
                options.addItem(action(hint, enabled: false))
            }
        }
    }

    @objc private func toggleAntigravityApprovals() {
        guard let enabled = inbox?.antigravityApprovals, inbox?.agentIntegrations?["antigravity"] == "enabled" else { return }
        if !enabled {
            let alert = NSAlert()
            alert.messageText = label("执行前审批 Antigravity 命令？", "Review Antigravity commands before execution?")
            alert.informativeText = label("即使原本无需确认，支持的命令也会暂停。审批卡会显示命令和目录，请留意敏感信息。同意仅授权本次执行，拒绝会阻止执行。跳过或超时后沿用 Antigravity 的规则。",
                "Supported commands pause even if Antigravity would run them immediately. Approval cards show the command and directory, which may contain sensitive information. Approve once or deny execution. Skip or timeout leaves Antigravity’s rules in control.")
            alert.addButton(withTitle: label("取消", "Cancel"))
            alert.addButton(withTitle: label("启用", "Enable"))
            guard DialogDock.run(alert) == .alertSecondButtonReturn else { return }
        }
        guard updatingHookAgents.insert(.antigravity).inserted else { return }
        redraw()
        Task {
            defer { updatingHookAgents.remove(.antigravity); refresh(); redraw() }
            do {
                let body = try JSONEncoder().encode(["enabled": !enabled])
                let result: ReadResult = try await request("antigravity/approvals", method: "POST", body: body, requireSetup: true)
                guard result.ok else { throw URLError(.badServerResponse) }
            } catch { showAlert("Antigravity", error.localizedDescription) }
        }
    }

    @objc private func toggleAgent(_ sender: NSMenuItem) {
        guard let action = sender.representedObject as? AgentIntegration.Action else { return }
        toggleHookAgent(action)
    }

    @objc private func showCodexSettings() {
        let panel = codexSettings ?? CodexSettingsWindow()
        if codexSettings == nil {
            codexSettings = panel
            panel.localize(label)
            panel.onClose = { [weak self] in
                self?.codexSettings = nil
            }
            panel.onFocus = { [weak self] in self?.refreshCodexStatus() }
            func bind(_ control: NSControl, _ selector: Selector) {
                control.target = self
                control.action = selector
            }
            bind(panel.hooks.choice, #selector(changeCodexHooks(_:)))
            bind(panel.review, #selector(goToHookSettings))
            bind(panel.check, #selector(checkCodexHooks))
            bind(panel.repair, #selector(repairCodexHooks))
            bind(panel.desktop.choice, #selector(changeCodexDesktop(_:)))
            bind(panel.chooseApp, #selector(chooseCodexApp))
            bind(panel.reconnect, #selector(reconnectCodex))
            bind(panel.voice.choice, #selector(toggleVoiceReplies(_:)))
        }
        updateCodexSettings()
        DialogDock.present(panel.window)
    }

    private var desktopTitle: String {
        label("同步桌面端审批与提问", "Sync desktop approvals and questions")
    }

    private var codexReopenTitle: String {
        label("重开桌面应用以连接 Codex", "Reopen the desktop app to connect Codex")
    }

    private var codexReopenDetail: String {
        label("桌面端审批与提问尚未同步。请先保存工作，再到「设置 → Codex」点「重新连接…」。",
              "Desktop approvals and questions are not syncing. Save your work, then choose Settings → Codex → Reconnect…")
    }

    private func updateCodexReopenNotice() {
        guard codexDockStatus?.needsReopen == true else {
            banner.hide(.codexReopen)
            if codexDockStatus?.bridgeRunning == true { showedCodexReopen = false }
            return
        }
        guard !showedCodexReopen, banner.topic == nil, guide == nil, !trackingMenu,
              !installingUpdate, !configuringCodex, NSApp.modalWindow == nil else { return }
        showedCodexReopen = true
        banner.show(.codexReopen, title: codexReopenTitle, detail: codexReopenDetail)
    }

    private func desktopStatus(app: URL?) -> String {
        guard app != nil else { return integrationStatusLabel(.notInstalled) }
        guard let dock = codexDockStatus else { return integrationStatusLabel(.unavailable) }
        if dock.dockOverrideActive && dock.bridgeNeedsRestart == true {
            return label("更新后需重启桌面应用", "Restart the app to finish updating")
        }
        if dock.bridgeRunning == true {
            return dock.dockOverrideActive ? label("已连接", "Connected") : label("重启后停用", "Disable on restart")
        }
        if dock.needsReopen {
            return label("未连接。请保存工作后重开桌面应用。", "Disconnected. Save your work and reopen the desktop app.")
        }
        if dock.dockOverrideActive {
            return dock.bridgeRunning == false ? label("已配置，等待桌面端连接", "Configured, waiting for the desktop app")
                                               : label("已配置，连接未知", "Configured, connection unknown")
        }
        return integrationStatusLabel(.disabled)
    }

    private func updateCodexSettings() {
        guard codexSettings != nil || codexIntegrationItem != nil else { return }
        renderCodexSettings(app: installation.codexApp)
    }

    private func renderCodexSettings(app: URL?) {
        let connection = desktopStatus(app: app)
        codexIntegrationItem?.toolTip = "Hooks · \(codexHookSummary())\n\(desktopTitle) · \(connection)"
        guard let panel = codexSettings else { return }
        let editable = !installingUpdate
        let hooksReady = editable && inbox?.canManageIntegrations == true && !updatingHookAgents.contains(.codex)
        let hooksOn: Bool? = hookIntegration == .enabled ? true : hookIntegration == .disabled ? false : nil
        let trust: String
        if inbox == nil {
            trust = connectionTitle
        } else if updatingHookAgents.contains(.codex) {
            trust = label("正在保存…", "Saving…")
        } else if hookIntegration == .disabled && codexDockStatus?.bridgeRunning == true {
            trust = label("已关闭。桌面端仍可通过已信任的 Hooks 发送任务通知。",
                          "Off. The desktop app can still send task notifications through trusted hooks.")
        } else if hookIntegration == .enabled, let status = codexHookStatus {
            trust = label("任务完成", "Task completion") + " · " + hookTrustLabel(status.stop)
                + "     " + label("审批请求", "Approvals") + " · " + hookTrustLabel(status.permissionRequest)
        } else {
            trust = codexHookSummary()
        }
        panel.hooks.display(hooksOn, editable: hooksReady, message: trust)
        panel.review.title = app == nil ? label("如何审核 Hooks…", "How to review hooks…") : hookSettingsTitle
        panel.review.toolTip = hookReviewDetail
        panel.review.isEnabled = editable
        panel.check.title = showHookCheckResult ? label("正在检查…", "Checking…") : label("检查信任状态…", "Check hook trust…")
        panel.check.isEnabled = editable && !showHookCheckResult
        panel.repair.isHidden = hookIntegration != .enabled ||
            !(codexHookStatus?.stop == .missing || codexHookStatus?.permissionRequest == .missing)
        panel.repair.isEnabled = hooksReady

        let desktopReady = editable && !configuringCodex
        let desktopOn = codexDockStatus?.dockOverrideActive
        var appStatus = [app.map { oneLine($0.lastPathComponent, limit: 36) }, connection].compactMap { $0 }.joined(separator: " · ")
        if desktopOn == true && codexLoginUnavailable {
            appStatus += label("\n无法提前准备同步。请在系统设置的「登录项与扩展」中允许 SmartReminder 在后台运行。",
                               "\nEarly sync is unavailable. Allow SmartReminder in the background in System Settings → Login Items & Extensions.")
        }
        panel.desktop.display(desktopOn, editable: desktopReady,
            message: configuringCodex ? label("正在更新桌面设置…", "Updating desktop settings…") : appStatus)
        panel.desktop.status.toolTip = app?.path ?? connection
        panel.desktop.choice.setEnabled(app != nil, forSegment: 1)
        panel.chooseApp.isEnabled = desktopReady
        panel.chooseApp.toolTip = app?.path
        let pendingDisable = desktopOn == false && codexDockStatus?.bridgeRunning == true
        panel.reconnect.title = pendingDisable ? label("重启应用…", "Restart app…") : label("重新连接…", "Reconnect…")
        panel.reconnect.isHidden = app == nil || (desktopOn != true && !pendingDisable)
        panel.reconnect.isEnabled = desktopReady

        let voice = inbox?.codexVoiceReplies
        let voiceHint = inbox == nil ? connectionTitle :
            label("语音不可用。请检查本机服务和 ChatGPT 内置的 Codex。",
                  "Check the local service and the Codex runtime bundled with ChatGPT.")
        panel.voice.display(voice, editable: editable && voice != nil && !changingVoiceReplies,
                            message: voice == nil ? voiceHint : "")
        panel.fitContent(in: desktop)
    }

    @objc private func changeCodexHooks(_ sender: NSSegmentedControl) {
        guard sender.selectedSegment >= 0 else { return }
        let enabled = sender.selectedSegment == 1
        guard !installingUpdate, hookIntegration != (enabled ? .enabled : .disabled) else { return }
        toggleHookAgent(.init(agent: .codex, enabled: enabled))
    }

    @objc private func repairCodexHooks() {
        guard !installingUpdate, hookIntegration == .enabled else { return }
        toggleHookAgent(.init(agent: .codex, enabled: true))
    }

    @objc private func changeCodexDesktop(_ sender: NSSegmentedControl) {
        guard sender.selectedSegment >= 0 else { return }
        let enabled = sender.selectedSegment == 1
        guard !installingUpdate, codexDockStatus?.dockOverrideActive != enabled else { return }
        configureCodex(enabled: enabled)
    }

    @objc private func reconnectCodex() {
        guard !installingUpdate, let dock = codexDockStatus, dock.dockOverrideActive || dock.bridgeRunning == true else { return }
        configureCodex(enabled: dock.dockOverrideActive)
    }

    private func toggleHookAgent(_ action: AgentIntegration.Action) {
        let agent = action.agent
        guard inbox?.canManageIntegrations == true, updatingHookAgents.insert(agent).inserted else { return }
        let name = integrationTitle(agent)
        let firstSetup = inbox?.agentIntegrations?[agent.rawValue] == "unconfigured"
        redraw()
        Task {
            defer { updatingHookAgents.remove(agent); refresh(); redraw() }
            do {
                let body = try JSONSerialization.data(withJSONObject: ["agent": agent.rawValue, "enabled": action.enabled])
                let result: AgentIntegrationResult = try await request("agent-integrations", method: "POST", body: body, timeout: 6)
                guard result.status == (action.enabled ? "enabled" : "disabled") else {
                    throw URLError(.badServerResponse)
                }
                inbox?.agentIntegrations?[agent.rawValue] = result.status
                if agent == .codex && action.enabled { invalidateCodexHooks() }
                if action.enabled && (result.installedHooks ?? firstSetup) {
                    let detail: String
                    switch agent {
                    case .codex:
                        detail = hookReviewDetail
                    case .claude:
                        detail = label("Hooks 已写入。请开启新的 Claude Code 会话。", "Hooks are installed. Start a new Claude Code session.")
                    case .dsh:
                        detail = label("已生成 dsh-hooks.json。请在 dsh profile 中配置 Claude Code hooks 桥接。",
                                       "dsh-hooks.json is ready. Configure the Claude Code hooks bridge in your dsh profile.")
                    case .antigravity:
                        detail = label("重开 Antigravity 后接收任务通知、问题和等待提醒。可在此菜单单独启用命令审批。",
                                       "Reopen Antigravity for task alerts, questions and reminders. You can enable command review separately in this menu.")
                    case .workbuddy:
                        detail = label("请重开 WorkBuddy。设备会收到任务完成通知和命令待确认提醒。",
                                       "Reopen WorkBuddy to receive task completions and command approval reminders on your device.")
                    }
                    let status = agent == .codex ? label("Hooks 已配置", "Hooks configured") : integrationStatusLabel(.enabled)
                    showAlert("\(name) · \(status)", detail)
                }
            } catch {
                showAlert(label("无法更新 \(name) 接入", "Could not update \(name)"),
                          label("请检查本机服务和 Agent 的 hook 配置后重试。",
                                "Check the local service and the agent’s hook configuration, then try again."))
            }
        }
    }

    private func hookTrustLabel(_ trust: HookTrust?) -> String {
        switch trust {
        case .trusted: label("已信任", "Trusted")
        case .modified: label("已变更，需重新信任", "Changed, needs review")
        case .untrusted: label("待信任", "Needs review")
        case .disabled: label("已在 Codex 停用", "Disabled in Codex")
        case .missing: label("未配置", "Not configured")
        case .unavailable, nil: label("信任状态不可用", "Trust status unavailable")
        }
    }

    private var hookIntegration: IntegrationStatus {
        inbox?.agentIntegrations?["codex"].flatMap(IntegrationStatus.init(rawValue:)) ?? .unavailable
    }

    private var hookCompletionStatus: String {
        label("任务完成通知", "Task notifications") + " (Stop) · " + hookTrustLabel(codexHookStatus?.stop)
    }

    private var hookApprovalStatus: String {
        label("审批请求", "Approval requests") + " (PermissionRequest) · " + hookTrustLabel(codexHookStatus?.permissionRequest)
    }

    private var hookSource: String? {
        switch codexHookStatus?.source {
        case "desktop": label("检查来源 · Codex 桌面端", "Checked by Codex Desktop")
        case "cli": label("检查来源 · Codex CLI", "Checked by Codex CLI")
        default: nil
        }
    }

    private var checkingHooksTitle: String { label("正在检查 Codex 信任状态…", "Checking Codex hook trust…") }

    private func codexHookSummary() -> String {
        switch hookIntegration {
        case .disabled: return label("已关闭，保留已有 Hooks 配置", "Off. Existing hooks are kept.")
        case .unconfigured: return label("尚未配置。选择「开启」安装 Hooks。", "Choose On to install the hooks.")
        case .enabled: break
        default: return label("无法读取本机 Hooks 配置", "Local hook settings unavailable")
        }
        guard let status = codexHookStatus else {
            return codexHookCheck == nil ? hookTrustLabel(nil) : checkingHooksTitle
        }
        let states = [status.stop, status.permissionRequest]
        if hooksNeedReview { return label("请在 Codex 中审核", "Review in Codex") }
        if states.contains(.missing) { return hookTrustLabel(.missing) }
        if states.contains(.disabled) { return hookTrustLabel(.disabled) }
        if states.allSatisfy({ $0 == .trusted }) { return label("两项均已信任", "Both hooks trusted") }
        return hookTrustLabel(nil)
    }

    @objc private func checkCodexHooks() {
        guard !showHookCheckResult else { return }
        showHookCheckResult = true
        if desktop?.contains(hookReport) == true { hookReport?.close() }
        banner.show(.checkingHooks, title: checkingHooksTitle,
                    detail: label("正在读取任务完成通知和审批请求的授权状态。", "Reading trust for task notifications and approval requests."))
        updateCodexSettings()
        refreshCodexHooks(force: true)
    }

    private func readHookStatus() async -> CodexHookStatus? {
        guard let result = try? await runCodexCommand("codex-hook-status", app: installation.codexApp, script: installation.host),
              result.exitCode == 0 else { return nil }
        return try? JSONDecoder().decode(CodexHookStatus.self, from: result.output)
    }

    // An in-flight check belongs to the previous app or hook definitions.
    private func invalidateCodexHooks() {
        codexHookCheck?.cancel()
        codexHookCheck = nil
        codexHookStatus = nil
        refreshCodexHooks(force: true)
    }

    private func refreshCodexHooks(force: Bool = false, read: (@MainActor () async -> CodexHookStatus?)? = nil) {
        // A user click joins the in-flight menu refresh and still gets a visible result.
        guard codexHookCheck == nil, force || Date().timeIntervalSince(lastCodexHookCheck) >= 3 else { return }
        lastCodexHookCheck = Date()
        codexHookCheck = Task {
            let result = await (read ?? readHookStatus)()
            guard !Task.isCancelled else { return }
            codexHookStatus = result
            codexHookCheck = nil
            if showHookCheckResult {
                showHookCheckResult = false
                banner.hide(.checkingHooks)
                showHookInstructions()
            } else {
                notifyHookReviewIfNeeded()
            }
            redraw()
        }
    }

    private var hooksNeedReview: Bool {
        guard hookIntegration == .enabled, let status = codexHookStatus else { return false }
        return status.stop.needsReview || status.permissionRequest.needsReview
    }

    private var hookSettingsTitle: String {
        hooksNeedReview ? label("在 Codex 中审核…", "Review in Codex…") : label("打开 Hooks 设置…", "Open hook settings…")
    }

    @objc private func goToHookSettings() {
        Task {
            await openHookSettings(in: installation.codexApp) { url, app in
                // Use the same desktop app as the trust check, never the system's default URL handler.
                let configuration = NSWorkspace.OpenConfiguration()
                configuration.activates = true
                _ = try await NSWorkspace.shared.open([url], withApplicationAt: app, configuration: configuration)
            }
        }
    }

    private func openHookSettings(in app: URL?, open: @MainActor (URL, URL) async throws -> Void) async {
        banner.hide(.hooks)
        guard let app else {
            showAlert(label("未找到 Codex 桌面端", "Codex desktop app not found"),
                      label("在 Codex CLI 输入 /hooks 审核。若已安装桌面应用，请在铃铛的「设置 → Codex → 选择桌面应用」中选取。",
                            "Enter /hooks in the Codex CLI to review. If you have the desktop app, select it in the bell under Settings → Codex → Choose Desktop App."))
            return
        }
        do {
            // Some builds accept the URL but open the default settings section.
            // Launch Services cannot tell us which section the app displayed.
            try await open(URL(string: "codex://settings/hooks-settings")!, app)
            banner.show(.hookSettings, title: label("在 Codex 中审核 Hooks", "Review hooks in Codex"),
                        detail: hookSettingsPath + label("核对 smartreminder.js 或旧版 agentreminder.js 命令后，回到 SmartReminder 点「重新检查」。",
                                                        " Review the smartreminder.js or legacy agentreminder.js commands, then return to SmartReminder and choose Recheck."))
        } catch {
            showAlert(label("无法打开 Codex 设置", "Could not open Codex settings"), hookReviewDetail)
        }
    }

    private var hookReviewTitle: String {
        label("请在 Codex 中审核 Hooks", "Review hooks in Codex")
    }

    private var hookSettingsPath: String {
        label("在 Codex 设置中，中文界面搜「钩子」，打开「钩子 → 用户配置」。英文界面搜 Hooks，打开 Hooks → User config。",
              "In Codex Settings, search for Hooks and open Hooks → User config. In Simplified Chinese, search for 钩子 and open 钩子 → 用户配置.")
    }

    private var hookReviewDetail: String {
        hookSettingsPath + label("也可在 CLI 输入 /hooks。展开待审核项，核对含 smartreminder.js 或旧版 agentreminder.js 的命令，只信任你认可的命令。",
                                 " Or enter /hooks in the CLI. Expand pending entries, review commands containing smartreminder.js or the legacy agentreminder.js and trust only commands you recognize.")
    }

    private var hookNextSteps: String {
        if hookIntegration == .disabled {
            return label("要恢复接收，请在铃铛的「设置 → Codex」中开启「任务通知与命令行审批」。",
                         "To resume, turn on Task notifications and CLI approvals under Settings → Codex in the bell.")
        }
        var steps: [String] = []
        let states = [codexHookStatus?.stop, codexHookStatus?.permissionRequest]
        if hookIntegration == .unconfigured {
            steps.append(label("在铃铛的「设置 → Codex」中开启「任务通知与命令行审批」，再到 Codex 审核。",
                               "Turn on Task notifications and CLI approvals under Settings → Codex in the bell, then review the hooks in Codex."))
        } else if hookIntegration == .enabled && states.contains(.missing) {
            steps.append(label("在铃铛的「设置 → Codex」中点「补全配置」，再到 Codex 审核。",
                               "Choose Install missing hooks under Settings → Codex in the bell, then review the hooks in Codex."))
        }
        if states.contains(.disabled) {
            steps.append(label("在 Codex「设置 → 钩子（Hooks）」或 CLI /hooks 中启用已停用的项目。", "Enable disabled entries in Codex Settings → Hooks or CLI /hooks."))
        }
        if states.contains(where: { $0?.needsReview == true }) { steps.append(hookReviewDetail) }
        if codexHookStatus == nil || states.contains(.unavailable) {
            steps.append(label("无法读取完整状态。请确认 Codex 可用，也可在「设置 → 钩子（Hooks）」或 CLI /hooks 中查看。", "Could not read all trust settings. Check that Codex is available, or inspect Settings → Hooks or CLI /hooks."))
        }
        if hookIntegration == .unavailable || hookIntegration == .notInstalled {
            steps.append(label("请在「收件箱」菜单中检查本机服务状态。", "Check local service status in the Inbox menu."))
        }
        if steps.isEmpty { return label("两项均已信任，无需操作。", "Both hooks are trusted. No action is needed.") }
        steps.append(label("处理后点「重新检查」。检查只读取状态，不会自动授权。", "Choose Recheck when done. Checking only reads the status and never grants trust."))
        return steps.joined(separator: "\n")
    }

    @objc private func showHookInstructions() {
        if codexHookStatus == nil && codexHookCheck != nil {
            checkCodexHooks()
            return
        }
        banner.hide(.hooks)
        if hooksNeedReview { showCodexHookReviewOnInstall = false }
        let alert = NSAlert()
        alert.messageText = "Codex Hooks · " + codexHookSummary()
        let status = [hookCompletionStatus, hookApprovalStatus, hookSource].compactMap { $0 }.joined(separator: "\n")
        let localState = hookIntegration == .unconfigured ? hookTrustLabel(.missing) : integrationStatusLabel(hookIntegration)
        let context = label("任务通知与命令行审批", "Task notifications and CLI approvals") + " · " + localState
        alert.informativeText = [context + "\n" + status, hookNextSteps,
            label("桌面端连接和 Hooks 信任状态分别检查。", "Hook trust is separate from the desktop connection.")].joined(separator: "\n\n")
        alert.addButton(withTitle: label("好", "OK"))
        alert.addButton(withTitle: label("重新检查", "Recheck"))
        if hooksNeedReview {
            // Leave the report available for a recheck when the user returns.
            let authorize = NSButton(title: hookSettingsTitle, target: self, action: #selector(goToHookSettings))
            authorize.sizeToFit()
            alert.accessoryView = authorize
        }
        hookReport?.close()
        InformationWindow.show(alert) { [weak self] in self?.checkCodexHooks() }
        hookReport = alert.window
    }

    // The hook check and the first daemon response may arrive in either order.
    private func notifyHookReviewIfNeeded() {
        guard hooksNeedReview else { banner.hide(.hooks); return }
        guard showCodexHookReviewOnInstall, guide == nil, !trackingMenu,
              NSApp.modalWindow == nil, !installingUpdate else { return }
        showCodexHookReviewOnInstall = false
        banner.show(.hooks, title: hookReviewTitle, detail: hookReviewDetail)
    }

    private func runCodexCommand(_ command: String, app: URL? = nil, script: URL? = nil) async throws -> (exitCode: Int32, output: Data) {
        try await withCheckedThrowingContinuation { continuation in
            let process = Process()
            process.executableURL = URL(fileURLWithPath: installation.node)
            process.arguments = [(script ?? installation.codexSetup).path, command]
            var environment = installation.processEnvironment
            if let app { environment["AGENTREMINDER_CODEX_APP"] = app.path }
            process.environment = environment

            let pipe = Pipe()
            process.standardOutput = pipe
            process.standardError = pipe
            process.terminationHandler = { completed in
                let data = pipe.fileHandleForReading.readDataToEndOfFile()
                continuation.resume(returning: (completed.terminationStatus, data))
            }
            do {
                try process.run()
                try? pipe.fileHandleForWriting.close()
            } catch {
                continuation.resume(throwing: error)
            }
        }
    }

    private func readCodexStatus(app: URL?) async -> CodexDockStatus? {
        guard let result = try? await runCodexCommand("status", app: app), result.exitCode == 0 else { return nil }
        return try? JSONDecoder().decode(CodexDockStatus.self, from: result.output)
    }

    @objc private func codexApplicationChanged(_ notification: Notification) {
        guard let app = notification.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication,
              let id = app.bundleIdentifier, Installation.codexBundleIDs.contains(id),
              installation.savedCodexSync || codexDockStatus?.bridgeRunning == true else { return }
        checkCodexAfterLaunch()
    }

    private func checkCodexAfterLaunch() {
        // macOS can report launch before the desktop has started its app server.
        codexLaunchCheck?.cancel()
        codexLaunchCheck = Task {
            for seconds in [1, 5, 10] {
                do { try await Task.sleep(nanoseconds: UInt64(seconds) * 1_000_000_000) }
                catch { return }
                guard !configuringCodex else { return }
                refreshCodexStatus(checkHooks: false)
                await codexStatusCheck?.value
                guard codexDockStatus?.dockOverrideActive == true, codexDockStatus?.bridgeRunning == false,
                      codexDockStatus?.needsReopen != true else { return }
            }
        }
    }

    private func refreshCodexStatus(checkHooks: Bool = true) {
        if checkHooks { refreshCodexHooks() }
        guard !configuringCodex else { return }
        let app = installation.codexApp
        codexStatusCheck?.cancel()
        codexStatusCheck = Task {
            let status = await readCodexStatus(app: app)
            guard !Task.isCancelled else { return }
            if checkHooks && installation.usesDefaultStateDirectory && installation.savedCodexSync {
                codexLoginUnavailable = SMAppService.mainApp.status == .enabled && CodexLogin.agent.status != .enabled
            }
            let previousNotice = codexDockStatus?.needsReopen == true
            codexDockStatus = status
            updateCodexReopenNotice()
            if previousNotice != (status?.needsReopen == true) { redraw() }
            updateCodexSettings()
        }
    }

    @objc private func chooseCodexApp() {
        let host = ensureDesktop()
        guard host.window.attachedSheet == nil, NSApp.modalWindow == nil else { return }
        host.onLeaveInbox?()
        DialogDock.reveal(host.window)
        let picker = NSOpenPanel()
        picker.allowedContentTypes = [.applicationBundle]
        picker.message = label("选择包含 Codex 的桌面应用。", "Choose the desktop app that contains Codex.")
        picker.directoryURL = installation.codexApp?.deletingLastPathComponent()

        picker.beginSheetModal(for: host.window) { [weak self] result in
            guard result == .OK, let app = picker.url else { return }
            self?.selectCodexApp(app)
        }
    }

    private func selectCodexApp(_ app: URL) {
        guard !configuringCodex else { return }
        guard installation.supportsCodexApp(app) else {
            showAlert(label("无法使用此应用", "This app is unsupported"),
                      label("请选择包含 Codex CLI 的 OpenAI 桌面应用。", "Choose an OpenAI desktop app with the bundled Codex CLI."))
            return
        }
        installation.selectCodexApp(app)
        invalidateCodexHooks()
        if codexDockStatus?.dockOverrideActive == true { configureCodex(enabled: true) }
        else { refreshCodexStatus(); redraw() }
    }

    private func configureCodex(enabled: Bool) {
        guard !configuringCodex else { return }
        let app = installation.codexApp
        guard !enabled || app != nil else { return }
        let command = enabled ? "install" : "uninstall"
        configuringCodex = true
        codexLaunchCheck?.cancel()
        codexStatusCheck?.cancel()
        updateCodexSettings()
        Task {
            defer { configuringCodex = false; updateCodexSettings(); redraw() }
            do {
                let result = try await runCodexCommand(command, app: app)
                codexDockStatus = await readCodexStatus(app: app)
                updateCodexSettings()
                guard result.exitCode == 0 else {
                    showAlert(label("无法更新 Codex 配置", "Could not update Codex setup"),
                              String(decoding: result.output, as: UTF8.self))
                    return
                }
                syncCodexLogin()
                banner.hide(.codexReopen)
                guard let app else { return }

                let restart = NSAlert()
                restart.messageText = "\(desktopTitle) · \(integrationStatusLabel(enabled ? .enabled : .disabled))"
                let name = app.deletingPathExtension().lastPathComponent
                restart.informativeText = label("重新打开 \(name) 后生效。可以稍后从 Dock 重开，或现在重启。退出可能中断正在运行的任务。",
                                                "The setting takes effect when \(name) reopens. Reopen it later from the Dock, or restart now. Quitting may interrupt running tasks.")
                restart.addButton(withTitle: label("稍后重开", "Reopen Later"))
                restart.addButton(withTitle: label("现在重启", "Restart Now"))

                if DialogDock.run(restart) == .alertSecondButtonReturn { try await restartCodex(app: app, enabled: enabled) }
            } catch {
                showAlert(label("无法完成 Codex 设置", "Could not complete Codex setup"), error.localizedDescription)
            }
        }
    }

    private func restartCodex(app: URL, enabled: Bool) async throws {
        let launch = NSWorkspace.OpenConfiguration()
        if enabled {
            guard let dock = codexDockStatus, dock.dockOverrideActive,
                  FileManager.default.isExecutableFile(atPath: dock.shim) else {
                showAlert(label("桌面端未连接", "Desktop app disconnected"),
                          label("请在「设置 → Codex」中重新连接桌面应用。", "Reconnect the desktop app under Settings → Codex."))
                return
            }
            launch.environment = ["CODEX_CLI_PATH": dock.shim]
        }
        let bundle = app.resolvingSymlinksInPath().standardizedFileURL
        let running = NSWorkspace.shared.runningApplications.filter {
            $0.bundleURL?.resolvingSymlinksInPath().standardizedFileURL.path == bundle.path
        }
        for application in running { _ = application.terminate() }
        for _ in 0..<60 {
            if running.allSatisfy({ $0.isTerminated || (kill($0.processIdentifier, 0) == -1 && errno == ESRCH) }) {
                _ = try await NSWorkspace.shared.openApplication(at: app, configuration: launch)
                // The process can open before the new desktop connection is ready.
                for delay: UInt64 in [250, 750, 1500] {
                    try await Task.sleep(nanoseconds: delay * 1_000_000)
                    codexDockStatus = await readCodexStatus(app: app)
                    if codexDockStatus?.bridgeRunning == enabled && codexDockStatus?.bridgeNeedsRestart != true { break }
                }
                return
            }
            try await Task.sleep(nanoseconds: 250_000_000)
        }
        let name = app.deletingPathExtension().lastPathComponent
        showAlert(label("\(name) 仍在运行", "\(name) is still running"),
                  label("请处理 \(name) 的退出提示，或稍后从原来的 Dock 图标重开。设置已保存。",
                        "Handle any quit prompt in \(name), or reopen it later from its usual Dock icon. The setting is already saved."))
    }

    @objc private func showCard(_ sender: NSMenuItem) {
        guard let card = sender.representedObject as? Card else { return }
        if card.inHistory == true && inbox?.desktopInbox != nil {
            presentInbox(selecting: card)
            return
        }
        if card.unread == true { markRead([card.id]) }
        let message = [card.summary, card.displayDetail ?? ""].filter { !$0.isEmpty }.joined(separator: "\n\n")
        showAlert(cardTitle(card, notification: card.unread != nil), message)
    }

    @objc private func showApproval(_ sender: NSMenuItem) {
        guard activeApproval == nil, let snapshot = sender.representedObject as? Card,
              let card = inbox?.approvals.first(where: { $0.id == snapshot.id }) else { return }
        if inbox?.desktopInbox != nil {
            presentInbox(selecting: card)
            return
        }
        let alert = NSAlert()
        alert.messageText = card.title
        alert.informativeText = [card.summary, card.detail, card.operation].compactMap { $0 }
            .filter { !$0.isEmpty }.joined(separator: "\n\n")
        alert.addButton(withTitle: label("关闭", "Close")).keyEquivalent = "\u{1B}"
        var decisions: [String] = []
        if inbox?.canResolveApprovals == true && card.actionable == true {
            if card.interaction != true {
                alert.addButton(withTitle: label("拒绝", "Deny")).keyEquivalent = ""
                alert.addButton(withTitle: label("同意", "Approve")).keyEquivalent = ""
                decisions += ["deny", "allow"]
            } else if let choices = card.choices, choices.count == 2 {
                for choice in choices {
                    alert.addButton(withTitle: oneLine(choice, limit: 48)).keyEquivalent = ""
                }
                decisions += ["deny", "allow"]
            }
            alert.addButton(withTitle: label("回原 Agent 处理", "Continue in the agent")).keyEquivalent = ""
            decisions.append("skip")
        }
        activeApproval = (card.id, alert)

        let response = DialogDock.run(alert)
        activeApproval = nil
        let index = response.rawValue - NSApplication.ModalResponse.alertSecondButtonReturn.rawValue
        guard decisions.indices.contains(index) else { return }
        let decision = decisions[index]
        Task {
            defer { refresh() }
            do {
                let body = try JSONEncoder().encode(["id": card.id, "decision": decision])
                let _: ReadResult = try await request("inbox/decision", method: "POST", body: body)
            } catch {
                showAlert(label("审批提交失败", "Could not submit decision"),
                          label("请检查 SmartReminder 服务后重试。", "Check the SmartReminder service and try again."))
            }
        }
    }

    @objc private func markAll(_ sender: NSMenuItem) {
        guard let ids = sender.representedObject as? [String], !ids.isEmpty else { return }
        markRead(ids)
    }

    private func markRead(_ ids: [String]) {
        guard !ids.isEmpty else { return }
        let authenticated = inbox?.desktopInbox != nil
        let previous = readTask
        readTask = Task {
            await previous?.value
            defer { refresh() }
            // Large histories can exceed the service's request limit.
            for start in stride(from: 0, to: ids.count, by: 500) {
                let batch = Array(ids[start..<min(start + 500, ids.count)])
                let body = try? JSONEncoder().encode(["ids": batch])
                guard let result: ReadResult = try? await request("inbox/read", method: "POST", body: body,
                                                                  timeout: 10, requireSetup: authenticated), result.ok else { return }
            }
        }
    }

    @objc private func clearInbox(_ sender: NSMenuItem) {
        guard let cards = sender.representedObject as? [String: [String]] else { return }
        if cards["approvals"]?.isEmpty == false {
            let alert = NSAlert()
            alert.messageText = label("交回审批并清除通知？", "Hand back approvals and clear notifications?")
            alert.informativeText = label("审批将交回原 Agent。列出的通知及其本机会话历史将删除，已连接设备上的对应卡片也会清除。",
                                          "Approvals go back to their agents. The listed notifications, their local history and matching cards on connected devices will be cleared.")
            alert.addButton(withTitle: label("取消", "Cancel"))
            alert.addButton(withTitle: label("交回并清除", "Hand back and clear"))
            guard DialogDock.run(alert) == .alertSecondButtonReturn else { return }
        } else if inbox?.desktopInbox != nil {
            let alert = NSAlert()
            alert.messageText = label("清除这些通知和历史？", "Clear these notifications and their history?")
            alert.informativeText = label("将删除列出的通知及这些会话在本机保留的较早通知，并清除已连接设备上的对应卡片。之后收到的通知会保留。",
                                          "This deletes the listed notifications, earlier notifications in these conversations on this Mac and matching cards on connected devices. Later arrivals are kept.")
            alert.addButton(withTitle: label("取消", "Cancel"))
            alert.addButton(withTitle: label("清除", "Clear"))
            guard DialogDock.run(alert) == .alertSecondButtonReturn else { return }
        }
        Task {
            do {
                let body = try JSONEncoder().encode(cards)
                let _: ReadResult = try await request("inbox/clear", method: "POST", body: body, requireSetup: inbox?.desktopInbox != nil)
                refresh()
            } catch {
                showAlert(label("清除失败", "Could not clear the inbox"),
                          label("请检查 SmartReminder 服务后重试。", "Check the SmartReminder service and try again."))
            }
        }
    }

    private func connectedTitle(_ inbox: Inbox) -> String {
        label("\(inbox.devices) 台设备在线", "\(inbox.devices) online")
    }

    private var guideMarker: URL { installation.stateDirectory.appendingPathComponent("app/device-guide-shown") }

    private var guideServiceIssue: String? {
        guard let inbox else { return startupFailure ?? connectionFailure }
        guard inbox.setupDevices == nil else { return nil }
        return label("已连接本机服务，但无法读取设备列表。请重试连接，若仍失败请重新安装 Mac 服务。",
                     "Connected, but the device list is unavailable. Retry or reinstall the Mac service.")
    }

    private func refreshGuide() {
        if !serviceNeedsStartup, let boards = inbox?.boards, inbox?.setupDevices != nil, !checkedGuide {
            checkedGuide = true
            let args = ProcessInfo.processInfo.arguments
            let skip = (args.contains("--replace-existing") && !args.contains("--setup-usb"))
                || args.contains("--init-tailnet") || args.contains("--wifi-setup")
            if GuideStage.autoStart(marker: guideMarker, paired: !boards.isEmpty, skip: skip), guide == nil { showGuide(); return }
        }
        guard let guide else { return }
        let board = inbox?.boards?.first { $0.id == inbox?.setupDevices?.first?.id }
        let attachments = attachedEspressifIDs()
        guide.update(devices: inbox?.setupDevices, count: attachments.count, writing: firmwareUpdate != nil,
                     offerBackup: board?.wifiSupported != false && board?.bluetooth == true && board?.wifiSaved == false,
                     progress: firmwareUpdate?.latestLines.last, attachmentID: attachments.count == 1 ? attachments.first : nil,
                     serviceIssue: guideServiceIssue, board: board,
                     canSignIn: hubAccount == nil && canTransferHubKey && keyTargets.contains { $0.id == board?.id })
    }

    private func package(_ board: FirmwareBoard) throws -> FirmwarePackage {
        guard let url = Bundle.main.url(forResource: board.folder, withExtension: "sha256") else {
            throw CocoaError(.fileNoSuchFile)
        }
        return try FirmwarePackage(board: board, root: installation.flashScript.deletingLastPathComponent(),
                                   manifest: Data(contentsOf: url))
    }

    @objc private func showGuide() {
        if let guide, let window = guide.window { DialogDock.present(window); return }
        // A manual visit before the first inbox response counts as the first run.
        if !checkedGuide {
            checkedGuide = true
            _ = GuideStage.markShown(guideMarker)
        }
        wifiSettings?.window?.close()
        let controller = DeviceGuideController(english: installation.language == "en")
        guide = controller
        controller.onHelp = { [weak self] in self?.presentHelp(.pairing) }
        controller.deviceName = { [weak self] in self?.deviceNames.name(for: $0) }
        controller.onBackup = { [weak self] id in
            self?.presentWifiSettings(deviceID: id, optionalBackup: true, manualPairing: true)
        }
        controller.onHubLogin = { [weak self, weak controller] id, token in
            guard let self, self.guide === controller else { return }
            self.performHubKeyTransfer(KeyAction(id: id, attachment: token, op: "read"))
        }
        controller.onTest = { [weak self, weak controller] id in
            guard let self, self.guide === controller, !self.deviceBusy,
                  let inbox = self.inbox, inbox.canSendTest == true, inbox.setupDevices?.count == 1,
                  let device = inbox.setupDevices?.first, device.id == id, device.phase == "paired" else { return false }
            do {
                let body = try JSONEncoder().encode(["lang": self.installation.language, "deviceId": id])
                let result: TestResult = try await self.request("inbox/test", method: "POST", body: body, requireSetup: true)
                return result.delivered == 1
            } catch { return false }
        }
        controller.onLegacyUpgrade = { [weak self] board in
            guard let self, self.canMigrate(board) else { return }
            guard let guide = self.guide, !self.deviceBusy else { return }
            guard (try? self.package(.passport).ready) == true else {
                self.downloadFirmware(.passport, guide: guide)
                return
            }
            self.confirmFirmware(.passport, target: board)
        }
        controller.firmwareTarget = { [weak self] board in self?.updates.target(for: board) }
        controller.packageReady = { [weak self] board in (try? self?.package(board).ready) == true }
        controller.onClose = { [weak self] in self?.guide = nil }
        controller.onAction = { [weak self] action in self?.guideAction(action) }
        refreshGuide()
        if let window = controller.window { DialogDock.present(window) }
    }

    private func guideAction(_ action: DeviceGuideController.Action) {
        guard let guide, !downloadingFirmware else { return }
        refreshGuide()
        guard guide.action == action else { return }
        switch action {
        case .retryService: retry(); refreshGuide()
        case .finish: guide.close()
        case .pair:
            if let id = inbox?.setupDevices?.first?.id { pair(deviceID: id) }
        case .install(let board): confirmFirmware(board, target: nil)
        case .download(let board):
            downloadFirmware(board, guide: guide)
        }
    }

    private func downloadFirmware(_ board: FirmwareBoard, guide: DeviceGuideController) {
        downloadingFirmware = true
        guide.downloading = true
        refreshGuide()
        redraw()
        Task {
            defer { downloadingFirmware = false; redraw() }
            do {
                let bundle = try package(board)
                if let repository = installation.repository, repository != UpdateRepository.smart.rawValue {
                    throw URLError(.badURL)
                }
                try await bundle.restore { file in
                    let path = try bundle.repairPath(file, revision: self.installation.revision)
                    return try await UpdateRepository.smart.fetch(path, accept: "*/*")
                }
                guide.downloaded(bundle.ready)
            } catch { guide.downloaded(false, failure: error as? UpdateFetchFailure) }
        }
    }

    private func canMigrate(_ board: WirelessBoardStatus) -> Bool {
        guard board.offersLegacyUpgrade, board.legacyUpgrade == "ready",
              let current = inbox?.boards?.first(where: { $0.id == board.id }),
              current.offersLegacyUpgrade, current.legacyUpgrade == "ready", current.fw == board.fw,
              guide?.attachmentID != nil, guide?.stage == .done else { return false }
        return firmwareTargetMatches(board.id, model: .passport)
    }

    private func canFlash(_ board: WirelessBoardStatus, model: FirmwareBoard) -> Bool {
        guard let current = inbox?.boards?.first(where: { $0.id == board.id }),
              current.usbUpdateSupported != false, current.model == model, let version = current.onlineFirmware, version == board.onlineFirmware,
              !UpdateCheck.newer(version, than: model.version) else { return false }
        return firmwareTargetMatches(board.id, model: model)
    }

    @objc private func updateFirmware(_ sender: NSMenuItem) {
        guard let board = selectedBoard(sender), let model = board.model else { return }
        if board.offersLegacyUpgrade { showGuide(); return }
        if updates.packageUpdate(for: model) != nil && updates.target(for: board) != nil {
            checkForUpdates()
            return
        }
        guard canFlash(board, model: model) else { return }
        confirmFirmware(model, target: board)
    }

    private func confirmFirmware(_ board: FirmwareBoard, target: WirelessBoardStatus?) {
        guard !deviceBusy, !installingUpdate,
              let inbox, inbox.canUpdateFirmware == true else { return }
        guard inbox.approvals.isEmpty else {
            showAlert(label("有待审批的请求", "Pending approvals"),
                      label("请处理审批后再更新固件。", "Finish the pending approvals before updating firmware."))
            return
        }

        let confirm = NSAlert()
        let name = target.map { $0.displayName(english: installation.language == "en", alias: deviceNames.name(for: $0.id)) }
        let migrating = target?.offersLegacyUpgrade == true
        let originalAttachment = guide?.attachmentID
        let destination = name ?? board.name
        confirm.messageText = label("为 \(destination) 刷写固件 \(board.version)？",
                                    "Flash firmware \(board.version) on \(destination)?")
        let usb = label("只用 USB 数据线连接这一台设备，写入时请保持连接。将使用安装包附带的固件。",
                        "Connect only this board with a USB data cable and leave it connected while writing. The bundled firmware will be used.")
        let setup: String
        switch board {
        case .waveshare:
            setup = label("刷写会替换板上的现有程序。找不到串口时，按住 BOOT/− 键接入 USB，再松开按键。",
                          "Flashing replaces the program on the board. If the port is missing, hold BOOT/− while connecting USB, then release it.")
        case .passport:
            setup = label("首次安装前请备份原固件。只有分区兼容的设备才会写入应用。",
                          "Back up the original firmware before your first installation. The app is written only when the partition layout is compatible.")
        }
        let migration = label("旧固件不支持 USB 验证。将通过已配对的蓝牙连接和芯片 ID 核对设备，只写入应用分区，保留配对和配置。重启后如设备提示配对，请在设备上确认。",
                              "We’ll check the paired Bluetooth connection and chip ID, then write only the application partition, preserving settings and pairing data. Confirm pairing on the device if prompted after restart.")
        let version = target?.onlineFirmware.map { $0 == board.version
            ? label("重新安装相同版本，功能不变。", "Reinstalling the same version. Features will stay the same.")
            : $0 + " → " + board.version }
        let changes = updates.notes.text(for: board, version: board.version, english: installation.language == "en")
        confirm.informativeText = [version, changes, usb, migrating ? migration : setup].compactMap { $0 }.joined(separator: "\n\n")
        confirm.alertStyle = .warning
        confirm.addButton(withTitle: label("取消", "Cancel"))
        confirm.addButton(withTitle: label("开始刷写", "Start flashing"))

        guard DialogDock.run(confirm) == .alertSecondButtonReturn else { return }
        let valid = target.map { migrating ? canMigrate($0) : canFlash($0, model: board) }
            ?? (guide?.action == .install(board) && self.inbox?.setupDevices?.isEmpty == true)
        let attachments = attachedEspressifIDs()
        guard valid, attachments.count == 1, (target != nil && !migrating) || originalAttachment == attachments.first, !deviceBusy, self.inbox?.approvals.isEmpty == true,
              self.inbox?.canUpdateFirmware == true else {
            showAlert(label("设备状态已变化", "Device state changed"),
                      label("请检查 USB 连接后重试。", "Check the USB connection and retry."))
            return
        }
        guard (try? package(board).ready) == true else {
            showAlert(label("固件包校验失败", "Firmware verification failed"),
                      label("请通过「添加设备」恢复固件包，或重新安装 Mac 服务。", "Restore the package in Add device or reinstall the Mac service."))
            return
        }
        runFirmwareUpdate(board, target: target)
        refreshGuide()
    }

    private func runFirmwareUpdate(_ board: FirmwareBoard, target: WirelessBoardStatus?) {
        var arguments = [installation.flashScript.path, "--board", board.rawValue, "--menu-update",
                         "--lang", installation.language]
        if let target {
            guard let version = target.onlineFirmware else {
                showAlert(label("未读到固件版本", "Firmware version unknown"),
                          label("请重新连接 USB 后重试。", "Reconnect USB and try again."))
                return
            }
            arguments += ["--device-id", target.id, "--expected-firmware", version]
            if target.offersLegacyUpgrade { arguments.append("--legacy-passport") }
        }
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("smartreminder-update-" + UUID().uuidString, isDirectory: true)
        let process = Process()
        let update = FirmwareUpdate(migrationID: target?.offersLegacyUpgrade == true ? target?.id : nil,
                                    targetID: target?.id, previous: target?.onlineFirmware,
                                    board: board, directory: directory, process: process)
        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: false,
                                                    attributes: [.posixPermissions: 0o700])
            try Data().write(to: update.logFile)
            let log = try FileHandle(forWritingTo: update.logFile)
            defer { try? log.close() }

            process.executableURL = URL(fileURLWithPath: "/bin/bash")
            process.arguments = arguments
            process.environment = installation.processEnvironment
            process.standardOutput = log
            process.standardError = log
            process.terminationHandler = { [weak self] completed in
                let code = completed.terminationStatus
                Task { @MainActor in self?.finishFirmwareUpdate(code) }
            }
            firmwareUpdate = update
            try process.run()
            redraw()
        } catch {
            firmwareUpdate = nil
            try? FileManager.default.removeItem(at: directory)
            showAlert(label("无法启动固件更新", "Could not start the firmware update"), error.localizedDescription)
            redraw()
        }
    }

    private func finishFirmwareUpdate(_ code: Int32) {
        guard let update = firmwareUpdate else { return }
        let details = update.latestLines.suffix(10).joined(separator: "\n")
        firmwareUpdate = nil
        try? FileManager.default.removeItem(at: update.directory)
        if code == 0, let id = update.targetID {
            verifyingFirmware = FirmwareVerification(id: id, model: update.board, previous: update.previous,
                                                     deadline: Date().addingTimeInterval(45))
        }
        refresh()
        redraw()
        if code == 0 {
            if let guide { guide.flashed(migrationID: update.migrationID); return }
            if verifyingFirmware != nil { return }
            showAlert(label("固件已写入，等待重启", "Firmware written. Waiting for restart"),
                      label("\(update.board.name) 正在重启。首次安装请保持 USB 连接，按设备提示确认配对。",
                            "\(update.board.name) is restarting. For a first installation, keep USB connected and confirm pairing on the device."))
        } else {
            showAlert(label("固件更新失败", "Firmware update failed"), details)
        }
    }

    private func checkFirmwareRestart() {
        guard let pending = verifyingFirmware, !trackingMenu, NSApp.modalWindow == nil,
              inbox?.approvals.isEmpty != false else { return }
        let result = pending.result(devices: inbox?.setupDevices, now: Date())
        guard result != .waiting else { return }
        verifyingFirmware = nil
        let model = pending.model
        let target = model.name + "  " + model.version
        if result == .timedOut {
            showAlert(label("固件已写入，尚未确认版本", "Firmware written. Version unconfirmed"),
                      target + "\n\n" + label("请重新连接原设备的 USB 数据线，完成配对，再从「设备」菜单选择「检查设备固件」核对版本。请勿直接重复刷写。",
                                               "Reconnect the original board by USB, finish pairing and choose Devices → Check device firmware. Check the version before flashing again."), activate: false)
            return
        }
        let version = pending.previous.map { $0 + " → " + model.version } ?? model.version
        let changes = updates.notes.text(for: model, version: model.version, english: installation.language == "en")
        let next = label("请从「设置」发送测试通知，在设备上确认。", "Send a test notification from Settings and check the device.")
        showAlert(label("已确认固件版本", "Firmware version verified"),
                  [model.name + "  " + version, changes, next].compactMap { $0 }.joined(separator: "\n\n"), activate: false)
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        // Finish the reopen event before popUp enters its menu tracking loop.
        // The status item can be hidden when the menu bar is crowded.
        let point = NSEvent.mouseLocation
        let preferBell = !DialogDock.keepVisible && item.button?.window?.occlusionState.contains(.visible) != true
        reopen(preferBell: preferBell) { menu in
            DispatchQueue.main.async { [weak self] in
                guard let self, !trackingMenu, NSApp.modalWindow == nil else { return }
                menu.popUp(positioning: nil, at: point, in: nil)
            }
        }
        return false
    }

    private func reopen(preferBell: Bool, showBell: (NSMenu) -> Void) {
        if let modal = NSApp.modalWindow {
            modal.makeKeyAndOrderFront(nil)
        } else if let desktop {
            DialogDock.reveal(desktop.window)
            updateInboxToggle(in: menu)
        } else if !trackingMenu {
            if preferBell { showBell(menu) }
            else { openInbox() }
        }
    }

    // Process at most one verified attachment at a time. Keep other boards
    // queued while approvals, pairing, an upgrade or another form is open.
    private func nextUSBWifiOffer() -> SetupDevice? {
        guard let inbox, let setup = inbox.setupDevices else { return nil }
        shownUSBWifiOffers = shownUSBWifiOffers.filter { id, _ in setup.contains { $0.id == id } }
        guard inbox.approvals.isEmpty, !deviceBusy, !trackingMenu, !installingUpdate,
              guide == nil, NSApp.modalWindow == nil, InformationWindow.open.isEmpty,
              desktop?.contains(wifiSettings?.window) != true
        else { return nil }
        return setup.first { device in
            guard let offer = device.wifiOffer, !offer.isEmpty, shownUSBWifiOffers[device.id] != offer,
                  device.phase == "paired", setup.filter({ $0.id == device.id }).count == 1,
                  let board = inbox.boards?.first(where: { $0.id == device.id }),
                  board.usb, board.model?.rawValue == device.board, board.needsPairing != true,
                  board.wifiSupported != false, board.wifiChecking != true, board.wifiEnabled != false,
                  board.wifiService != true, board.transport != "wifi" else { return false }
            return true
        }
    }

    private func presentUSBWifiOfferIfReady() {
        guard !serviceNeedsStartup, let device = nextUSBWifiOffer(), let offer = device.wifiOffer else { return }
        shownUSBWifiOffers[device.id] = offer
        presentWifiSettings(deviceID: device.id, optionalBackup: true, usbOffer: offer)
    }

    @objc private func showWifiSettings() {
        if !deviceBusy && !installingUpdate { presentWifiSettings() }
    }

    private func presentWifiSettings(deviceID: String? = nil, optionalBackup: Bool = false,
                                     manualPairing: Bool = false, deviceSync: Bool = false, usbOffer: String? = nil) {
        guide?.close()
        if wifiSettings == nil, let helper = Bundle.main.executableURL {
            wifiSettings = WifiSettingsController(endpoint: installation.endpoint,
                tokenFile: installation.stateDirectory.appendingPathComponent("menu-setup.token"),
                helper: helper, language: installation.language)
        }
        wifiSettings?.deviceName = { [weak self] in self?.deviceNames.name(for: $0) }
        if let deviceID { wifiSettings?.selectDevice(deviceID, optionalBackup: optionalBackup, manualPairing: manualPairing, deviceSync: deviceSync, usbOffer: usbOffer) }
        wifiSettings?.onPageSize = { [weak self] source, size in self?.desktop?.resize(source, to: size) }
        wifiSettings?.onCheckFirmware = { [weak self] in self?.checkDeviceFirmware() }
        if let window = wifiSettings?.window { DialogDock.present(window, activate: usbOffer == nil) }
        wifiSettings?.beginPresentation()

        // Request in the visible app, not only in a background helper. macOS may
        // defer the latter when the app's authorization has not been established.
        if usbOffer == nil && wifiLocationManager.authorizationStatus == .notDetermined {
            wifiLocationManager.requestWhenInUseAuthorization()
        } else if manualPairing && wifiLocationManager.authorizationStatus == .denied {
            wifiSettings?.openLocationSettings()
        }
    }

    private func checkPairingBluetooth() async {
        // The daemon owns BLE discovery. Only request consent in the foreground
        // if macOS has not resolved it for this app yet. Never start a second scan.
        if CBManager.authorization == .notDetermined {
            let manager = CBCentralManager(delegate: nil, queue: .main,
                options: [CBCentralManagerOptionShowPowerAlertKey: false])
            for _ in 0..<120 where CBManager.authorization == .notDetermined {
                try? await Task.sleep(nanoseconds: 250_000_000)
            }
            withExtendedLifetime(manager) {}
        }
        if CBManager.authorization == .denied,
           let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Bluetooth") {
            NSWorkspace.shared.open(url)
        }
    }

    private func pair(deviceID: String) {
        guard !pairing, firmwareUpdate == nil else { return }
        pairingOperation = .pair
        redraw()
        Task {
            defer { pairingOperation = nil; redraw(); refresh() }
            do {
                let body = try JSONEncoder().encode(["deviceId": deviceID])
                let result: Pairing = try await request("pair", method: "POST", body: body, timeout: 250)
                if let id = result.deviceId, id == deviceID {
                    if result.bluetoothPaired == true { await checkPairingBluetooth() }
                    if result.wifi?.error == "wifi-deferred" {
                        showAlert(label("设备已配对", "Device paired"),
                                  label("网络已暂存，请在重启前打开设备 Wi-Fi，验证成功后会自动保存。",
                                        "Turn on the board’s Wi-Fi before restarting. It will save the pending network after verification."))
                        return
                    }
                    if result.bluetoothPaired == true && result.wifi != nil && result.wifi?.error != "wifi-unsupported" {
                        if guide == nil && result.wifi?.ok == false && result.wifi?.error != "device-disconnected" {
                            presentWifiSettings(deviceID: id, optionalBackup: true, manualPairing: true)
                        }
                        return
                    }
                    let text: String
                    if result.wifi?.ok == true {
                        text = label("Wi-Fi 已同步。请等设备显示 Wi-Fi 已连接后拔掉 USB。",
                                     "Wi-Fi settings saved. Wait for Wi-Fi to connect before unplugging USB.")
                    } else if let wifi = result.wifi, wifi.error != "wifi-unsupported" {
                        presentWifiSettings(deviceID: id, manualPairing: true)
                        return
                    } else {
                        text = result.bluetoothPaired == true
                            ? label("蓝牙已配对。连接稳定后可拔掉 USB。", "Bluetooth paired. Unplug USB after it connects.") : id
                    }
                    showAlert(label("配对完成", "Device paired"), text)
                } else { showPairingError(result.error) }
            } catch { showPairingError(nil) }
        }
    }

    private func showPairingError(_ error: String?) {
        let message: String
        switch error {
        case "device-disconnected":
            message = label("请重新接入所选设备的 USB 数据线。", "Reconnect the selected device by USB.")
        case "no-usb", "multiple-usb":
            showGuide()
            return
        case "mac-limit":
            message = label("已保存 4 台电脑。请在设备「设置 → 电脑」选中不用的电脑，再选「移除电脑」。",
                            "Four Macs are saved. Select an unused Mac in Settings → Mac, then choose Forget Mac.")
        case "mac-standby":
            message = label("请先处理设备上的请求，再在「设置 → 电脑」选择本机或自动。",
                            "Finish any request on the board, then select this Mac or Auto in Settings → Mac.")
        case "pairing-in-progress":
            message = label("已有配对正在进行，请在设备上确认。", "Pairing is already in progress. Confirm on the device.")
        case "approval-pending":
            message = label("请先处理当前审批，再配对新设备。", "Resolve the pending approvals before pairing.")
        case "bluetooth-pairing-not-saved":
            message = label("未能验证设备保存的新配对。请保持 USB 连接并重新配对。", "Could not verify the new pairing. Keep USB connected and pair again.")
        case "timeout", "deny":
            message = label("请在设备屏幕上确认配对后重试。", "Try again and confirm the pairing prompt on the device.")
        default:
            message = label("请检查设备和 USB 连接后重试。", "Check the device and USB connection, then try again.")
        }
        showAlert(label("配对未完成", "Pairing incomplete"), message)
    }

    private func showAlert(_ title: String, _ message: String, activate: Bool = true) {
        let alert = NSAlert()
        alert.messageText = title
        alert.informativeText = message
        alert.addButton(withTitle: label("好", "OK"))
        InformationWindow.show(alert, activate: activate)
    }
}

// Optional read-only macOS EAP session API. Missing/changed API fails closed.
private func enterpriseSession(_ interface: String, authenticated: Bool = true) -> [String: Any]? {
    guard let handle = dlopen("/System/Library/PrivateFrameworks/EAP8021X.framework/EAP8021X", RTLD_LAZY) else { return nil }
    defer { dlclose(handle) }
    typealias CopyStatus = @convention(c) (UnsafePointer<CChar>, UnsafeMutablePointer<Int32>, UnsafeMutablePointer<Unmanaged<CFDictionary>?>) -> Int32
    guard let symbol = dlsym(handle, "EAPOLControlCopyStateAndStatus") else { return nil }
    let copy = unsafeBitCast(symbol, to: CopyStatus.self)
    var state: Int32 = 0
    var result: Unmanaged<CFDictionary>?
    guard copy(interface, &state, &result) == 0, let value = result?.takeRetainedValue() as? [String: Any] else { return nil }
    if authenticated && (state != 2 || value["ClientStatus"] as? Int != 0 || value["SupplicantState"] as? Int != 4) { return nil }
    return value
}

@MainActor
private func enterpriseCredentials(_ interface: CWInterface, ssid: String, allowPrompt: Bool = true, allowMissing: Bool = false) -> [String: Any] {
    guard let name = interface.interfaceName, let bytes = ssid.data(using: .utf8) else { return ["ssid": ssid, "auth": "wpa2-enterprise", "phase": "login-required"] }
    let snapshot = interface.ssid() == ssid ? enterpriseSession(name, authenticated: false) : nil
    let session = interface.ssid() == ssid ? enterpriseSession(name) : nil
    let extra = session?["AdditionalProperties"] as? [String: Any]
    let supported = session?["EAPType"] as? Int == 25 && extra?["InnerEAPType"] as? Int == 26
    if session != nil && !supported { return ["ssid": ssid, "auth": "wpa2-enterprise", "phase": "unsupported-auth"] }
    let chain = extra?["TLSServerCertificateChain"] as? [Data]
    var username: NSString?
    var password: NSString?
    for domain: CWKeychainDomain in [.user, .system] {
        let status = CWKeychainFindWiFiEAPUsernameAndPassword(domain, bytes, &username, &password)
        if status == errSecUserCanceled || status == errSecAuthFailed { break }
        if status == errSecSuccess, username != nil, password != nil { break }
    }
    var account = username as String? ?? ""
    var secret = password as String? ?? ""
    guard let chain, chain.count >= 2, let leaf = chain.first, let root = chain.last,
          SecCertificateCreateWithData(nil, leaf as CFData) != nil,
          SecCertificateCreateWithData(nil, root as CFData) != nil else {
        let code = snapshot?["ClientStatus"] as? Int ?? 0
        let waiting = session != nil || [6, 10, 11, 14].contains(code)
        let phase = [12, 13].contains(code) ? "certificate-invalid" : waiting ? "certificate-pending" : "login-required"
        if allowMissing {
            return ["ssid": ssid, "auth": "wpa2-enterprise", "phase": phase, "trustVerified": false,
                "eap": ["method": "peap-mschapv2", "username": account, "identity": account, "password": secret]]
        }
        return ["error": waiting ? "wifi-server-certificate-pending" : "wifi-login-required"]
    }
    if allowPrompt && (account.isEmpty || secret.isEmpty) {
        let alert = NSAlert()
        alert.messageText = "公司 Wi-Fi 配网 / Enterprise Wi-Fi setup"
        alert.informativeText = "系统未提供此网络的账号密码。请输入用于 \(ssid) 的 Wi-Fi 账号密码；仅通过 USB 或加密蓝牙同步到已配对的设备，不保存到主机配置。\nEnter the Wi-Fi account for this network. It is sent only to the paired device over USB or encrypted Bluetooth."
        alert.addButton(withTitle: "同步 / Sync")
        alert.addButton(withTitle: "取消 / Cancel")
        let view = NSView(frame: NSRect(x: 0, y: 0, width: 340, height: 68))
        let user = NSTextField(frame: NSRect(x: 0, y: 38, width: 340, height: 24))
        user.placeholderString = "Wi-Fi 用户名 / Username"; user.stringValue = account
        let pass = NSSecureTextField(frame: NSRect(x: 0, y: 0, width: 340, height: 24))
        pass.placeholderString = "Wi-Fi 密码 / Password"
        view.addSubview(user); view.addSubview(pass); alert.accessoryView = view

        guard DialogDock.run(alert) == .alertFirstButtonReturn else { return ["error": "wifi-user-cancelled"] }
        account = user.stringValue; secret = pass.stringValue
    }
    guard allowMissing || (!account.isEmpty && !secret.isEmpty) else { return ["error": "wifi-enterprise-credentials-unavailable"] }
    // Recheck the association before returning credentials for this network.
    guard interface.ssid() == ssid, let current = enterpriseSession(name),
          let currentExtra = current["AdditionalProperties"] as? [String: Any],
          (currentExtra["TLSServerCertificateChain"] as? [Data])?.first == leaf else { return ["error": "wifi-network-changed"] }
    let pem = "-----BEGIN CERTIFICATE-----\n" + root.base64EncodedString(options: [.lineLength64Characters, .endLineWithLineFeed]) + "\n-----END CERTIFICATE-----\n"
    let pin = SHA256.hash(data: leaf).map { String(format: "%02x", $0) }.joined()
    return ["ssid": ssid, "auth": "wpa2-enterprise", "trustVerified": true, "eap": ["method": "peap-mschapv2", "identity": account,
        "username": account, "password": secret, "caPem": pem, "serverSha256": pin],
        "unixTime": Int(Date().timeIntervalSince1970)]
}

private func wifiFamily(_ ssid: String) -> String {
    ssid.lowercased().replacingOccurrences(of: "[-_ .]*(?:2\\.?4|5|6)g(?:hz)?$", with: "", options: .regularExpression)
}

// SSIDs are byte strings. A similar name or a different authentication type
// must not cause the setup window to load credentials for another network.
private func matchesCurrentWifi(_ name: String?, current: String, compatible: Bool) -> Bool {
    guard let name, !current.isEmpty, compatible else { return false }
    return name.utf8.elementsEqual(current.utf8)
}

// CoreWLAN may report the negotiated protocol for the current association
// and a transition mode for the AP. Match only when both support that protocol.
private func supportsCurrentWifi(_ current: CWSecurity, supports: (CWSecurity) -> Bool) -> Bool {
    guard current != .unknown else { return false }
    if supports(current) { return true }
    switch current {
    case .wpa3Personal, .wpa2Personal: return supports(.wpa3Transition)
    case .wpa3Transition: return supports(.wpa3Personal)
    default: return false
    }
}

// An SSID may be identical to any helper flag. Consume the target value
// before deciding which mode to run or whether Keychain may show a prompt.
private func wifiProbeOptions(_ arguments: [String]) -> (flags: Set<String>, target: String?) {
    var flags = Set<String>()
    var target: String?
    var tokens = arguments.makeIterator()
    while let token = tokens.next() {
        if token == "--wifi-target" { target = tokens.next() ?? "" }
        else { flags.insert(token) }
    }
    return (flags, target)
}

@MainActor
private final class WifiNetworkProbe: NSObject, CLLocationManagerDelegate {
    private let manager = CLLocationManager()
    private func output(_ value: [String: Any]) -> Never {
        guard let data = try? JSONSerialization.data(withJSONObject: value) else { exit(2) }
        FileHandle.standardOutput.write(data); exit(0)
    }
    func run(flags args: Set<String>, target requested: String?) -> Never {
        // CoreWLAN/Keychain can block inside macOS. This independent watchdog also
        // covers synchronous calls so callers always receive a bounded result.
        let allowKeychain = args.contains("--wifi-allow-keychain") && requested?.isEmpty == false
        DispatchQueue.global().asyncAfter(deadline: .now() + (allowKeychain ? 115 : 25)) {
            FileHandle.standardOutput.write(Data("{\"phase\":\"read-timeout\"}".utf8)); exit(0)
        }
        let profile = args.contains("--wifi-form-profile")
        if profile && !allowKeychain { SecKeychainSetUserInteractionAllowed(false) }
        manager.delegate = self
        // A new helper may briefly see .notDetermined before locationd returns
        // an existing grant. Profile reads may wait for it but must never prompt.
        if !profile && manager.authorizationStatus == .notDetermined { manager.requestWhenInUseAuthorization() }
        let deadline = Date().addingTimeInterval(profile ? 2 : 12)
        while Date() < deadline {
            switch manager.authorizationStatus {
            case .authorizedAlways, .authorizedWhenInUse:
                guard let interface = CWWiFiClient.shared().interface(), interface.powerOn() else { output(["phase": "wifi-unavailable"]) }
                let current = interface.ssid() ?? ""
                if args.contains("--wifi-ssid") { output(["ssid": current]) }
                if args.contains("--wifi-state") { output(["ssid": current, "channel": interface.wlanChannel()?.channelNumber ?? 0]) }
                let networks = (try? interface.scanForNetworks(withSSID: nil, includeHidden: true)) ?? []
                let available = networks.filter { $0.wlanChannel?.channelBand == .band2GHz && $0.ssid?.isEmpty == false }
                let list: [[String: Any]] = available.map { network in
                    ["name": network.ssid ?? "", "channel": network.wlanChannel?.channelNumber ?? 0,
                     "enterprise": network.supportsSecurity(.wpa2Enterprise) || network.supportsSecurity(.wpaEnterprise) || network.supportsSecurity(.wpa3Enterprise)]
                }
                let currentChannel = interface.wlanChannel()?.channelNumber ?? 0
                var radio: [String: Any] = ["currentSSID": current, "currentChannel": currentChannel, "currentBand": interface.wlanChannel()?.channelBand.rawValue ?? 0, "networks": list]
                if args.contains("--wifi-radio") {
                    radio["country"] = interface.countryCode() ?? ""
                    radio["currentSecurity"] = interface.security().rawValue
                    radio["sameNameSecurity"] = available.filter { $0.ssid?.utf8.elementsEqual(current.utf8) == true }.map { network in
                        [CWSecurity.none, .wpa2Personal, .wpa3Personal, .wpa3Transition, .wpa2Enterprise, .wpa3Enterprise]
                            .filter { network.supportsSecurity($0) }.map { $0.rawValue }
                    }
                    output(radio)
                }
                let target = requested?.isEmpty == false ? requested! : current
                let automatic = requested?.isEmpty != false && !current.isEmpty
                let autoHighBand = automatic && interface.wlanChannel()?.channelBand != .band2GHz
                let currentOnly = profile && args.contains("--wifi-current-only")
                let security = interface.security()
                let selected = available.first { network in
                    guard network.ssid?.utf8.elementsEqual(target.utf8) == true else { return false }
                    if autoHighBand && !(profile && args.contains("--wifi-prefer-current")) { return false }
                    if !currentOnly && !automatic { return true }
                    return matchesCurrentWifi(network.ssid, current: current,
                        compatible: supportsCurrentWifi(security) { network.supportsSecurity($0) })
                }
                if currentOnly && (selected == nil || security == .none || !current.utf8.elementsEqual(target.utf8)) {
                    output(["phase": "choose-network", "networks": list])
                }
                if autoHighBand && selected == nil {
                    radio["ssid"] = ""
                    radio["phase"] = available.contains(where: { $0.ssid == current }) ? "choose-network" : "unsupported-band"
                    radio["error"] = "wifi-select-24ghz"
                    output(radio)
                }
                guard !target.isEmpty, target.utf8.count <= 32, !target.contains("\0") else {
                    output(["phase": "choose-network", "networks": list])
                }
                if selected == nil {
                    let observedHighBand = networks.contains { $0.ssid == target && $0.wlanChannel?.channelBand != .band2GHz }
                    let highBand = observedHighBand || (target == current && interface.wlanChannel()?.channelBand != .band2GHz && currentChannel > 0)
                    radio["ssid"] = target
                    radio["phase"] = highBand ? "unsupported-band" : "network-not-found"
                    radio["error"] = highBand ? "wifi-unsupported-band" : "wifi-network-not-found"
                    output(radio)
                }
                let sameFamily = !current.isEmpty && wifiFamily(current) == wifiFamily(target)
                let currentEnterprise = [.wpaEnterprise, .wpa2Enterprise, .enterprise, .wpa3Enterprise].contains(interface.security())
                let enterprise = selected.map { $0.supportsSecurity(.wpa2Enterprise) || $0.supportsSecurity(.wpaEnterprise) || $0.supportsSecurity(.wpa3Enterprise) } ?? (sameFamily && currentEnterprise)
                var result: [String: Any]
                if currentOnly && enterprise { output(["phase": "choose-network", "networks": list]) }
                if enterprise {
                    let source = sameFamily && currentEnterprise ? current : target
                    result = enterpriseCredentials(interface, ssid: source, allowPrompt: !profile, allowMissing: profile)
                    if let error = result["error"] as? String {
                        result["auth"] = "wpa2-enterprise"
                        result["phase"] = error == "wifi-network-changed" ? "login-required" : "permissions-required"
                    }
                    result["ssid"] = target
                } else {
                    var password: NSString?
                    let open = selected?.supportsSecurity(.none) == true
                    if !open {
                        for domain: CWKeychainDomain in [.user, .system] {
                            let status = CWKeychainFindWiFiPassword(domain, Data(target.utf8), &password)
                            if status == errSecSuccess || status == errSecUserCanceled || status == errSecAuthFailed { break }
                        }
                    }
                    result = ["ssid": target, "pass": password as String? ?? "", "passwordKnown": password != nil || open,
                              "security": open ? "open" : "personal"]
                    if password == nil && !open && !profile { result["error"] = "wifi-password-unavailable" }
                }
                // Successful scans need the same association fields as failures.
                // Never return credentials for a network left during the scan.
                let latest = interface.ssid() ?? ""
                if !latest.utf8.elementsEqual(current.utf8) || ((automatic || currentOnly) && interface.security() != security) {
                    output(["currentSSID": latest, "phase": "choose-network", "error": "wifi-network-changed"])
                }
                result["currentSSID"] = latest
                result["currentChannel"] = currentChannel
                result["networks"] = list
                if selected == nil { result["phase"] = "network-not-found" }
                if let country = interface.countryCode(), country.count == 2, country.allSatisfy({ $0.isASCII && $0.isUppercase }) { result["country"] = country }
                output(result)
            case .denied, .restricted: output(["phase": "permissions-required"])
            default: break
            }
            RunLoop.current.run(until: Date().addingTimeInterval(0.1))
        }
        output(["phase": "permissions-required"])
    }
}

@main
private struct SmartReminderApp {
    @MainActor static func main() {
        // Keep the one-shot login agent independent of AppKit, service startup
        // and the other login items. Never open or terminate a desktop client here.
        if CommandLine.arguments.dropFirst().contains("--prepare-codex-login") {
            guard let installation = Installation.bundled(), installation.usesDefaultStateDirectory,
                  installation.savedCodexSync, SMAppService.mainApp.status == .enabled else { return }
            do {
                exit(try CodexLogin.prepare(node: installation.node, script: installation.codexSetup,
                                            environment: installation.processEnvironment))
            } catch { NSLog("SmartReminder could not prepare Codex at login: %@", error.localizedDescription); exit(1) }
        }
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        let options = wifiProbeOptions(Array(CommandLine.arguments.dropFirst()))
        if !options.flags.isDisjoint(with: ["--wifi-state", "--wifi-ssid", "--wifi-credentials", "--wifi-radio", "--wifi-form-profile"]) {
            let probe = WifiNetworkProbe()
            withExtendedLifetime(probe) { probe.run(flags: options.flags, target: options.target) }
        }
        guard let installation = Installation.bundled() else {
            let error = NSAlert()
            error.messageText = "SmartReminder installation is incomplete."
            DialogDock.run(error)
            exit(1)
        }
        if options.flags.contains("--unregister-login") {
            var failed = false
            if installation.usesDefaultStateDirectory {
                do { try CodexLogin.reconcile(launchAtLogin: false, desktopSync: false) }
                catch { failed = true }
            }
            let service = SMAppService.mainApp
            if service.status == .enabled || service.status == .requiresApproval {
                do { try service.unregister() } catch { failed = true }
            }
            if failed { exit(1) }
            try? FileManager.default.removeItem(at: installation.loginItemMarker)
            return
        }
        let menuBar = MenuBar(installation: installation)
        app.delegate = menuBar
        withExtendedLifetime(menuBar) { app.run() }
    }
}
