import Foundation

@main
struct UpdateCheckTest {
    @MainActor static func main() async throws {
        let suite = "io.github.popomars.agentreminder.update-test." + UUID().uuidString
        let defaults = UserDefaults(suiteName: suite)!
        defer { defaults.removePersistentDomain(forName: suite) }
        func load(_ installed: String = "0.5.9") -> UpdateCheck {
            UpdateCheck(installed: installed, statePath: "/temporary/test", defaults: defaults)
        }
        let start = Date(timeIntervalSince1970: 1_800_000_000)
        var updates = load()
        precondition(updates.due(at: start) && updates.available == nil)
        let sha = String(repeating: "a", count: 40)
        var paths: [String] = []
        let result = try await UpdateCheck.query { path, accept in
            paths.append(path)
            if path == "commits/main" { return Data((sha + "\n").utf8) }
            precondition(accept == "application/vnd.github.raw+json")
            return try PropertyListSerialization.data(fromPropertyList: ["CFBundleShortVersionString": "0.5.10"],
                                                       format: .xml, options: 0)
        }
        precondition(paths == ["commits/main", "contents/host/menu-bar/Info.plist?ref=\(sha)"])
        updates.record(result, at: start)
        precondition(updates.available == "0.5.10" && load().available == "0.5.10")
        precondition(load("0.5.10").available == nil && load("0.6.0").available == nil)
        precondition(!load().due(at: start + 86399) && load().due(at: start + 86400))
        updates.record(nil, at: start + 86400)
        precondition(load().lastSuccess == start && load().available == "0.5.10")
        precondition(!load().due(at: start + 89999) && load().due(at: start + 90000))
        updates.toggle()
        precondition(!load().enabled && !load().due(at: start + 999999))
        updates.record(result, at: start + 91000)
        precondition(load().failedAt == nil && !load().enabled)
        updates.toggle()
        precondition(load().due(at: start)) // clock moved backwards
        for bad in ["", "v1.2.3", "1.0", "1.2.3-dev", "0.6.2\n", "1.0.0.1"] {
            precondition(!UpdateCheck.valid(bad))
        }
        do {
            _ = try await UpdateCheck.query { path, _ in
                precondition(path == "commits/main")
                return Data("no-commit".utf8)
            }
            fatalError("Invalid revision accepted")
        } catch {}
        do {
            _ = try await UpdateCheck.query { path, _ in
                if path == "commits/main" { return Data(sha.utf8) }
                return try PropertyListSerialization.data(fromPropertyList: ["CFBundleShortVersionString": "9.preview"],
                                                           format: .xml, options: 0)
            }
            fatalError("Invalid remote version accepted")
        } catch {}
        func board(_ model: String?, _ fw: String?, route: String = "ble", stale: Bool = false) -> FirmwareBoard? {
            WirelessBoardStatus(board: model, id: "1234", transport: route, usb: false, bluetooth: true,
                                bluetoothState: "connected", wifiSaved: true, needsPairing: stale,
                                batteryPercent: nil, batteryPower: nil, fw: fw).firmwareUpdate
        }
        precondition(board(nil, "0.3.32") == .passport)
        precondition(board(nil, "0.3.33") == nil)
        precondition(board(nil, "0.3.36") == nil)
        precondition(board(FirmwareBoard.waveshare.rawValue, "0.3.33", route: "usb") == .waveshare)
        precondition(board(FirmwareBoard.waveshare.rawValue, "0.3.34") == nil)
        precondition(board(nil, "0.3.32", route: "offline") == nil)
        precondition(board(nil, "0.3.32", stale: true) == nil)
        precondition(board("unknown", "0.1.0") == nil && board(nil, nil) == nil)
        print("Update scheduling, persistence, metadata validation and firmware checks passed")
    }
}
