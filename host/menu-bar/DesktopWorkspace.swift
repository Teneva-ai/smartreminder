import AppKit

/// The inbox is the only document window. A page borrows a controller's
/// content view, leaving its original window off screen for the lifetime of
/// the page. Closing it still runs the controller's normal cleanup.
@MainActor
final class DesktopWorkspace: NSObject {
    enum Menu: Int {
        case full, devices, agents, updates, settings, inbox
        static let sections: [Menu] = [.devices, .agents, .updates, .settings]
        func title(english: Bool) -> String {
            switch self {
            case .full: return english ? "Main Menu" : "主菜单"
            case .devices: return english ? "Devices" : "设备"
            case .agents: return english ? "Agents" : "Agent"
            case .updates: return english ? "Updates" : "更新"
            case .settings: return english ? "Settings" : "设置"
            case .inbox: return english ? "Inbox" : "收件箱"
            }
        }
    }

    let window: NSWindow
    private let inbox: NSView
    private let body = Background()
    private let header = Background()
    private let navigation = NSStackView()
    private let commands = NSStackView()
    private let home = NSButton()
    private let switcher = NSButton()
    private let close = NSButton()
    private var pages: [Page] = []
    private var previous: [NSWindow] = []
    private(set) var current: NSWindow?
    private var english: Bool
    private var closing = false
    var onMenu: ((Menu) -> NSMenu?)?
    var onHelp: (() -> Void)?
    var onInbox: (() -> Void)?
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
        let root = NSView(frame: inbox.bounds)
        window.contentView = root
        root.addSubview(header)
        root.addSubview(body)
        header.addSubview(navigation)
        header.addSubview(commands)
        let divider = NSBox()
        divider.boxType = .separator
        root.addSubview(divider)
        for view in [header, navigation, commands, divider, body] as [NSView] {
            view.translatesAutoresizingMaskIntoConstraints = false
        }
        for stack in [commands, navigation] {
            stack.orientation = .horizontal
            stack.spacing = 10
            stack.alignment = .centerY
            stack.detachesHiddenViews = true
        }
        NSLayoutConstraint.activate([
            header.topAnchor.constraint(equalTo: root.topAnchor),
            header.leadingAnchor.constraint(equalTo: root.leadingAnchor),
            header.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            header.heightAnchor.constraint(equalToConstant: 43),
            navigation.trailingAnchor.constraint(equalTo: header.trailingAnchor, constant: -12),
            navigation.centerYAnchor.constraint(equalTo: header.centerYAnchor),
            commands.trailingAnchor.constraint(lessThanOrEqualTo: navigation.leadingAnchor, constant: -10),
            commands.leadingAnchor.constraint(equalTo: header.leadingAnchor, constant: 12),
            commands.centerYAnchor.constraint(equalTo: header.centerYAnchor),
            divider.topAnchor.constraint(equalTo: header.bottomAnchor),
            divider.leadingAnchor.constraint(equalTo: root.leadingAnchor),
            divider.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            body.topAnchor.constraint(equalTo: divider.bottomAnchor),
            body.leadingAnchor.constraint(equalTo: root.leadingAnchor),
            body.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            body.bottomAnchor.constraint(equalTo: root.bottomAnchor)
        ])
        window.contentMinSize = NSSize(width: 830, height: 564)
        if root.frame.height < 564 { window.setContentSize(NSSize(width: max(830, root.frame.width), height: 564)) }
        root.layoutSubtreeIfNeeded()
        inbox.autoresizingMask = [.width, .height]
        inbox.frame = body.bounds
        body.addSubview(inbox)
        configure(home, icon: "tray.fill", action: #selector(goHome))
        home.identifier = NSUserInterfaceItemIdentifier("desktop.inbox")
        configure(switcher, icon: "chevron.down", action: #selector(choosePage))
        switcher.imagePosition = .imageTrailing
        switcher.lineBreakMode = .byTruncatingMiddle
        switcher.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        switcher.widthAnchor.constraint(lessThanOrEqualToConstant: 220).isActive = true
        configure(close, icon: "xmark", action: #selector(closePage))
        close.imagePosition = .imageOnly
        for button in [home, switcher, close] { navigation.addArrangedSubview(button) }
        localize(english)
        NotificationCenter.default.addObserver(self, selector: #selector(pageClosed(_:)),
                                                name: NSWindow.willCloseNotification, object: nil)
    }

    private func configure(_ button: NSButton, icon: String?, action: Selector) {
        if let icon {
            button.image = NSImage(systemSymbolName: icon, accessibilityDescription: nil)
            button.imagePosition = .imageLeading
        }
        button.target = self
        button.action = action
        button.bezelStyle = .texturedRounded
        button.showsBorderOnlyWhileMouseInside = true
        button.contentTintColor = .secondaryLabelColor
        button.font = .systemFont(ofSize: 13, weight: .medium)
        button.setContentCompressionResistancePriority(.required, for: .horizontal)
    }

    func localize(_ english: Bool) {
        self.english = english
        close.toolTip = label("关闭当前页面", "Close current page")
        close.setAccessibilityLabel(close.toolTip)
        for view in commands.arrangedSubviews { view.removeFromSuperview() }
        func add(_ menu: Menu?, _ title: String, _ icon: String? = nil) {
            let button = NSButton()
            configure(button, icon: icon, action: menu == nil ? #selector(help) : #selector(popUp(_:)))
            button.title = title
            button.tag = menu?.rawValue ?? -1
            if menu == .full { button.contentTintColor = .controlAccentColor }
            button.identifier = NSUserInterfaceItemIdentifier("desktop." + (menu.map { String(describing: $0) } ?? "help"))
            button.setAccessibilityLabel(title)
            if icon == nil && menu != nil {
                button.image = NSImage(systemSymbolName: "chevron.down", accessibilityDescription: nil)?
                    .withSymbolConfiguration(.init(pointSize: 9, weight: .semibold))
                button.imagePosition = .imageTrailing
            }
            commands.addArrangedSubview(button)
        }
        add(.full, Menu.full.title(english: english), "line.3.horizontal")
        for section in Menu.sections { add(section, section.title(english: english)) }
        add(nil, label("帮助", "Help"))
        refreshNavigation()
    }

    private func refreshNavigation() {
        home.title = isInbox ? label("收件箱操作", "Inbox actions") : label("返回收件箱", "Back to inbox")
        home.image = NSImage(systemSymbolName: isInbox ? "ellipsis.circle" : "chevron.backward", accessibilityDescription: nil)
        home.contentTintColor = .controlAccentColor
        close.isHidden = isInbox
        switcher.isHidden = pages.isEmpty
        switcher.title = current?.title ?? (pages.count == 1 ? pages[0].source.title : label("其他页面", "Other pages"))
        if pages.count > 1 { switcher.title += " (\(pages.count))" }
        switcher.toolTip = switcher.title
        window.title = "SmartReminder"
    }

    @objc private func popUp(_ button: NSButton) {
        guard let section = Menu(rawValue: button.tag), let menu = onMenu?(section) else { return }
        show(menu, at: button)
    }
    private func show(_ menu: NSMenu, at button: NSButton) {
        guard !menu.items.isEmpty, window.attachedSheet == nil else { return }
        let right = button.convert(button.bounds, to: nil).midX > window.frame.width / 2
        let x = right ? min(0, button.bounds.width - menu.size.width) : 0
        menu.popUp(positioning: nil, at: NSPoint(x: x, y: -4), in: button)
    }
    @objc private func help() { onHelp?() }
    @objc private func goHome() {
        if isInbox {
            if let menu = onMenu?(.inbox) { show(menu, at: home) }
        } else { onInbox?() }
    }
    @objc func closePage() {
        guard window.attachedSheet == nil else { return }
        current?.close()
    }
    @objc private func choosePage() {
        if pages.count == 1 && isInbox { select(pages[0].source); return }
        let list = NSMenu()
        for page in pages.reversed() {
            let item = list.addItem(withTitle: page.source.title, action: #selector(switchTo(_:)), keyEquivalent: "")
            item.target = self
            item.representedObject = page.source
            item.state = current === page.source ? .on : .off
        }
        show(list, at: switcher)
    }
    @objc private func switchTo(_ item: NSMenuItem) {
        if let source = item.representedObject as? NSWindow, contains(source) { select(source) }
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
