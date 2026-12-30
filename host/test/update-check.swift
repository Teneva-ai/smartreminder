import CryptoKit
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
        // A GitHub-era opt-out survives migration. Old release hints and cooldowns do not.
        defaults.set(["enabled": false, "lastSuccess": start, "latest": "9.9.9",
                      "firmware": [FirmwareBoard.passport.rawValue: "9.9.9"]],
                     forKey: "AgentReminder.updates./legacy")
        var migrated = UpdateCheck(installed: "0.6.3", statePath: "/legacy", defaults: defaults)
        precondition(!migrated.enabled && migrated.available == nil && migrated.firmware.isEmpty)
        migrated.toggle()
        precondition(migrated.due(at: start))
        let sha = String(repeating: "a", count: 40)
        let bundled = Dictionary(uniqueKeysWithValues: FirmwareBoard.allCases.map { ($0.rawValue, $0.version) })
        let metadata = try Data(contentsOf: URL(fileURLWithPath: "host/menu-bar/Info.plist"))
        let local = try PropertyListSerialization.propertyList(from: metadata, format: nil) as! [String: Any]
        precondition(local["AgentReminderFirmwareVersions"] as? [String: String] == bundled)
        let notes = UpgradeNotes(local)
        let current = local["CFBundleShortVersionString"] as! String
        for english in [true, false] {
            guard let summary = notes.text(version: current, english: english) else { fatalError("Missing release summary") }
            let features = english
                ? ["Mac inbox", "30 days", "project", "host", "dictate", "Codex", "Antigravity"]
                : ["Mac", "收件箱", "30 天", "工程", "主机", "听写", "Codex 原会话", "Antigravity"]
            for feature in features {
                precondition(summary.contains(feature), "Missing release highlight: \(feature)")
            }
            for deviceDetail in ["USB", "Passport", "Waveshare", "微雪", "PWR"] + Array(bundled.values) {
                precondition(!summary.contains(deviceDetail))
            }
        }
        precondition(notes.text(version: "9.9.9", english: true) == nil)
        precondition(notes.text(for: .passport, version: "0.3.64", english: true)?.contains("Open Details") == true)
        precondition(notes.text(for: .waveshare, version: "0.3.64", english: true) == nil)
        for board in FirmwareBoard.allCases {
            let en = notes.text(for: board, version: board.version, english: true)
            let zh = notes.text(for: board, version: board.version, english: false)
            for label in ["Details", "numbered option", "Next", "Confirm", "Back", "Write your own reply"] {
                precondition(en?.contains(label) == true)
            }
            if board == .waveshare { precondition(en?.contains("on-screen buttons") == true) }
            for label in ["详情", "序号", "下一条", "确认", "返回", "自行撰写回复"] {
                precondition(zh?.contains(label) == true)
            }
        }
        let installed = load(current)
        precondition(!installed.takeUpgradeNotice(from: nil, running: current))
        precondition(!installed.takeUpgradeNotice(from: current, running: current))
        precondition(!installed.takeUpgradeNotice(from: "0.6.2", running: "0.6.2"))
        precondition(installed.takeUpgradeNotice(from: "0.6.2", running: current))
        precondition(!load(current).takeUpgradeNotice(from: "0.6.2", running: current))
        let pending = FirmwareVerification(id: "1234", model: .passport, previous: "0.3.33", deadline: start + 45)
        func usb(_ id: String = "1234", _ model: FirmwareBoard = .passport, _ fw: String = "0.3.64",
                 _ phase: String = "paired") -> SetupDevice {
            SetupDevice(id: id, board: model.rawValue, fw: fw, phase: phase)
        }
        for other in [[], [usb("4321")], [usb("1234", .waveshare)], [usb("1234", .passport, "0.3.33")],
                      [usb("1234", .passport, "0.3.64", "confirm")], [usb(), usb("2222", .waveshare)]] {
            precondition(pending.result(devices: other, now: start) == .waiting)
            precondition(pending.result(devices: other, now: start + 46) == .timedOut)
        }
        precondition(pending.result(devices: [usb()], now: start) == .confirmed)
        precondition(pending.result(devices: nil, now: start + 45) == .timedOut)
        let script = try Data(contentsOf: URL(fileURLWithPath: "install.sh"))
        func catalog(_ version: String) throws -> Data {
            var fixture = local
            fixture["CFBundleShortVersionString"] = version
            fixture["CFBundleName"] = "SmartReminder"
            return try PropertyListSerialization.data(fromPropertyList: fixture, format: .xml, options: 0)
        }
        let key = Curve25519.Signing.PrivateKey()
        let publicKey = key.publicKey.rawRepresentation
        let digest = String(repeating: "c", count: 64)
        func signed(_ plist: Data, fault: String = "") throws -> Data {
            let payload = try JSONSerialization.data(withJSONObject: [
                "revision": fault == "revision" ? "../unsafe" : sha,
                "chunks": fault == "chunks" ? ["../bad"] : [digest],
                "digest": digest, "plist": plist.base64EncodedString(),
                "installer": SHA256.hash(data: script).map { String(format: "%02x", $0) }.joined(),
                "supportsChunks": fault != "legacy"])
            let signature = try key.signature(for: fault == "signature" ? Data() : payload)
            return try JSONEncoder().encode(["payload": payload, "signature": signature])
        }
        var hosts: [String] = []
        let pages = UpdateRepository.smart
        let backup = try await pages.fetch("latest.json", accept: "application/json") { request in
            let url = request.url!
            hosts.append(url.host!)
            precondition(url.path == "/v1/latest.json" && request.value(forHTTPHeaderField: "Accept") == "application/json")
            if hosts.count == 1 { throw URLError(.timedOut) }
            return (script, HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: nil)!)
        }
        precondition(backup == script && hosts == ["updates.teneva.ai", "smartreminder-updates.pages.dev"])
        do {
            _ = try await pages.fetch("latest.json", accept: "*/*") { request in
                if request.url?.host == UpdateRepository.mirror { throw URLError(.cannotConnectToHost) }
                return (Data(), HTTPURLResponse(url: request.url!, statusCode: 503, httpVersion: nil, headerFields: nil)!)
            }
            fatalError("expected both sources to fail")
        } catch let error as UpdateFetchFailure {
            for en in [true, false] {
                let detail = error.message(english: en)
                precondition(hosts.allSatisfy(detail.contains) && detail.contains("HTTP 503") && !detail.contains("https:"))
            }
        }
        var attempts = 0
        do {
            _ = try await pages.fetch("latest.json", accept: "*/*") { _ in
                attempts += 1
                throw URLError(.cancelled)
            }
            fatalError("expected cancellation")
        } catch let error as URLError { precondition(error.code == .cancelled && attempts == 1) }
        var paths: [String] = []
        let result = try await UpdateCheck.query(installed: updates.installed, key: publicKey) { repo, path, _ in
            precondition(repo.url(path).absoluteString == "https://updates.teneva.ai/v1/" + path)
            paths.append(path)
            return path == "latest.json" ? try signed(catalog("0.5.10")) : script
        }
        precondition(paths == ["latest.json", "releases/\(sha)/install.sh"])
        precondition(result.installer == script && result.metadataHash.count == 64 && result.arguments.last == digest)
        precondition(result.notes.text(version: result.version, english: true) == nil)
        let candidate = try await UpdateCheck.query(installed: "0.6.2", key: publicKey) { _, path, _ in
            path == "latest.json" ? try signed(metadata) : script
        }
        precondition(candidate.notes.text(version: current, english: true) == notes.text(version: current, english: true))
        for fault in ["empty", "offline", "version", "installer", "signature", "legacy", "revision", "chunks"] {
            let failed = try? await UpdateCheck.query(installed: updates.installed, key: publicKey) { _, path, _ in
                if fault == "offline" { throw URLError(.timedOut) }
                if fault == "empty" { return Data() }
                if path == "latest.json" { return try signed(catalog(fault == "version" ? "preview" : "0.5.10"), fault: fault) }
                precondition(fault == "installer")
                return script + Data([0])
            }
            precondition(failed == nil)
        }
        for old in ["0.5.8", "0.5.9"] {
            let release = try await UpdateCheck.query(installed: updates.installed, key: publicKey) { _, path, _ in
                precondition(path == "latest.json")
                return try signed(catalog(old))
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
        for invalid in [[:], ["folotoy-passport": "0.4.1"], ["folotoy-passport": "bad", "waveshare-amoled-2.16": "0.3.43"]] {
            do {
                _ = try await UpdateCheck.query(installed: updates.installed, key: publicKey) { _, _, _ in
                    var broken = local
                    broken["AgentReminderFirmwareVersions"] = invalid
                    return try signed(PropertyListSerialization.data(fromPropertyList: broken,
                        format: .xml, options: 0))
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
        precondition(board(nil, "0.3.49") == FirmwareBoard.passport.version)
        precondition(board(nil, "0.3.50") == FirmwareBoard.passport.version)
        precondition(board(nil, "0.3.51") == FirmwareBoard.passport.version)
        precondition(board(nil, "0.3.52") == FirmwareBoard.passport.version)
        precondition(board(nil, "0.3.53") == FirmwareBoard.passport.version)
        precondition(board(nil, "0.3.54") == FirmwareBoard.passport.version)
        precondition(board(nil, "0.3.55") == FirmwareBoard.passport.version)
        precondition(board(nil, "0.3.56") == FirmwareBoard.passport.version)
        precondition(board(nil, "0.3.57") == FirmwareBoard.passport.version)
        precondition(board(nil, "0.3.58") == FirmwareBoard.passport.version)
        for patch in 59...63 {
            precondition(board(nil, "0.3.\(patch)") == FirmwareBoard.passport.version)
        }
        precondition(board(nil, "0.3.64") == nil)
        precondition(board(FirmwareBoard.waveshare.rawValue, "0.3.33", route: "usb") == FirmwareBoard.waveshare.version)
        precondition(board(FirmwareBoard.waveshare.rawValue, "0.3.35") == FirmwareBoard.waveshare.version)
        precondition(board(FirmwareBoard.waveshare.rawValue, "0.3.36") == FirmwareBoard.waveshare.version)
        precondition(board(FirmwareBoard.waveshare.rawValue, "0.3.37") == FirmwareBoard.waveshare.version)
        precondition(board(FirmwareBoard.waveshare.rawValue, "0.3.38") == FirmwareBoard.waveshare.version)
        precondition(board(FirmwareBoard.waveshare.rawValue, "0.3.39") == FirmwareBoard.waveshare.version)
        precondition(board(FirmwareBoard.waveshare.rawValue, "0.3.40") == FirmwareBoard.waveshare.version)
        precondition(board(FirmwareBoard.waveshare.rawValue, "0.3.41") == FirmwareBoard.waveshare.version)
        precondition(board(FirmwareBoard.waveshare.rawValue, "0.3.42") == FirmwareBoard.waveshare.version)
        precondition(board(FirmwareBoard.waveshare.rawValue, "0.3.43") == FirmwareBoard.waveshare.version)
        precondition(board(FirmwareBoard.waveshare.rawValue, "0.3.44") == FirmwareBoard.waveshare.version)
        for patch in 45...47 {
            precondition(board(FirmwareBoard.waveshare.rawValue, "0.3.\(patch)") == FirmwareBoard.waveshare.version)
        }
        precondition(board(FirmwareBoard.waveshare.rawValue, "0.3.48") == nil)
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
