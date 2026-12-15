import Foundation

// Only public repository metadata is fetched. A cache hit can display a
// hint, but an installation must always use a freshly resolved commit.
struct UpdateCheck {
    struct Release {
        let revision: String
        let version: String
        let firmware: [String: String]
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

    @MainActor static func query(fetch: (String, String) async throws -> Data) async throws -> Release {
        let data = try await fetch("commits/main", "application/vnd.github.sha")
        let sha = String(decoding: data, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
        guard sha.range(of: #"^[0-9a-f]{40}\z"#, options: .regularExpression) != nil else {
            throw URLError(.cannotDecodeContentData)
        }
        let plist = try await fetch("contents/host/menu-bar/Info.plist?ref=\(sha)", "application/vnd.github.raw+json")
        let values = try PropertyListSerialization.propertyList(from: plist, format: nil) as? [String: Any]
        guard let version = values?["CFBundleShortVersionString"] as? String, valid(version),
              let firmware = values?["AgentReminderFirmwareVersions"] as? [String: String],
              FirmwareBoard.allCases.allSatisfy({ valid(firmware[$0.rawValue] ?? "") }) else {
            throw URLError(.cannotDecodeContentData)
        }
        return Release(revision: sha, version: version, firmware: firmware)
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
