import AppKit

@MainActor
func verifyDesktopInbox(english: Bool) throws {
    func card(_ id: String, _ fields: [String: Any]) throws -> Card {
        var entry = fields
        entry["id"] = id
        entry["title"] = "Notification \(id)"
        entry["conversation"] = "One conversation"
        return try JSONDecoder().decode(Card.self, from: JSONSerialization.data(withJSONObject: entry))
    }

    // Exercise all three views, live requests and the reader under either
    // language, including midnight, noon and hours ambiguous on a 12-hour clock.
    var gregorian = Calendar(identifier: .gregorian)
    gregorian.timeZone = .current
    for (hour, minute, expected) in [(0, 5, "00:05"), (9, 3, "09:03"), (12, 0, "12:00"),
                                     (14, 30, "14:30"), (23, 59, "23:59")] {
        let date = gregorian.date(from: DateComponents(year: 2024, month: 4, day: 16, hour: hour, minute: minute))!
        let example = try card("clock", ["ts": date.timeIntervalSince1970 * 1000, "receivedTime": "01-01 00:00"])
        let detail = example.inboxTime(.detail, english: english)!
        precondition(detail.hasSuffix(" " + expected) && detail.count > expected.count + 1)
        precondition(example.inboxTime(.projectList, english: english) == detail)
        precondition(example.inboxTime(.dateList, english: english) == expected)
    }
    let today = try card("today", ["unread": false, "ts": Date().timeIntervalSince1970 * 1000])
    let time = today.inboxTime(.dateList, english: english)!
    precondition(time.count == 5 && today.inboxTime(.projectList, english: english) == time)
    precondition(today.inboxTime(.detail, english: english)!.hasSuffix(" " + time))
    let legacy = try card("legacy", ["receivedTime": "12-31 23:59"])
    precondition(legacy.inboxTime(.detail, english: english) == "12-31 23:59")
    let undated = try card("undated", [:])
    precondition(undated.inboxTime(.dateList, english: english) == nil)

    let controller = DesktopInboxController(english: english)
    defer { controller.close() }
    let model = controller.model
    let panel = controller.window!
    precondition(panel.styleMask.contains([.resizable, .closable, .miniaturizable]))
    let first = try card("first", ["unread": true, "agent": "codex", "kind": "done", "canReply": true, "detail": "关键字"])
    let second = try card("second", ["unread": true, "canReply": true])
    let test = try card("test", ["unread": true, "kind": "test"])
    let others = try (0..<120).map { try card("older-\($0)", ["unread": false]) }
    let approval = try card("approval", ["actionable": true, "interaction": false, "operation": "Read file"])
    let question = try card("question", ["actionable": true, "interaction": true,
        "question": "Where?", "questionOptions": ["Here", "There", "Elsewhere"], "canReply": true])
    let binary = try card("binary", ["actionable": true, "interaction": true, "choices": ["No", "Yes"]])
    let status = DesktopInboxStatus(days: 3, revision: "1", warning: false)
    let heartbeat = """
        <heartbeat><automation_id>sample-job</automation_id><decision>DONT_NOTIFY</decision><message>  检查完成，状态正常。
        A &amp; B &#x2713;  </message>

          </heartbeat>
        """
    let report = try card("report", ["unread": false, "detail": heartbeat, "agent": "codex"])
    precondition(report.displayDetail == "检查完成，状态正常。\nA & B ✓" && report.detail == heartbeat)
    precondition(report.matches("检查完成") && !report.matches("DONT_NOTIFY") && !report.matches("sample-job"))
    for (raw, expected) in [
        (heartbeat.replacingOccurrences(of: "<", with: #"\<"#), report.displayDetail!),
        ("&lt;heartbeat&gt;&lt;message&gt;Done&lt;/message&gt;&lt;/heartbeat&gt;", "Done"),
        ("<heartbeat><message><![CDATA[Latency < 1s]]></message></heartbeat>", "Latency < 1s"),
        ("<heartbeat><message>Partial message…", "Partial message…"),
        ("<heartbeat><message>A &amp; B</mess…", "A & B…"),
        ("<heartbeat><message>Done</message></hear…", "Done"),
        ("<heartbeat><message><![CDATA[Latency < 1s…", "Latency < 1s…"),
        ("<heartbeat><message>R&D</message></heartbeat>", "R&D"),
        ("Some code\n" + heartbeat, "Some code\n" + heartbeat),
        ("<message>ordinary XML</message>", "<message>ordinary XML</message>"),
        ("<heartbeat><message>Example</message></heartbeat> inside code",
         "<heartbeat><message>Example</message></heartbeat> inside code")
    ] {
        let notice = try card("example", ["unread": true, "detail": raw])
        precondition(notice.displayDetail == expected)
    }
    let prompt = try card("review", ["detail": heartbeat, "actionable": true])
    precondition(prompt.displayDetail == heartbeat)
    let emptyMessage = try card("empty", ["unread": true, "detail": "<heartbeat><decision>DONT_NOTIFY</decision></heartbeat>"])
    precondition(emptyMessage.displayDetail == nil)
    try verifyInboxImages()
    try verifyInboxKeyboard(english: english, card: card)
    precondition(InboxDictation.draft(prefix: "Hello", speech: "again", english: true) == "Hello again")
    precondition(InboxDictation.draft(prefix: "继续", speech: "检查", english: false) == "继续检查")
    precondition(InboxDictation.draft(prefix: "Note\n", speech: "OK", english: true) == "Note\nOK")
    typealias Grouping = DesktopInboxModel.Grouping
    precondition(Grouping(preference: nil) == .flat && Grouping(preference: "bad") == .flat)
    precondition(Grouping(preference: true) == .project && Grouping(preference: false) == .day)
    for mode in Grouping.allCases { precondition(Grouping(preference: mode.rawValue) == mode) }
    let grouped = DesktopInboxModel(english: english)
    let one = try card("A", ["host": "Studio", "project": "SmartReminder", "unread": false, "canReply": true])
    let two = try card("B", ["host": "Air", "project": "Notes", "agent": "codex", "unread": true, "canReply": true])
    let three = try card("C", ["host": "Air", "project": "SmartReminder", "agent": "codex", "unread": true])
    let live = try card("D", ["host": "Studio", "project": "Notes", "actionable": true])
    grouped.update(status: status, requests: [live], canResolve: true, fallback: [])
    grouped.apply(DesktopHistory(revision: "one", notifications: [one, two, three, test]))
    precondition(grouped.grouping == .flat && grouped.sections.count == 1)
    var modes = [Grouping]()
    grouped.onGrouping = { modes.append($0) }
    grouped.setGrouping(.project)
    precondition(grouped.hosts == ["", "Air", "Studio"])
    precondition(grouped.sections.map(\.id) == ["Notes", "SmartReminder", ""])
    precondition(grouped.sections.map(\.cards) == [[live, two], [one, three], [test]])
    precondition(grouped.sections[0].sharedOrigin == nil)
    precondition(grouped.projectSource(grouped.sections[0]) == (english ? "2 sources" : "2 个来源"))
    let mixed = DesktopInboxModel.Section(id: "Studio", cards: [live, try card("E", ["host": "Studio", "agent": "codex"])])
    precondition(mixed.sharedOrigin == nil)
    grouped.toggleProject("Notes")
    precondition(grouped.collapsed.contains("Notes"))
    grouped.select(one)
    grouped.edit("Draft", for: one)
    grouped.hostFilter = "Air"
    precondition(grouped.selected == nil && grouped.collapsed.isEmpty && grouped.visible == [two, three])
    precondition(grouped.sections.map(grouped.projectSource) == ["Codex · Air", "Codex · Air"])
    precondition(grouped.counts.notifications == 2 && grouped.counts.pending == 0 && grouped.counts.unread == ["B", "C"])
    var bulkRead: [String] = []
    var clearRevision: String?
    grouped.onRead = { bulkRead = $0 }
    grouped.onClear = { clearRevision = $0 }
    grouped.markAllRead()
    grouped.clearHistory()
    precondition(bulkRead == ["B", "C"] && clearRevision == grouped.revision)
    grouped.filter = .read
    precondition(grouped.visible.isEmpty && grouped.sections.isEmpty)
    grouped.hostFilter = "Studio"
    precondition(grouped.visible == [one] && grouped.counts.pending == 1)
    grouped.query = "notes"
    precondition(grouped.visible.isEmpty)
    grouped.query = "smart"
    precondition(grouped.visible == [one] && grouped.draft(one) == "Draft")
    grouped.hostFilter = "Air"
    grouped.filter = .unread
    precondition(grouped.sections.map(\.cards) == [[three]])
    grouped.reveal(one)
    precondition(grouped.hostFilter == nil && grouped.selected == one && grouped.draft(one) == "Draft")
    grouped.hostFilter = "Studio"
    grouped.filter = .pending
    precondition(grouped.visible == [live])
    grouped.setGrouping(.day)
    precondition(modes == [.project, .day])
    precondition(!grouped.groupByProject && grouped.sections.first?.id == "pending")
    grouped.hostFilter = ""
    grouped.filter = .all
    precondition(grouped.visible == [test])
    precondition(grouped.hostName(test.hostKey) == (english ? "Unknown host" : "未知主机"))
    grouped.hostFilter = nil
    grouped.select(test)
    grouped.dictate(test)
    precondition(!grouped.dictation.active)
    // Even across projects and dates, the flat list has no day headers. A
    // request is sorted by its time and equal timestamps keep the service order.
    let rows = DesktopInboxModel(english: english)
    let oldest = try card("older", ["project": "One", "ts": 100, "unread": true])
    let latest = try card("latest", ["project": "One", "ts": 200000000, "unread": false, "canReply": true])
    let tie = try card("tie", ["project": "Two", "ts": 200000000, "unread": true])
    let request = try card("live", ["project": "Two", "ts": 100000000, "actionable": true])
    rows.update(status: status, requests: [request], canResolve: true, fallback: [])
    rows.apply(DesktopHistory(revision: "rows", notifications: [oldest, latest, tie]))
    precondition(rows.selected == latest && rows.orderedCards == [latest, tie, request, oldest])
    precondition(rows.sections.map(\.cards) == [rows.visible] && !rows.canEdit(latest))
    rows.setGrouping(.project)
    rows.toggleProject("Two")
    precondition(rows.orderedCards == [oldest, latest])
    rows.setGrouping(.day)
    precondition(rows.collapsed.isEmpty && rows.sections.first?.id == "pending")
    rows.setGrouping(.flat)
    precondition(rows.visible == [latest, tie, request, oldest] && rows.selected == latest)
    let actions = DesktopInboxStatus(days: 3, revision: "rows", warning: false, itemActions: true)
    rows.update(status: actions, requests: [request], canResolve: true, fallback: [])
    rows.edit("Keep this draft", for: latest)
    var confirm = false
    var confirmed: [String] = []
    var changed: [String] = []
    var success = true
    rows.confirmDelete = { confirmed += $0.map(\.id); return confirm }
    rows.onRead = { _ in preconditionFailure("Context menus must not trigger automatic reads") }
    rows.onItemAction = { ids, action in changed.append(action.rawValue + "/" + ids.joined(separator: ",")); return success }
    func waitForAction() {
        let deadline = Date().addingTimeInterval(2)
        while !rows.editing.isEmpty && Date() < deadline { RunLoop.main.run(until: Date().addingTimeInterval(0.01)) }
        precondition(rows.editing.isEmpty)
    }
    rows.perform(.delete, on: [request])
    rows.perform(.delete, on: [tie])
    rows.perform(.unread, on: [tie])
    precondition(confirmed == ["tie"] && changed.isEmpty && rows.editing.isEmpty)
    rows.perform(.read, on: [tie])
    rows.perform(.delete, on: [tie])
    precondition(!rows.canClearHistory && !rows.canEdit(tie))
    waitForAction()
    precondition(changed == ["read/tie"] && rows.unreadIDs == [oldest.id])
    precondition(rows.selected == latest && rows.draft(latest) == "Keep this draft")
    rows.filter = .read
    let marked = rows.visible.last!
    precondition(rows.visible.map(\.id) == [latest.id, tie.id])
    rows.perform(.unread, on: [marked])
    waitForAction()
    precondition(changed.last == "unread/tie" && rows.visible == [latest] && rows.selected == latest)
    rows.filter = .all
    confirm = true
    success = false
    rows.perform(.delete, on: [oldest])
    waitForAction()
    precondition(rows.notices.count == 3)
    success = true
    rows.perform(.delete, on: [oldest])
    waitForAction()
    precondition(rows.orderedCards == [latest, tie, request] && changed.last == "delete/older")
    precondition(rows.draft(latest) == "Keep this draft" && rows.selected == latest)
    rows.perform(.delete, on: [latest])
    waitForAction()
    precondition(rows.selected == tie && rows.unreadIDs == [tie.id] && rows.draft(latest).isEmpty)
    precondition(rows.requests == [request] && rows.outcomes[latest.key] == nil)
    precondition(rows.lastEdit == 4)
    // A selected auto-read message is still present in the Unread filter until
    // a selection change. Deleting it should preview its neighbour, silently.
    rows.apply(DesktopHistory(revision: "beforeRead", notifications: [tie, oldest]))
    rows.filter = .unread
    var automatic = [String]()
    rows.onRead = { automatic += $0 }
    rows.select(tie)
    var alreadyRead = tie
    alreadyRead.unread = false
    rows.apply(DesktopHistory(revision: "afterRead", notifications: [alreadyRead, oldest]))
    precondition(rows.visible == [alreadyRead, oldest])
    rows.perform(.delete, on: [alreadyRead])
    waitForAction()
    precondition(rows.selected == oldest && automatic == [tie.id] && rows.visible == [oldest])
    rows.offline()
    precondition(!rows.canEdit(oldest))
    // Align selection with the rendered order, including projects, live
    // requests, search, host changes and newly arriving messages.
    let multi = DesktopInboxModel(english: english)
    let enabled = DesktopInboxStatus(days: 3, revision: "bulk", warning: false, itemActions: true, batchActions: true)
    let fourth = try card("E", ["host": "Studio", "project": "Notes", "agent": "claude", "unread": false])
    let inserted = try card("new", ["host": "Studio", "project": "Notes", "unread": true])
    let original = DesktopHistory(revision: "bulk", notifications: [one, two, three, fourth])
    multi.update(status: enabled, requests: [], canResolve: true, fallback: [])
    multi.apply(original)
    multi.update(status: enabled, requests: [live], canResolve: true, fallback: [])
    multi.edit("Still here", for: one)
    multi.onRead = { _ in preconditionFailure("Modified clicks must not mark messages read") }
    var edits = [[String]]()
    var prompts = [[String]]()
    var accept = false
    multi.confirmDelete = { prompts.append($0.map(\.id)); return accept }
    multi.onItemAction = { ids, action in edits.append([action.rawValue] + ids); return true }
    func drainBatch() {
        let deadline = Date().addingTimeInterval(2)
        while !multi.editing.isEmpty && Date() < deadline { RunLoop.main.run(until: Date().addingTimeInterval(0.01)) }
        precondition(multi.editing.isEmpty)
    }
    func checkSelection(_ expected: [Card], line: UInt = #line) {
        precondition(multi.selectedKeys == Set(expected.map(\.key)), "Expected \(expected.map(\.key)), got \(multi.selectedKeys)", line: line)
        if expected.count > 1 {
            precondition(multi.selected == nil && multi.batch?.cards.map(\.key) == expected.map(\.key))
            precondition(!multi.canCompose && multi.command(for: expected[0]) == nil)
        } else { precondition(multi.batch == nil && multi.selected?.key == expected.first?.key) }
    }
    multi.select(three, modifiers: .command)
    checkSelection([one, three])
    multi.select(live, modifiers: .command)
    checkSelection([one, three])
    multi.select(three, modifiers: .command)
    checkSelection([one])
    multi.select(one, modifiers: .command)
    checkSelection([])
    multi.select(one, modifiers: .command)
    multi.select(fourth, modifiers: .shift)
    checkSelection([one, two, three, fourth])
    multi.select(two, modifiers: .shift)
    checkSelection([one, two])
    multi.select(fourth, modifiers: .command)
    multi.select(three, modifiers: [.shift, .command])
    checkSelection([one, two, three, fourth])
    multi.select(two, modifiers: .shift)
    checkSelection([two, three, fourth])
    multi.setGrouping(.project)
    checkSelection([two, fourth, three])
    multi.select(fourth)
    multi.select(three, modifiers: .shift)
    checkSelection([fourth, one, three])
    multi.toggleProject("SmartReminder")
    checkSelection([fourth])
    multi.select(two, modifiers: .shift)
    checkSelection([two, fourth])
    multi.hostFilter = "Air"
    checkSelection([two])
    multi.hostFilter = nil
    multi.setGrouping(.flat)
    multi.select(fourth, modifiers: .shift)
    checkSelection([two, three, fourth])
    multi.query = "smartreminder"
    checkSelection([three])
    multi.query = ""
    multi.select(one)
    multi.select(three, modifiers: .command)
    let targets = multi.batch!
    precondition(targets.enabled && targets.unread == 1)
    multi.perform(.delete, on: targets.cards)
    precondition(prompts == [["A", "C"]] && edits.isEmpty && multi.draft(one) == "Still here")
    multi.perform(.read, on: targets.cards)
    precondition(!multi.batch!.enabled && !multi.canClearHistory)
    drainBatch()
    checkSelection([one, three])
    precondition(edits == [["read", "A", "C"]] && multi.unreadIDs == [two.id])
    multi.perform(.unread, on: multi.batch!.cards)
    drainBatch()
    checkSelection([one, three])
    precondition(multi.unreadIDs == [one.id, two.id, three.id])
    // Right-clicking an unselected row never expands the action to the batch.
    multi.perform(.read, on: [two])
    drainBatch()
    precondition(edits.last == ["read", "B"] && multi.unreadIDs == [one.id, three.id])
    checkSelection([one, three])
    multi.filter = .unread
    let stale = multi.batch!
    multi.perform(.read, on: stale.cards)
    drainBatch()
    checkSelection([])
    multi.perform(.delete, on: stale.cards)
    precondition(prompts.count == 1 && multi.draft(one) == "Still here")
    multi.filter = .all
    multi.apply(original)
    multi.select(one)
    multi.select(three, modifiers: .command)
    multi.apply(DesktopHistory(revision: "new", notifications: [inserted] + original.notifications))
    checkSelection([one, three])
    accept = true
    multi.perform(.delete, on: multi.batch!.cards)
    drainBatch()
    precondition(prompts.count == 2 && edits.last == ["delete", "A", "C"])
    precondition(multi.notices == [inserted, two, fourth] && multi.requests == [live] && multi.draft(one).isEmpty)
    checkSelection([two])
    multi.select(fourth, modifiers: .shift)
    checkSelection([two, fourth])
    multi.apply(DesktopHistory(revision: "expired", notifications: [inserted, fourth]))
    checkSelection([fourth])
    multi.select(live)
    multi.select(fourth, modifiers: .shift)
    checkSelection([fourth])
    multi.update(status: actions, requests: [live], canResolve: true, fallback: [])
    multi.select(inserted, modifiers: .command)
    checkSelection([fourth])

    var read = [String]()
    var sent = [InboxCommand]()
    var receipt = InboxOutcome.busy
    model.onRead = { read += $0 }
    model.onSubmit = { sent.append($0); return receipt }
    func drain() {
        let deadline = Date().addingTimeInterval(2)
        while !model.sending.isEmpty && Date() < deadline { RunLoop.main.run(until: Date().addingTimeInterval(0.01)) }
        precondition(model.sending.isEmpty)
    }
    let history = DesktopHistory(revision: "1", notifications: [first, second, test] + others)
    model.update(status: status, requests: [], canResolve: true, fallback: [])
    model.apply(history)
    precondition(model.notices.count == 123 && model.unreadIDs.count == 3)
    precondition(model.selected == first && read.isEmpty && sent.isEmpty)
    let update = try card("second", ["unread": false, "canReply": true])
    model.apply(DesktopHistory(revision: "2", notifications: [update], base: "1", order: [second.id, first.id]))
    precondition(model.notices == [update, first] && model.selected == first && model.unreadIDs == [first.id])
    model.apply(history)
    model.select(first)
    precondition(read == [first.id])
    model.edit("original draft", for: first)
    model.select(second)
    model.edit("second draft", for: second)
    model.update(status: status, requests: [approval, question, binary], canResolve: true, fallback: [])
    model.apply(DesktopHistory(revision: "2", notifications: [test, first, second] + others))
    precondition(model.selected == second && model.draft(second) == "second draft")
    model.reveal(first)
    precondition(model.command(for: first) == .reply(first.id, "original draft"))
    precondition(model.command(for: second) == nil)
    model.send(first)
    model.send(first)
    model.select(second)
    drain()
    precondition(sent == [.reply(first.id, "original draft")])
    precondition(model.draft(first) == "original draft" && model.draft(second) == "second draft")
    precondition(model.outcomes[first.key] == .busy && model.outcomes[second.key] == nil)
    model.edit("  \n", for: second)
    precondition(model.command(for: second) == nil)
    model.edit(String(repeating: "🔔", count: 2001), for: second)
    precondition(model.command(for: second) == nil)
    model.edit("send", for: second)
    receipt = .sent
    model.send(second)
    drain()
    precondition(model.draft(second).isEmpty && sent.last == .reply(second.id, "send"))
    model.select(test)
    model.edit("invalid", for: test)
    precondition(model.draft(test).isEmpty && model.command(for: test) == nil)
    model.filter = .pending
    precondition(model.visible == [approval, question, binary] && model.selected == nil)
    model.query = "missing"
    precondition(model.visible.isEmpty)
    model.reveal(question)
    precondition(model.query.isEmpty && model.filter == .all && model.selected == question)
    precondition(model.visible.count == others.count + 6 && read.last == test.id)
    model.select(approval)
    model.focusReply()
    precondition(model.command(for: approval) == nil && !model.canCompose && model.replyRequest == 0)
    for value in ["allow", "deny", "skip"] {
        precondition(model.command(for: approval, decision: value) == .decision(approval.id, value))
    }
    model.select(binary)
    model.choose(0, for: binary)
    precondition(model.command(for: binary) == .decision(binary.id, "deny"))
    model.choose(1, for: binary)
    precondition(model.command(for: binary) == .decision(binary.id, "allow"))
    model.select(question)
    model.choose(2, for: question)
    precondition(model.command(for: question) == .option(question.id, 2))
    precondition(model.command(for: question, decision: "allow") == nil)
    let sentBeforeReply = sent.count
    model.focusReply()
    precondition(model.canCompose && model.replyRequest == 1 && model.choice(question) == nil)
    precondition(sent.count == sentBeforeReply && model.command(for: question) == nil)
    model.edit("Custom", for: question)
    precondition(model.choice(question) == nil && model.command(for: question) == .answer(question.id, "Custom"))
    model.offline()
    model.focusReply()
    precondition(!model.canCompose && model.replyRequest == 1 && model.command(for: question) == nil && model.draft(question) == "Custom")
    model.update(status: status, requests: [], canResolve: true, fallback: [])
    precondition(model.selected == nil && model.draft(question).isEmpty && model.command(for: question) == nil)
    model.filter = .all
    model.query = "  关键字 "
    precondition(model.visible == [first])
    model.query = "codEX"
    precondition(model.visible == [first])
    model.query = ""
    model.filter = .unread
    precondition(model.visible.count == 3)
    model.select(second)
    model.apply(DesktopHistory(revision: "3", notifications: [update, first, test]))
    precondition(model.visible.count == 3 && model.selected == update)
    model.select(update)
    precondition(model.visible.contains(update))
    model.select(first)
    precondition(!model.visible.contains(update))
    model.filter = .read
    precondition(model.visible == [update] && model.selected == nil)
    model.filter = .unread
    precondition(model.visible == [first, test])
    model.update(status: nil, requests: [approval], canResolve: false, fallback: [test])
    model.select(approval)
    precondition(model.status == nil && model.command(for: approval, decision: "allow") == nil)
    model.update(status: status, requests: [question], canResolve: true, fallback: [])
    model.apply(history)
    model.filter = .all
    model.select(question)
    precondition(model.outcomes[question.key] == nil)
    panel.setContentSize(panel.contentMinSize)
    panel.contentView!.layoutSubtreeIfNeeded()
    precondition(panel.contentView!.bounds.width >= 830 && panel.contentView!.bounds.height >= 520)
    // Test the actual native switch and the two scrolling regions in a hidden window.
    panel.alphaValue = 0
    panel.orderFrontRegardless()
    defer { panel.orderOut(nil) }
    let content = panel.contentView!
    func views(_ root: NSView) -> [NSView] { [root] + root.subviews.flatMap(views) }
    func layout() {
        content.layoutSubtreeIfNeeded()
        RunLoop.main.run(until: Date().addingTimeInterval(0.05))
        content.layoutSubtreeIfNeeded()
    }
    for width in [CGFloat(830), 1080] {
        panel.setContentSize(NSSize(width: width, height: 560))
        layout()
        let split = views(content).compactMap { $0 as? NSSplitView }.first!
        split.setPosition(width == 830 ? 310 : 398, ofDividerAt: 0)
        layout()
        let panes = split.arrangedSubviews
        precondition(panes.count == 2)
        // The wide scroll views are the notification list and the reader body.
        // The reply editor and a long title can have their own scrolling areas.
        func bodyFrame(_ pane: NSView) -> NSRect {
            let scroll = views(pane).compactMap { $0 as? NSScrollView }
                .filter { $0.bounds.width >= pane.bounds.width - 1 }
                .max { $0.bounds.height < $1.bounds.height }!
            return scroll.convert(scroll.bounds, to: content)
        }
        let left = bodyFrame(panes[0]), right = bodyFrame(panes[1])
        precondition(abs((content.isFlipped ? left.minY : left.maxY) - (content.isFlipped ? right.minY : right.maxY)) < 1)
    }
    let readSwitch = views(content).compactMap { $0 as? NSSegmentedControl }.first!
    let labels = english ? ["All", "Read", "Unread"] : ["全部", "已读", "未读"]
    precondition((0..<readSwitch.segmentCount).map { readSwitch.label(forSegment: $0)! } == labels)
    model.filter = .pending
    layout()
    precondition(readSwitch.selectedSegment == -1 && model.visible == [question])
    for (index, filter) in [DesktopInboxModel.Filter.all, .read, .unread].enumerated() {
        readSwitch.selectedSegment = index
        precondition(NSApp.sendAction(readSwitch.action!, to: readSwitch.target, from: readSwitch))
        precondition(model.filter == filter)
    }
    precondition(model.label("中文", "English") == (english ? "English" : "中文"))
    precondition(DesktopInboxModel.dayLabel(1, english: english) == (english ? "1 day" : "1 天"))
    precondition(DesktopInboxModel.dayLabel(7, english: english) == (english ? "7 days" : "7 天"))
    precondition(status.dayChoices == Array(1...7))
    let extended = try JSONDecoder().decode(DesktopInboxStatus.self, from: Data(
        #"{"days":30,"revision":"long","warning":false,"retentionOptions":[1,2,3,4,5,6,7,14,30,60,90]}"#.utf8))
    precondition(extended.dayChoices == Array(1...7) + [14, 30, 60, 90])
    model.update(status: extended, requests: [question], canResolve: true, fallback: [])
    layout()
    precondition(model.status?.days == 30 && model.status?.dayChoices.last == 90)
    print("Desktop inbox checks passed", english ? "en" : "zh")
}

// Use the same AppKit responders that deliver real keystrokes. Never touch
// the system clipboard, a running service, or an actual conversation.
@MainActor
private func verifyInboxKeyboard(english: Bool, card: (String, [String: Any]) throws -> Card) throws {
    let controller = DesktopInboxController(english: english)
    let model = controller.model
    let window = controller.window as! InboxWindow
    let first = try card("new", ["ts": 50, "agent": "codex", "host": "Local", "project": "A",
                                 "canReply": true, "unread": false,
                                 "detail": "<heartbeat><message>Result</message></heartbeat>"])
    let last = try card("old", ["ts": 10, "host": "Local", "project": "B", "unread": true,
                                "detail": String(repeating: "Long message\n", count: 80)])
    let remote = try card("remote", ["ts": 20, "host": "Remote", "project": "A", "unread": true])
    let question = try card("question", ["ts": 30, "host": "Local", "project": "B", "actionable": true,
                                         "interaction": true, "questionOptions": ["OK", "Cancel"], "canReply": true])
    let approval = try card("approval", ["ts": 40, "host": "Local", "project": "A", "actionable": true, "interaction": false])
    let status = DesktopInboxStatus(days: 3, revision: "v", warning: false, itemActions: true, batchActions: true)
    model.update(status: status, requests: [approval, question], canResolve: true, fallback: [])
    model.apply(DesktopHistory(revision: "v", notifications: [first, remote, last]))
    var reads: [String] = [], edits: [String] = [], sends: [InboxCommand] = [], prompts: [[String]] = []
    var copied = "", confirmed = false
    model.onCopy = { copied = $0 }
    model.onRead = { reads += $0 }
    model.onSubmit = { sends.append($0); return .busy }
    model.onItemAction = { ids, action in edits.append(action.rawValue + "/" + ids.joined(separator: ",")); return true }
    model.confirmDelete = { prompts.append($0.map(\.id)); return confirmed }

    window.alphaValue = 0
    window.makeKeyAndOrderFront(nil)
    window.makeKey()
    window.becomeKey()
    defer { window.orderOut(nil); controller.close() }
    func settle() {
        window.contentView?.layoutSubtreeIfNeeded()
        RunLoop.main.run(until: Date().addingTimeInterval(0.04))
        window.contentView?.layoutSubtreeIfNeeded()
    }
    func press(_ code: UInt16, _ char: String, _ flags: NSEvent.ModifierFlags = [], repeated: Bool = false) {
        let event = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: flags,
            timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil,
            characters: char, charactersIgnoringModifiers: char, isARepeat: repeated, keyCode: code)!
        if !flags.contains(.command) || !window.performKeyEquivalent(with: event) { window.sendEvent(event) }
        settle()
    }
    func expect(_ cards: [Card], line: UInt = #line) {
        precondition(model.selectedKeys == Set(cards.map(\.key)), "Unexpected selection \(model.selectedKeys)", line: line)
    }

    settle()
    window.focusPane(.list)
    model.edit("Unsent", for: first)
    press(36, "\r", .command)
    press(3, "f", .command)
    model.query = "Codex"
    settle()
    press(0, "a", .command)
    let search = window.firstResponder as! NSTextView
    precondition(search.isFieldEditor && search.selectedRange().length == 5)
    press(36, "\r", .command)
    press(76, "\u{3}", [.command, .numericPad])
    precondition(sends.isEmpty && model.draft(first) == "Unsent" && model.query == "Codex")
    press(53, "\u{1b}")
    precondition(window.listFocused && model.query.isEmpty)
    press(48, "\t")
    precondition(model.pane == .detail && model.showPaneFocus)
    press(36, "\r", .command)
    press(48, "\t")
    precondition(model.focusedReplyKey == first.key)
    press(48, "\u{19}", .shift)
    precondition(model.pane == .detail && model.focusedReplyKey == nil)
    press(48, "\u{19}", .shift)
    precondition(window.listFocused)
    press(36, "\r")
    press(0, "a", .command)
    let reply = window.firstResponder as! NSTextView
    precondition(!reply.isFieldEditor && reply.selectedRange().length == 6)
    press(51, "\u{7f}")
    precondition(model.draft(first).isEmpty && prompts.isEmpty)
    let insertion = NSRange(location: NSNotFound, length: 0)
    reply.insertText("Unsent", replacementRange: insertion)
    press(36, "\r")
    precondition(model.draft(first) == "Unsent\n")
    press(51, "\u{7f}")
    reply.setMarkedText("输入", selectedRange: NSRange(location: 2, length: 0), replacementRange: insertion)
    press(36, "\r", .command)
    precondition(reply.hasMarkedText() && sends.isEmpty)
    reply.unmarkText()
    reply.selectAll(nil)
    reply.insertText("Unsent", replacementRange: insertion)
    settle()
    press(36, "\r", .command, repeated: true)
    precondition(sends.isEmpty)
    press(36, "\r", .command)
    precondition(sends == [.reply(first.id, "Unsent")])
    press(53, "\u{1b}")
    precondition(window.listFocused && model.draft(first) == "Unsent")

    // A click on static content otherwise leaves the SwiftUI editor active.
    press(36, "\r")
    let reader = window.detailAnchor!
    let point = reader.convert(NSPoint(x: reader.bounds.maxX - 8, y: reader.bounds.midY), to: nil)
    for kind: NSEvent.EventType in [.leftMouseDown, .leftMouseUp] {
        let click = NSEvent.mouseEvent(with: kind, location: point, modifierFlags: [],
            timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
            context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
        NSApp.postEvent(click, atStart: false)
    }
    while let event = NSApp.nextEvent(matching: [.leftMouseDown, .leftMouseUp],
        until: Date().addingTimeInterval(0.01), inMode: .default, dequeue: true) { NSApp.sendEvent(event) }
    press(36, "\r", .command)
    precondition(model.pane == .detail && model.focusedReplyKey == nil && sends.count == 1)
    press(53, "\u{1b}")
    press(36, "\r")
    model.select(question)
    model.edit("Other draft", for: question)
    press(36, "\r", .command)
    precondition(sends.count == 1 && model.draft(question) == "Other draft")
    model.select(first)
    window.focusPane(.list)
    press(125, "\u{f701}", [.numericPad, .function])
    expect([approval])
    press(36, "\r")
    press(36, "\r", .command)
    press(49, " ")
    press(51, "\u{7f}")
    press(17, "t", .command)
    press(48, "\t")
    press(48, "\t")
    precondition(window.listFocused && prompts.isEmpty && edits.isEmpty && sends.count == 1)
    press(125, "\u{f701}")
    expect([question])
    model.edit("Hold answer", for: question)
    model.choose(0, for: question)
    settle()
    press(36, "\r", .command)
    press(36, "\r")
    precondition(model.choice(question) == 0 && sends.count == 1 && model.draft(question) == "Hold answer")
    press(126, "\u{f700}", [.numericPad, .command])
    expect([first])
    press(125, "\u{f701}", .shift)
    expect([first, remote])
    press(125, "\u{f701}", .shift)
    expect([first, remote, last])
    press(126, "\u{f700}", .shift)
    expect([first, remote])
    press(126, "\u{f700}", .shift)
    expect([first])
    precondition(reads.isEmpty)
    press(125, "\u{f701}", [.command, .function])
    expect([last])
    precondition(reads == [last.id])
    let clip = window.detailAnchor!.enclosingScrollView!.contentView
    let top = clip.bounds.minY
    press(49, " ")
    precondition(abs(clip.bounds.minY - top) > clip.bounds.height / 2)
    press(49, " ", .shift)
    precondition(abs(clip.bounds.minY - top) < 1)
    press(24, "+", [.command, .shift])
    precondition(model.detailSize == 16)
    press(27, "-", .command)
    press(27, "-", .command)
    precondition(model.detailSize == 14)
    press(29, "0", .command)
    precondition(model.detailSize == 15)
    for (index, filter) in DesktopInboxModel.Filter.allCases.enumerated() {
        press([18, 19, 20, 21][index], filter.shortcut, .command)
        precondition(model.filter == filter)
    }
    press(0, "a", .command)
    expect([])
    press(18, "1", .command)
    model.setGrouping(.project)
    model.select(first)
    press(123, "\u{f702}")
    precondition(model.collapsed == ["A"] && model.focusedProject == "A")
    expect([])
    press(124, "\u{f703}")
    expect([first])
    precondition(model.collapsed.isEmpty && reads == [last.id])
    press(123, "\u{f702}")
    press(0, "a", .command)
    expect([last])
    press(126, "\u{f700}")
    expect([question])
    press(126, "\u{f700}")
    precondition(model.focusedProject == "A")
    press(124, "\u{f703}")
    expect([approval])
    model.hostFilter = "Local"
    model.setGrouping(.flat)
    press(0, "a", .command)
    expect([first, last])
    press(8, "c", .command)
    precondition(copied.hasPrefix("One conversation\nNotification new") && copied.contains("Codex · A · Local"))
    precondition(copied.contains("Result\n\nOne conversation\nNotification old") && !copied.contains("heartbeat"))
    precondition(!copied.contains("Unsent") && !copied.contains("remote") && !copied.contains("approval"))
    press(53, "\u{1b}")
    expect([last])
    press(0, "a", .command)
    press(17, "t", .command)
    press(17, "T", [.command, .shift])
    precondition(edits == ["read/new,old", "unread/new,old"] && reads == [last.id])
    press(51, "\u{7f}", repeated: true)
    press(51, "\u{7f}")
    precondition(prompts == [["new", "old"]] && edits.count == 2 && model.draft(first) == "Unsent")
    confirmed = true
    press(117, "\u{f728}", .function)
    precondition(prompts.count == 2 && edits.last == "delete/new,old" && model.notices == [remote])
    precondition(model.requests == [approval, question] && sends.count == 1)
    print("Inbox keyboard checks passed", english ? "en" : "zh")
}

private func verifyInboxImages() throws {
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: false)
    defer { try? FileManager.default.removeItem(at: dir) }
    let file = dir.appendingPathComponent("预览 (1).png")
    let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 24, pixelsHigh: 12,
        bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
        colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    try bitmap.representation(using: .png, properties: [:])!.write(to: file)
    let raw = "Before\n![Preview](\(file.path))\nAfter\n[样例预览](\(file.absoluteString))"
    precondition(InboxDetailPart.parse(raw, local: false) == [.text(raw)])
    precondition(InboxDetailPart.parse(raw, local: true) == [
        .text("Before"), .image("Preview", file.path), .text("After"), .image("样例预览", file.path)])
    for blocked in ["https://example.test/x.png", "//outside/x.jpg", "file://other/x.png",
                    "/tmp/../etc/example.png", "/tmp/not-a-photo.txt", "/tmp/x%00.png"] {
        let input = "![Other](\(blocked))"
        precondition(InboxDetailPart.parse(input, local: true) == [.text(input)])
    }
    let preview = InboxDetailPart.thumbnail(file.path)
    precondition(preview?.width == 24 && preview?.height == 12)
    let alias = dir.appendingPathComponent("linked.png")
    try FileManager.default.createSymbolicLink(at: alias, withDestinationURL: file)
    precondition(InboxDetailPart.thumbnail(alias.path) == nil)
    try Data("not a picture".utf8).write(to: file)
    precondition(InboxDetailPart.thumbnail(file.path) == nil)
}
