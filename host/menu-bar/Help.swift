import AppKit

/// Offline, read-only help remains usable during pairing or a service outage.
@MainActor
final class HelpController: NSWindowController, NSWindowDelegate, NSSearchFieldDelegate {
    struct Topic {
        let title: String
        let body: String
    }

    private let english: Bool
    private let topics: [Topic]
    private var matches: [Topic] = []
    private let picker = NSPopUpButton()
    private let search = NSSearchField()
    private let page = NSTextView.scrollableTextView()
    private var text: NSTextView { page.documentView as! NSTextView }
    var onClose: (() -> Void)?

    init(english: Bool, resources: URL? = Bundle.main.resourceURL) {
        self.english = english
        let file = resources?.appendingPathComponent(english ? "help.en.md" : "help.zh.md")
        let source = file.flatMap { try? String(contentsOf: $0, encoding: .utf8) } ?? ""
        topics = source.components(separatedBy: "## ").dropFirst().compactMap { section in
            let parts = section.split(separator: "\n", maxSplits: 1)
            guard parts.count == 2 else { return nil }
            return Topic(title: String(parts[0]), body: parts[1].trimmingCharacters(in: .whitespacesAndNewlines))
        }
        let panel = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 680, height: 460),
                             styleMask: [.titled, .closable, .resizable, .miniaturizable], backing: .buffered, defer: false)
        super.init(window: panel)
        panel.title = english ? "SmartReminder Help" : "SmartReminder 帮助"
        panel.contentMinSize = NSSize(width: 570, height: 300)
        panel.isReleasedWhenClosed = false
        panel.delegate = self
        panel.center()
        picker.frame = NSRect(x: 16, y: 412, width: 385, height: 30)
        picker.autoresizingMask = [.width, .minYMargin]
        picker.target = self
        picker.action = #selector(displayTopic)
        picker.setAccessibilityLabel(english ? "Topic" : "帮助主题")
        search.frame = NSRect(x: 415, y: 415, width: 245, height: 26)
        search.autoresizingMask = [.minXMargin, .minYMargin]
        search.placeholderString = english ? "Search topics and instructions" : "搜索主题与操作步骤"
        search.delegate = self
        page.frame = NSRect(x: 0, y: 0, width: 680, height: 398)
        page.autoresizingMask = [.width, .height]
        page.hasVerticalScroller = true
        text.isEditable = false
        text.isSelectable = true
        text.textContainerInset = NSSize(width: 22, height: 19)
        text.textContainer?.widthTracksTextView = true
        for view in [picker, search, page] as [NSView] { panel.contentView?.addSubview(view) }
        panel.initialFirstResponder = search
        filter("")
    }

    required init?(coder: NSCoder) { fatalError() }

    func windowWillClose(_ notification: Notification) { onClose?() }

    func controlTextDidChange(_ notification: Notification) { filter(search.stringValue) }

    func filter(_ query: String) {
        let term = query.trimmingCharacters(in: .whitespacesAndNewlines)
        matches = topics.filter { term.isEmpty || $0.title.localizedCaseInsensitiveContains(term)
            || $0.body.localizedCaseInsensitiveContains(term) }
        picker.removeAllItems()
        picker.addItems(withTitles: matches.map(\.title))
        picker.isEnabled = !matches.isEmpty
        displayTopic()
    }

    func openInboxShortcuts() {
        search.stringValue = ""
        filter("")
        let heading = english ? "Inbox keyboard shortcuts" : "收件箱快捷键"
        let range = (text.string as NSString).range(of: "\n\n" + heading + "\n")
        guard range.location != NSNotFound, let layout = text.layoutManager, let container = text.textContainer else { return }
        // Jump within the same offline topic used by the CLI and regular help.
        let title = NSRange(location: range.location + 2, length: heading.utf16.count)
        layout.ensureLayout(forCharacterRange: title)
        let glyphs = layout.glyphRange(forCharacterRange: title, actualCharacterRange: nil)
        let frame = layout.boundingRect(forGlyphRange: glyphs, in: container)
        text.scroll(NSPoint(x: 0, y: frame.minY))
    }

    func openPairing() {
        search.stringValue = ""
        filter("")
        if let index = matches.firstIndex(where: { $0.title.hasPrefix("02 · ") }) {
            picker.selectItem(at: index)
            displayTopic()
        }
    }

    @objc private func displayTopic() {
        let title: String
        let body: String
        if matches.indices.contains(picker.indexOfSelectedItem) {
            let topic = matches[picker.indexOfSelectedItem]
            title = topic.title
            body = topic.body
        } else if topics.isEmpty {
            title = english ? "Offline help unavailable" : "未找到离线帮助"
            body = english ? "Reinstall SmartReminder to restore the guide." : "请重新安装 SmartReminder 以恢复帮助文件。"
        } else {
            title = english ? "No matching topics" : "没有匹配的主题"
            body = english ? "Try USB, Bluetooth or Codex. Clear the search to see all topics." : "试试 USB、蓝牙或 Codex。清空搜索框可查看全部主题。"
        }
        let style = NSMutableParagraphStyle()
        style.lineSpacing = 4
        let content = NSMutableAttributedString(string: title + "\n\n", attributes: [
            .font: NSFont.systemFont(ofSize: 20, weight: .semibold), .foregroundColor: NSColor.labelColor])
        content.append(NSAttributedString(string: body, attributes: [
            .font: NSFont.systemFont(ofSize: 15), .foregroundColor: NSColor.textColor, .paragraphStyle: style]))
        text.textStorage?.setAttributedString(content)
        text.scrollRangeToVisible(NSRange(location: 0, length: 0))
    }
}
