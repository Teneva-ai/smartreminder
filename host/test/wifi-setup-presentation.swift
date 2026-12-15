import AppKit
@main
struct WifiSetupPresentationTest {
    @MainActor static func main() {
        precondition(WifiSetupPresentation.boardName("waveshare-amoled-2.16", english: false) == "微雪")
        precondition(WifiSetupPresentation.boardName("waveshare-amoled-2.16", english: true) == "Waveshare")
        precondition(WifiSetupPresentation.boardName("folotoy-passport", english: true) == "AI Passport")
        precondition(WifiSetupPresentation.boardName(nil, english: false) == nil)
        precondition(!WifiSetupPresentation.showDock(modal: false, visible: false, minimized: false))
        precondition(WifiSetupPresentation.showDock(modal: true, visible: false, minimized: false))
        precondition(WifiSetupPresentation.showDock(modal: false, visible: true, minimized: false))
        precondition(WifiSetupPresentation.showDock(modal: false, visible: false, minimized: true))

        var consent = PairingKeychain()
        func begin(_ id: String = "board", _ name: String = "Home", _ phase: String = "credentials-required",
                   attached: Bool = true, edited: Set<String> = []) -> Bool {
            consent.begin(id: id, ssid: name, phase: phase, attached: attached, edited: edited)
        }
        precondition(!begin())
        consent = PairingKeychain(deviceID: "board")
        precondition(!begin("other"))
        precondition(!begin("board", ""))
        precondition(!begin(attached: false))
        precondition(!begin(edited: ["password"]))
        precondition(!begin("board", "Home", "permissions-required"))
        precondition(begin())
        precondition(!begin())
        precondition(!begin("board", "Office", "certificate-pending"))
        precondition(begin("board", "Office"))
        precondition(!begin("board", "Office"))
        // A missing backup is offered once during enrollment, never on ordinary reconnects.
        precondition(WifiSetupPresentation.shouldPresent(bluetooth: true, enrollment: true, attached: true))
        precondition(!WifiSetupPresentation.shouldPresent(bluetooth: true, enrollment: false, attached: true))
        precondition(!WifiSetupPresentation.shouldPresent(bluetooth: true, enrollment: true, attached: false))
        precondition(WifiSetupPresentation.shouldPresent(bluetooth: false, enrollment: false, attached: true))
        precondition(!WifiSetupPresentation.shouldPresent(bluetooth: true, enrollment: true, attached: true, saved: true))
        precondition(!WifiSetupPresentation.shouldPresent(bluetooth: false, enrollment: false, attached: true, usingWifi: true))
        precondition(!WifiSetupPresentation.shouldPresent(bluetooth: false, enrollment: false, attached: false))
        precondition(WifiSetupPresentation.backupReady(bluetooth: true, saved: true))
        precondition(!WifiSetupPresentation.backupReady(bluetooth: false, saved: true))
        precondition(!WifiSetupPresentation.backupReady(bluetooth: true, saved: false))
        // A live authenticated service is complete even if account/certificate
        // discovery has not finished or a previous setup step said to sign in.
        precondition(WifiSetupPresentation.mode(serviceConnected: true, hasConnected: false, editing: false) == .connected)
        precondition(WifiSetupPresentation.mode(serviceConnected: true, hasConnected: true, editing: false) == .connected)
        // A temporary loss after success should reconnect, not restart onboarding.
        precondition(WifiSetupPresentation.mode(serviceConnected: false, hasConnected: true, editing: false) == .reconnecting)
        for optional in [false, true] {
            for mode in [WifiSetupViewMode.configuration, .connected, .reconnecting] {
                precondition(mode.dismissAction(optionalBackup: optional, saving: true, waiting: false) == .disabled)
                precondition(mode.dismissAction(optionalBackup: optional, saving: false, waiting: true) == .disabled)
            }
            precondition(WifiSetupViewMode.reconnecting.dismissAction(optionalBackup: optional, saving: false, waiting: false) == .disabled)
            precondition(WifiSetupViewMode.connected.dismissAction(optionalBackup: optional, saving: false, waiting: false) == .done)
            precondition(WifiSetupViewMode.configuration.dismissAction(optionalBackup: optional, saving: false, waiting: false) == (optional ? .skip : .disabled))
        }
        // Only an explicit edit reopens the setup flow while the old link is healthy.
        precondition(WifiSetupPresentation.mode(serviceConnected: true, hasConnected: true, editing: true) == .configuration)
        precondition(WifiSetupPresentation.mode(serviceConnected: false, hasConnected: false, editing: false) == .configuration)
        if CommandLine.arguments.contains("--appkit") { checkButtons() }
        print("Wi-Fi completion/reconnect/edit presentation checks passed")
    }

    // Requires a WindowServer session. Keep the window off screen.
    @MainActor static func checkButtons() {
        NSApplication.shared.setActivationPolicy(.prohibited)
        let window = NSWindow(contentRect: .zero, styleMask: [.titled], backing: .buffered, defer: true)
        let done = NSButton(), save = NSButton()
        window.contentView?.addSubview(done)
        window.contentView?.addSubview(save)
        for action in [WifiDismissAction.done, .cancelChange, .done, .disabled, .done, .skip, .disabled] {
            action.apply(to: done, save: save, window: window, allowSaveKey: action == .skip)
            precondition(done.isEnabled == (action != .disabled))
            precondition(done.keyEquivalent == (action == .done ? "\r" : action == .cancelChange ? "\u{1b}" : ""))
            precondition(save.keyEquivalent == (action == .skip ? "\r" : ""))
            precondition((window.defaultButtonCell === done.cell) == (action == .done))
        }
        print("AppKit default button and Return checks passed")
    }
}
