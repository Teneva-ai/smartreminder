import Foundation
import CryptoKit

// Only reviewed repositories can supply executable content. The signed
// resource sets priority and branches, never an arbitrary host or URL.
enum UpdateRepository: String, Decodable {
    case smart = "Teneva-ai/smartreminder"
    case legacy = "popomars/agentreminder"

    func url(_ path: String) -> URL {
        if path.hasPrefix("raw/") {
            return URL(string: "https://raw.githubusercontent.com/\(rawValue)/\(path.dropFirst(4))")!
        }
        return URL(string: "https://api.github.com/repos/\(rawValue)/\(path)")!
    }
}

struct UpdateSource: Decodable {
    let provider: String
    let repository: UpdateRepository
    let branch: String

    // GitHub's commits endpoint also accepts tags, PR refs and raw object IDs.
    // Resolve only a branch in this repository's heads namespace.
    private struct Reference: Decodable {
        struct Object: Decodable { let type, sha: String }
        let ref: String
        let object: Object
    }

    func commit(_ data: Data) throws -> String {
        let reference = try JSONDecoder().decode(Reference.self, from: data)
        guard reference.ref == "refs/heads/\(branch)", reference.object.type == "commit",
              reference.object.sha.range(of: #"^[0-9a-f]{40}\z"#, options: .regularExpression) != nil else {
            throw URLError(.cannotDecodeContentData)
        }
        return reference.object.sha
    }

    static func sources(_ data: Data?) -> [UpdateSource] {
        guard let data, let sources = try? JSONDecoder().decode([UpdateSource].self, from: data),
              sources.count == 2, sources[0].repository != sources[1].repository,
              sources.allSatisfy({ $0.provider == "github" &&
                  $0.branch.range(of: #"^[A-Za-z0-9_-]+(?:[./][A-Za-z0-9_-]+)*\z"#,
                                  options: .regularExpression) != nil }) else {
            return [UpdateRepository.smart, .legacy].map { UpdateSource(provider: "github", repository: $0, branch: "main") }
        }
        return sources
    }

    static let configured = sources(Bundle.main.url(forResource: "UpdateSources", withExtension: "json")
        .flatMap { try? Data(contentsOf: $0) })
}

// GitHub redirects after a transfer. A redirect must never silently expand trust.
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

        var arguments: [String] {
            ["--ref", revision, "--repository", repository.rawValue, "--expected-version", version,
             "--plist-sha256", metadataHash]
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

    init(installed: String, statePath: String, defaults: UserDefaults = .standard) {
        self.installed = installed
        self.defaults = defaults
        key = "AgentReminder.updates." + statePath
        let cache = defaults.dictionary(forKey: key)
        enabled = cache?["enabled"] as? Bool ?? true
        lastSuccess = cache?["lastSuccess"] as? Date
        failedAt = cache?["failedAt"] as? Date
        latest = cache?["latest"] as? String
        firmware = cache?["firmware"] as? [String: String] ?? [:]
    }

    private func save() {
        var record: [String: Any] = ["enabled": enabled]
        record["lastSuccess"] = lastSuccess
        record["failedAt"] = failedAt
        record["latest"] = latest
        record["firmware"] = firmware
        defaults.set(record, forKey: key)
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
        guard let current = board.onlineFirmware, let model = board.model else { return nil }
        return target(for: model, current: current, localOnly: localOnly)
    }

    func target(for model: FirmwareBoard, current: String, localOnly: Bool = false) -> String? {
        let candidate = localOnly ? model.version : packageUpdate(for: model) ?? model.version
        return Self.newer(candidate, than: current) ? candidate : nil
    }

    // A merge may be visible before the matching asset has been published.
    // Ignore asset URLs. The commit owns the digest and the installer derives
    // the only allowed download path from it.
    private struct PublishedRelease: Decodable {
        struct Asset: Decodable {
            let name, state: String
            let digest: String?
        }
        let tag_name: String
        let draft, prerelease: Bool
        let assets: [Asset]

        func ready(version: String, checksum: Data) -> Bool {
            let fields = String(decoding: checksum, as: UTF8.self).split(separator: " ")
            guard fields.count == 2, fields[0].range(of: #"^[a-f0-9]{64}\z"#, options: .regularExpression) != nil,
                  !draft, !prerelease, tag_name == "v" + version else { return false }
            let name = "AgentReminder-\(version)-\(fields[0].prefix(12)).tar"
            guard checksum == Data("\(fields[0])  \(name)\n".utf8) else { return false }
            return assets.contains { $0.name == name && $0.state == "uploaded" && $0.digest == "sha256:" + fields[0] }
        }
    }

    @MainActor static func query(installed: String, sources: [UpdateSource] = UpdateSource.configured,
                                 fetch: (UpdateRepository, String, String) async throws -> Data) async throws -> Release {
        for source in sources {
            do {
                let repository = source.repository
                let data = try await fetch(repository, "git/ref/heads/\(source.branch)", "application/vnd.github+json")
                let sha = try source.commit(data)
                let raw = "*/*"
                let plist = try await fetch(repository, "raw/\(sha)/host/menu-bar/Info.plist", raw)
                guard let values = try PropertyListSerialization.propertyList(from: plist, format: nil) as? [String: Any],
                      values["CFBundleIdentifier"] as? String == "io.github.popomars.agentreminder.menu",
                      values["AgentReminderUpdateProtocol"] as? String == "1",
                      let version = values["CFBundleShortVersionString"] as? String, valid(version),
                      let firmware = values["AgentReminderFirmwareVersions"] as? [String: String],
                      FirmwareBoard.allCases.allSatisfy({ valid(firmware[$0.rawValue] ?? "") }) else { continue }
                let changes = FirmwareBoard.allCases.compactMap { board in
                    firmware[board.rawValue].map { (local: board.version, remote: $0) }
                }
                let upgrade = newer(version, than: installed) ||
                    (version == installed && changes.contains { newer($0.remote, than: $0.local) })
                var script: Data?
                if upgrade {
                    guard !changes.contains(where: { newer($0.local, than: $0.remote) }) else { continue }
                    let checksum = try await fetch(repository, "raw/\(sha)/release-package.sha256", raw)
                    let published = try await fetch(repository, "releases/tags/v\(version)", "application/vnd.github+json")
                    let release = try JSONDecoder().decode(PublishedRelease.self, from: published)
                    guard release.ready(version: version, checksum: checksum) else { continue }
                    let bytes = try await fetch(repository, "raw/\(sha)/install.sh", raw)
                    guard bytes.starts(with: Data("#!/usr/bin/env bash\n# AgentReminder-Update: 1\n".utf8)) else { continue }
                    script = bytes
                }
                return Release(revision: sha, version: version, firmware: firmware, repository: repository,
                               metadataHash: SHA256.hash(data: plist).map { String(format: "%02x", $0) }.joined(),
                               installer: script)
            } catch is CancellationError { throw CancellationError() }
            catch { continue }
        }
        throw URLError(.cannotLoadFromNetwork)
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
