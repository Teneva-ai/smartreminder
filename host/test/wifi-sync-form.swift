
// Compiled in the same file as WiFiSettings.swift. Run the production AppKit
// controller off screen against an isolated loopback service with no Keychain.
extension WifiSettingsController {
    private func waitForForm(_ mode: String, until ready: () -> Bool) async throws {
        for _ in 0..<100 {
            if ready() { return }
            try await Task.sleep(nanoseconds: 20_000_000)
        }
        precondition(ready(), "Wi-Fi form did not settle: \(mode)")
    }

    func exerciseOffer(_ mode: String, id: String) async throws {
        var checked = false
        onCheckFirmware = { checked = true }
        selectDevice(id, optionalBackup: true, manualPairing: false, usbOffer: "fixture-offer")
        let panel = window!
        panel.alphaValue = 0
        panel.orderBack(nil)
        defer { panel.close() }
        await refresh()
        if ["detached", "expired", "off", "connected"].contains(mode) {
            precondition(!panel.isVisible && password.stringValue.isEmpty, mode)
            return
        }
        await refresh()
        precondition(panel.isVisible && pendingConnect == nil && !saving && ids == [id], mode)
        precondition(doneButton.isEnabled && doneButton.title == text("跳过", "Skip"))
        precondition(doneButton.keyEquivalent == "\u{1b}")
        precondition(firmwareButton.isHidden == (mode != "legacy"))
        if mode == "legacy" {
            checkFirmware()
            precondition(checked && !panel.isVisible)
            return
        }
        if mode == "choose" {
            precondition(network.stringValue.isEmpty && password.stringValue.isEmpty)
            showNetworks(["Example"], selected: "Example")
            comboBoxSelectionDidChange(Notification(name: NSComboBox.selectionDidChangeNotification))
            try await waitForForm(mode) { !preparing && profilePhase == "ready" }
            await refresh()
            precondition(pendingConnect == nil && !saving)
        }
        if ["skip", "choose"].contains(mode) {
            finish()
            precondition(!panel.isVisible && password.stringValue.isEmpty, mode)
            return
        }
        precondition(saveButton.isEnabled && saveButton.title == text("同步", "Sync"), mode)
        precondition(password.stringValue.isEmpty == (mode != "confirm"), mode)
        save()
        // save() clears saving before its status refresh completes. Calling
        // refresh() while that request is in flight would return immediately.
        try await waitForForm(mode) {
            !preparing && !saving && !refreshing && !awaitingConnection && pendingConnect == nil
        }
        await refresh()
        precondition(password.stringValue.isEmpty && pendingConnect == nil, mode)
        precondition(hasConnected == ["confirm", "keychain"].contains(mode), mode)
    }

    func exerciseSync(_ mode: String, id: String) async throws {
        let sync = mode != "reconnect"
        selectDevice(id, optionalBackup: true, manualPairing: false, deviceSync: sync)
        let panel = window!
        panel.alphaValue = 0
        panel.orderBack(nil)
        defer { panel.close() }
        precondition(panel.isVisible)
        await refresh()
        try await waitForForm(mode) { !preparing && !saving && !refreshing }
        // Poll as the real window does. A declined request must not retry consent.
        await refresh()
        if mode != "allow" {
            precondition(password.stringValue.isEmpty, mode)
            precondition(network.stringValue == "Example", mode)
        }
    }
}

@main
struct WifiSyncFormTest {
    @MainActor static func main() async throws {
        NSApplication.shared.setActivationPolicy(.prohibited)
        let args = CommandLine.arguments
        let root = URL(string: args[1])!
        let token = URL(fileURLWithPath: args[2])
        for mode in ["skip", "legacy", "confirm", "keychain", "denied", "switched", "detached", "connected", "expired", "off", "choose"] {
            let endpoint = root.appendingPathComponent("offer").appendingPathComponent(mode)
            let controller = WifiSettingsController(endpoint: endpoint, tokenFile: token,
                helper: URL(fileURLWithPath: "/dev/null"), language: mode == "confirm" ? "zh" : "en")
            try await controller.exerciseOffer(mode, id: "AABBCCDDEEFF")
        }
        for kind in ["usb", "ble"] {
            for mode in ["allow", "deny", "changed", "reconnect"] {
                let endpoint = root.appendingPathComponent(kind).appendingPathComponent(mode)
                let controller = WifiSettingsController(endpoint: endpoint, tokenFile: token,
                    helper: URL(fileURLWithPath: "/dev/null"), language: kind == "usb" ? "en" : "zh")
                try await controller.exerciseSync(mode, id: "AABBCCDDEEFF")
            }
        }
    }
}
