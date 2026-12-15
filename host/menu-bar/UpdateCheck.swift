import Foundation

// Only public repository metadata is fetched. A cache hit can display a
// hint, but an installation must always use a freshly resolved commit.
struct UpdateCheck {
    struct Release {
        let revision: String
        let version: String
    }

    private let defaults: UserDefaults
    private let key: String
    let installed: String
    private(set) var enabled: Bool
    private(set) var lastSuccess: Date?
    private(set) var failedAt: Date?
    private(set) var latest: String?

    init(installed: String, statePath: String, defaults: UserDefaults = .standard) {
        self.installed = installed
        self.defaults = defaults
        key = "AgentReminder.updates." + statePath
        let cache = defaults.dictionary(forKey: key)
        enabled = cache?["enabled"] as? Bool ?? true
        lastSuccess = cache?["lastSuccess"] as? Date
        failedAt = cache?["failedAt"] as? Date
        latest = cache?["latest"] as? String
    }

    private func save() {
        var record: [String: Any] = ["enabled": enabled]
        record["lastSuccess"] = lastSuccess
        record["failedAt"] = failedAt
        record["latest"] = latest
        defaults.set(record, forKey: key)
    }

    mutating func toggle() {
        enabled.toggle()
        save()
    }

    func due(at now: Date) -> Bool {
        guard enabled else { return false }
        guard let last = failedAt ?? lastSuccess else { return true }
        let elapsed = now.timeIntervalSince(last)
        return elapsed < 0 || elapsed >= (failedAt == nil ? 86400 : 3600)
    }

    mutating func record(_ result: Release?, at now: Date = Date()) {
        if let result {
            latest = result.version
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

    @MainActor static func query(fetch: (String, String) async throws -> Data) async throws -> Release {
        let data = try await fetch("commits/main", "application/vnd.github.sha")
        let sha = String(decoding: data, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
        guard sha.range(of: #"^[0-9a-f]{40}\z"#, options: .regularExpression) != nil else {
            throw URLError(.cannotDecodeContentData)
        }
        let plist = try await fetch("contents/host/menu-bar/Info.plist?ref=\(sha)", "application/vnd.github.raw+json")
        let values = try PropertyListSerialization.propertyList(from: plist, format: nil) as? [String: Any]
        guard let version = values?["CFBundleShortVersionString"] as? String, valid(version) else {
            throw URLError(.cannotDecodeContentData)
        }
        return Release(revision: sha, version: version)
    }
}

extension WirelessBoardStatus {
    var firmwareUpdate: FirmwareBoard? {
        guard needsPairing != true, ["usb", "ble", "wifi"].contains(transport),
              let fw, let model,
              UpdateCheck.newer(model.version, than: fw) else { return nil }
        return model
    }
}
