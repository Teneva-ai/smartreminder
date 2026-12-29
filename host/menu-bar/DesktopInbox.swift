import AppKit
import SwiftUI

struct Card: Decodable, Equatable {
    let id: String
    let title: String
    let detail: String?
    let host: String?
    let project: String?
    let conversation: String?
    let receivedTime: String?
    var unread: Bool?
    let kind: String?
    let interaction: Bool?
    let choices: [String]?
    let actionable: Bool?
    let operation: String?
    let agent: String?
    let ts: Double?
    let question: String?
    let questionOptions: [String]?
    let canReply: Bool?
    let localImages: Bool?
    let inHistory: Bool?

    var summary: String {
        [host, project, conversation, receivedTime].compactMap { $0 }
            .filter { !$0.isEmpty }.joined(separator: " · ")
    }

    var isRequest: Bool { unread == nil }
    var projectKey: String { project?.trimmingCharacters(in: .whitespacesAndNewlines) ?? "" }
    var hostKey: String { host?.trimmingCharacters(in: .whitespacesAndNewlines) ?? "" }
    var key: String { (isRequest ? "request/" : "notification/") + id }
    var options: [String] { questionOptions ?? choices ?? [] }
    var date: Date? { ts.map { Date(timeIntervalSince1970: $0 / 1000) } }

    enum TimeLocation { case projectList, dateList, detail }

    func inboxTime(_ location: TimeLocation, english: Bool) -> String? {
        // Older cards without a timestamp already carry MM-DD HH:mm from the host.
        guard let date else { return receivedTime }
        let calendar = Calendar.current
        // Use local wall-clock components so the Mac's 12-hour preference cannot
        // turn 00:05 into 12:05 or 14:30 into 2:30.
        let clock = String(format: "%02d:%02d", calendar.component(.hour, from: date),
                           calendar.component(.minute, from: date))
        if location == .dateList || (location == .projectList && calendar.isDateInToday(date)) { return clock }
        let day = date.formatted(.dateTime.month().day().locale(Locale(identifier: english ? "en" : "zh-Hans")))
        return "\(day) \(clock)"
    }

    var source: String {
        switch agent {
        case "codex": return "Codex"
        case "claude": return "Claude Code"
        case "workbuddy": return "WorkBuddy"
        case "antigravity": return "Antigravity"
        case "dsh": return "DSH"
        case nil, "", "test": return "SmartReminder"
        default: return agent ?? "SmartReminder"
        }
    }

    // Apply the same presentation to old history, fresh arrivals and the bell.
    // Never rewrite permission prompts, inline code or the stored notification.
    var displayDetail: String? {
        guard !isRequest, let detail, let first = detail.first(where: { !$0.isWhitespace }),
              first == "<" || first == "\\" || first == "&" else { return detail }
        var text = detail.trimmingCharacters(in: .whitespacesAndNewlines)
        if text.hasPrefix(#"\<heartbeat>"#) {
            text = text.replacingOccurrences(of: #"\<"#, with: "<")
        } else if text.hasPrefix("&lt;heartbeat&gt;") {
            text = text.replacingOccurrences(of: "&lt;", with: "<").replacingOccurrences(of: "&gt;", with: ">")
        }
        let clipped = text.hasSuffix("…")
        guard text.hasPrefix("<heartbeat>"), text.hasSuffix("</heartbeat>") || clipped,
              !text.contains("<!DOCTYPE"), !text.contains("<!ENTITY") else { return detail }
        // A shortened history card may end partway through a closing tag.
        if clipped, let start = text.range(of: "<message>")?.upperBound {
            let tail = text[start...]
            if let end = tail.range(of: "</message>")?.upperBound {
                text = text[..<end] + "</heartbeat>"
            } else {
                if let tag = tail.lastIndex(of: "<"), "</message>".hasPrefix(tail[tag...].dropLast()) {
                    text = text[..<tag] + "…"
                }
                if tail.hasPrefix("<![CDATA[") && !tail.contains("]]>") { text += "]]>" }
                text += "</message></heartbeat>"
            }
        }
        if let document = try? XMLDocument(xmlString: text, options: [.nodeLoadExternalEntitiesNever, .nodePreserveWhitespace]),
           let root = document.rootElement() {
            return root.elements(forName: "message").first?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines)
        }
        // Some senders include literal ampersands in the message.
        guard let start = text.range(of: "<message>")?.upperBound else { return nil }
        let rest = text[start...]
        let end = rest.range(of: "</message>")?.lowerBound ?? rest.range(of: "</heartbeat>")?.lowerBound ?? rest.endIndex
        return rest[..<end].trimmingCharacters(in: .whitespacesAndNewlines)
    }

    func matches(_ term: String) -> Bool {
        if term.isEmpty { return true }
        return ([source, title, displayDetail, operation, host, project, conversation, question].compactMap { $0 } + options)
            .contains { $0.localizedCaseInsensitiveContains(term) }
    }
}

struct DesktopInboxStatus: Decodable, Equatable {
    let days: Int
    let revision: String
    let warning: Bool
    var itemActions: Bool? = nil
    var batchActions: Bool? = nil
    var retentionOptions: [Int]? = nil

    // The server owns the available periods. A running older service accepts
    // only 1–7 days, even when a newer window has already opened.
    var dayChoices: [Int] { retentionOptions ?? Array(1...7) }
}

struct DesktopHistory: Decodable {
    let revision: String
    let notifications: [Card]
    var base: String? = nil
    var order: [String]? = nil
}

enum InboxCommand: Equatable {
    case decision(String, String)
    case option(String, Int)
    case answer(String, String)
    case reply(String, String)
}

enum InboxOutcome: String, Decodable {
    case sent, submitted, expired, busy, changed, missing, unsupported, unavailable, unknown

    func message(english: Bool) -> String {
        switch self {
        case .sent: return english ? "Sent to the original conversation." : "已发送到原会话。"
        case .submitted: return english ? "Submitted to the original request." : "已提交给原请求。"
        case .expired: return english ? "This item is no longer available." : "这条通知已过期或请求已处理。"
        case .busy: return english ? "The original conversation is busy. Check it in Codex." : "原会话正在忙，请在 Codex 中查看。"
        case .changed: return english ? "The original conversation changed. Review it before replying." : "原会话有变化，请先核对再回复。"
        case .missing: return english ? "Original conversation not found. Nothing was sent." : "找不到原会话，未发送。"
        case .unavailable, .unsupported:
            return english ? "Cannot reply to the original conversation. Check the Codex app and desktop connection."
                           : "无法回复原会话，请检查 Codex 应用和桌面连接。"
        case .unknown: return english ? "Delivery unconfirmed. Check the original conversation before retrying."
                                      : "无法确认送达，请先查看原会话再决定是否重试。"
        }
    }
}

@MainActor
final class DesktopInboxModel: ObservableObject {
    enum Grouping: String, CaseIterable {
        case flat, project, day

        init(preference: Any?) {
            // Older versions only stored a Boolean after an explicit choice.
            if let grouped = preference as? Bool { self = grouped ? .project : .day }
            else { self = Grouping(rawValue: preference as? String ?? "") ?? .flat }
        }

        func title(english: Bool) -> String {
            switch self {
            case .flat: return english ? "Ungrouped" : "不分组"
            case .project: return english ? "Group by Project" : "按工程分组"
            case .day: return english ? "Group by Date" : "按日期分组"
            }
        }
    }

    enum ItemAction: String {
        case read, unread, delete

        var shortcut: String { self == .delete ? "\u{8}" : "t" }
        var modifiers: NSEvent.ModifierFlags {
            switch self {
            case .read: return .command
            case .unread: return [.command, .shift]
            case .delete: return []
            }
        }
    }

    enum Filter: CaseIterable {
        case all, read, unread, pending

        var shortcut: String {
            switch self {
            case .all: return "1"
            case .read: return "2"
            case .unread: return "3"
            case .pending: return "4"
            }
        }

        func title(english: Bool) -> String {
            switch self {
            case .all: return english ? "All" : "全部"
            case .read: return english ? "Read" : "已读"
            case .unread: return english ? "Unread" : "未读"
            case .pending: return english ? "Pending" : "待处理"
            }
        }
    }
    struct Section: Identifiable {
        struct Origin: Hashable {
            let source: String
            let host: String
        }

        let id: String
        let cards: [Card]
        let origins: Set<Origin>

        init(id: String, cards: [Card], collectOrigins: Bool = true) {
            self.id = id
            self.cards = cards
            origins = collectOrigins ? Set(cards.lazy.map { Origin(source: $0.source, host: $0.hostKey) }) : []
        }

        var sharedOrigin: Origin? { origins.count == 1 ? origins.first : nil }
    }

    @Published var english: Bool
    @Published var query = "" { didSet { reconcileFilter() } }
    @Published var filter = Filter.all { didSet { reconcileFilter() } }
    @Published var hostFilter: String? { didSet { hostCounts = nil; reconcileFilter() } }
    @Published private(set) var grouping: Grouping = .flat
    var groupByProject: Bool { grouping == .project }
    @Published private(set) var collapsed: Set<String> = []
    @Published private(set) var focusedProject: String?
    private var foldedRowKey: String?
    @Published var pane: InboxPane = .list
    @Published var showPaneFocus = false
    static let defaultDetailSize: CGFloat = 15
    @Published private(set) var detailSize = defaultDetailSize
    var focusedReplyKey: String?
    var onFocusList: (() -> Void)?
    var onCopy: (String) -> Void = { text in
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
    }
    @Published var findRequest = 0
    @Published var replyRequest = 0
    @Published private(set) var notices: [Card] = [] {
        didSet {
            visibleCache = nil
            hostCache = nil
            hostCounts = nil
            unreadIDs = notices.filter { $0.unread == true }.map(\.id)
        }
    }
    @Published private(set) var requests: [Card] = [] {
        didSet {
            visibleCache = nil
            hostCache = nil
            hostCounts = nil
        }
    }
    @Published private(set) var selectedKeys = Set<String>()
    private(set) var selectedKey: String?
    private var anchorKey: String?
    let dictation = InboxDictation()
    @Published private(set) var status: DesktopInboxStatus?
    @Published private(set) var connected = false
    @Published private(set) var canResolve = false
    @Published var loading = false
    @Published var loadFailed = false
    @Published var savingDays = false
    @Published private(set) var editing: Set<String> = []
    @Published private(set) var sending: Set<String> = []
    @Published private(set) var outcomes: [String: InboxOutcome] = [:]
    @Published private var drafts: [String: String] = [:]
    @Published private var choices: [String: Int] = [:]
    private(set) var revision: String?
    private(set) var lastEdit = 0
    private var preferred: Card?
    private var opened = false
    private var openedUnread: String? { didSet { visibleCache = nil } }
    private var visibleCache: [Card]? { didSet { sectionsCache = nil } }
    private var sectionsCache: [Section]?
    private var hostCache: [String]?
    private var hostCounts: (notifications: Int, pending: Int, unread: [String])?
    private(set) var unreadIDs: [String] = []

    var onRead: (([String]) -> Void)?
    var onClear: ((String) -> Void)?
    var onRefresh: (() -> Void)?
    var onDays: ((Int) -> Void)?
    var onGrouping: ((Grouping) -> Void)?
    var confirmDelete: (([Card]) -> Bool)?
    var onItemAction: (([String], ItemAction) async -> Bool)?
    var onSubmit: ((InboxCommand) async -> InboxOutcome)?

    init(english: Bool) { self.english = english }
    func label(_ chinese: String, _ english: String) -> String { self.english ? english : chinese }

    static func dayLabel(_ days: Int, english: Bool) -> String {
        english ? (days == 1 ? "1 day" : "\(days) days") : "\(days) 天"
    }

    var selected: Card? {
        guard selectedKeys.count == 1, let key = selectedKey else { return nil }
        return requests.first { $0.key == key } ?? notices.first { $0.key == key }
    }

    var hosts: [String] {
        if let hostCache { return hostCache }
        let names = Set((requests + notices).map(\.hostKey))
        let result = names.sorted { $0.localizedStandardCompare($1) == .orderedAscending }
        hostCache = result
        return result
    }

    func hostName(_ key: String) -> String {
        key.isEmpty ? label("未知主机", "Unknown host") : key
    }

    func projectSource(_ group: Section) -> String {
        if let origin = group.sharedOrigin { return origin.source + " · " + hostName(origin.host) }
        return label("\(group.origins.count) 个来源", "\(group.origins.count) sources")
    }

    var counts: (notifications: Int, pending: Int, unread: [String]) {
        guard let hostFilter else { return (notices.count, requests.count, unreadIDs) }
        if let hostCounts { return hostCounts }
        let messages = notices.filter { $0.hostKey == hostFilter }
        let pending = requests.filter { $0.hostKey == hostFilter }
        let totals = (messages.count, pending.count, messages.filter { $0.unread == true }.map(\.id))
        hostCounts = totals
        return totals
    }

    var canMarkAllRead: Bool { connected && !loadFailed && editing.isEmpty && !counts.unread.isEmpty }
    var canClearHistory: Bool {
        revision != nil && connected && !loadFailed && !notices.isEmpty && !loading && sending.isEmpty && editing.isEmpty
    }
    func markAllRead() { if canMarkAllRead { onRead?(counts.unread) } }
    func clearHistory() { if canClearHistory, let revision { onClear?(revision) } }

    var sections: [Section] {
        if let sectionsCache { return sectionsCache }
        let cards = visible
        if grouping == .flat {
            let result = cards.isEmpty ? [] : [Section(id: "flat", cards: cards, collectOrigins: false)]
            sectionsCache = result
            return result
        }
        // Grouped views keep projects with live requests at the top.
        var order = [String]()
        var groups = [String: [Card]]()
        let calendar = Calendar.current
        for card in cards {
            let id: String
            if groupByProject { id = card.projectKey }
            else if card.isRequest { id = "pending" }
            else if let date = card.date { id = String(calendar.startOfDay(for: date).timeIntervalSince1970) }
            else { id = "other" }
            if groups[id] == nil { order.append(id) }
            groups[id, default: []].append(card)
        }
        let result = order.map { Section(id: $0, cards: groups[$0]!, collectOrigins: groupByProject) }
        sectionsCache = result
        return result
    }

    // Keep a collapsed header reachable even when it was the only project.
    // Reopening it previews the same row without generating a read receipt.
    func toggleProject(_ id: String) {
        if collapsed.remove(id) != nil {
            if focusedProject == id {
                let rows = sections.first { $0.id == id }?.cards ?? []
                preview((rows.first { $0.key == foldedRowKey } ?? rows.first)?.key)
            }
        } else {
            let old = selectedKey
            collapsed.insert(id)
            keepVisibleSelection()
            if selectedKeys.isEmpty {
                focusedProject = id
                foldedRowKey = old
            }
        }
    }

    func foldProject(_ fold: Bool) {
        guard groupByProject else { return }
        if fold, let key = selectedKey, let row = orderedCards.first(where: { $0.key == key }) {
            toggleProject(row.projectKey)
        } else if !fold, let id = focusedProject, collapsed.contains(id) {
            toggleProject(id)
        }
    }

    func setGrouping(_ value: Grouping) {
        guard grouping != value else { return }
        grouping = value
        visibleCache = nil
        collapsed.removeAll()
        focusedProject = nil
        onGrouping?(value)
    }

    var visible: [Card] {
        // Editing a reply doesn't change the filtered history.
        if let visibleCache { return visibleCache }
        let term = query.trimmingCharacters(in: .whitespacesAndNewlines)
        var cards: [Card]
        switch filter {
        case .all:
            cards = requests + notices
        case .read:
            cards = notices.filter { $0.unread == false }
        case .unread:
            // Keep the selected item in place when opening it clears its unread dot.
            cards = notices.filter { $0.unread == true || $0.key == openedUnread }
        case .pending:
            cards = requests
        }
        if !term.isEmpty { cards = cards.filter { $0.matches(term) } }
        if let hostFilter { cards = cards.filter { $0.hostKey == hostFilter } }
        if grouping == .flat {
            // Interleave requests and notifications. Keep the service's sequence
            // for messages received within the same millisecond.
            cards.sort { ($0.ts ?? 0) > ($1.ts ?? 0) }
        }
        visibleCache = cards
        return cards
    }

    private func reconcileFilter() {
        openedUnread = nil
        collapsed.removeAll()
        focusedProject = nil
        keepVisibleSelection()
    }

    func update(status: DesktopInboxStatus?, requests: [Card], canResolve: Bool, fallback: [Card]) {
        if !connected { connected = true }
        if self.canResolve != canResolve { self.canResolve = canResolve }
        if self.status != status { self.status = status }
        if status?.batchActions != true && selectedKeys.count > 1 { preview(selectedKey) }
        if self.requests != requests {
            let prior = Set(self.requests.map(\.key))
            for request in requests where !prior.contains(request.key) && outcomes[request.key] == .expired {
                outcomes[request.key] = nil
            }
            self.requests = requests
            removeStaleDrafts()
        }
        if status == nil {
            // A still-running older service offers its grouped view during an upgrade.
            revision = nil
            if loadFailed { loadFailed = false }
            if notices != fallback { notices = fallback }
            selectInitial()
        }
    }

    func offline() {
        dictation.cancel()
        if connected { connected = false }
    }

    func apply(_ history: DesktopHistory) {
        if let base = history.base, let order = history.order {
            guard revision == base else { revision = nil; return }
            var messages = Dictionary(notices.map { ($0.id, $0) }, uniquingKeysWith: { _, last in last })
            for card in history.notifications { messages[card.id] = card }
            let updated = order.compactMap { messages[$0] }
            guard updated.count == order.count else { revision = nil; return }
            notices = updated
        } else {
            notices = history.notifications
        }
        revision = history.revision
        loadFailed = false
        removeStaleDrafts()
        selectInitial()
    }

    private func removeStaleDrafts() {
        let keys = Set((requests + notices).map(\.key))
        if selectedKeys.count > 1 { keepVisibleSelection() }
        if selected?.canReply != true { dictation.cancel() }
        if let key = selectedKey, !keys.contains(key), outcomes[key] == nil && !sending.contains(key) {
            outcomes[key] = .expired
        }
        drafts = drafts.filter { keys.contains($0.key) }
        choices = choices.filter { keys.contains($0.key) }
        outcomes = outcomes.filter { keys.contains($0.key) || $0.key == selectedKey }
    }

    private func selectInitial() {
        if let card = preferred {
            preferred = nil
            if let match = notices.first(where: { $0.key == card.key }) { select(match) }
            else { preview(card.key) }
        } else if !opened, let first = visible.first {
            // Showing the window is a preview, never a read or an approval.
            preview(first.key)
        }
        opened = true
    }

    func reveal(_ card: Card) {
        if let hostFilter, hostFilter != card.hostKey { self.hostFilter = nil }
        filter = .all
        query = ""
        if card.isRequest { select(card) }
        else if let match = notices.first(where: { $0.key == card.key }) { select(match) }
        else {
            preview(nil)
            preferred = card
        }
    }

    private func preview(_ key: String?) {
        setSelection(key.map { [$0] } ?? [], lead: key, anchor: key)
    }

    private func setSelection(_ keys: Set<String>, lead: String?, anchor: String?) {
        let focus = lead.flatMap { keys.contains($0) ? $0 : nil } ??
            (keys.isEmpty ? nil : orderedCards.first { keys.contains($0.key) }?.key)
        if focusedProject != nil { focusedProject = nil }
        if selectedKey != focus || keys.count != 1 {
            focusedReplyKey = nil
            dictation.cancel()
        }
        if let openedUnread, !keys.contains(openedUnread) { self.openedUnread = nil }
        anchorKey = anchor.flatMap { keys.contains($0) ? $0 : nil } ?? focus
        selectedKey = focus
        selectedKeys = keys
    }

    private func keepVisibleSelection() {
        guard !selectedKeys.isEmpty else { return }
        let remaining = selectedKeys.intersection(orderedCards.map(\.key))
        if remaining != selectedKeys { setSelection(remaining, lead: selectedKey, anchor: anchorKey) }
    }

    func select(_ card: Card, modifiers: NSEvent.ModifierFlags = []) {
        preferred = nil
        opened = true
        if !modifiers.intersection([.command, .shift]).isEmpty {
            // A range follows the displayed order, omitting collapsed projects
            // and live requests. Selecting a range must not send read receipts.
            guard !card.isRequest, status?.batchActions == true else { return }
            let rows = orderedCards.filter { !$0.isRequest }
            guard let end = rows.firstIndex(where: { $0.key == card.key }) else { return }
            var keys = modifiers.contains(.command) ? selectedKeys.intersection(rows.map(\.key)) : []
            if modifiers.contains(.shift) {
                let start = rows.firstIndex { $0.key == anchorKey } ?? end
                keys.formUnion(rows[min(start, end)...max(start, end)].map(\.key))
                setSelection(keys, lead: card.key, anchor: rows[start].key)
            } else if keys.remove(card.key) != nil {
                setSelection(keys, lead: selectedKey, anchor: anchorKey)
            } else {
                keys.insert(card.key)
                setSelection(keys, lead: card.key, anchor: card.key)
            }
            return
        }
        if filter == .unread { openedUnread = card.key }
        if collapsed.contains(card.projectKey) { collapsed.remove(card.projectKey) }
        preview(card.key)
        if card.unread == true && connected && !editing.contains(card.key) { onRead?([card.id]) }
    }

    func moveSelection(down: Bool, edge: Bool, extending: Bool) {
        if extending && status?.batchActions != true { return }
        // Include the hidden rows only to locate a folded header in display
        // order. A range or a jump to an edge always skips its contents.
        let folded = groupByProject && !collapsed.isEmpty
        let rows = folded ? sections.flatMap(\.cards) : orderedCards
        let forward = edge ? !down : down
        let step = forward ? 1 : -1
        var index = forward ? 0 : rows.count - 1
        if !edge {
            if let project = focusedProject, let header = rows.firstIndex(where: { $0.projectKey == project }) {
                index = header + step
            } else if let current = rows.firstIndex(where: { $0.key == selectedKey }) {
                index = current + step
            }
        }
        while rows.indices.contains(index) {
            let row = rows[index]
            if folded && collapsed.contains(row.projectKey) {
                if !edge && !extending && row.projectKey != focusedProject {
                    preview(nil)
                    foldedRowKey = nil
                    focusedProject = row.projectKey
                    return
                }
            } else if !extending || !row.isRequest {
                if selectedKeys.count != 1 || selectedKey != row.key {
                    select(row, modifiers: extending ? .shift : [])
                }
                return
            }
            index += step
        }
    }

    func selectAllNotifications() {
        guard status?.batchActions == true else { return }
        let keys = orderedCards.compactMap { $0.isRequest ? nil : $0.key }
        guard !keys.isEmpty else { return }
        setSelection(Set(keys), lead: keys.last, anchor: keys.first)
    }

    func cancelSelection() {
        if selectedKeys.count > 1 { preview(selectedKey) }
        else if !query.isEmpty { query = "" }
    }

    private func resizedDetail(by step: Int) -> CGFloat {
        step == 0 ? Self.defaultDetailSize : min(28, max(11, detailSize + CGFloat(step)))
    }

    func canResizeDetail(by step: Int) -> Bool { resizedDetail(by: step) != detailSize }
    func resizeDetail(by step: Int) { detailSize = resizedDetail(by: step) }

    func copyNotifications(_ cards: [Card]) {
        guard !cards.isEmpty else { return }
        let blocks = cards.map { card in
            let origin = [card.source, card.project, hostName(card.hostKey), card.inboxTime(.detail, english: english)]
                .compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · ")
            let fields = [card.subject, card.subject == card.title ? nil : card.title, origin,
                          card.question ?? card.displayDetail, card.operation]
            return fields.compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: "\n")
        }
        onCopy(blocks.joined(separator: "\n\n"))
    }

    func canEdit(_ card: Card) -> Bool {
        !card.isRequest && connected && !loadFailed && revision != nil && status?.itemActions == true &&
            !sending.contains(card.key) && !editing.contains(card.key)
    }

    struct Targets {
        let cards: [Card]
        let unread: Int
        let enabled: Bool
        var count: Int { cards.count }

        func allows(_ action: ItemAction) -> Bool {
            guard enabled && count > 0 else { return false }
            switch action {
            case .read: return unread > 0
            case .unread: return unread < count
            case .delete: return true
            }
        }
    }

    func targets(_ cards: [Card]) -> Targets {
        Targets(cards: cards, unread: cards.filter { $0.unread == true }.count,
                enabled: cards.allSatisfy(canEdit) && (cards.count == 1 || status?.batchActions == true))
    }

    var selectionTargets: Targets? {
        if let card = selected, !card.isRequest, orderedCards.contains(where: { $0.key == card.key }) {
            return targets([card])
        }
        return batch
    }

    var batch: Targets? {
        guard selectedKeys.count > 1 else { return nil }
        return targets(orderedCards.filter { selectedKeys.contains($0.key) && !$0.isRequest })
    }

    func perform(_ action: ItemAction, on cards: [Card]) {
        // Capture the menu's targets, independent of later arrivals or scrolling.
        let keys = Set(cards.map(\.key))
        guard let onItemAction, !keys.isEmpty, cards.count == keys.count else { return }
        func stillValid() -> Bool {
            guard keys.count == 1 || (keys == selectedKeys && status?.batchActions == true) else { return false }
            let visible = orderedCards.filter { keys.contains($0.key) }
            return visible.count == keys.count && visible.allSatisfy(canEdit)
        }
        guard stillValid() else { return }
        if action == .delete {
            guard !dictation.active, confirmDelete?(cards) == true, stillValid() else { return }
        } else if !cards.contains(where: { $0.unread != (action == .unread) }) { return }

        editing.formUnion(keys)
        Task {
            defer {
                editing.subtract(keys)
                onRefresh?()
            }
            guard await onItemAction(cards.map(\.id), action) else { return }
            finish(action, keys: keys)
        }
    }

    private func finish(_ action: ItemAction, keys: Set<String>) {
        lastEdit += 1
        if action == .delete {
            if !selectedKeys.isEmpty && selectedKeys.isSubset(of: keys) {
                // Preview a surviving neighbour without marking it read.
                let cards = orderedCards
                let index = cards.firstIndex { keys.contains($0.key) } ?? cards.endIndex
                let next = cards[index...].first { !keys.contains($0.key) } ?? cards[..<index].last
                preview(next?.key)
            }
            notices.removeAll { keys.contains($0.key) }
            keepVisibleSelection()
            removeStaleDrafts()
        } else {
            if let openedUnread, keys.contains(openedUnread) { self.openedUnread = nil }
            var updated = notices
            for index in updated.indices where keys.contains(updated[index].key) {
                updated[index].unread = action == .unread
            }
            notices = updated
            keepVisibleSelection()
        }
    }

    var orderedCards: [Card] {
        if grouping == .flat { return visible }
        return sections.filter { !groupByProject || !collapsed.contains($0.id) }.flatMap(\.cards)
    }

    func draft(_ card: Card) -> String { drafts[card.key] ?? "" }
    func choice(_ card: Card) -> Int? { choices[card.key] }

    func edit(_ text: String, for card: Card) {
        guard selectedKeys.count == 1, card.key == selectedKey, card.canReply == true, !sending.contains(card.key), !editing.contains(card.key) else { return }
        drafts[card.key] = text
        choices[card.key] = nil
        outcomes[card.key] = nil
    }

    func choose(_ index: Int, for card: Card) {
        guard card.key == selectedKey, card.options.indices.contains(index), enabled(card) else { return }
        choices[card.key] = choice(card) == index ? nil : index
        outcomes[card.key] = nil
    }

    func enabled(_ card: Card) -> Bool {
        connected && !loadFailed && !dictation.active && card == selected && !sending.contains(card.key) && !editing.contains(card.key) &&
            (!card.isRequest || (canResolve && card.actionable == true && outcomes[card.key] != .submitted))
    }

    var canCompose: Bool {
        guard let card = selected, card.canReply == true, !card.isRequest || card.interaction == true else { return false }
        return enabled(card)
    }

    var canFocusTextReply: Bool {
        guard let card = selected else { return false }
        return choice(card) == nil && canCompose
    }

    func focusReply() {
        guard canCompose, let card = selected else { return }
        if let index = choice(card) { choose(index, for: card) }
        replyRequest += 1
    }

    func dictate(_ card: Card) {
        guard card.canReply == true, enabled(card), choice(card) == nil else { return }
        dictation.start(english: english, prefix: draft(card)) { [weak self] text in
            self?.edit(text, for: card)
        }
    }

    func command(for card: Card, decision: String? = nil) -> InboxCommand? {
        guard enabled(card) else { return nil }
        if let decision {
            guard card.isRequest && (decision == "skip" || (card.interaction != true && ["allow", "deny"].contains(decision)))
            else { return nil }
            return .decision(card.id, decision)
        }
        if card.isRequest, let index = choice(card), card.options.indices.contains(index) {
            if card.questionOptions != nil { return .option(card.id, index) }
            if card.options.count == 2 { return .decision(card.id, index == 0 ? "deny" : "allow") }
        }
        let text = draft(card)
        guard card.canReply == true, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              text.utf16.count <= 4000, !text.contains("\0") else { return nil }
        return card.isRequest ? .answer(card.id, text) : .reply(card.id, text)
    }

    func send(_ card: Card, decision: String? = nil) {
        guard let command = command(for: card, decision: decision), let onSubmit else { return }
        let key = card.key
        if card.unread == true { onRead?([card.id]) }
        sending.insert(key)
        outcomes[key] = nil
        Task {
            let result = await onSubmit(command)
            sending.remove(key)
            outcomes[key] = result
            if result == .sent || result == .submitted {
                drafts[key] = nil
                choices[key] = nil
            }
            onRefresh?()
        }
    }
}

@MainActor
final class DesktopInboxController: NSWindowController, NSWindowDelegate {
    let model: DesktopInboxModel
    var onClose: (() -> Void)?
    var onMinimize: (() -> Void)?
    var onClosePage: (() -> Void)?
    var onSearch: (() -> Void)?
    var isShowingInbox: () -> Bool = { true }

    init(english: Bool) {
        model = DesktopInboxModel(english: english)
        let panel = InboxWindow(contentRect: NSRect(x: 0, y: 0, width: 1080, height: 700),
                             styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        super.init(window: panel)
        panel.title = "SmartReminder"
        panel.isReleasedWhenClosed = false
        panel.delegate = self
        panel.model = model
        panel.owner = self
        model.onFocusList = { [weak panel] in panel?.focusPane(.list, keyboard: false) }
        // The empty state must not shrink the window below the reply controls.
        let content = NSHostingView(rootView: DesktopInboxView(model: model).frame(minWidth: 830, minHeight: 520))
        content.sizingOptions = [.minSize]
        panel.contentView = content
        panel.center()
        if NSApp.activationPolicy() != .prohibited { panel.setFrameAutosaveName("SmartReminderInbox") }
    }

    required init?(coder: NSCoder) { fatalError() }

    func windowWillMiniaturize(_ notification: Notification) { model.dictation.cancel() }
    func windowWillClose(_ notification: Notification) {
        model.dictation.cancel()
        onClose?()
    }
}

private extension Card {
    var symbol: String {
        if isRequest { return interaction == true ? "questionmark.bubble.fill" : "checkmark.shield.fill" }
        switch kind {
        case "done": return "checkmark.circle.fill"
        case "input", "idle": return "ellipsis.bubble.fill"
        case "test": return "bell.fill"
        default: return "envelope.fill"
        }
    }
    var tint: Color {
        if isRequest { return interaction == true ? .indigo : .orange }
        return kind == "done" ? .teal : .blue
    }
    var subject: String {
        if let conversation, !conversation.isEmpty, !["Untitled chat", "未命名对话"].contains(conversation) {
            return conversation
        }
        return title
    }
    var preview: String {
        let value = [question, displayDetail, operation, title].compactMap { $0 }.first { !$0.isEmpty } ?? ""
        guard localImages == true, value.prefix(180).contains("](") else { return value }
        return InboxDetailPart.parse(String(value.prefix(2304)), local: true).map {
            switch $0 {
            case .text(let text): return text
            case .image(let caption, _): return caption
            }
        }.joined(separator: " · ")
    }
}

// Both panes start at the same edge, including when the reader is scrolled.
private enum InboxLayout {
    static let headerHeight: CGFloat = 148
}

// When Pending is active, none of the three read-state segments should look
// selected. NSSegmentedControl can represent that state without a dummy item.
@MainActor
private struct InboxReadFilter: NSViewRepresentable {
    typealias Filter = DesktopInboxModel.Filter
    static let choices: [Filter] = [.all, .read, .unread]
    @Binding var selection: Filter
    let english: Bool

    @MainActor final class Coordinator: NSObject {
        let selection: Binding<Filter>
        init(_ selection: Binding<Filter>) { self.selection = selection }

        @objc func choose(_ sender: NSSegmentedControl) {
            let index = sender.selectedSegment
            if choices.indices.contains(index) { selection.wrappedValue = choices[index] }
        }
    }

    func makeCoordinator() -> Coordinator { Coordinator($selection) }

    func makeNSView(context: Context) -> NSSegmentedControl {
        let control = NSSegmentedControl(labels: Self.choices.map { $0.title(english: english) },
                                         trackingMode: .selectOne, target: context.coordinator,
                                         action: #selector(Coordinator.choose(_:)))
        control.segmentDistribution = .fill
        control.setContentHuggingPriority(.defaultLow, for: .horizontal)
        control.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        return control
    }

    func updateNSView(_ control: NSSegmentedControl, context: Context) {
        control.setAccessibilityLabel(english ? "Filter" : "筛选")
        for (index, filter) in Self.choices.enumerated() {
            let title = filter.title(english: english)
            if control.label(forSegment: index) != title { control.setLabel(title, forSegment: index) }
        }
        control.selectedSegment = Self.choices.firstIndex(of: selection) ?? -1
    }
}

@MainActor
private struct DesktopInboxView: View {
    @ObservedObject var model: DesktopInboxModel
    @Environment(\.colorScheme) private var scheme
    @FocusState private var searching: Bool
    private func label(_ zh: String, _ en: String) -> String { model.label(zh, en) }

    var body: some View {
        VStack(spacing: 0) {
            if !model.connected {
                warning(label("正在重新连接本机服务，暂时无法回复。", "Reconnecting to the local service. Replies are paused."))
            } else if model.loadFailed {
                warning(label("无法读取通知历史，正在重试。", "Could not load notification history. Retrying."))
            } else if model.status?.warning == true {
                warning(label("无法完整读写本机通知历史，请检查存储空间和文件权限。",
                              "Some history could not be read or saved. Check disk space and file permissions."))
            } else if model.status == nil {
                warning(label("当前服务只提供分组通知，更新服务后可查看历史并回复。",
                              "This service offers grouped notifications only. Update it for history and text replies."))
            }
            HSplitView {
                sidebar
                    .frame(minWidth: 310, idealWidth: 354, maxWidth: 398)
                    .overlay(paneFocus(.list))
                    .background(scheme == .dark ? Color(nsColor: .windowBackgroundColor) : Color(red: 0.959, green: 0.967, blue: 0.982))
                reader
                    .frame(minWidth: 492, maxWidth: .infinity, maxHeight: .infinity)
                    .background(Color(nsColor: .textBackgroundColor))
                    .overlay(paneFocus(.detail))
            }
        }
        .environment(\.locale, Locale(identifier: model.english ? "en" : "zh-Hans"))
        .accentColor(.blue)
    }

    @ViewBuilder private func paneFocus(_ pane: InboxPane) -> some View {
        if model.showPaneFocus && model.pane == pane {
            RoundedRectangle(cornerRadius: 6).strokeBorder(Color.accentColor.opacity(0.75), lineWidth: 2)
                .allowsHitTesting(false).accessibilityHidden(true)
        }
    }

    private func warning(_ message: String) -> some View {
        HStack {
            Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.orange)
            Text(message)
            Spacer()
            Button(label("重试", "Retry")) { model.onRefresh?() }
        }.padding(.horizontal, 18).padding(.vertical, 8).background(Color.orange.opacity(0.1))
    }

    private var sidebar: some View {
        VStack(spacing: 0) {
            VStack(spacing: 0) {
                HStack(spacing: 9) {
                    let title = Text(label("收件箱", "Inbox")).font(.system(size: 22, weight: .bold))
                    // Make room for a long unread count before truncating the title.
                    ViewThatFits(in: .horizontal) {
                        HStack(spacing: 9) {
                            Image(systemName: "tray.fill").font(.system(size: 20)).foregroundStyle(.blue)
                            title
                        }
                        title.lineLimit(1).minimumScaleFactor(0.75)
                    }
                    let count = model.counts.unread.count
                    if count > 0 {
                        Text("\(count)").font(.system(size: 12, weight: .semibold)).foregroundStyle(.white)
                            .fixedSize()
                            .padding(.horizontal, 7).padding(.vertical, 2).background(.blue, in: Capsule())
                            .accessibilityLabel(label("\(count) 条未读", "\(count) unread"))
                    }
                    Spacer(minLength: 4)
                    pendingFilter.fixedSize()
                    Menu {
                        ForEach(DesktopInboxModel.Grouping.allCases, id: \.self) { mode in
                            Button { model.setGrouping(mode) } label: {
                                let title = mode.title(english: model.english)
                                if model.grouping == mode { Label(title, systemImage: "checkmark") }
                                else { Text(title) }
                            }
                        }
                        Divider()
                        Button(label("全部标为已读", "Mark all as read")) { model.markAllRead() }
                            .disabled(!model.canMarkAllRead)
                        if model.revision != nil {
                            Divider()
                            Button(label("清除所有主机的通知历史…", "Clear history for all hosts…"), role: .destructive) {
                                model.clearHistory()
                            }.disabled(!model.canClearHistory)
                        }
                    } label: {
                        Image(systemName: "ellipsis.circle").font(.system(size: 17))
                    }
                    .menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize()
                    .help(label("收件箱操作", "Inbox actions"))
                    .accessibilityLabel(label("收件箱操作", "Inbox actions"))
                }
                Spacer(minLength: 10)
                filterRow
                Spacer(minLength: 10)
                HStack(spacing: 7) {
                    Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                    TextField(label("搜索通知", "Search notifications"), text: $model.query)
                        .textFieldStyle(.plain).focused($searching)
                    if !model.query.isEmpty {
                        Button { model.query = "" } label: { Image(systemName: "xmark.circle.fill") }
                            .buttonStyle(.plain).foregroundStyle(.secondary)
                            .accessibilityLabel(label("清除搜索", "Clear search"))
                    }
                }
                .padding(.horizontal, 10).frame(height: 32)
                .background(Color(nsColor: .textBackgroundColor), in: RoundedRectangle(cornerRadius: 8))
                .overlay(RoundedRectangle(cornerRadius: 8).stroke(searching ? Color.blue : Color.secondary.opacity(0.2)))
                .onTapGesture { searching = true }
                .onChange(of: model.findRequest) { _ in searching = true }
                .onChange(of: searching) { focused in
                    if focused { model.showPaneFocus = false }
                }
            }.padding(.horizontal, 18).padding(.top, 18).padding(.bottom, 14)
                .frame(height: InboxLayout.headerHeight)
            Divider()
            messageList
            Divider()
            HStack {
                let count = model.counts.notifications
                Text(label("共 \(count) 条通知", count == 1 ? "1 notification" : "\(count) notifications"))
                    .font(.system(size: 12)).foregroundStyle(.secondary)
                Spacer()
                if let status = model.status {
                    let days = DesktopInboxModel.dayLabel(status.days, english: model.english)
                    Menu {
                        Picker(label("通知保留时间", "Keep notifications"), selection: Binding(
                            get: { status.days }, set: { model.onDays?($0) })) {
                            ForEach(status.dayChoices, id: \.self) { day in
                                Text(DesktopInboxModel.dayLabel(day, english: model.english)).tag(day)
                            }
                        }.pickerStyle(.inline)
                    } label: {
                        Label(label("保留 \(days)", "Keep \(days)"), systemImage: "clock.arrow.circlepath")
                    }.menuStyle(.borderlessButton).fixedSize().disabled(!model.connected || model.savingDays)
                }
            }.padding(.horizontal, 18).frame(height: 44)
        }
    }

    private var pendingFilter: some View {
        let active = model.filter == .pending
        let count = model.counts.pending
        let name = DesktopInboxModel.Filter.pending.title(english: model.english)
        return Button {
            model.filter = active ? .all : .pending
        } label: {
            Label(count > 0 ? "\(name) \(count)" : name, systemImage: "checkmark.shield")
                .lineLimit(1)
                .foregroundStyle(active ? Color.white : count > 0 ? Color.accentColor : Color.secondary)
                .padding(.horizontal, 8).frame(height: 23)
                .background(active ? Color.accentColor : Color.secondary.opacity(0.1), in: Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(active ? .isSelected : [])
        .help(active ? label("显示全部", "Show all") : label("只看待处理请求", "Show pending requests"))
    }

    private var filterRow: some View {
        HStack(spacing: 10) {
            InboxReadFilter(selection: $model.filter, english: model.english)
                .frame(minWidth: 150, maxWidth: 190)
            hostPicker
        }
        .frame(height: 26)
    }

    private var hostPicker: some View {
        let all = label("全部主机", "All hosts")
        let selected = model.hostFilter.map(model.hostName) ?? all
        return Picker(label("主机", "Host"), selection: $model.hostFilter) {
            Text(all).tag(String?.none)
            ForEach(model.hosts, id: \.self) { host in
                Text(model.hostName(host)).tag(Optional(host))
            }
            if let host = model.hostFilter, !model.hosts.contains(host) {
                Text(model.hostName(host)).tag(Optional(host))
            }
        }.labelsHidden().pickerStyle(.menu).lineLimit(1).truncationMode(.middle)
            .frame(minWidth: 90, maxWidth: .infinity, alignment: .trailing)
            .accessibilityLabel(label("主机", "Host")).accessibilityValue(selected)
            .help(label("按主机筛选", "Filter by host") + " · " + selected)
    }

    private func section(_ card: Card) -> String {
        if card.isRequest { return label("待处理", "Pending") }
        guard let date = card.date else { return label("通知", "Notifications") }
        if Calendar.current.isDateInToday(date) { return label("今天", "Today") }
        if Calendar.current.isDateInYesterday(date) { return label("昨天", "Yesterday") }
        return date.formatted(.dateTime.month().day().weekday().locale(Locale(identifier: model.english ? "en" : "zh-Hans")))
    }

    @ViewBuilder private var messageList: some View {
        let cards = model.visible
        if cards.isEmpty {
            VStack(spacing: 10) {
                if model.loading && model.revision == nil { ProgressView().controlSize(.small) }
                else {
                    Image(systemName: model.query.isEmpty ? "tray" : "magnifyingglass").font(.title)
                Text(!model.query.isEmpty || model.hostFilter != nil ? label("没有匹配的通知", "No matches") :
                        model.filter == .pending ? label("暂无待处理事项", "No pending requests") :
                        model.filter == .read ? label("没有已读通知", "No read notifications") :
                        model.filter == .unread ? label("没有未读通知", "No unread notifications") :
                        label("暂无通知", "No notifications"))
                }
            }.foregroundStyle(.secondary).frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
            let batch = model.batch
            ScrollViewReader { proxy in
                ScrollView {
                    LazyVStack(spacing: 1) {
                        ForEach(model.sections) { group in
                            if model.groupByProject { projectHeader(group).id("project/" + group.id) }
                            else if model.grouping == .day, let first = group.cards.first {
                                Text(section(first)).font(.system(size: 12, weight: .semibold))
                                    .foregroundStyle(.secondary).padding(.horizontal, 11).padding(.top, 14).padding(.bottom, 6)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                            }
                            if !model.groupByProject || !model.collapsed.contains(group.id) {
                                ForEach(group.cards, id: \.key) { card in
                                    row(card, showOrigin: !model.groupByProject || group.sharedOrigin == nil, batch: batch).id(card.key)
                                }
                            }
                        }
                    }.padding(.horizontal, 9).padding(.bottom, 12)
                }
                .onChange(of: model.selectedKey) { key in if let key { proxy.scrollTo(key) } }
                .onChange(of: model.grouping) { _ in if let key = model.selectedKey { proxy.scrollTo(key) } }
                .onAppear { if let key = model.selectedKey { proxy.scrollTo(key) } }
                .onChange(of: model.focusedProject) { id in
                    if let id { proxy.scrollTo("project/" + id) }
                }
            }
        }
    }

    private func projectHeader(_ group: DesktopInboxModel.Section) -> some View {
        let folded = model.collapsed.contains(group.id)
        let name = group.id.isEmpty ? label("未归类", "No project") : group.id
        let source = model.projectSource(group)
        return Button {
            model.onFocusList?()
            model.toggleProject(group.id)
        } label: {
            HStack(spacing: 5) {
                Image(systemName: folded ? "chevron.right" : "chevron.down").font(.system(size: 10, weight: .semibold))
                    .foregroundStyle(.secondary).frame(width: 11)
                Image(systemName: "folder").foregroundStyle(.secondary)
                Text(name).lineLimit(1).allowsTightening(true).minimumScaleFactor(0.9).truncationMode(.middle)
                Text("\(group.cards.count)").font(.system(size: 11, weight: .medium)).foregroundStyle(.secondary)
                    .padding(.horizontal, 5).padding(.vertical, 1)
                    .background(Color.secondary.opacity(0.10), in: Capsule()).fixedSize()
                Spacer(minLength: 2)
                Text(source).font(.system(size: 12, weight: .medium)).foregroundStyle(.secondary)
                    .lineLimit(1).allowsTightening(true).minimumScaleFactor(0.9).truncationMode(.middle)
            }
            .font(.system(size: 13, weight: .semibold))
            .frame(maxWidth: .infinity)
            .padding(.horizontal, 11).padding(.top, 13).padding(.bottom, 7).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .background(model.focusedProject == group.id ? Color.blue.opacity(0.12) : .clear,
                    in: RoundedRectangle(cornerRadius: 8))
        .help(name + " — " + source)
        .accessibilityValue(folded ? label("已折叠", "Collapsed") : label("已展开", "Expanded"))
    }

    private func row(_ card: Card, showOrigin: Bool, batch: DesktopInboxModel.Targets?) -> some View {
        let selected = model.selectedKeys.contains(card.key)
        let subject = Text(card.subject).font(.system(size: 14, weight: card.unread == true || card.isRequest ? .semibold : .medium))
        return Button {
            let modifiers = NSApp.currentEvent?.modifierFlags ?? NSEvent.modifierFlags
            searching = false
            model.onFocusList?()
            model.select(card, modifiers: modifiers)
        } label: {
            HStack(alignment: .top, spacing: 9) {
                VStack(spacing: 10) {
                    Image(systemName: card.symbol).foregroundStyle(card.tint).font(.system(size: 15))
                    if card.unread == true { Circle().fill(.blue).frame(width: 7, height: 7) }
                }.frame(width: 18).padding(.top, 1)
                VStack(alignment: .leading, spacing: 5) {
                    HStack {
                        if showOrigin {
                            Text([card.source, model.groupByProject ? nil : card.project, model.hostName(card.hostKey)]
                                .compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · "))
                                .font(.system(size: 12, weight: .medium)).foregroundStyle(selected ? Color.blue : Color.secondary)
                                .truncationMode(.middle).help(model.hostName(card.hostKey))
                        } else {
                            subject
                        }
                        Spacer(minLength: 6)
                        if let time = card.inboxTime(model.grouping == .day ? .dateList : .projectList, english: model.english) {
                            Text(time).font(.system(size: 11)).monospacedDigit().foregroundStyle(.secondary).fixedSize()
                        }
                    }
                    if showOrigin { subject }
                    Text(card.preview.prefix(180).split(whereSeparator: \.isWhitespace).joined(separator: " "))
                        .font(.system(size: 13)).foregroundStyle(.secondary)
                }.lineLimit(1)
            }
            .padding(.horizontal, 11).padding(.vertical, 12)
            .frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
            .background(selected ? Color.blue.opacity(scheme == .dark ? 0.27 : 0.12) : .clear, in: RoundedRectangle(cornerRadius: 9))
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? [.isSelected] : [])
        .accessibilityValue(card.unread == true ? label("未读", "Unread") : "")
        .contextMenu {
            if !card.isRequest {
                let target = selected ? batch ?? model.targets([card]) : model.targets([card])
                Button { model.copyNotifications(target.cards) } label: {
                    Label(label("拷贝", "Copy"), systemImage: "doc.on.doc")
                }.keyboardShortcut("c", modifiers: .command)
                if model.status?.itemActions == true {
                    Divider()
                    itemButtons(target, inMenu: true)
                }
            }
        }
    }

    private func batchReader(_ batch: DesktopInboxModel.Targets) -> some View {
        let count = batch.count
        return VStack(spacing: 0) {
            VStack(alignment: .leading, spacing: 18) {
                HStack(spacing: 12) {
                    Image(systemName: "envelope.open.fill").font(.system(size: 20))
                        .foregroundStyle(.blue).frame(width: 42, height: 42)
                        .background(Color.blue.opacity(0.12), in: Circle())
                    VStack(alignment: .leading, spacing: 4) {
                        Text(label("已选择 \(count) 条通知", "\(count) notifications selected"))
                            .font(.system(size: 20, weight: .bold))
                        Text(label("\(batch.unread) 条未读 · \(count - batch.unread) 条已读",
                                   "\(batch.unread) unread · \(count - batch.unread) read"))
                            .font(.system(size: 13)).foregroundStyle(.secondary)
                    }
                    Spacer()
                    if !model.editing.isEmpty { ProgressView().controlSize(.small) }
                }
                HStack(spacing: 10) {
                    itemButtons(batch, inMenu: false)
                }.buttonStyle(.bordered).controlSize(.regular)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 30).frame(height: InboxLayout.headerHeight)
            Divider()
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 0) {
                    ForEach(batch.cards, id: \.key) { card in
                        HStack(alignment: .firstTextBaseline, spacing: 10) {
                            Image(systemName: card.unread == true ? "envelope.fill" : "envelope.open")
                                .foregroundStyle(card.unread == true ? Color.blue : Color.secondary)
                                .frame(width: 18)
                            VStack(alignment: .leading, spacing: 5) {
                                HStack {
                                    Text(card.subject).font(.system(size: 14, weight: .semibold))
                                    Spacer(minLength: 6)
                                    if let time = card.inboxTime(.detail, english: model.english) {
                                        Text(time).monospacedDigit().foregroundStyle(.secondary).fixedSize()
                                    }
                                }
                                Text([card.source, card.project, model.hostName(card.hostKey)]
                                    .compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · "))
                                    .foregroundStyle(.secondary).truncationMode(.middle)
                                Text(card.preview).foregroundStyle(.secondary)
                            }.lineLimit(1)
                        }.padding(.vertical, 14)
                        Divider()
                    }
                }.font(.system(size: 13)).padding(.horizontal, 30)
                    .background(InboxScrollAnchor())
            }
        }
    }

    @ViewBuilder private func itemButtons(_ target: DesktopInboxModel.Targets, inMenu: Bool) -> some View {
        Button { model.perform(.read, on: target.cards) } label: {
            Label(label("标记为已读", "Mark as Read"), systemImage: "envelope.open")
        }.disabled(!target.allows(.read))
            .keyboardShortcut(inMenu ? KeyboardShortcut("t", modifiers: .command) : nil)
        Button { model.perform(.unread, on: target.cards) } label: {
            Label(label("标记为未读", "Mark as Unread"), systemImage: "envelope")
        }.disabled(!target.allows(.unread))
            .keyboardShortcut(inMenu ? KeyboardShortcut("t", modifiers: [.command, .shift]) : nil)
        if inMenu { Divider() }
        let title = !inMenu ? label("删除…", "Delete…") : target.count == 1 ?
            label("删除通知…", "Delete Notification…") :
            label("删除 \(target.count) 条通知…", "Delete \(target.count) Notifications…")
        Button(role: .destructive) { model.perform(.delete, on: target.cards) } label: {
            Label(title, systemImage: "trash")
        }.disabled(!target.allows(.delete) || model.dictation.active)
            .keyboardShortcut(inMenu ? KeyboardShortcut(.delete, modifiers: []) : nil)
    }

    @ViewBuilder private var reader: some View {
        if let batch = model.batch {
            batchReader(batch)
        } else if let card = model.selected {
            InboxReader(model: model, dictation: model.dictation, card: card).id(card.key)
        } else {
            let outcome = model.selectedKey.flatMap { model.outcomes[$0] }
            let empty = model.notices.isEmpty && model.requests.isEmpty && model.selectedKey == nil
            VStack(spacing: 12) {
                Image(systemName: outcome == .submitted ? "checkmark.circle" : "tray")
                    .font(.system(size: 42, weight: .light)).foregroundStyle(.blue)
                Text(outcome?.message(english: model.english) ??
                     (empty ? label("收件箱为空", "Your inbox is empty") : label("选择一条通知", "Select a notification")))
                    .font(.system(size: 18, weight: .semibold))
                if empty {
                    Text(label("可从「设置」发送测试通知。", "Send a test notification from Settings."))
                        .foregroundStyle(.secondary)
                }
            }.multilineTextAlignment(.center).padding()
        }
    }
}

@MainActor
private struct InboxReader: View {
    @ObservedObject var model: DesktopInboxModel
    @ObservedObject var dictation: InboxDictation
    let card: Card
    @FocusState private var composing: Bool

    private func label(_ zh: String, _ en: String) -> String { model.label(zh, en) }

    private func titles(size: CGFloat) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(card.subject).font(.system(size: size, weight: .bold))
            if card.subject != card.title {
                Text(card.title).font(.system(size: 14, weight: .medium)).foregroundStyle(.secondary)
            }
        }
        .textSelection(.enabled)
        .fixedSize(horizontal: false, vertical: true)
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                Image(systemName: card.symbol).font(.system(size: 21))
                    .foregroundStyle(card.tint).frame(width: 42, height: 42)
                    .background(card.tint.opacity(0.12), in: Circle())
                VStack(alignment: .leading, spacing: 4) {
                    Text(card.source).font(.system(size: 15, weight: .semibold)).lineLimit(1)
                    let origin = [card.project, card.host].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · ")
                    if !origin.isEmpty {
                        Text(origin).font(.system(size: 13)).foregroundStyle(.secondary).lineLimit(2).help(origin)
                    }
                }
                Spacer(minLength: 4)
                if let time = card.inboxTime(.detail, english: model.english) {
                    Text(time).font(.system(size: 12)).monospacedDigit().foregroundStyle(.secondary).fixedSize()
                }
            }
            // Keep both dividers aligned without losing extra lines from long titles.
            ViewThatFits(in: .vertical) {
                titles(size: 24)
                titles(size: 19)
                ScrollView { titles(size: 19).frame(maxWidth: .infinity, alignment: .leading) }
                    .frame(height: 48)
                    .help([card.subject, card.subject == card.title ? nil : card.title].compactMap { $0 }.joined(separator: "\n"))
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 30).padding(.vertical, 14)
        .frame(height: InboxLayout.headerHeight)
    }

    var body: some View {
        VStack(spacing: 0) {
            header
            Divider()
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    if let body = card.question ?? card.displayDetail, !body.isEmpty {
                        InboxDetail(text: body, local: card.localImages == true, english: model.english, size: model.detailSize)
                    }
                    if let command = card.operation, !command.isEmpty {
                        Text(command).font(.system(size: model.detailSize - 2, design: .monospaced)).lineSpacing(4).textSelection(.enabled)
                            .padding(14).frame(maxWidth: .infinity, alignment: .leading)
                            .background(Color.secondary.opacity(0.08), in: RoundedRectangle(cornerRadius: 8))
                    }
                    if card.isRequest && card.actionable == true && !card.options.isEmpty {
                        VStack(spacing: 8) {
                            ForEach(card.options.indices, id: \.self) { index in
                                option(index)
                            }
                        }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 30).padding(.vertical, 20)
                .background(InboxScrollAnchor())
            }
            if let result = model.outcomes[card.key] {
                let success = result == .submitted || result == .sent
                Label(result.message(english: model.english), systemImage: success ? "checkmark.circle" : "exclamationmark.circle")
                    .font(.callout).foregroundStyle(success ? Color.green : Color.orange)
                    .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 28).padding(.top, 8)
            }
            if let issue = dictation.issue {
                Text(issue.message(english: model.english)).font(.callout).foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 28)
            }
            footer.padding(.horizontal, 26).padding(.vertical, 20)
                .onChange(of: model.replyRequest) { _ in composing = true }
        }
    }

    private func option(_ index: Int) -> some View {
        let selected = model.choice(card) == index
        let lines = card.options[index].split(separator: "\n", maxSplits: 1)
        return Button {
            composing = false
            model.choose(index, for: card)
        } label: {
            HStack(alignment: .top, spacing: 10) {
                Image(systemName: selected ? "largecircle.fill.circle" : "circle")
                    .font(.system(size: 16)).foregroundStyle(selected ? Color.blue : Color.secondary)
                VStack(alignment: .leading, spacing: 4) {
                    Text(String(lines.first ?? "")).font(.system(size: model.detailSize - 1, weight: .medium))
                    if lines.count > 1 { Text(String(lines[1])).font(.system(size: model.detailSize - 2)).foregroundStyle(.secondary) }
                }.multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
            }
            .padding(12).frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
            .background(selected ? Color.blue.opacity(0.08) : .clear, in: RoundedRectangle(cornerRadius: 9))
            .overlay(RoundedRectangle(cornerRadius: 9).stroke(selected ? Color.blue : Color.secondary.opacity(0.25)))
        }
        .buttonStyle(.plain).disabled(!model.enabled(card))
        .accessibilityAddTraits(selected ? [.isSelected] : [])
    }

    @ViewBuilder private var footer: some View {
        if card.isRequest && (card.actionable != true || !model.canResolve) {
            readOnly(label("请在原 Agent 中处理此请求。", "Handle this request in the original agent."))
        } else if card.isRequest && card.interaction != true {
            HStack(spacing: 12) {
                handBack
                Spacer()
                Button(label("拒绝", "Deny")) { model.send(card, decision: "deny") }
                Button(label("同意", "Approve")) { model.send(card, decision: "allow") }.buttonStyle(.borderedProminent)
            }.controlSize(.large).disabled(!model.enabled(card))
        } else if card.canReply == true || (card.isRequest && !card.options.isEmpty) {
            VStack(spacing: 12) {
                if card.canReply == true && model.choice(card) == nil {
                    composer
                }
                HStack(spacing: 12) {
                    if card.isRequest {
                        handBack
                        if card.canReply == true, let index = model.choice(card) {
                            Button(label("自行回复", "Write a reply")) {
                                model.choose(index, for: card)
                                composing = true
                            }.buttonStyle(.link)
                        }
                    } else {
                        Label(label("仅回复原会话", "Original chat only"), systemImage: "arrowshape.turn.up.left")
                            .font(.system(size: 12)).foregroundStyle(.secondary).lineLimit(1)
                    }
                    Spacer(minLength: 2)
                    if model.sending.contains(card.key) { ProgressView().controlSize(.small) }
                    if model.choice(card) == nil && model.draft(card).utf16.count > 3600 {
                        let count = model.draft(card).utf16.count
                        Text("\(count)/4000").font(.caption).foregroundStyle(count > 4000 ? Color.red : Color.secondary)
                    }
                    if card.canReply == true && model.choice(card) == nil { microphone }
                    Button { model.send(card) } label: {
                        Label(model.choice(card) == nil ? label("发送", "Send") : label("确认选择", "Submit choice"),
                              systemImage: "paperplane.fill")
                    }
                    .buttonStyle(.borderedProminent).controlSize(.large)
                    .disabled(model.command(for: card) == nil)
                    .help(model.choice(card) == nil ?
                          label("在回复框中按 ⌘↩ 发送", "Press ⌘↩ in the reply field to send") :
                          label("确认选择", "Submit choice"))
                }
            }
        } else if card.isRequest {
            HStack {
                handBack
                Spacer()
                Text(label("请在原 Agent 中完成。", "Complete this in the original agent.")).foregroundStyle(.secondary)
            }
        } else {
            readOnly(card.kind == "test" ? label("测试通知仅供查看。", "Test notifications are read-only.") :
                label("此通知无法直接回复，请在原会话中处理。", "Replies are unavailable here. Continue in the original conversation."))
        }
    }

    private var microphone: some View {
        let active = dictation.active
        let title: String
        switch dictation.state {
        case .idle: title = label("语音输入", "Dictate")
        case .authorizing: title = label("取消", "Cancel")
        case .listening: title = label("停止听写", "Stop")
        case .finishing: title = label("识别中", "Finishing")
        }
        return Button {
            if active { dictation.finish() }
            else { model.dictate(card) }
        } label: {
            Label(title, systemImage: active ? "stop.circle.fill" : "mic.fill")
                .lineLimit(1).foregroundStyle(active ? Color.red : Color.primary)
        }
        .controlSize(.large)
        .disabled(dictation.state == .finishing || (!active && !model.enabled(card)))
        .help(active ? title : label("在本机听写，确认后再发送", "Dictate on this Mac, then review before sending"))
    }

    private var composer: some View {
        let draft = model.draft(card)
        return ZStack(alignment: .topLeading) {
            TextEditor(text: Binding(get: { model.draft(card) }, set: { model.edit($0, for: card) }))
                .scrollContentBackground(.hidden).font(.system(size: 14))
                .focused($composing).disabled(model.sending.contains(card.key) || model.editing.contains(card.key) || dictation.active)
                .accessibilityLabel(label("回复内容", "Reply"))
                .onChange(of: composing) { focused in
                    if focused {
                        model.focusedReplyKey = card.key
                        model.showPaneFocus = false
                    }
                    else if model.focusedReplyKey == card.key { model.focusedReplyKey = nil }
                }
                .onDisappear {
                    if model.focusedReplyKey == card.key { model.focusedReplyKey = nil }
                }
            if draft.isEmpty {
                Text(dictation.state == .listening ? label("正在听写…", "Listening…") :
                     card.isRequest ? label("输入自定义回答…", "Write your own answer…") : label("输入回复…", "Write a reply…"))
                    .font(.system(size: 14)).foregroundStyle(.tertiary).padding(.horizontal, 5).allowsHitTesting(false)
            }
        }
        .frame(height: 76).padding(12)
        .background(Color(nsColor: .textBackgroundColor), in: RoundedRectangle(cornerRadius: 11))
        .overlay(RoundedRectangle(cornerRadius: 11).stroke(dictation.active ? Color.red : composing ? Color.blue :
                    Color.secondary.opacity(0.32), lineWidth: composing || dictation.active ? 1.5 : 1))
        .onTapGesture { composing = true }
    }

    private var handBack: some View {
        Button(label("回原 Agent 处理", "Continue in the agent")) { model.send(card, decision: "skip") }
            .disabled(!model.enabled(card))
    }

    private func readOnly(_ text: String) -> some View {
        VStack(spacing: 14) {
            Divider()
            Label(text, systemImage: "info.circle").font(.callout).foregroundStyle(.secondary)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}
