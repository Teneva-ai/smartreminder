import AppKit

/// The inbox is the only document window. A page borrows a controller's
/// content view, leaving its original window off screen for the lifetime of
/// the page. Closing it still runs the controller's normal cleanup.
@MainActor
final class DesktopWorkspace: NSObject, NSToolbarDelegate, NSToolbarItemValidation, NSMenuDelegate {
    enum Menu: String, CaseIterable {
        case devices, agents
        func title(english: Bool) -> String {
            switch self {
            case .devices: return english ? "Devices" : "设备"
            case .agents: return english ? "Agents" : "Agent"
            }
        }
    }

    let window: NSWindow
    private let inbox: NSView
    private let body = Background()
    // AppKit synchronizes items across toolbars with the same identifier.
    // A just-closed desktop can still be alive when the next one is opened.
    private let toolbar = NSToolbar(identifier: "SmartReminderDesktop." + UUID().uuidString)
    private var pages: [Page] = []
    private var previous: [NSWindow] = []
    private(set) var current: NSWindow?
    private var english: Bool
    private var closing = false
    var onMenu: ((Menu, NSMenu) -> Void)? {
        didSet {
            for case let button as NSMenuToolbarItem in toolbar.items { menuNeedsUpdate(button.menu) }
        }
    }
    var onReveal: (() -> Void)?
    var onHelp: (() -> Void)?
    var onSettings: (() -> Void)?
    var onInbox: (() -> Void)?
    var onRefresh: (() -> Void)?
    var onReply: (() -> Void)?
    var canReply: (() -> Bool)?
    var onChange: (() -> Void)?
    var onLeaveInbox: (() -> Void)?
    var isInbox: Bool { current == nil }
    var pageCount: Int { pages.count }
    func contains(_ source: NSWindow?) -> Bool { pages.contains { $0.source === source } }
    private func label(_ zh: String, _ en: String) -> String { english ? en : zh }

    init(window: NSWindow, english: Bool) {
        self.window = window
        self.english = english
        inbox = window.contentView!
        super.init()
        window.tabbingMode = .disallowed
        body.frame = inbox.bounds
        window.contentView = body
        inbox.autoresizingMask = [.width, .height]
        inbox.frame = body.bounds
        body.addSubview(inbox)
        window.contentMinSize = NSSize(width: 830, height: 520)
        toolbar.displayMode = .iconOnly
        toolbar.delegate = self
        window.toolbarStyle = .unified
        window.toolbar = toolbar
        refreshNavigation()
        NotificationCenter.default.addObserver(self, selector: #selector(pageClosed(_:)),
                                                name: NSWindow.willCloseNotification, object: nil)
    }

    private enum Tool: String, CaseIterable {
        case back, pages, refresh, reply, devices, agents, settings, help, close
        var id: NSToolbarItem.Identifier { .init("desktop." + rawValue) }
    }

    private var layout: [NSToolbarItem.Identifier] {
        var items = [NSToolbarItem.Identifier]()
        if !isInbox { items.append(Tool.back.id) }
        if !pages.isEmpty { items.append(Tool.pages.id) }
        items.append(.flexibleSpace)
        if isInbox { items += [Tool.refresh.id, Tool.reply.id, .space] }
        items += [Tool.devices.id, Tool.agents.id, Tool.settings.id, Tool.help.id]
        if !isInbox { items += [.space, Tool.close.id] }
        return items
    }

    func toolbarDefaultItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] { layout }
    func toolbarAllowedItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
        Tool.allCases.map(\.id) + [.flexibleSpace, .space]
    }

    func toolbar(_ toolbar: NSToolbar, itemForItemIdentifier identifier: NSToolbarItem.Identifier,
                 willBeInsertedIntoToolbar flag: Bool) -> NSToolbarItem? {
        guard let tool = Tool.allCases.first(where: { $0.id == identifier }) else { return nil }
        let title: String
        let image: String
        var action: Selector?
        switch tool {
        case .back: title = label("返回收件箱", "Back to Inbox"); image = "chevron.backward"; action = #selector(goHome)
        case .pages: title = label("打开的页面", "Open Pages"); image = "square.on.square"
        case .refresh: title = label("刷新收件箱", "Refresh Inbox"); image = "arrow.clockwise"; action = #selector(refresh)
        case .reply: title = label("回复", "Reply"); image = "arrowshape.turn.up.left"; action = #selector(reply)
        case .devices: title = Menu.devices.title(english: english); image = "display"
        case .agents: title = Menu.agents.title(english: english); image = "cpu"
        case .settings: title = label("设置", "Settings"); image = "gearshape"; action = #selector(settings)
        case .help: title = label("SmartReminder 帮助", "SmartReminder Help"); image = "questionmark.circle"; action = #selector(help)
        case .close: title = label("关闭页面", "Close Page"); image = "xmark.circle"; action = #selector(closePage)
        }

        let item: NSToolbarItem
        if let action {
            item = NSToolbarItem(itemIdentifier: identifier)
            item.target = self
            item.action = action
        } else {
            let dropdown = NSMenuToolbarItem(itemIdentifier: identifier)
            let menu = NSMenu(title: title)
            menu.autoenablesItems = false
            menu.identifier = NSUserInterfaceItemIdentifier(tool.rawValue)
            menu.delegate = self
            menuNeedsUpdate(menu)
            dropdown.menu = menu
            dropdown.autovalidates = false
            item = dropdown
        }
        item.isNavigational = tool == .back
        item.label = title
        item.paletteLabel = title
        item.toolTip = title
        item.image = NSImage(systemSymbolName: image, accessibilityDescription: title)
        return item
    }

    func validateToolbarItem(_ item: NSToolbarItem) -> Bool {
        guard window.attachedSheet == nil else { return false }
        if item.itemIdentifier == Tool.reply.id { return isInbox && canReply?() == true }
        return true
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        guard let name = menu.identifier?.rawValue else { return }
        if let section = Menu(rawValue: name) { onMenu?(section, menu) }
        else if name == Tool.pages.rawValue { populatePages(menu) }
    }

    func localize(_ english: Bool) {
        self.english = english
        refreshNavigation(rebuild: true)
    }

    private func refreshNavigation(rebuild: Bool = false) {
        window.title = current?.title ?? "SmartReminder"
        let wanted = layout
        guard rebuild || toolbar.items.map(\.itemIdentifier) != wanted else { return }
        // Keep the same toolbar, including the user's visibility and display mode.
        for index in toolbar.items.indices.reversed() { toolbar.removeItem(at: index) }
        for (index, id) in wanted.enumerated() { toolbar.insertItem(withItemIdentifier: id, at: index) }
    }

    @objc private func help() { onHelp?() }
    @objc private func settings() { onSettings?() }
    @objc private func refresh() { onRefresh?() }
    @objc private func reply() { onReply?() }
    @objc private func goHome() { onInbox?() }
    @objc func closePage() {
        guard window.attachedSheet == nil else { return }
        current?.close()
    }

    func populatePages(_ list: NSMenu) {
        list.removeAllItems()
        let home = list.addItem(withTitle: label("收件箱", "Inbox"), action: #selector(goHome), keyEquivalent: "")
        home.target = self
        home.state = isInbox ? .on : .off
        for page in pages.reversed() {
            let item = list.addItem(withTitle: page.source.title, action: #selector(switchTo(_:)), keyEquivalent: "")
            item.target = self
            item.representedObject = page.id
            item.state = current === page.source ? .on : .off
        }
        // The toolbar's pull-down cell treats the first row as its title.
        home.isHidden = false
    }
    @objc private func switchTo(_ item: NSMenuItem) {
        if let id = item.representedObject as? UUID, let page = pages.first(where: { $0.id == id }) {
            select(page.source)
            onReveal?()
        }
    }

    func present(_ source: NSWindow, flexible: Bool = false, selectNow: Bool = true) {
        if !contains(source) { pages.append(Page(source, flexible: flexible)) }
        if selectNow && window.attachedSheet == nil { select(source) }
        else { refreshNavigation() }
    }

    func resize(_ source: NSWindow, to size: NSSize) {
        guard let page = pages.first(where: { $0.source === source }) else { return }
        page.size = size
        page.needsLayout = true
        if current === source { refreshNavigation() }
    }

    func showInbox() { select(nil) }

    private func select(_ source: NSWindow?, returning: Bool = false) {
        guard !closing, returning || window.attachedSheet == nil else { return }
        if current !== source {
            if !returning {
                if let source {
                    previous.removeAll { $0 === source }
                    if let current { previous.append(current) }
                } else { previous.removeAll() }
            }
            window.makeFirstResponder(nil)
            if isInbox { onLeaveInbox?() }
            for page in pages where page.superview != nil { page.removeFromSuperview() }
            inbox.isHidden = source != nil
            current = source
            if let index = pages.firstIndex(where: { $0.source === source }) {
                let page = pages.remove(at: index)
                pages.append(page)
                page.frame = body.bounds
                body.addSubview(page)
                page.needsLayout = true
                page.layoutSubtreeIfNeeded()
            }
            // AppKit transfers the default button with the view. Copying the
            // detached window's now-empty cell would clear the Return shortcut.
            if let first = source?.initialFirstResponder, first.window === window { window.makeFirstResponder(first) }
        }
        refreshNavigation()
        onChange?()
    }

    @objc private func pageClosed(_ notice: Notification) {
        guard let source = notice.object as? NSWindow,
              let index = pages.firstIndex(where: { $0.source === source }) else { return }
        let page = pages.remove(at: index)
        previous.removeAll { $0 === source }
        page.removeFromSuperview()
        page.restore()
        if current === source && !closing {
            select(previous.popLast(), returning: true)
        } else if !closing { refreshNavigation() }
    }

    func closeAll() {
        closing = true
        current = nil
        previous.removeAll()
        for page in pages.reversed() { page.source.close() }
        NotificationCenter.default.removeObserver(self)
    }

    private final class Background: NSView {
        override func draw(_ dirtyRect: NSRect) {
            NSColor.windowBackgroundColor.setFill()
            bounds.intersection(dirtyRect).fill()
        }
    }

    /// Fixed-size setup forms and notices scroll when the inbox is short.
    /// The searchable Help view uses the entire area and its own scroll view.
    private final class Page: NSView {
        let id = UUID()
        let source: NSWindow
        let content: NSView
        var size: NSSize
        private let scroll = NSScrollView()
        private let document = NSView()
        private let flexible: Bool
        private let resizing: NSView.AutoresizingMask
        init(_ source: NSWindow, flexible: Bool) {
            self.source = source
            self.flexible = flexible
            content = source.contentView!
            size = content.frame.size
            resizing = content.autoresizingMask
            source.contentView = nil
            super.init(frame: .zero)
            autoresizingMask = [.width, .height]
            content.autoresizingMask = []
            if flexible { addSubview(content); return }
            scroll.autohidesScrollers = true
            scroll.hasVerticalScroller = true
            scroll.hasHorizontalScroller = true
            scroll.drawsBackground = false
            scroll.documentView = document
            addSubview(scroll)
            document.addSubview(content)
            content.wantsLayer = true
            content.layer?.cornerRadius = 14
            content.layer?.borderWidth = 1
        }
        required init?(coder: NSCoder) { fatalError() }
        override func layout() {
            super.layout()
            if flexible { content.frame = bounds; return }
            scroll.frame = bounds
            let area = scroll.contentSize
            let height = max(area.height, size.height + 32)
            let resized = document.frame.height != height
            let width = max(area.width, size.width + 32)
            document.frame.size = NSSize(width: width, height: height)
            content.frame = NSRect(x: floor((width - size.width) / 2), y: floor((height - size.height) / 2),
                                   width: size.width, height: size.height)
            if resized { document.scroll(NSPoint(x: 0, y: height - area.height)) }
            updateLayerColors()
        }
        override func viewDidChangeEffectiveAppearance() {
            super.viewDidChangeEffectiveAppearance()
            updateLayerColors()
        }
        private func updateLayerColors() {
            guard !flexible else { return }
            effectiveAppearance.performAsCurrentDrawingAppearance {
                content.layer?.backgroundColor = NSColor.controlBackgroundColor.cgColor
                content.layer?.borderColor = NSColor.separatorColor.cgColor
            }
        }
        func restore() {
            content.removeFromSuperview()
            content.autoresizingMask = resizing
            source.contentView = content
        }
    }
}
