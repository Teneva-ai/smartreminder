import Foundation
import ServiceManagement

protocol CodexLoginService {
    var status: SMAppService.Status { get }
    func register() throws
    func unregister() throws
}

extension SMAppService: CodexLoginService {}

/// The main login item can start well after macOS reopens desktop windows.
/// This one-shot agent only prepares the saved CLI path in the GUI session.
enum CodexLogin {
    static let agent = SMAppService.agent(plistName: "io.github.popomars.agentreminder.codex-login.plist")

    @discardableResult
    static func reconcile(launchAtLogin: Bool, desktopSync: Bool,
                          service: CodexLoginService = agent) throws -> SMAppService.Status {
        let status = service.status
        if launchAtLogin && desktopSync {
            // Never try to override a decision in System Settings.
            if status == .notRegistered || status == .notFound { try service.register() }
        } else if status == .enabled || status == .requiresApproval {
            try service.unregister()
        }
        return service.status
    }

    static func prepare(node: String, script: URL, environment: [String: String]) throws -> Int32 {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: node)
        process.arguments = [script.path, "prepare-login"]
        process.environment = environment
        try process.run()
        process.waitUntilExit()
        return process.terminationStatus
    }
}
