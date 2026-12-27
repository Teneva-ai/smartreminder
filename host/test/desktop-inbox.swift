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
    precondition(model.command(for: approval) == nil)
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
    model.edit("Custom", for: question)
    precondition(model.choice(question) == nil && model.command(for: question) == .answer(question.id, "Custom"))
    model.offline()
    precondition(model.command(for: question) == nil && model.draft(question) == "Custom")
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
    model.update(status: nil, requests: [approval], canResolve: false, fallback: [test])
    model.select(approval)
    precondition(model.status == nil && model.command(for: approval, decision: "allow") == nil)
    model.update(status: status, requests: [question], canResolve: true, fallback: [])
    model.apply(history)
    model.filter = .all
    model.select(question)
    panel.setContentSize(panel.contentMinSize)
    panel.contentView!.layoutSubtreeIfNeeded()
    precondition(panel.contentView!.bounds.width >= 830 && panel.contentView!.bounds.height >= 520)
    precondition(model.label("中文", "English") == (english ? "English" : "中文"))
    precondition(DesktopInboxModel.dayLabel(1, english: english) == (english ? "1 day" : "1 天"))
    precondition(DesktopInboxModel.dayLabel(7, english: english) == (english ? "7 days" : "7 天"))
    print("Desktop inbox checks passed", english ? "en" : "zh")
}
