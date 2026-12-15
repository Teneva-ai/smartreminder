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
        func reference(_ revision: String, branch: String = "main") -> Data {
            Data(#"{"ref":"refs/heads/\#(branch)","object":{"type":"commit","sha":"\#(revision)"}}"#.utf8)
        }
        let bundled = Dictionary(uniqueKeysWithValues: FirmwareBoard.allCases.map { ($0.rawValue, $0.version) })
        let metadata = try Data(contentsOf: URL(fileURLWithPath: "host/menu-bar/Info.plist"))
        let local = try PropertyListSerialization.propertyList(from: metadata, format: nil) as! [String: Any]
        precondition(local["AgentReminderFirmwareVersions"] as? [String: String] == bundled)
        let script = try Data(contentsOf: URL(fileURLWithPath: "install.sh"))
        func catalog(_ version: String) throws -> Data {
            var fixture = local
            fixture["CFBundleShortVersionString"] = version
            fixture["CFBundleName"] = "SmartReminder"
            return try PropertyListSerialization.data(fromPropertyList: fixture, format: .xml, options: 0)
        }
        let defaultsList = UpdateSource.sources(nil)
        precondition(defaultsList.map(\.repository) == [.smart, .legacy])
        for bad in ["{", "[]", "other/repo", "Teneva-ai/smartreminder/../other"] {
            let config = """
            [{"provider":"github","repository":"\(bad)","branch":"stable"},
             {"provider":"github","repository":"popomars/agentreminder","branch":"main"}]
            """
            precondition(UpdateSource.sources(Data(config.utf8)).first?.branch == "main")
        }
        precondition(UpdateSource.sources(Data("{".utf8)).first?.repository == .smart)
        let config = """
        [{"provider":"github","repository":"Teneva-ai/smartreminder","branch":"release/stable"},
         {"provider":"github","repository":"popomars/agentreminder","branch":"main"}]
        """
        let sources = UpdateSource.sources(Data(config.utf8))
        for wrong in [reference(sha), reference("abc", branch: "release/stable")] {
            precondition((try? sources[0].commit(wrong)) == nil)
        }
        let digest = String(repeating: "c", count: 64)
        func package(_ version: String, path: String, fault: String = "") throws -> Data {
            let name = "AgentReminder-\(version)-\(digest.prefix(12)).tar"
            if path.hasSuffix("Info.plist") { return try catalog(version) }
            if path.hasSuffix("release-package.sha256") {
                return fault == "bad checksum" ? Data() : Data("\(digest)  \(name)\n".utf8)
            }
            if path == "releases/tags/v" + version {
                let asset = ["name": name, "state": "uploaded", "digest": fault == "wrong digest" ? "" : "sha256:" + digest]
                return try JSONSerialization.data(withJSONObject: [
                    "tag_name": fault == "wrong tag" ? "v0.0.1" : "v" + version,
                    "draft": fault == "draft", "prerelease": fault == "preview",
                    "assets": fault == "missing package" ? [] : [asset]])
            }
            precondition(path.hasSuffix("/install.sh"))
            return fault == "missing installer" ? Data() : script
        }
        var paths: [String] = []
        let result = try await UpdateCheck.query(installed: updates.installed, sources: sources) { repo, path, accept in
            precondition(repo == .smart)
            paths.append(path)
            if path == "git/ref/heads/release/stable" { return reference(sha, branch: "release/stable") }
            if path.hasPrefix("raw/") {
                precondition(accept == "*/*" && repo.url(path).host == "raw.githubusercontent.com")
            }
            return try package("0.5.10", path: path)
        }
        precondition(paths == ["git/ref/heads/release/stable", "raw/\(sha)/host/menu-bar/Info.plist",
                               "raw/\(sha)/release-package.sha256", "releases/tags/v0.5.10", "raw/\(sha)/install.sh"])
        precondition(result.installer == script && result.repository == .smart && result.metadataHash.count == 64)
        for fault in ["empty", "README", "offline", "bad catalog", "missing installer", "draft", "preview",
                      "missing package", "bad checksum", "wrong digest", "wrong tag"] {
            let fallback = try await UpdateCheck.query(installed: updates.installed) { repo, path, _ in
                if repo == .smart {
                    if fault == "offline" { throw URLError(.timedOut) }
                    if fault == "empty" { return Data() }
                    if path == "git/ref/heads/main" { return reference(String(repeating: "b", count: 40)) }
                    if fault == "README" { throw URLError(.fileDoesNotExist) }
                    if fault == "bad catalog" { return try catalog("preview") }
                    return try package("0.5.11", path: path, fault: fault)
                }
                if path == "git/ref/heads/main" { return reference(sha) }
                precondition(path.hasPrefix("raw/\(sha)/") || path == "releases/tags/v0.5.10")
                return try package("0.5.10", path: path)
            }
            precondition(fallback.repository == .legacy && fallback.revision == sha && fallback.installer == script)
        }
        for old in ["0.5.8", "0.5.9"] {
            let release = try await UpdateCheck.query(installed: updates.installed) { _, path, _ in
                precondition(!path.contains("install.sh"))
                return path == "git/ref/heads/main" ? reference(sha) : try catalog(old)
            }
            precondition(release.installer == nil)
        }
        updates.record(result, at: start)
        precondition(updates.available == "0.5.10" && load().available == "0.5.10")
        precondition(load("0.5.10").available == nil && load("0.6.0").available == nil)
        precondition(!load().due(at: start + 86399) && load().due(at: start + 86400))
        let wave = SetupDevice(id: "1111", board: FirmwareBoard.waveshare.rawValue, fw: "0.3.33", phase: "paired")
        let passport = SetupDevice(id: "2222", board: FirmwareBoard.passport.rawValue, fw: "0.3.32", phase: "confirm")
        let unknown = SetupDevice(id: "3333", board: "unknown", fw: "invalid", phase: "waiting")
        precondition(!updates.shouldRefreshOnUSB([wave], at: start + 3599))
        precondition(!updates.shouldRefreshOnUSB([wave], at: start + 3600))
        precondition(!updates.shouldRefreshOnUSB(nil, at: start + 3600))
        precondition(!updates.shouldRefreshOnUSB([wave, unknown], at: start + 3600))
        precondition(updates.shouldRefreshOnUSB([wave, passport], at: start + 3600))
        precondition(!updates.shouldRefreshOnUSB([passport, wave], at: start + 3601))
        precondition(!updates.shouldRefreshOnUSB([], at: start + 3602))
        precondition(updates.shouldRefreshOnUSB([wave], at: start + 3603))
        updates.record(nil, at: start + 86400)
        precondition(!updates.shouldRefreshOnUSB([passport], at: start + 89999))
        precondition(updates.shouldRefreshOnUSB([wave], at: start + 90000))
        precondition(load().lastSuccess == start && load().available == "0.5.10")
        precondition(!load().due(at: start + 89999) && load().due(at: start + 90000))
        updates.toggle()
        precondition(!load().enabled && !load().due(at: start + 999999))
        precondition(!updates.shouldRefreshOnUSB([passport], at: start + 999999))
        updates.record(result, at: start + 91000)
        precondition(load().failedAt == nil && !load().enabled)
        updates.toggle()
        precondition(load().due(at: start)) // clock moved backwards
        for bad in ["", "v1.2.3", "1.0", "1.2.3-dev", "0.6.2\n", "1.0.0.1"] {
            precondition(!UpdateCheck.valid(bad))
        }
        do {
            _ = try await UpdateCheck.query(installed: updates.installed) { _, path, _ in
                precondition(path == "git/ref/heads/main")
                return reference("no-commit")
            }
            fatalError("Invalid revision accepted")
        } catch {}
        do {
            _ = try await UpdateCheck.query(installed: updates.installed) { _, path, _ in
                if path == "git/ref/heads/main" { return reference(sha) }
                return try PropertyListSerialization.data(fromPropertyList: ["CFBundleShortVersionString": "9.preview"],
                                                           format: .xml, options: 0)
            }
            fatalError("Invalid remote version accepted")
        } catch {}
        for invalid in [[:], ["folotoy-passport": "0.4.1"], ["folotoy-passport": "bad", "waveshare-amoled-2.16": "0.3.42"]] {
            do {
                _ = try await UpdateCheck.query(installed: updates.installed) { _, path, _ in
                    if path == "git/ref/heads/main" { return reference(sha) }
                    var broken = local
                    broken["AgentReminderFirmwareVersions"] = invalid
                    return try PropertyListSerialization.data(fromPropertyList: broken,
                        format: .xml, options: 0)
                }
                fatalError("Invalid firmware metadata accepted")
            } catch {}
        }
        func board(_ model: String?, _ fw: String?, route: String = "ble", stale: Bool = false) -> String? {
            updates.target(for: WirelessBoardStatus(board: model, id: "1234", transport: route, usb: false, bluetooth: true,
                                bluetoothState: "connected", wifiSaved: true, needsPairing: stale,
                                batteryPercent: nil, batteryPower: nil, fw: fw))
        }
        precondition(board(nil, "0.3.32") == FirmwareBoard.passport.version)
        precondition(board(nil, "0.3.33") == nil)
        precondition(board(nil, "0.3.36") == nil)
        precondition(board(FirmwareBoard.waveshare.rawValue, "0.3.33", route: "usb") == FirmwareBoard.waveshare.version)
        precondition(board(FirmwareBoard.waveshare.rawValue, "0.3.34") == nil)
        precondition(board(nil, "0.3.32", route: "offline") == nil)
        precondition(board(nil, "0.3.32", stale: true) == nil)
        precondition(board("unknown", "0.1.0") == nil && board(nil, nil) == nil)
        var newer = bundled
        newer[FirmwareBoard.passport.rawValue] = "0.4.0"
        updates.record(.init(revision: sha, version: updates.installed, firmware: newer, repository: .smart, metadataHash: "", installer: nil))
        precondition(load().available == nil && load().hasPackageUpdate)
        precondition(board(nil, "0.3.33", route: "wifi") == "0.4.0")
        precondition(board(nil, "0.4.1") == nil && board(nil, "0.3.33", route: "offline") == nil)
        precondition(!load("0.6.0").hasPackageUpdate)
        updates.record(nil)
        precondition(load().packageUpdate(for: .passport) == "0.4.0")
        updates.record(result)
        precondition(!load().hasPackageUpdate)
        print("Update scheduling, persistence, metadata validation and firmware checks passed")
    }
}
