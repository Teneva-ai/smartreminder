import Foundation
import CryptoKit

// Read only version-matched text from the signed catalog or the installed bundle.
struct UpgradeNotes {
    private let entries: [String: [String: String]]
    init(_ info: [String: Any] = Bundle.main.infoDictionary ?? [:]) {
        entries = info["SmartReminderChanges"] as? [String: [String: String]] ?? [:]
    }

    func text(for model: FirmwareBoard? = nil, version: String, english: Bool) -> String? {
        guard UpdateCheck.valid(version), let entry = entries[model?.rawValue ?? "service"],
              entry["version"] == version, let value = entry[english ? "en" : "zh"],
              !value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, value.count <= 400,
              value.rangeOfCharacter(from: .controlCharacters) == nil else { return nil }
        return value
    }
}

struct FirmwareVerification {
    let id: String
    let model: FirmwareBoard
    let previous: String?
    let deadline: Date

    enum Result: Equatable { case waiting, confirmed, timedOut }
    func result(devices: [SetupDevice]?, now: Date) -> Result {
        if let devices, devices.count == 1, let device = devices.first,
           !id.isEmpty, device.id == id, device.board == model.rawValue,
           device.phase == "paired", device.reportedFirmware == model.version {
            return .confirmed
        }
        return now >= deadline ? .timedOut : .waiting
    }
}

enum UpdateRepository: String, Decodable {
    case smart = "Teneva-ai/smartreminder"

    static let host = "updates.teneva.ai"

    static let mirror = "smartreminder-updates.pages.dev"

    func url(_ path: String, backup: Bool = false) -> URL {
        URL(string: "https://\(backup ? Self.mirror : Self.host)/v1/")!.appendingPathComponent(path)
    }

    // Only retry transport failures. The caller verifies the signature or
    // pinned digest once, outside this loop. A bad signature is terminal.
    @MainActor func fetch(_ path: String, accept: String,
                          send: (URLRequest) async throws -> (Data, URLResponse) = {
                              try await UpdateTransport.session.data(for: $0)
                          }) async throws -> Data {
        var failures: [UpdateFetchFailure] = []
        for backup in [false, true] {
            try Task.checkCancellation()
            let endpoint = url(path, backup: backup)
            var request = URLRequest(url: endpoint)
            request.timeoutInterval = 12
            request.cachePolicy = .reloadIgnoringLocalCacheData
            request.setValue(accept, forHTTPHeaderField: "Accept")
            do {
                let (data, result) = try await send(request)
                guard let response = result as? HTTPURLResponse, response.url == endpoint else {
                    throw URLError(.badServerResponse)
                }
                if response.statusCode == 200 { return data }
                failures.append(.http(response.statusCode))
            } catch let error as URLError {
                if error.code == .cancelled { throw error }
                failures.append(.network(error.errorCode))
            }
        }
        throw UpdateFetchFailure.both(failures[0], failures[1])
    }
}

// Only failures at the transport boundary get network advice. The menu never
// displays the request URL, query parameters or underlying proxy diagnostics.
enum UpdateFetchFailure: Error {
    case network(Int)
    case http(Int)
    indirect case both(UpdateFetchFailure, UpdateFetchFailure)

    func message(english: Bool, host: String = UpdateRepository.host) -> String {
        switch self {
        case .both(let primary, let secondary):
            return primary.message(english: english) + "\n" + secondary.message(english: english, host: UpdateRepository.mirror)
        case .network(let code):
            return english ? "Could not reach \(host) (\(code)). Check your network or proxy and retry."
                           : "无法连接 \(host)（\(code)）。请检查网络或代理后重试。"
        case .http(let status):
            return english ? "\(host) returned HTTP \(status). Try again later."
                           : "\(host) 返回 HTTP \(status)，请稍后重试。"
        }
    }
}

// Never follow redirects, even for a signed release.
final class UpdateTransport: NSObject, URLSessionTaskDelegate {
    static let session = URLSession(configuration: .ephemeral, delegate: UpdateTransport(), delegateQueue: nil)
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

// Only public resources are fetched. A cache hit can display a
// hint, but an installation must always use a freshly resolved commit.
struct UpdateCheck {
    struct Release {
        let revision: String
        let version: String
        let firmware: [String: String]
        let repository: UpdateRepository
        let metadataHash: String
        let installer: Data?

        var digest = ""
        var chunks: [String] = []
        var notes = UpgradeNotes([:])

        var arguments: [String] {
            ["--ref", revision, "--repository", repository.rawValue, "--expected-version", version,
             "--plist-sha256", metadataHash, "--update-digest", digest,
             "--update-chunks", chunks.joined(separator: ",")]
        }
    }

    private let defaults: UserDefaults
    private let key: String
    let installed: String
    private(set) var enabled: Bool
    private(set) var lastSuccess: Date?
    private(set) var failedAt: Date?
    private(set) var latest: String?
    private(set) var firmware: [String: String]
    private var attachedIDs = Set<String>()

    let notes: UpgradeNotes
    init(installed: String, statePath: String, defaults: UserDefaults = .standard, notes: UpgradeNotes = UpgradeNotes()) {
        self.notes = notes
        self.installed = installed
        self.defaults = defaults
        key = "AgentReminder.updates." + statePath
        let cache = defaults.dictionary(forKey: key)
        enabled = cache?["enabled"] as? Bool ?? true
        guard cache?["service"] as? String == "updates.teneva.ai" else {
            firmware = [:]
            return
        }
        lastSuccess = cache?["lastSuccess"] as? Date
        failedAt = cache?["failedAt"] as? Date
        latest = cache?["latest"] as? String
        firmware = cache?["firmware"] as? [String: String] ?? [:]
    }

    private func save() {
        var record: [String: Any] = ["enabled": enabled, "service": "updates.teneva.ai"]
        record["lastSuccess"] = lastSuccess
        record["failedAt"] = failedAt
        record["latest"] = latest
        record["firmware"] = firmware
        defaults.set(record, forKey: key)
    }

    func takeUpgradeNotice(from previous: String?, running: String?) -> Bool {
        guard let previous, Self.newer(installed, than: previous), running == installed,
              defaults.string(forKey: key + ".announced") != installed else { return false }
        defaults.set(installed, forKey: key + ".announced")
        return true
    }

    mutating func toggle() {
        enabled.toggle()
        save()
    }

    func due(at now: Date, usbAttached: Bool = false) -> Bool {
        guard enabled else { return false }
        guard let last = failedAt ?? lastSuccess else { return true }
        let elapsed = now.timeIntervalSince(last)
        return elapsed < 0 || elapsed >= (failedAt != nil || usbAttached ? 3600 : 86400)
    }

    // Compare the USB report on every snapshot. Refresh the public catalog only
    // on attachment, sharing one cooldown across boards and failed requests.
    mutating func shouldRefreshOnUSB(_ devices: [SetupDevice]?, at now: Date) -> Bool {
        guard let devices else { return false }
        let current = Set(devices.filter { FirmwareBoard(rawValue: $0.board) != nil }.map(\.id))
        defer { attachedIDs = current }
        return !current.isSubset(of: attachedIDs) && due(at: now, usbAttached: true)
    }

    mutating func record(_ result: Release?, at now: Date = Date()) {
        if let result {
            latest = result.version
            firmware = result.firmware
            lastSuccess = now
            failedAt = nil
        } else {
            failedAt = now
        }
        save()
    }

    static func valid(_ version: String) -> Bool {
        version.range(of: #"^[0-9]{1,9}\.[0-9]{1,9}\.[0-9]{1,9}\z"#, options: .regularExpression) != nil
    }

    static func newer(_ candidate: String, than local: String) -> Bool {
        valid(candidate) && valid(local) && candidate.compare(local, options: .numeric) == .orderedDescending
    }

    var available: String? {
        guard let latest, Self.newer(latest, than: installed) else { return nil }
        return latest
    }

    // New images arrive with the signed menu and its matching checksum manifests.
    // Never install an older Mac build to obtain a firmware package.
    func packageUpdate(for model: FirmwareBoard) -> String? {
        guard let latest, Self.valid(installed), Self.valid(latest), !Self.newer(installed, than: latest),
              let candidate = firmware[model.rawValue], Self.newer(candidate, than: model.version) else { return nil }
        return candidate
    }

    var hasPackageUpdate: Bool {
        FirmwareBoard.allCases.contains { packageUpdate(for: $0) != nil }
    }

    func target(for board: WirelessBoardStatus, localOnly: Bool = false) -> String? {
        guard board.usbUpdateSupported != false, let current = board.onlineFirmware, let model = board.model else { return nil }
        return target(for: model, current: current, localOnly: localOnly)
    }

    func target(for model: FirmwareBoard, current: String, localOnly: Bool = false) -> String? {
        let candidate = localOnly ? model.version : packageUpdate(for: model) ?? model.version
        return Self.newer(candidate, than: current) ? candidate : nil
    }

    // A merge may be visible before the matching asset has been published.
    private struct Envelope: Decodable {
        let payload, signature: Data
    }

    private struct Manifest: Decodable {
        let revision, digest, installer: String
        let chunks: [String]
        let plist: Data
        let supportsChunks: Bool
    }

    static let signingKey = Data(base64Encoded: "wZgFtcO8HYhdWKbvLR835ISGxnufErnm2eZXpkFx8A0=")!

    @MainActor static func query(installed: String, key: Data = signingKey,
                                fetch: (UpdateRepository, String, String) async throws -> Data) async throws -> Release {
        let invalid = URLError(.cannotDecodeContentData)
        let data = try await fetch(.smart, "latest.json", "application/json")
        guard data.count <= 65536 else { throw invalid }
        let envelope = try JSONDecoder().decode(Envelope.self, from: data)
        let publicKey = try Curve25519.Signing.PublicKey(rawRepresentation: key)
        guard publicKey.isValidSignature(envelope.signature, for: envelope.payload) else { throw invalid }
        let manifest = try JSONDecoder().decode(Manifest.self, from: envelope.payload)
        func hashValid(_ value: String) -> Bool {
            value.range(of: #"^[0-9a-f]{64}\z"#, options: .regularExpression) != nil
        }
        func hash(_ bytes: Data) -> String {
            SHA256.hash(data: bytes).map { String(format: "%02x", $0) }.joined()
        }
        guard manifest.revision.range(of: #"^[0-9a-f]{40}\z"#, options: .regularExpression) != nil,
              hashValid(manifest.digest), hashValid(manifest.installer),
              (1...8).contains(manifest.chunks.count), manifest.chunks.allSatisfy(hashValid),
              let values = try PropertyListSerialization.propertyList(from: manifest.plist, format: nil) as? [String: Any],
              values["CFBundleIdentifier"] as? String == "io.github.popomars.agentreminder.menu",
              values["AgentReminderUpdateProtocol"] as? String == "1",
              let version = values["CFBundleShortVersionString"] as? String, valid(version),
              let firmware = values["AgentReminderFirmwareVersions"] as? [String: String],
              FirmwareBoard.allCases.allSatisfy({ valid(firmware[$0.rawValue] ?? "") }) else { throw invalid }
        let changes = FirmwareBoard.allCases.compactMap { board in
            firmware[board.rawValue].map { (local: board.version, remote: $0) }
        }
        var script: Data?
        if newer(version, than: installed) ||
            (version == installed && changes.contains { newer($0.remote, than: $0.local) }) {
            guard manifest.supportsChunks, !changes.contains(where: { newer($0.local, than: $0.remote) }) else {
                throw invalid
            }
            let bytes = try await fetch(.smart, "releases/\(manifest.revision)/install.sh", "*/*")
            guard hash(bytes) == manifest.installer,
                  bytes.starts(with: Data("#!/usr/bin/env bash\n# AgentReminder-Update: 1\n".utf8)) else { throw invalid }
            script = bytes
        }
        return Release(revision: manifest.revision, version: version, firmware: firmware, repository: .smart,
                       metadataHash: hash(manifest.plist), installer: script, digest: manifest.digest, chunks: manifest.chunks,
                       notes: UpgradeNotes(values))
    }
}

extension SetupDevice {
    var reportedFirmware: String? {
        guard let fw, UpdateCheck.valid(fw) else { return nil }
        return fw
    }
}

extension WirelessBoardStatus {
    var onlineFirmware: String? {
        guard needsPairing != true, ["usb", "ble", "wifi"].contains(transport),
              let fw, model != nil, UpdateCheck.valid(fw) else { return nil }
        return fw
    }
}
