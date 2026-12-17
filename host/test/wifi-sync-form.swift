
// Compiled in the same file as WiFiSettings.swift. Run the production AppKit
// controller off screen against an isolated loopback service with no Keychain.
extension WifiSettingsController {
    func exerciseSync(_ mode: String, id: String) async throws {
        let sync = mode != "reconnect"
        selectDevice(id, optionalBackup: true, manualPairing: false, deviceSync: sync)
        let panel = window!
        panel.alphaValue = 0
        panel.orderBack(nil)
        defer { panel.close() }
        precondition(panel.isVisible)
        await refresh()
        for _ in 0..<100 where saving { try await Task.sleep(nanoseconds: 20_000_000) }
        precondition(!saving)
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
