
// Appended to Main.swift by menu-bar.sh to exercise its private AppKit menu.
private final class LoginFixture: CodexLoginService {
    var status = SMAppService.Status.notRegistered
    var events: [String] = []
    func register() throws { events.append("register"); status = .enabled }
    func unregister() throws { events.append("unregister"); status = .notRegistered }

    func verify() throws {
        func sync(_ login: Bool, _ desktop: Bool) throws {
            try CodexLogin.reconcile(launchAtLogin: login, desktopSync: desktop, service: self)
        }
        try sync(false, true)
        try sync(true, false)
        precondition(events.isEmpty)
        try sync(true, true)
        try sync(true, true)
        precondition(events == ["register"])
        try sync(false, true)
        try sync(true, true)
        try sync(true, false)
        precondition(events == ["register", "unregister", "register", "unregister"])
        status = .requiresApproval
        try sync(true, true)
        precondition(status == .requiresApproval && events.count == 4)
        try sync(false, false)
        precondition(status == .notRegistered && events.count == 5)
    }
}

extension HubAccount {
    static func verifyMarkerIdentity(in directory: URL) throws {
        let marker = directory.resolvingSymlinksInPath().appendingPathComponent("keychain-probe")
        func account() -> String? { query(marker)[kSecAttrAccount as String] as? String }
        precondition(!FileManager.default.fileExists(atPath: marker.path))
        let firstSave = account()
        try Data("pending".utf8).write(to: marker, options: .withoutOverwriting)
        // An existing installation must still find the item created by earlier builds.
        precondition(firstSave == marker.standardizedFileURL.path && account() == firstSave)
        try FileManager.default.removeItem(at: marker)
        precondition(account() == firstSave)
    }
}

extension MenuBar {
    private func verifyWifiPolling(check: String) {
        let gate = DispatchSemaphore(value: 0)
        var changes = 0
        func drainRead() {
            let deadline = Date().addingTimeInterval(3)
            while wifiAssociation.reading && Date() < deadline {
                RunLoop.main.run(until: Date().addingTimeInterval(0.01))
            }
            precondition(!wifiAssociation.reading)
        }
        wifiAssociation.poll(read: {
            precondition(!Thread.isMainThread)
            precondition(gate.wait(timeout: .now() + 3) == .success)
            return "office-2"
        }, onChange: { changes += 1 })
        wifiAssociation.poll(read: { fatalError("overlapping Wi-Fi read") }, onChange: {})
        redraw()
        precondition(menu.item(withTitle: "SmartReminder")?.submenu?.item(withTitle: check)?.isEnabled == true)
        gate.signal()
        drainRead()
        precondition(changes == 0)
        let samples: [(String?, Int)] = [("office-2", 0), (nil, 0), ("office-5", 1), ("home-5", 2)]
        for (signature, expected) in samples {
            wifiAssociation.poll(read: { signature }, onChange: {
                precondition(Thread.isMainThread)
                changes += 1
            })
            drainRead()
            precondition(changes == expected)
        }
    }

    func verifyMenu() throws {
        defer { NSStatusBar.system.removeStatusItem(item) }
        let suite = UUID().uuidString
        let isolated = UserDefaults(suiteName: suite)!
        defer { isolated.removePersistentDomain(forName: suite) }
        let data = try Data(contentsOf: URL(fileURLWithPath: "host/menu-bar/Info.plist"))
        var catalog = try PropertyListSerialization.propertyList(from: data, format: nil) as! [String: Any]
        var changes = catalog["SmartReminderChanges"] as! [String: [String: String]]
        changes["service"]?["version"] = "1.0.0"
        catalog["SmartReminderChanges"] = changes
        let notes = UpgradeNotes(catalog)
        updates = UpdateCheck(installed: "1.0.0", statePath: "test", defaults: isolated, notes: notes)
        deviceNames = DeviceNames(statePath: "test", defaults: isolated)
        let setup = label("添加设备…", "Add device…")
        let waveID = "00112233ABCD"
        let passportID = "00112233DCBA"
        precondition(deviceNames.save("  办公桌  ", for: waveID))
        precondition(DeviceNames(statePath: "test", defaults: isolated).name(for: waveID) == "办公桌")
        precondition(DeviceNames(statePath: "other", defaults: isolated).name(for: waveID) == nil)
        precondition(!deviceNames.save("name\nnext", for: waveID))
        precondition(!deviceNames.save(String(repeating: "a", count: 25), for: waveID))
        precondition(deviceNames.name(for: passportID) == nil)
        precondition(deviceNames.save("办公桌", for: passportID))
        let check = label("检查更新…", "Check for updates…")
        let pair = label("配对设备并同步 Wi-Fi…", "Pair device and sync Wi-Fi…")
        let settings = label("设置", "Settings")
        let mark = label("全部标为已读", "Mark all as read")
        let approval = ["id": "a", "title": "Approve"]
        let first: [String: Any] = ["id": "n", "title": "First", "unread": true]
        let next: [String: Any] = ["id": "m", "title": "New", "unread": true]
        var wave: [String: Any] = ["id": "00112233ABCD", "board": FirmwareBoard.waveshare.rawValue,
            "transport": "ble", "bluetooth": true, "bluetoothState": "connected", "wifiSaved": true,
            "usb": false, "batteryPercent": 52, "fw": FirmwareBoard.waveshare.version]
        var passport = wave
        passport["id"] = "00112233DCBA"
        passport["board"] = FirmwareBoard.passport.rawValue
        passport["fw"] = FirmwareBoard.passport.version
        var network: [String: Any] = ["tailnetConfigured": false, "canInitializeTailnet": true]
        func render(_ boards: [[String: Any]], notices: [[String: Any]] = [], pending: Bool = false,
                    usb: [[String: Any]] = []) throws {
            var data: [String: Any] = ["passports": boards, "devices": boards.count, "setupDevices": usb,
                "notifications": notices, "unread": notices.count, "approvals": pending ? [approval] : [],
                "canClear": true, "canSendTest": true, "canUpdateFirmware": true]
            data.merge(network) { _, value in value }
            inbox = try JSONDecoder().decode(Inbox.self, from: JSONSerialization.data(withJSONObject: data))
            redraw()
        }
        let help = label("SmartReminder 帮助", "SmartReminder Help")
        let firmware = label("检查设备固件…", "Check device firmware…")
        let aboutTitle = label("关于 SmartReminder", "About SmartReminder")
        let agents = label("Agent", "Agents")
        let inboxTitle = label("收件箱", "Inbox")
        let viewTitle = label("显示", "View")
        let windowTitle = label("窗口", "Window")
        let devicesTitle = label("设备", "Devices")
        let settingsTitle = label("设置…", "Settings…")
        let quitTitle = label("退出 SmartReminder", "Quit SmartReminder")
        var appShortcuts: NSMenu { menu.item(withTitle: "SmartReminder")!.submenu! }
        var deviceShortcuts: NSMenu { menu.item(withTitle: devicesTitle)!.submenu! }
        installApplicationMenus()
        func verifyGroups(_ updateTitle: String, busy: Bool = false, checking: Bool = false) {
            func groups(_ parent: NSMenu) -> [[String]] {
                let rows = parent.items.filter { !$0.isHidden }
                let sections = rows.split(omittingEmptySubsequences: false) { $0.isSeparatorItem }
                precondition(sections.allSatisfy { !$0.isEmpty })
                return sections.map { $0.map(\.title) }
            }
            menuNeedsUpdate(menu)
            let main = groups(menu)
            var categories = ["SmartReminder", viewTitle, inboxTitle, devicesTitle, agents]
            if (desktop?.pageCount ?? 0) > 0 { categories.append(windowTitle) }
            precondition(main.suffix(3) == [categories, [settingsTitle, help], [quitTitle]])
            precondition(menu.item(withTitle: settingsTitle)?.action == #selector(showSettings))
            precondition(menu.item(withTitle: help)?.action == #selector(openHelp))
            let alerts = menu.items.filter { $0.action == #selector(checkForUpdates) }
            precondition(alerts.count == (updates.available != nil || updates.hasPackageUpdate ? 1 : 0))
            precondition(alerts.allSatisfy { $0.title == updateTitle && $0.isEnabled == !checking })
            precondition(menu.items.allSatisfy { $0.isHidden || $0.isSeparatorItem || $0.image != nil })
            precondition(menu.item(withTitle: quitTitle)?.isEnabled == (applicationShouldTerminate(NSApp) == .terminateNow))
            precondition(menu.item(withTitle: viewTitle)?.submenu?.items.map(\.title) ==
                [label("不分组", "Ungrouped"), label("按工程分组", "Group by Project"), label("按日期分组", "Group by Date"),
                 label("筛选", "Filter"), label("主机", "Host"), "",
                 label("放大详情文字", "Increase Detail Text Size"), label("缩小详情文字", "Decrease Detail Text Size"),
                 label("还原详情字号", "Reset Detail Text Size")])
            precondition(!menu.items.contains { $0.action == #selector(clearAllHistory) || $0.action == #selector(clearInbox(_:)) })
            let preferences = groups(appShortcuts)
            precondition(preferences.count == 3 && preferences[0] == [aboutTitle, updateTitle])
            precondition(preferences[1].first == label("语言", "Language"))
            precondition(preferences[2] == [label("登录时启动", "Launch at login"), label("常驻程序坞", "Show in Dock when closed"),
                                            label("阻止闲置睡眠", "Prevent idle sleep"),
                                            label("自动检查更新", "Automatically check for updates")])
            for (parent, title, action, enabled) in [(deviceShortcuts, firmware, #selector(checkDeviceFirmware), !busy),
                                                      (appShortcuts, updateTitle, #selector(checkForUpdates), !checking),
                                                      (appShortcuts, aboutTitle, #selector(showAbout), true)] {
                let rows = parent.items.filter { $0.action == action }
                precondition(rows.count == 1 && rows[0].title == title && rows[0].isEnabled == enabled)
                precondition(rows[0].target === self && rows[0].submenu == nil)
            }
            let dock = applicationDockMenu(NSApp)!
            precondition(groups(dock) == Array(main.dropLast()))
            precondition(dock.items.allSatisfy { !$0.isHidden && $0.action != #selector(quit) })
            precondition(dock.item(withTitle: settingsTitle)?.action == #selector(showSettings))
            precondition(dock.item(withTitle: inboxTitle)?.submenu?.items.last?.isEnabled == canSendTest)
            for section in DesktopWorkspace.Menu.allCases {
                let title = section.title(english: installation.language == "en")
                let native = applicationSections[section]!
                menuNeedsUpdate(native)
                checkCommands(dock.item(withTitle: title)!.submenu!, native)
                checkCommands(native, menu.item(withTitle: title)!.submenu!)
            }
        }
        inbox = nil
        redraw()
        verifyGroups(check)
        let open = label("打开收件箱", "Open Inbox")
        precondition(menu.item(withTitle: open)?.action == #selector(openInbox))
        menuNeedsUpdate(inboxMenu)
        precondition(inboxMenu.items.last?.action == #selector(retry))
        precondition(applicationDockMenu(NSApp)?.items[1].action == #selector(retry))
        network["desktopInbox"] = ["days": 3, "revision": "test", "warning": false]
        try render([])
        precondition(menu.items.first?.title == open && menu.items.first?.isEnabled == true)
        let durations = appShortcuts.item(withTitle: label("通知保留时间", "Keep notifications"))?.submenu
        precondition(durations?.items.map(\.tag) == Array(1...7))
        precondition(durations?.items.filter { $0.state == .on }.map(\.tag) == [3])
        let periods = Array(1...7) + [14, 30, 60, 90]
        network["desktopInbox"] = ["days": 30, "retentionOptions": periods, "revision": "test", "warning": false]
        try render([])
        let keep = label("通知保留时间", "Keep notifications")
        let longHistory = appShortcuts.item(withTitle: keep)!.submenu!
        let dockHistory = applicationDockMenu(NSApp)!.item(withTitle: "SmartReminder")!.submenu!.item(withTitle: keep)!.submenu!
        for choices in [longHistory, dockHistory] {
            precondition(choices.items.map(\.tag) == periods)
            precondition(choices.items.filter { $0.state == .on }.map(\.title) == [label("30 天", "30 days")])
            precondition(choices.items.last?.title == label("90 天", "90 days"))
            precondition(choices.items.allSatisfy { $0.action == #selector(chooseRetention(_:)) })
        }
        precondition(Self.launchesInbox(arguments: ["SmartReminder"], background: false))
        precondition(!Self.launchesInbox(arguments: [], background: true))
        precondition(!Self.launchesInbox(arguments: ["--replace-existing"], background: false))
        precondition(Self.launchesInbox(arguments: ["--replace-existing", "--show-inbox"], background: false))
        let titles = NSApp.mainMenu!.items.map(\.title)
        precondition(titles.dropFirst() == [
            label("文件", "File"), label("编辑", "Edit"), label("显示", "View"), label("收件箱", "Inbox"),
            label("设备", "Devices"), label("Agent", "Agents"), label("窗口", "Window"), label("帮助", "Help")])
        let forbidden = ["主菜单", "Main Menu", "铃铛", "Bell"]
        precondition(!appMenu.items.contains { forbidden.contains($0.title) })
        let preferences = appMenu.item(withTitle: label("设置…", "Settings…"))!
        precondition(preferences.keyEquivalent == "," && preferences.keyEquivalentModifierMask == .command)
        precondition(preferences.action == #selector(showSettings) && preferences.submenu == nil)
        precondition(appMenu.items.first?.action == #selector(showAbout))
        menuNeedsUpdate(appMenu)
        precondition(appMenu.item(withTitle: check)?.action == #selector(checkForUpdates))
        precondition(viewMenu.items.contains { $0.action == #selector(NSWindow.toggleFullScreen(_:)) })
        precondition(viewMenu.items.contains { $0.action == #selector(NSWindow.toggleToolbarShown(_:)) })
        precondition(NSApp.windowsMenu?.items.contains { $0.action == #selector(NSWindow.performMiniaturize(_:)) } == true)
        precondition(NSApp.helpMenu?.items.contains { $0.action == #selector(openHelp) } == true)
        precondition(NSApp.helpMenu?.item(withTitle: label("收件箱快捷键", "Inbox Keyboard Shortcuts"))?.action == #selector(openInboxShortcuts))
        let previousRefresh = refreshing
        refreshing = true
        let automaticChecks = updates.enabled
        if automaticChecks { updates.toggle() }
        // refresh() exits an uninstalled app before checking its request state.
        try FileManager.default.createDirectory(at: installation.host.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data().write(to: installation.host, options: .withoutOverwriting)
        let controller = DesktopInboxController(english: installation.language == "en")
        desktopInbox = controller
        controller.window?.alphaValue = 0
        // Suppress HTTP calls when showing the temporary application window.
        controller.model.apply(DesktopHistory(revision: "test", notifications: []))
        reopen(preferBell: false) { _ in fatalError("Expected the inbox") }
        precondition(inboxVisible && menu.items.first?.action == #selector(hideInbox) && wifiSettings == nil)
        let draftCard = try JSONDecoder().decode(Card.self, from:
            Data(#"{"id":"draft","title":"Project","unread":false,"canReply":true}"#.utf8))
        controller.model.apply(DesktopHistory(revision: "test", notifications: [draftCard]))
        controller.model.select(draftCard)
        controller.model.edit("Unsent", for: draftCard)
        controller.window?.orderOut(nil)
        reopen(preferBell: true) { _ in fatalError("Expected the existing inbox") }
        precondition(inboxVisible && controller.model.draft(draftCard) == "Unsent" && wifiSettings == nil)
        let dock = applicationDockMenu(NSApp)!
        precondition(dock.items.map(\.title) == menu.items.filter { !$0.isHidden }.dropLast(2).map(\.title))
        precondition(dock.items.first?.action == #selector(hideInbox))
        precondition(dock.items[1].action == #selector(searchInbox) && dock.items[2].action == #selector(refreshInbox))
        precondition(dock.item(withTitle: windowTitle) == nil)
        let dockCommands = dock.item(withTitle: inboxTitle)!.submenu!
        precondition(dockCommands.items.first?.action == #selector(replyToSelection) && dockCommands.items.first!.isEnabled)
        precondition(dockCommands.items.first { $0.action == #selector(clearAllHistory) }?.representedObject as? String == "test")
        precondition(!dockCommands.items.contains { $0.action == #selector(refreshInbox) })
        let inboxWindow = controller.window as! InboxWindow
        inboxWindow.focusPane(.list)
        menuNeedsUpdate(inboxMenu)
        let selectionItems = inboxMenu.items.filter { $0.action == #selector(editInboxSelection(_:)) }
        precondition(selectionItems.map(\.keyEquivalent) == ["t", "t", "\u{8}"])
        precondition(selectionItems.map(\.keyEquivalentModifierMask) == [.command, [.command, .shift], []])
        precondition(selectionItems.allSatisfy { !$0.isEnabled }) // Legacy service
        precondition(inboxMenu.items.first { $0.action == #selector(replyToSelection) }!.keyEquivalent == "\r")
        let zoom = dock.item(withTitle: viewTitle)!.submenu!.items.filter { $0.action == #selector(resizeInboxText(_:)) }
        precondition(zoom.map(\.keyEquivalent) == ["+", "-", "0"])
        resizeInboxText(zoom[0])
        precondition(controller.model.detailSize == 16)
        resizeInboxText(zoom[2])
        precondition(controller.model.detailSize == 15)
        precondition(filterMenu.items.map(\.keyEquivalent) == ["1", "2", "3", "4"])
        inboxWindow.focusPane(.detail)
        menuNeedsUpdate(inboxMenu)
        precondition(selectionItems.allSatisfy { $0.keyEquivalent.isEmpty })
        inboxWindow.focusPane(.list)
        let settingsCopy = dock.item(withTitle: "SmartReminder")!.submenu!
        precondition(settingsCopy !== appShortcuts)
        precondition(settingsCopy.items.map(\.title) == appShortcuts.items.map(\.title))
        precondition(settingsCopy.item(withTitle: label("常驻程序坞", "Show in Dock when closed"))?.target === self)
        hideInbox()
        precondition(!inboxVisible && menu.items.first?.action == #selector(openInbox))
        let hiddenDock = applicationDockMenu(NSApp)!
        precondition(hiddenDock.items.first?.action == #selector(openInbox))
        precondition(hiddenDock.item(withTitle: inboxTitle)?.submenu?.items.first?.isEnabled == false)
        hiddenDock.performActionForItem(at: 0)
        precondition(desktopInbox === controller && controller.model.draft(draftCard) == "Unsent")
        let workspace = desktop!
        precondition(workspace.isInbox && workspace.window === controller.window && inboxWindow.acceptsInboxKeys)
        let toolbar = workspace.window.toolbar!
        precondition(workspace.window.toolbarStyle == .unified && toolbar.isVisible)
        precondition(!toolbar.items.contains { forbidden.contains($0.label) })
        func tool(_ name: String) -> NSToolbarItem {
            toolbar.items.first { $0.itemIdentifier.rawValue == "desktop." + name }!
        }
        menuNeedsUpdate(inboxMenu)
        precondition(inboxMenu.items.first { $0.action == #selector(readAllInHost) }?.isEnabled == false)
        precondition(inboxMenu.items.first { $0.action == #selector(clearAllHistory) }?.isEnabled == true)
        precondition(inboxMenu.items.first { $0.action == #selector(replyToSelection) }?.isEnabled == true)
        precondition(workspace.validateToolbarItem(tool("reply")))
        let reply = tool("reply")
        precondition(NSApp.sendAction(reply.action!, to: reply.target, from: reply))
        precondition(controller.model.replyRequest == 1 && controller.model.draft(draftCard) == "Unsent")
        menuNeedsUpdate(viewMenu)
        let groups = viewMenu.items.filter { $0.action == #selector(groupInbox(_:)) }
        precondition(groups.map(\.state) == [.on, .off, .off])
        precondition(groups.compactMap { $0.representedObject as? DesktopInboxModel.Grouping } == DesktopInboxModel.Grouping.allCases)
        for index in [1, 2, 0] {
            groupInbox(groups[index])
            menuNeedsUpdate(viewMenu)
            precondition(groups.filter { $0.state == .on } == [groups[index]])
            precondition(controller.model.grouping == DesktopInboxModel.Grouping.allCases[index])
            precondition(controller.model.draft(draftCard) == "Unsent")
            let viewCopy = applicationDockMenu(NSApp)!.item(withTitle: viewTitle)!.submenu!
            precondition(viewCopy.items[index].state == .on && viewCopy.items[index].action == #selector(groupInbox(_:)))
        }
        menuNeedsUpdate(hostMenu)
        precondition(hostMenu.items.first?.state == .on && hostMenu.items.last?.representedObject as? String == draftCard.hostKey)
        filterHost(hostMenu.items.last!)
        menuNeedsUpdate(hostMenu)
        precondition(hostMenu.items.last?.state == .on && controller.model.hostFilter == draftCard.hostKey)
        let hostCopy = applicationDockMenu(NSApp)!.item(withTitle: viewTitle)!.submenu!.item(withTitle: label("主机", "Host"))!.submenu!
        checkCommands(hostCopy, hostMenu)
        precondition(hostCopy.items.last?.representedObject as? String == draftCard.hostKey)
        filterHost(hostMenu.items.first!)
        precondition(filterMenu.items.map(\.title) == [label("全部", "All"), label("已读", "Read"),
                                                       label("未读", "Unread"), label("待处理", "Pending")])
        filterInbox(filterMenu.items[1])
        menuNeedsUpdate(filterMenu)
        precondition(controller.model.filter == .read && filterMenu.items[1].state == .on)
        precondition(controller.model.selected == draftCard && controller.model.visible == [draftCard])
        filterInbox(filterMenu.items[2])
        menuNeedsUpdate(filterMenu)
        precondition(controller.model.filter == .unread && filterMenu.items[2].state == .on)
        let filterCopy = applicationDockMenu(NSApp)!.item(withTitle: viewTitle)!.submenu!.item(withTitle: label("筛选", "Filter"))!.submenu!
        checkCommands(filterCopy, filterMenu)
        precondition(filterCopy.items.compactMap { $0.representedObject as? DesktopInboxModel.Filter }
                     == DesktopInboxModel.Filter.allCases)
        precondition(!workspace.validateToolbarItem(reply))
        filterInbox(filterMenu.items[0])
        controller.model.select(draftCard)
        precondition(controller.model.hostFilter == nil && controller.model.draft(draftCard) == "Unsent")
        func checkCommands(_ quick: NSMenu, _ live: NSMenu) {
            precondition(quick !== live && quick.items.map(\.title) == live.items.map(\.title))
            for (copy, source) in zip(quick.items, live.items) {
                precondition(copy !== source, "Menu item shared between surfaces: \(copy.title)")
                // NSMenuToolbarItem installs its own default action on informational rows.
                if source.action != nil && source.submenu == nil {
                    precondition(copy.action == source.action && copy.target === source.target, "Action mismatch: \(copy.title)")
                }
                precondition(copy.isEnabled == source.isEnabled && copy.state == source.state && copy.isHidden == source.isHidden)
                if let sub = copy.submenu { checkCommands(sub, source.submenu!) }
            }
        }
        for section in DesktopWorkspace.Menu.allCases {
            let button = tool(section.rawValue) as! NSMenuToolbarItem
            let quick = button.menu
            workspace.menuNeedsUpdate(quick)
            let native = applicationSections[section]!
            menuNeedsUpdate(native)
            precondition(!quick.items.isEmpty && quick.items.map(\.title) == windowCommands[section]!.items.map(\.title))
            checkCommands(quick, native)
        }
        let devices = applicationSections[.devices]!
        precondition(devices.item(withTitle: firmware)?.action == #selector(checkDeviceFirmware))
        precondition(devices.items.contains { $0.action == #selector(showWifiSettings) })
        precondition(applicationSections[.agents]?.item(withTitle: "Codex…")?.action == #selector(showCodexSettings))

        let settingsButton = tool("settings")
        precondition(NSApp.sendAction(settingsButton.action!, to: settingsButton.target, from: settingsButton))
        let settingsPage = settingsController!.window!
        precondition(workspace.current === settingsPage && settingsPage.title == settings && !settingsPage.isVisible)
        precondition(!inboxWindow.acceptsInboxKeys)
        menuNeedsUpdate(inboxMenu)
        menuNeedsUpdate(filterMenu)
        precondition(selectionItems.allSatisfy { !$0.isEnabled && $0.keyEquivalent.isEmpty })
        precondition(filterMenu.items.allSatisfy { $0.keyEquivalent.isEmpty })
        precondition(!toolbar.items.contains { $0.itemIdentifier.rawValue == "desktop.reply" })
        menuNeedsUpdate(fileMenu)
        precondition(fileMenu.item(withTitle: label("关闭页面", "Close Page"))?.keyEquivalent == "w")
        menuNeedsUpdate(pagesMenu)
        precondition(pagesMenu.items.count == 2 && pagesMenu.items.last?.state == .on)
        let pageList = (tool("pages") as! NSMenuToolbarItem).menu
        workspace.menuNeedsUpdate(pageList)
        precondition(pageList.items.count == 2 && pageList.items.allSatisfy { !$0.isHidden })
        let dockPages = applicationDockMenu(NSApp)!.item(withTitle: windowTitle)!.submenu!
        checkCommands(dockPages, pagesMenu)
        precondition(dockPages.items.last?.representedObject as? UUID == pageList.items.last?.representedObject as? UUID)
        let stalePage = pageList.items.last!
        let back = tool("back")
        precondition(NSApp.sendAction(back.action!, to: back.target, from: back))
        precondition(workspace.isInbox && controller.model.draft(draftCard) == "Unsent")
        func commandKey(_ character: String, code: UInt16) {
            let event = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: .command,
                timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: workspace.window.windowNumber,
                context: nil, characters: character, charactersIgnoringModifiers: character, isARepeat: false, keyCode: code)!
            precondition(NSApp.mainMenu!.performKeyEquivalent(with: event))
        }
        commandKey(",", code: 43)
        precondition(workspace.current === settingsPage && workspace.pageCount == 1)
        commandKey("w", code: 13)
        precondition(workspace.isInbox && settingsController == nil && workspace.pageCount == 0)
        // A Dock click can arrive after another poll. Only operate on IDs
        // and the history revision shown when the menu opened.
        do {
            let model = controller.model
            let oldRead = model.onRead, oldClear = model.onClear
            defer {
                model.onRead = oldRead
                model.onClear = oldClear
                model.hostFilter = nil
                model.apply(DesktopHistory(revision: "test", notifications: [draftCard]))
                model.select(draftCard)
            }
            let messages = try JSONDecoder().decode([Card].self, from: Data("""
                [{"id":"before","title":"One","unread":true,"host":"Here"},
                 {"id":"peer","title":"Two","unread":true,"host":"Away"},
                 {"id":"after","title":"Three","unread":true,"host":"Here"}]
                """.utf8))
            var marked: [String] = [], cleared = ""
            model.onRead = { marked = $0 }
            model.onClear = { cleared = $0 }
            model.apply(DesktopHistory(revision: "before", notifications: [draftCard] + messages.prefix(2)))
            model.hostFilter = "Here"
            let snapshot = applicationDockMenu(NSApp)!.item(withTitle: inboxTitle)!.submenu!
            let mark = snapshot.indexOfItem(withTitle: label("将所选主机的通知标为已读", "Mark Selected Host as Read"))
            let clear = snapshot.indexOfItem(withTitle: label("清除所有主机的通知历史…", "Clear History for All Hosts…"))
            precondition(mark >= 0 && clear >= 0)
            model.apply(DesktopHistory(revision: "after", notifications: [draftCard] + messages))
            snapshot.performActionForItem(at: mark)
            snapshot.performActionForItem(at: clear)
            precondition(marked == ["before"] && cleared == "before")
            menuNeedsUpdate(menu)
            precondition(shortcutInbox?.items[mark].representedObject as? [String] == ["before", "after"])
            precondition(shortcutInbox?.items[clear].representedObject as? String == "after")

            let oldStatus = model.status, oldDelete = model.confirmDelete
            defer {
                model.confirmDelete = oldDelete
                model.update(status: oldStatus, requests: model.requests, canResolve: model.canResolve, fallback: [])
            }
            var prompts = [[String]]()
            model.confirmDelete = { prompts.append($0.map(\.id)); return false }
            model.update(status: DesktopInboxStatus(days: 3, revision: "after", warning: false, itemActions: true, batchActions: true),
                         requests: model.requests, canResolve: model.canResolve, fallback: [])
            inboxWindow.focusPane(.list)
            model.selectAllNotifications()
            menuNeedsUpdate(inboxMenu)
            let captured = applicationDockMenu(NSApp)!.item(withTitle: inboxTitle)!.submenu!
            for surface in [inboxMenu, shortcutInbox!, captured] {
                let edits = surface.items.filter { $0.action == #selector(editInboxSelection(_:)) }
                precondition(edits.map(\.isEnabled) == [true, false, true])
                precondition(edits.map(\.keyEquivalent) == ["t", "t", "\u{8}"])
                precondition((edits.last?.representedObject as? [Card])?.map(\.id) == ["before", "after"])
            }
            let delete = captured.indexOfItem(withTitle: label("删除所选通知…", "Delete Selected Notifications…"))
            captured.performActionForItem(at: delete)
            model.select(messages[0], modifiers: .command)
            captured.performActionForItem(at: delete)
            precondition(prompts == [["before", "after"]] && model.editing.isEmpty)
        }
        precondition(NSApp.sendAction(stalePage.action!, to: stalePage.target, from: stalePage))
        precondition(workspace.isInbox && workspace.pageCount == 0)
        menuNeedsUpdate(fileMenu)
        precondition(fileMenu.items.filter { !$0.isHidden && $0.title == label("关闭窗口", "Close Window") }.count == 1)
        precondition(DialogDock.shouldShowIcon(wantsIcon: true, otherOwnsDock: false))
        precondition(!DialogDock.shouldShowIcon(wantsIcon: true, otherOwnsDock: true))
        precondition(!DialogDock.shouldShowIcon(wantsIcon: false, otherOwnsDock: false))
        openHelp()
        let manualPage = helpController!.window!
        precondition(!manualPage.isVisible && workspace.current === manualPage && !inboxVisible)
        openInboxShortcuts()
        precondition(!inboxWindow.acceptsInboxKeys && workspace.current === manualPage)
        openHelp()
        precondition(workspace.pageCount == 1 && menu.items.first?.action == #selector(openInbox))
        showAbout()
        let aboutPage = InformationWindow.open[0].alert
        precondition(workspace.pageCount == 2 && workspace.current === aboutPage.window && !aboutPage.window.isVisible)
        precondition(aboutPage.buttons[0].window === workspace.window)
        closeCurrentPage()
        precondition(workspace.current === manualPage && InformationWindow.open.isEmpty)
        workspace.window.miniaturize(nil)
        precondition(!workspace.window.isVisible && !workspace.window.isMiniaturized && DialogDock.minimized)
        _ = applicationShouldHandleReopen(NSApp, hasVisibleWindows: false)
        precondition(workspace.window.isVisible && workspace.current === manualPage && !DialogDock.minimized)
        openInbox()
        precondition(workspace.isInbox && workspace.pageCount == 1 && controller.model.draft(draftCard) == "Unsent")
        showAbout()
        closeCurrentPage()
        precondition(workspace.isInbox && workspace.contains(manualPage))
        openHelp()
        closeCurrentPage()
        precondition(workspace.isInbox && helpController == nil && controller.model.selectedKey == draftCard.key)
        let device = DeviceGuideController(english: installation.language == "en")
        let deviceContent = device.window!.contentView!
        DialogDock.present(device.window!)
        precondition(!device.window!.isVisible && deviceContent.window === workspace.window)
        device.close()
        precondition(workspace.pageCount == 0 && deviceContent.window === device.window)
        let form = WifiSettingsController(endpoint: installation.endpoint, tokenFile: installation.configFile,
            helper: installation.host, language: installation.language)
        form.verifyEmbeddedForm(workspace)
        let confirmation = NSAlert()
        confirmation.messageText = "Test confirmation"
        confirmation.addButton(withTitle: "Cancel")
        confirmation.addButton(withTitle: "Proceed")
        let cancel = Timer(timeInterval: 0.15, repeats: false) { _ in
            MainActor.assumeIsolated {
                precondition(confirmation.window.sheetParent === workspace.window && NSApp.modalWindow === confirmation.window)
                confirmation.buttons[0].performClick(nil)
            }
        }
        RunLoop.main.add(cancel, forMode: .modalPanel)
        precondition(DialogDock.run(confirmation) == .alertFirstButtonReturn && workspace.window.attachedSheet == nil)
        precondition(controller.model.draft(draftCard) == "Unsent")
        try render([], pending: true)
        menuNeedsUpdate(inboxMenu)
        let pendingRow = inboxMenu.items.first { $0.title == approvalMenuItem?.title }
        precondition(pendingRow?.submenu?.items.first?.action == #selector(showApproval(_:)))
        let approvalEntry = NSMenuItem()
        approvalEntry.representedObject = inbox?.approvals.first
        openHelp()
        showApproval(approvalEntry)
        precondition(workspace.isInbox && NSApp.modalWindow == nil && controller.model.selected?.isRequest == true)
        precondition(controller.model.draft(draftCard) == "Unsent" && activeApproval == nil)
        try render([])
        openHelp()
        controller.close()
        precondition(desktopInbox == nil && desktop == nil && helpController == nil && workspace.pageCount == 0)
        // Keep the old window alive while rebuilding the desktop. AppKit must
        // not synchronize a new page's temporary controls to the closed toolbar.
        let previousItems = toolbar.items.map(\.itemIdentifier)
        let reopenedInbox = DesktopInboxController(english: installation.language == "en")
        reopenedInbox.window?.alphaValue = 0
        reopenedInbox.model.apply(DesktopHistory(revision: "test", notifications: []))
        desktopInbox = reopenedInbox
        openInbox()
        showSettings()
        precondition(desktop?.window !== workspace.window && settingsController != nil)
        precondition(toolbar.items.map(\.itemIdentifier) == previousItems)
        reopenedInbox.close()
        precondition(desktop == nil && settingsController == nil)
        try FileManager.default.removeItem(at: installation.host)
        if automaticChecks { updates.toggle() }
        refreshing = previousRefresh
        network["desktopInbox"] = nil
        inbox = nil
        redraw()
        precondition(menu.item(withTitle: help)?.isEnabled == true)
        // Reopening a running bell must never start Wi-Fi setup or a location request.
        var reopenedMenu: NSMenu?
        reopen(preferBell: true) { reopenedMenu = $0 }
        precondition(reopenedMenu === menu && wifiSettings == nil)
        trackingMenu = true
        reopen(preferBell: true) { _ in fatalError("Nested bell menu") }
        trackingMenu = false
        let integrationsTitle = agents
        let integrations = menu.item(withTitle: integrationsTitle)!.submenu!
        let codexEntry = appShortcuts.item(withTitle: "Codex…")!
        precondition(addSettings(to: NSMenu())[.codex]?.action == codexEntry.action)
        let shortcuts = integrations.items.filter { $0.title.hasPrefix("Codex") }
        precondition(shortcuts.count == 1 && shortcuts[0].title == codexEntry.title && codexEntry.action == #selector(showCodexSettings))
        for agent in AgentIntegration.allCases where agent != .codex {
            let row = integrations.items.first { $0.title.hasPrefix(integrationTitle(agent) + " · ") }
            let actions = row?.submenu?.items.compactMap { $0.representedObject as? AgentIntegration.Action }
            precondition(actions?.map(\.agent) == [agent, agent] && actions?.map(\.enabled) == [true, false])
        }
        precondition(NSApp.sendAction(codexEntry.action!, to: codexEntry.target, from: codexEntry))
        let panel = codexSettings!
        precondition(!panel.window.isVisible && desktop?.current === panel.window && NSApp.modalWindow == nil)
        precondition(panel.hooks.choice.window === desktop?.window && desktop?.pageCount == 1)
        desktop?.window.orderOut(nil)
        reopen(preferBell: true) { _ in fatalError("Expected Codex settings") }
        precondition(desktop?.window.isVisible == true && desktop?.current === panel.window && wifiSettings == nil)
        precondition(NSApp.sendAction(shortcuts[0].action!, to: shortcuts[0].target, from: shortcuts[0]))
        precondition(codexSettings === panel && desktop?.pageCount == 1)
        // Supply all subsequent app states ourselves, independent of installed applications.
        panel.onFocus = nil
        codexStatusCheck?.cancel()
        codexHookCheck?.cancel()
        codexHookCheck = nil
        let selectedApp = URL(fileURLWithPath: "/fixture/Selected ChatGPT.app")
        renderCodexSettings(app: nil)
        precondition(!panel.voice.choice.isEnabled && !panel.hooks.choice.isEnabled)
        precondition(panel.voice.choice.selectedSegment == -1 && panel.voice.status.stringValue == connectionTitle)
        precondition(panel.chooseApp.isEnabled && !panel.desktop.choice.isEnabled(forSegment: 1))
        precondition(panel.desktop.choice.isEnabled(forSegment: 0) && panel.reconnect.isHidden)
        precondition(panel.review.title.contains("Hooks") || panel.review.title.contains("hooks"))
        precondition(panel.hooks.choice.action == #selector(changeCodexHooks(_:)))
        precondition(panel.desktop.choice.action == #selector(changeCodexDesktop(_:)))
        precondition(panel.chooseApp.action == #selector(chooseCodexApp))
        precondition(panel.reconnect.action == #selector(reconnectCodex))
        precondition(panel.voice.choice.action == #selector(toggleVoiceReplies(_:)))
        for connected in [false, true] {
            codexDockStatus = CodexDockStatus(dockOverrideActive: true, bridgeRunning: connected, shim: "/fixture")
            renderCodexSettings(app: selectedApp)
            let expected = connected ? label("已连接", "Connected") : label("已配置，等待桌面端连接", "Configured, waiting for the desktop app")
            precondition(panel.desktop.status.stringValue.hasSuffix(expected))
            precondition(panel.desktop.choice.selectedSegment == 1 && panel.desktop.choice.isEnabled(forSegment: 1))
            precondition(panel.chooseApp.toolTip == selectedApp.path && !panel.reconnect.isHidden)
            precondition(panel.reconnect.title == label("重新连接…", "Reconnect…"))
        }
        codexDockStatus = CodexDockStatus(dockOverrideActive: true, bridgeRunning: false, directDesktop: true, shim: "/fixture")
        renderCodexSettings(app: selectedApp)
        precondition(panel.desktop.status.stringValue.contains(label("保存工作", "Save your work")))
        updateCodexReopenNotice()
        precondition(banner.topic == .codexReopen && NSApp.modalWindow == nil)
        let codexHint = banner.inline
        updateCodexReopenNotice()
        precondition(codexHint != nil && banner.inline === codexHint && banner.panel == nil)
        redraw()
        let reopenNotice = menu.item(withTitle: codexReopenTitle + "…")
        precondition(reopenNotice?.action == #selector(showCodexSettings) && reopenNotice?.toolTip == codexReopenDetail)
        codexDockStatus = CodexDockStatus(dockOverrideActive: true, bridgeRunning: true, shim: "/fixture")
        updateCodexReopenNotice()
        redraw()
        precondition(banner.topic == nil && menu.item(withTitle: codexReopenTitle + "…") == nil)
        codexLoginUnavailable = true
        renderCodexSettings(app: selectedApp)
        precondition(panel.desktop.status.stringValue.contains(label("登录项与扩展", "Login Items & Extensions")))
        codexLoginUnavailable = false
        for active in [false, true] {
            codexDockStatus = CodexDockStatus(dockOverrideActive: active, bridgeRunning: active ? nil : false,
                                               directDesktop: true, shim: "/fixture")
            updateCodexReopenNotice()
            precondition(banner.topic == nil && codexDockStatus?.needsReopen == false)
        }
        codexDockStatus = CodexDockStatus(dockOverrideActive: true, bridgeRunning: true, bridgeNeedsRestart: true, shim: "/fixture")
        renderCodexSettings(app: selectedApp)
        precondition(panel.desktop.status.stringValue.hasSuffix(label("更新后需重启桌面应用", "Restart the app to finish updating")))
        codexDockStatus = CodexDockStatus(dockOverrideActive: false, bridgeRunning: true, shim: "/fixture")
        renderCodexSettings(app: selectedApp)
        precondition(panel.desktop.choice.selectedSegment == 0 && !panel.reconnect.isHidden)
        precondition(panel.desktop.status.stringValue.hasSuffix(label("重启后停用", "Disable on restart")))
        precondition(panel.reconnect.title == label("重启应用…", "Restart app…"))
        configuringCodex = true
        renderCodexSettings(app: selectedApp)
        precondition(!panel.desktop.choice.isEnabled && !panel.chooseApp.isEnabled && !panel.reconnect.isEnabled)
        configuringCodex = false
        codexDockStatus = nil
        let original = installation.language
        try FileManager.default.createDirectory(at: installation.languageFile.deletingLastPathComponent(), withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: installation.languageFile) }
        for code in [original == "en" ? "zh" : "en", original] {
            let settings = appShortcuts
            let options = settings.item(withTitle: label("语言", "Language"))!.submenu!
            let item = options.item(withTitle: code == "en" ? "English" : "简体中文")!
            precondition(item.isEnabled && item.state == .off)
            chooseLanguage(item)
            precondition(installation.language == code && menu.item(withTitle: label("SmartReminder 帮助", "SmartReminder Help")) != nil)
            precondition(codexSettings === panel && panel.desktop.title.stringValue == desktopTitle)
            precondition(panel.voice.choice.label(forSegment: 1) == label("开启", "On"))
            var reopened = installation
            reopened.language = "invalid"
            reopened.loadLanguage()
            precondition(reopened.language == code)
        }
        let manual = HelpController(english: installation.language == "en", resources: URL(fileURLWithPath: "host"))
        let views = manual.window!.contentView!.subviews
        let topics = views.compactMap { $0 as? NSPopUpButton }.first!
        let page = views.compactMap { $0 as? NSScrollView }.first!.documentView as! NSTextView
        precondition(topics.numberOfItems == 10 && page.string.contains("SmartReminder.app") && !page.isEditable)
        precondition(page.string.contains(label("将所有通知组标为已读", "Mark All Groups as Read")))
        precondition(page.string.contains(label("收件箱 → 发送测试通知", "Inbox → Send test notification")))
        manual.filter("___nomatch___")
        manual.openInboxShortcuts()
        precondition(topics.numberOfItems == 10 && page.string.hasPrefix("01 · "))
        precondition(page.string.contains(label("在搜索框按 ⌘Return 不会发送", "⌘Return in search never sends")))
        precondition(page.visibleRect.minY > 0 && page.string.contains("⇧⌘T"))
        manual.filter(panel.hooks.title.stringValue)
        precondition(page.string.hasPrefix("04 · ") && page.string.contains(panel.desktop.title.stringValue))
        precondition(page.string.contains(label("检查信任状态", "Check hook trust")) && page.string.contains("/hooks"))
        manual.filter(panel.voice.title.stringValue)
        precondition(page.string.hasPrefix("06 · ") && page.string.contains(label("设置 → Codex", "Settings → Codex")))
        manual.filter(label("滚动速度", "Scroll speed"))
        precondition(page.string.hasPrefix("05 · ") && page.string.contains(label("2 倍速", "2×")))
        precondition(page.string.contains(label("4 倍速", "4×")) && page.string.contains("5.5"))
        manual.filter(label("未听到声音", "no voice is detected"))
        precondition(topics.numberOfItems == 1 && page.string.hasPrefix("06 · "))
        manual.filter("___nomatch___")
        precondition(!topics.isEnabled && page.string.contains(label("没有匹配", "No matching")))
        manual.filter("")
        precondition(topics.numberOfItems == 10 && page.isSelectable)
        topics.selectItem(at: 7)
        topics.sendAction(topics.action, to: topics.target)
        precondition(page.string.hasPrefix("08 · ") && page.string.contains(label("SmartReminder → 关于 SmartReminder", "SmartReminder → About SmartReminder")))
        manual.window?.makeFirstResponder(page)
        page.setSelectedRange(NSRange(location: 0, length: 12))
        let board = NSPasteboard.withUniqueName()
        defer { board.releaseGlobally() }
        let types = page.writablePasteboardTypes
        board.declareTypes(types, owner: nil)
        precondition(page.writeSelection(to: board, types: types))
        precondition(board.string(forType: .string)?.hasPrefix("08 · ") == true)
        manual.openPairing()
        precondition(topics.numberOfItems == 10 && page.string.hasPrefix("02 · ") && page.string.contains("USB"))
        try render([])
        precondition(menu.item(withTitle: help)?.isEnabled == true)
        let firstSetup = firmwareSummary()
        guard case .guide = firstSetup.1.first else { fatalError("Missing first-device guide") }
        precondition(firstSetup.0.informativeText.contains("USB"))
        verifyGroups(check)
        pairingOperation = .pair
        redraw()
        verifyGroups(check, busy: true)
        pairingOperation = nil
        redraw()
        let about = versionSummary(afterUpgrade: false)
        let notice = versionSummary(afterUpgrade: true)
        precondition(about.messageText == "SmartReminder 1.0.0" && about.informativeText == "teneva.ai")
        precondition(notice.messageText == label("SmartReminder 1.0.0 新功能", "What’s new in SmartReminder 1.0.0"))
        func verifyAbout(_ alert: NSAlert) {
            precondition(alert.messageText == about.messageText && alert.informativeText == "teneva.ai")
            precondition(alert.buttons.map(\.title) == [label("好", "OK")])
            guard let list = alert.accessoryView as? NSTextField else { fatalError("Missing release highlights") }
            let lines = list.stringValue.components(separatedBy: "\n")
            precondition(lines.count == 2 && lines.allSatisfy { $0.hasPrefix("• ") })
            let separator = installation.language == "en" ? " " : ""
            precondition(lines.map { String($0.dropFirst(2)) }.joined(separator: separator) == notice.informativeText)
            precondition(list.frame.height > 0 && list.frame.width > 0)
            for line in lines {
                precondition((line as NSString).size(withAttributes: [.font: list.font!]).width <= list.frame.width)
            }
        }
        verifyAbout(about)
        precondition(aboutHighlights("详情自动滚动。「关于」分行显示。", english: false) ==
                     "• 详情自动滚动。\n• 「关于」分行显示。")
        precondition(aboutHighlights("Visit teneva.ai for 0.6.16. Read the changes.", english: true) ==
                     "• Visit teneva.ai for 0.6.16.\n• Read the changes.")
        precondition(notice.informativeText == notes.text(version: "1.0.0", english: installation.language == "en"))
        precondition(notice.buttons.last?.title == label("检查设备固件…", "Check device firmware…"))
        precondition(deviceShortcuts.items.contains { $0.title.contains(label("本机服务已就绪", "Local service ready")) })
        // Exercise the menu-only banner while the workspace is hidden.
        desktop?.window.orderOut(nil)
        // A trust result can arrive before the daemon, or while a menu is open.
        showCodexHookReviewOnInstall = true
        codexHookStatus = CodexHookStatus(source: "desktop", stop: .trusted, permissionRequest: .modified)
        notifyHookReviewIfNeeded()
        precondition(showCodexHookReviewOnInstall && banner.panel == nil)
        network["agentIntegrations"] = ["codex": "enabled"]
        try render([])
        trackingMenu = true
        notifyHookReviewIfNeeded()
        precondition(banner.panel == nil)
        trackingMenu = false
        notifyHookReviewIfNeeded()
        guard let hint = banner.panel else { fatalError("Missing trust banner") }
        precondition(hint.ignoresMouseEvents && !hint.isKeyWindow && hint.frame.height > 36)
        precondition(banner.topic == .hooks && !showCodexHookReviewOnInstall)
        notifyHookReviewIfNeeded()
        precondition(banner.panel === hint && NSApp.modalWindow == nil)
        precondition(menu.items.contains { $0.action == #selector(showHookInstructions) && $0.isEnabled })
        showHookInstructions()
        showHookInstructions()
        precondition(banner.panel == nil && InformationWindow.open.count == 1)
        precondition(InformationWindow.open[0].alert.informativeText.contains("/hooks"))
        let instructions = InformationWindow.open[0].alert.informativeText
        precondition(instructions.contains("钩子 → 用户配置") && instructions.contains("Hooks → User config"))
        precondition(instructions.contains(label("中文界面搜「钩子」", "In Simplified Chinese, search for 钩子")))
        showVersionSummary(afterUpgrade: true)
        precondition(InformationWindow.open.count == 2 && NSApp.modalWindow == nil)
        precondition(NSApp.activationPolicy() == .prohibited)
        redraw()
        precondition(menu.item(withTitle: "SmartReminder")?.submenu?.item(withTitle: check)?.isEnabled == true)
        let info = InformationWindow.open.last!.alert
        precondition(info.buttons.count == 2 && !info.window.isVisible && desktop?.contains(info.window) == true)
        info.buttons[0].performClick(nil)
        precondition(InformationWindow.open.count == 1 && desktop?.contains(info.window) == false)
        InformationWindow.open[0].alert.buttons[0].performClick(nil)
        precondition(InformationWindow.open.isEmpty && NSApp.modalWindow == nil)
        // The local switch can be on while both Codex permissions are pending.
        let pendingTrust = CodexHookStatus(source: "desktop", stop: .untrusted, permissionRequest: .untrusted)
        codexHookStatus = pendingTrust
        network["canManageIntegrations"] = true
        network["agentIntegrations"] = ["codex": "enabled", "antigravity": "enabled"]
        // Changing Antigravity command review must leave Codex in its shared window.
        func checkCommandReview(enabled: Bool, editable: Bool) throws {
            network["antigravityApprovals"] = enabled
            try render([])
            verifyGroups(check)
            let agents = menu.item(withTitle: integrationsTitle)!.submenu!
            let gravity = agents.items.first { $0.title.hasPrefix("Antigravity") }!.submenu!
            let review = gravity.items.first { $0.action == #selector(toggleAntigravityApprovals) }!
            precondition(review.isEnabled == editable && review.state == (enabled ? .on : .off))
            precondition(gravity.item(withTitle: label("启用", "Enable"))?.state == (editable ? .on : .off))
            precondition(agents.item(withTitle: "Codex…")?.action == #selector(showCodexSettings))
            precondition(codexSettings === panel && panel.hooks.choice.selectedSegment == 1)
        }
        try checkCommandReview(enabled: false, editable: true)
        try checkCommandReview(enabled: true, editable: true)
        network["agentIntegrations"] = ["codex": "enabled", "antigravity": "disabled"]
        try checkCommandReview(enabled: true, editable: false)
        network.removeValue(forKey: "antigravityApprovals")
        network["agentIntegrations"] = ["codex": "enabled"]
        try render([])
        renderCodexSettings(app: selectedApp)
        precondition(panel.review.action == #selector(goToHookSettings))
        precondition(panel.review.title == label("在 Codex 中审核…", "Review in Codex…"))
        precondition(panel.hooks.choice.selectedSegment == 1 && panel.hooks.choice.isEnabled)
        precondition(panel.hooks.status.stringValue.contains(label("任务完成", "Task completion")))
        precondition(panel.hooks.status.stringValue.contains(label("审批请求", "Approvals")))
        precondition(panel.hooks.status.stringValue.contains(label("待信任", "Needs review")))
        precondition(panel.repair.isHidden && !panel.voice.choice.isEnabled)
        desktop?.window.contentView?.layoutSubtreeIfNeeded()
        let content = panel.content
        content.layoutSubtreeIfNeeded()
        precondition(!content.hasAmbiguousLayout && content.bounds.height > 300 && content.bounds.height < 600)
        for section in [panel.hooks, panel.desktop, panel.voice] {
            precondition(section.title.frame.width >= section.title.intrinsicContentSize.width)
            precondition(content.bounds.contains(section.choice.convert(section.choice.bounds, to: content)))
            precondition(section.detail.bounds.height >= section.detail.fittingSize.height)
        }
        let recheck = panel.check
        precondition(recheck.action == #selector(checkCodexHooks))
        func awaitHookResult() -> NSAlert {
            let deadline = Date().addingTimeInterval(3)
            while codexHookCheck != nil && Date() < deadline {
                RunLoop.main.run(until: Date().addingTimeInterval(0.01))
            }
            precondition(codexHookCheck == nil && !showHookCheckResult && banner.topic != .checkingHooks)
            precondition(NSApp.modalWindow == nil && InformationWindow.open.count == 1)
            precondition(desktop?.current === InformationWindow.open[0].alert.window && !InformationWindow.open[0].alert.window.isVisible)
            return InformationWindow.open[0].alert
        }
        var reads = 0
        refreshCodexHooks(force: true) { reads += 1; return pendingTrust }
        precondition(NSApp.sendAction(recheck.action!, to: recheck.target, from: recheck))
        precondition(banner.topic == .checkingHooks && !recheck.isEnabled)
        checkCodexHooks()
        let unchanged = awaitHookResult()
        precondition(reads == 1 && hooksNeedReview)
        precondition(unchanged.messageText.contains(label("请在 Codex 中审核", "Review in Codex")))
        for term in ["Stop", "PermissionRequest", "smartreminder.js", "agentreminder.js", "/hooks", label("不会自动授权", "never grants trust")] {
            precondition(unchanged.informativeText.contains(term))
        }
        precondition((unchanged.accessoryView as? NSButton)?.action == #selector(goToHookSettings))
        // Navigating is not authorization. A successful open can still land on Settings home.
        var navigationFinished = false
        Task {
            await openHookSettings(in: selectedApp) { url, app in
                precondition(app == selectedApp && url.absoluteString == "codex://settings/hooks-settings")
            }
            precondition(banner.topic == .hookSettings && hooksNeedReview && desktop?.current === unchanged.window)
            banner.hide(.hookSettings)
            await openHookSettings(in: nil) { _, _ in fatalError("Unexpected default application") }
            precondition(InformationWindow.open.count == 2)
            let absent = InformationWindow.open.last!.alert
            precondition(absent.informativeText.contains("/hooks"))
            absent.buttons[0].performClick(nil)
            await openHookSettings(in: selectedApp) { _, _ in throw URLError(.unsupportedURL) }
            let rejected = InformationWindow.open.last!.alert
            precondition(rejected !== unchanged && rejected.informativeText.contains("/hooks"))
            rejected.buttons[0].performClick(nil)
            navigationFinished = true
        }
        let navigationDeadline = Date().addingTimeInterval(3)
        while !navigationFinished && Date() < navigationDeadline {
            RunLoop.main.run(until: Date().addingTimeInterval(0.01))
        }
        precondition(navigationFinished && hooksNeedReview && NSApp.modalWindow == nil)
        // The report's own button can recheck without revisiting the nested menu.
        refreshCodexHooks(force: true) { CodexHookStatus(source: "cli", stop: .trusted, permissionRequest: .trusted) }
        unchanged.buttons[1].performClick(nil)
        let success = awaitHookResult()
        precondition(success.accessoryView == nil)
        renderCodexSettings(app: selectedApp)
        precondition(panel.review.title == label("打开 Hooks 设置…", "Open hook settings…") && panel.check.isEnabled)
        precondition(!hooksNeedReview && success.messageText.contains(label("两项均已信任", "Both hooks trusted")))
        precondition(success.informativeText.contains("CLI") && success.informativeText.contains(label("无需操作", "No action")))
        precondition(!menu.items.contains { $0.action == #selector(showHookInstructions) })
        success.buttons[0].performClick(nil)
        // A new app selection supersedes the pending check. Only its result
        // should be reported, even if the replacement reader fails to start.
        refreshCodexHooks(force: true) { pendingTrust }
        checkCodexHooks()
        invalidateCodexHooks()
        let failure = awaitHookResult()
        precondition(failure.informativeText.contains(label("无法读取完整状态", "Could not read all trust settings")))
        precondition(codexHookStatus == nil && hookSource == nil)
        failure.buttons[0].performClick(nil)
        codexHookStatus = CodexHookStatus(source: "cli", stop: .missing, permissionRequest: .disabled)
        precondition(codexHookSummary() == label("未配置", "Not configured"))
        renderCodexSettings(app: selectedApp)
        precondition(!panel.repair.isHidden && panel.repair.isEnabled && panel.repair.action == #selector(repairCodexHooks))
        precondition(hookNextSteps.contains(panel.repair.title))
        precondition(hookNextSteps.contains(label("已停用的项目", "disabled entries")))
        network["agentIntegrations"] = ["codex": "unconfigured"]
        try render([])
        precondition(panel.repair.isHidden && panel.hooks.choice.selectedSegment == -1 && panel.hooks.choice.isEnabled)
        precondition(panel.hooks.status.stringValue.contains(label("开启", "On")) && hookNextSteps.contains(panel.hooks.title.stringValue))
        network["agentIntegrations"] = ["codex": "enabled"]
        try render([])
        codexHookStatus = CodexHookStatus(source: "cli", stop: .untrusted, permissionRequest: .trusted)
        notifyHookReviewIfNeeded()
        precondition(banner.panel == nil && hooksNeedReview)
        network["agentIntegrations"] = ["codex": "disabled"]
        codexDockStatus = CodexDockStatus(dockOverrideActive: true, bridgeRunning: true, shim: "/fixture")
        try render([])
        renderCodexSettings(app: selectedApp)
        precondition(!hooksNeedReview && !menu.items.contains { $0.action == #selector(showHookInstructions) })
        precondition(panel.hooks.choice.selectedSegment == 0 && hookNextSteps.contains(panel.hooks.title.stringValue))
        precondition(panel.desktop.choice.selectedSegment == 1 && panel.hooks.status.stringValue.contains(label("桌面端仍可", "desktop app can still")))
        codexDockStatus = nil
        network["agentIntegrations"] = ["codex": "enabled"]
        codexHookStatus = CodexHookStatus(source: "cli", stop: .trusted, permissionRequest: .trusted)
        try render([])
        precondition(!hooksNeedReview)
        codexHookStatus = nil
        network.removeValue(forKey: "agentIntegrations")
        network.removeValue(forKey: "canManageIntegrations")
        try render([])
        network["codexVoicePeers"] = true  // Older preview daemon
        let voiceLabel = label("Codex 语音回复（试用）", "Codex voice replies (preview)")
        for enabled in [false, true] {
            network["codexVoiceReplies"] = enabled
            try render([])
            verifyGroups(check)
            precondition(appShortcuts.item(withTitle: voiceLabel)?.state == (enabled ? .on : .off))
            precondition(panel.voice.choice.selectedSegment == (enabled ? 1 : 0) && panel.voice.choice.isEnabled)
            precondition(!panel.hooks.choice.isEnabled && panel.voice.status.isHidden)
            // Re-selecting the current choice must never invert an opt-in.
            precondition(NSApp.sendAction(panel.voice.choice.action!, to: panel.voice.choice.target, from: panel.voice.choice))
            precondition(!changingVoiceReplies && inbox?.codexVoiceReplies == enabled)
            if !enabled {
                let shortcut = appShortcuts.item(withTitle: voiceLabel)!
                precondition(shortcut.action == #selector(toggleVoiceShortcut(_:)))
                for sender in [shortcut, panel.voice.choice] as [AnyObject] {
                    let cancel = Timer(timeInterval: 0.02, repeats: false) { _ in
                        MainActor.assumeIsolated { NSApp.stopModal(withCode: .alertFirstButtonReturn) }
                    }
                    RunLoop.main.add(cancel, forMode: .modalPanel)
                    if sender === shortcut {
                        precondition(NSApp.sendAction(shortcut.action!, to: shortcut.target, from: shortcut))
                    } else {
                        panel.voice.choice.selectedSegment = 1
                        precondition(NSApp.sendAction(panel.voice.choice.action!, to: panel.voice.choice.target, from: panel.voice.choice))
                    }
                    precondition(!cancel.isValid && !changingVoiceReplies && inbox?.codexVoiceReplies == false)
                    precondition(panel.voice.choice.selectedSegment == 0 && shortcut.state == .off)
                }
            }
            let remoteLabel = label("允许跨电脑语音回复", "Allow voice replies across computers")
            precondition(appShortcuts.item(withTitle: remoteLabel) == nil)
        }
        network.removeValue(forKey: "codexVoicePeers")
        network.removeValue(forKey: "codexVoiceReplies")
        trackingMenu = true
        try render([])
        precondition(!panel.voice.choice.isEnabled && !panel.voice.status.isHidden && panel.voice.choice.selectedSegment == -1)
        trackingMenu = false
        panel.window.close()
        precondition(codexSettings == nil && desktop?.contains(panel.window) == false)
        trackingMenu = true
        try render([], usb: [["id": waveID, "board": "unknown", "phase": "waiting"]])
        precondition(guideHint?.isHidden == true)
        try render([])
        precondition(guideHint?.isHidden == false)
        trackingMenu = false
        let hubTitle = "Teneva Hub · " + label("单机模式", "Local mode")
        let hubMenu = deviceShortcuts.item(withTitle: hubTitle)?.submenu
        precondition(hubMenu?.item(withTitle: label("注册账户…", "Register…")) != nil)
        // Hold an account lookup while exercising the real local menu. A
        // denied read is recoverable and never starts a second prompt on poll.
        let keychainGate = DispatchSemaphore(value: 0)
        restoreHub { _ in
            precondition(!Thread.isMainThread)
            precondition(keychainGate.wait(timeout: .now() + 5) == .success)
            throw NSError(domain: NSOSStatusErrorDomain, code: Int(errSecUserCanceled))
        }
        restoreHub { _ in fatalError("overlapping Keychain request") }
        precondition(hubRestore == .loading && !hubBusy)
        let loading = NSMenu()
        addHubActions(to: loading)
        precondition(loading.items.isEmpty)
        precondition(menu.item(withTitle: label("SmartReminder 帮助", "SmartReminder Help"))?.isEnabled == true)
        func waitForAccount() {
            let end = Date().addingTimeInterval(5)
            while hubRestore == .loading && Date() < end {
                RunLoop.main.run(until: Date().addingTimeInterval(0.01))
            }
            precondition(hubRestore != .loading)
        }
        keychainGate.signal()
        waitForAccount()
        let denied = NSMenu()
        addHubActions(to: denied)
        precondition(hubAccount == nil && hubRestore == .unavailable && denied.numberOfItems == 1)
        precondition(denied.items[0].title == label("重新读取账户…", "Retry account access…"))
        let account = HubAccount(key: HubAccount.secret(), deviceToken: HubAccount.secret(), pending: nil)
        restoreHub { _ in account }
        waitForAccount()
        precondition(hubRestore == .idle && hubAccount?.deviceToken == account.deviceToken)
        hubAccount = nil
        let registration = try account.request("register")
        precondition(registration.url?.absoluteString == "https://hub.teneva.ai/v1/register")
        let login = try account.request("login")
        let payload = try JSONDecoder().decode([String: String].self, from: login.httpBody!)
        precondition(payload["name"] != nil && payload["deviceToken"] == account.deviceToken)
        let access = try account.request("access")
        precondition(access.httpMethod == "GET" && access.value(forHTTPHeaderField: "Authorization") == "Bearer " + account.deviceToken)
        let joinID = UUID()
        let joinData = try JSONSerialization.data(withJSONObject: ["requestId": joinID.uuidString])
        var joining = HubAccount(key: account.key, deviceToken: HubAccount.secret(), pending: "login")
        precondition(joining.deviceToken != account.deviceToken)
        precondition((try? joining.awaitApproval(Data())) == nil && joining.pending == "login")
        precondition((try? joining.awaitApproval(joinData)) == joinID && joining.pending == "approval")
        precondition((try? joining.stillWaiting(joinData)) == true)
        let unrelated = try JSONSerialization.data(withJSONObject: ["requestId": UUID().uuidString])
        precondition((try? joining.stillWaiting(unrelated)) == false && joining.requestId == joinID)
        precondition((try? joining.awaitApproval(unrelated)) == nil && joining.requestId == joinID)
        precondition((try? account.stillWaiting(joinData)) == false)
        for var connected in [wave, passport] {
            let id = connected["id"] as! String
            let token = UUID().uuidString
            var info: [String: Any] = ["id": id, "board": connected["board"]!, "phase": "paired",
                "keyAttachment": token, "hubKeySaved": true, "macCount": 2]
            func ops() -> [String] {
                let entries = tailnetMenuItem!.submenu!.items.compactMap { $0.representedObject as? KeyAction }
                precondition(entries.allSatisfy { $0.id == id && $0.attachment == token })
                return entries.map(\.op)
            }
            try render([connected], usb: [info])
            precondition(ops().isEmpty)
            connected["usb"] = true
            try render([connected], usb: [info])
            precondition(ops() == ["read", "erase"])
            precondition(canTransferHubKey)
            startRegistration(approval: false, open: { _ in true })
            try render([connected], usb: [info])
            precondition(!canTransferHubKey && ops() == ["read", "erase"])
            let blocked = tailnetMenuItem!.submenu!.items.filter { $0.representedObject is KeyAction }
            precondition(blocked.allSatisfy { !$0.isEnabled })
            signInHub(key: account.key)
            precondition(hubAccount == nil && !FileManager.default.fileExists(atPath: hubFile.path))
            registrationWindow!.window.close()
            try render([connected], usb: [info])
            precondition(canTransferHubKey && ops() == ["read", "erase"])
            hubAccount = joining
            try render([connected], usb: [info])
            precondition(ops().isEmpty)
            hubAccount = account
            try render([connected], usb: [info])
            precondition(ops() == ["replace", "erase"])
            info["hubKeySaved"] = false
            try render([connected], usb: [info])
            precondition(ops() == ["save"])
            try render([connected], usb: [info, info])
            precondition(ops().isEmpty)
            info["phase"] = "waiting"
            info["standby"] = true
            try render([connected], usb: [info])
            precondition(ops().isEmpty)
            info["phase"] = "confirm"
            info["pairCode"] = "007002"
            try render([connected], usb: [info])
            precondition(ops().isEmpty && menu.items.contains { $0.title.contains("007002") })
            hubAccount = nil
        }
        try render([wave, passport])
        let decision = try account.request("access/\(joinID.uuidString.lowercased())/allow")
        precondition(decision.httpMethod == "POST" && decision.url?.path == "/v1/access/\(joinID.uuidString.lowercased())/allow")
        let defaults = try JSONSerialization.jsonObject(with: registration.httpBody!) as! [String: Any]
        precondition(defaults["requireApproval"] as? Bool == false && payload["requireApproval"] == nil)
        var protected = account
        protected.registrationApproval = true
        let chosen = try JSONSerialization.jsonObject(with: protected.request("register").httpBody!) as! [String: Any]
        precondition(chosen["requireApproval"] as? Bool == true)
        let vector = HubAccount(key: String(repeating: "a", count: 64), deviceToken: String(repeating: "b", count: 64),
                                pending: "register", registrationApproval: true)
        let binding = "f9ffae86e8177f9b7c07e65ae65e1ae44e596c8b8ee492dafaf0b88b8ad960f9"
        precondition(vector.verificationPage(english: true).absoluteString == "https://hub.teneva.ai/register#en." + binding)
        precondition(vector.verificationPage(english: false).fragment == "zh." + binding)
        precondition(account.verificationPage(english: true) != protected.verificationPage(english: true))
        let verifyRequest = try vector.request("register/verify", code: "012340")
        precondition(verifyRequest.url?.absoluteString == "https://hub.teneva.ai/v1/register/verify")
        let vectorRegistration = try vector.request("register")
        precondition(verifyRequest.value(forHTTPHeaderField: "Authorization") == vectorRegistration.value(forHTTPHeaderField: "Authorization"))
        let verification = try JSONSerialization.jsonObject(with: verifyRequest.httpBody!) as! [String: Any]
        precondition(verification["code"] as? String == "012340" && verification["requireApproval"] as? Bool == true)
        precondition(verification["deviceToken"] as? String == vector.deviceToken && verification.count == 3)
        precondition(!String(decoding: vectorRegistration.httpBody!, as: UTF8.self).contains("012340"))
        let persisted = try JSONEncoder().encode(vector)
        precondition(!String(decoding: persisted, as: UTF8.self).contains("012340"))
        for bad in ["", "12345", "1234567", "１２３４５６", "12 456", "12345a"] {
            precondition((try? vector.request("register/verify", code: bad)) == nil)
        }
        precondition((try? vector.request("login", code: "012340")) == nil)
        precondition(HubAccount.isEnrollmentResponse(202, operation: "login"))
        precondition(!HubAccount.isEnrollmentResponse(202, operation: "register"))
        precondition(!HubAccount.isEnrollmentResponse(403, operation: "login"))
        precondition(verificationError(200, Data(#"{"verified":true}"#.utf8)) == nil)
        precondition(verificationError(200, Data(#"{"ok":true}"#.utf8)) != nil)
        precondition(verificationError(403, Data(#"{"verified":true}"#.utf8)) != nil)
        precondition(verificationError(400, Data(#"{"error":"email-code-expired"}"#.utf8))?.contains(label("失效", "expired")) == true)
        var pages: [URL] = []
        startRegistration(approval: true, open: { pages.append($0); return true })
        let pin = registrationWindow!
        precondition(!pin.window.isVisible && desktop?.current === pin.window && pin.input.window === desktop?.window && NSApp.modalWindow == nil)
        reopen(preferBell: true) { _ in fatalError("Expected email verification") }
        precondition(registrationWindow === pin && desktop?.current === pin.window && wifiSettings == nil)
        precondition(pin.submit.keyEquivalent == "\r" && pin.submit.title == label("注册", "Register"))
        precondition(pages.count == 1 && pages[0].fragment?.hasPrefix(installation.language + ".") == true)
        pin.open()
        precondition(pages.count == 2 && pages[0] == pages[1])
        pin.input.stringValue = "12a"
        pin.sendCode()
        precondition(!pin.status.stringValue.isEmpty && pin.submit.isEnabled)
        let inProgress = NSMenu()
        addHubActions(to: inProgress)
        precondition(inProgress.item(withTitle: label("输入邮箱验证码…", "Enter email code…")) != nil)
        pin.window.close()
        precondition(registrationWindow == nil && hubAccount == nil && !FileManager.default.fileExists(atPath: hubFile.path))
        var attempts = 0, accepted = false
        let prompt = RegistrationWindow(english: installation.language == "en", openPage: { false }, verify: { code in
            precondition(code == "012345")
            attempts += 1
            return attempts == 1 ? "test error" : nil
        }, finish: { accepted = $0 })
        prompt.show()
        prompt.open()
        precondition(prompt.status.stringValue.contains("hub.teneva.ai"))
        prompt.input.stringValue = "012345"
        prompt.sendCode()
        prompt.sendCode()
        let verificationDeadline = Date().addingTimeInterval(3)
        while !prompt.submit.isEnabled && Date() < verificationDeadline {
            RunLoop.current.run(until: Date().addingTimeInterval(0.01))
        }
        precondition(attempts == 1 && !accepted && prompt.status.stringValue == "test error")
        prompt.sendCode()
        while !accepted && Date() < verificationDeadline { RunLoop.current.run(until: Date().addingTimeInterval(0.01)) }
        precondition(attempts == 2 && accepted && prompt.input.stringValue.isEmpty)
        hubAccount = account
        for setting in [true, false] {
            requireApproval = setting
            let options = NSMenu()
            addHubActions(to: options)
            let toggle = options.item(withTitle: label("新电脑加入需确认", "Require approval for new Macs"))
            precondition(toggle?.state == (setting ? .on : .off))
        }
        let localID = UUID(), remoteID = UUID()
        // Pending joins should be visible without initiating a decision or blocking updates.
        let request = HubAccess.Join(id: joinID, name: "New Mac")
        let pendingAccess = HubAccess(devices: [], deviceId: localID, requests: [request], requireApproval: true)
        applyHubAccess(pendingAccess)
        let joinHint = banner.inline
        precondition(joinHint != nil && joinHint?.window === desktop?.window && banner.panel == nil)
        precondition(banner.topic == .join && NSApp.modalWindow == nil && !hubBusy)
        let reviewRow = tailnetMenuItem!.submenu!.items.first { $0.action == #selector(reviewHubJoin(_:)) }!
        precondition(reviewRow.title.contains(joinID.uuidString.prefix(8)))
        let directReview = applicationDockMenu(NSApp)!.items.first { $0.action == #selector(reviewHubJoin(_:)) }!
        precondition(directReview.target === self && directReview.representedObject as? UUID == joinID)
        hubAccess?.requests.append(.init(id: remoteID, name: "Another Mac"))
        redraw()
        let reviews = menu.items.first { $0.submenu?.items.first?.action == #selector(reviewHubJoin(_:)) }
        precondition(reviews?.submenu?.items.compactMap { $0.representedObject as? UUID } == [joinID, remoteID])
        hubAccess = pendingAccess
        redraw()
        applyHubAccess(pendingAccess)
        precondition(banner.inline === joinHint)
        // Return Later from the actual modal loop. No Hub decision should start.
        let later = Timer(timeInterval: 0.02, repeats: false) { _ in
            MainActor.assumeIsolated {
                guard let sheet = NSApp.modalWindow, let parent = sheet.sheetParent else { fatalError("Expected decision sheet") }
                parent.endSheet(sheet, returnCode: .alertThirdButtonReturn)
            }
        }
        RunLoop.main.add(later, forMode: .modalPanel)
        reviewHubJoin(reviewRow)
        later.invalidate()
        precondition(!hubBusy && NSApp.modalWindow == nil && banner.panel == nil && banner.inline == nil)
        precondition(hubAccess?.requests == [request])
        applyHubAccess(HubAccess(devices: [], deviceId: localID, requests: [], requireApproval: true))
        precondition(banner.panel == nil)
        reviewHubJoin(reviewRow)
        precondition(NSApp.modalWindow == nil && !hubBusy)
        precondition(!tailnetMenuItem!.submenu!.items.contains { $0.action == #selector(reviewHubJoin(_:)) })
        precondition(!menu.items.contains { $0.action == #selector(reviewHubJoin(_:)) })
        reviewHubJoin(directReview)
        precondition(NSApp.modalWindow == nil && !hubBusy)
        for manager in [true, false] {
            let local = HubAccess.Device(id: localID, name: "Desk", online: true, manager: manager, revoking: false, canApprove: false)
            let peer = HubAccess.Device(id: remoteID, name: "Mac", online: false, manager: !manager, revoking: false, canApprove: true)
            hubAccess = HubAccess(devices: [local, peer], deviceId: localID, requests: [], requireApproval: true)
            let options = NSMenu()
            addHubActions(to: options)
            let list = options.item(withTitle: label("账户设备", "Account devices"))!.submenu!
            precondition(list.items.count == 2 && list.items[0].submenu == nil)
            let controls = list.items[1].submenu!
            precondition(controls.items[0].state == .on)
            precondition(controls.items.count == (manager ? 2 : 1))
            precondition((options.item(withTitle: label("更换账户密钥…", "Rotate account key…")) != nil) == manager)
        }
        hubAccount = nil
        precondition(requireApproval == nil && hubAccess == nil)
        var rotating = account
        rotating.pending = "rotate"
        rotating.nextKey = HubAccount.secret()
        let rotation = try rotating.request("rotate")
        let rotationData = try JSONDecoder().decode([String: String].self, from: rotation.httpBody!)
        precondition(rotationData.count == 2 && rotationData["nextLogin"] != rotating.nextKey)
        precondition(rotationData["currentLogin"] != rotating.key && rotationData["nextLogin"] != rotationData["currentLogin"])
        try rotating.save(to: hubFile)
        let staged = try HubAccount.load(from: hubFile)!
        precondition(staged.pending == "rotate" && staged.nextKey == rotating.nextKey)
        let credential = registration.value(forHTTPHeaderField: "Authorization")
        precondition(credential != nil && credential == login.value(forHTTPHeaderField: "Authorization"))
        precondition(credential != "Bearer " + account.key)
        let heartbeat = try account.request("heartbeat")
        precondition(heartbeat.value(forHTTPHeaderField: "Authorization") == "Bearer " + account.deviceToken)
        precondition(heartbeat.httpBody == nil)
        try FileManager.default.createDirectory(at: hubFile.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONEncoder().encode(account).write(to: hubFile)
        let saved = try HubAccount.load(from: hubFile)!
        let marker = try String(contentsOf: hubFile)
        precondition(marker.hasPrefix("ready:") && !marker.contains(account.key) && !marker.contains(account.deviceToken) && saved.key == account.key)
        try saved.save(to: hubFile)
        precondition(saved.deviceToken == account.deviceToken)
        var waiting = account
        waiting.pending = "approval"
        waiting.requestId = joinID
        try waiting.save(to: hubFile)
        let pendingMarker = try String(contentsOf: hubFile, encoding: .utf8)
        let restored = try HubAccount.load(from: hubFile)
        precondition(pendingMarker == "pending" && restored?.requestId == joinID)
        try HubAccount.remove(from: hubFile)
        precondition(deviceShortcuts.item(withTitle: setup)?.isEnabled == true)
        precondition(approvalMenuItem == nil && item.button?.title == "")
        try render([wave, passport])
        verifyGroups(check)
        let service = "Teneva Hub"
        let entry = deviceShortcuts.item(withTitle: hubTitle)!
        precondition(deviceShortcuts.items.last === entry && menu.item(withTitle: hubTitle) == nil)
        precondition(entry.submenu?.items.filter { !$0.isHidden && $0.isEnabled }.count == 2)
        precondition(appShortcuts.items.allSatisfy { !$0.title.contains(service) })
        hubAccount = account
        network = ["tailnetConfigured": true, "tailnetListening": true]
        try render([wave, passport])
        let active = tailnetMenuItem!
        precondition(active.title.contains(label("正在检查节点", "Checking nodes")))
        trackingMenu = true
        network["tailnetNodeCount"] = 3
        try render([wave, passport])
        precondition(active === tailnetMenuItem && active.title == service + label(" · 3 个节点在线", " · 3 nodes online"))
        precondition(active.submenu!.items.first!.title.contains(label("其他电脑 2 台", "2 other computers")))
        network["tailnetNodeCount"] = 1
        try render([wave, passport])
        precondition(active.title.contains(label("1 个节点在线", "1 node online")))
        precondition(active.submenu!.items.first!.title == label("仅本机在线", "Only this Mac is online"))
        network["tailnetListening"] = false
        try render([wave, passport])
        precondition(active.title.contains(label("离线", "Offline")))
        network["tailnetError"] = true
        try render([wave, passport])
        precondition(active.title.contains(label("状态异常", "Unavailable")))
        for (issue, hint) in [("mesh-missing", "smartreminder-mesh"), ("mesh-start", "smartreminder-mesh"),
                              ("mesh-invalid", "smartreminder-mesh"), ("mesh-timeout", "WebSocket"),
                              ("session-socket", label("临时目录", "temporary folders")),
                              ("mesh-join", "WebSocket"), ("hub-session", "hub.teneva.ai"),
                              ("hub-unavailable", "hub.teneva.ai"), ("hub-limit", "hub.teneva.ai"),
                              ("hub-response", "hub.teneva.ai"), ("private-data", networkProblem(nil))] {
            network["tailnetIssue"] = issue
            try render([wave, passport])
            precondition(active.submenu!.items.first!.title.contains(hint))
        }
        hubPollFailure = hubFailure(URLError(.timedOut))
        network["tailnetError"] = false
        try render([wave, passport])
        precondition(active.submenu!.items.first!.title.contains("hub.teneva.ai"))
        hubPollFailure = nil
        trackingMenu = false
        network = ["tailnetConfigured": true, "tailnetListening": true, "tailnetNodeCount": 2]
        try render([wave, passport])
        precondition(deviceShortcuts.item(withTitle: setup)?.isEnabled == true)
        let test = label("发送测试通知", "Send test notification")
        precondition(menu.item(withTitle: test) == nil)
        menuNeedsUpdate(menu)
        precondition(shortcutInbox?.item(withTitle: test)?.isEnabled == true)
        verifyWifiPolling(check: check)
        for id in [waveID, passportID] {
            let row = boardRows[id]!
            precondition(row.title.hasPrefix("办公桌 " + id.suffix(4)))
            let actions = row.submenu!
            precondition(actions.item(withTitle: pair)?.isHidden == true)
            let unpair = actions.item(withTitle: label("解绑…", "Unpair…"))!
            precondition(unpair.isEnabled && !unpair.isHidden)
            let warning = unpairConfirmation(selectedBoard(unpair)!)
            precondition(warning.informativeText.contains(id) && warning.informativeText.contains("USB"))
            precondition(warning.buttons[0].title == label("取消", "Cancel") && warning.buttons[0].keyEquivalent == "\r")
            precondition(warning.buttons[1].hasDestructiveAction && warning.buttons[1].keyEquivalent.isEmpty)
            precondition(actions.item(withTitle: label("重命名…", "Rename…"))?.isEnabled == true)
            precondition(actions.items.last?.isEnabled == false && actions.items.last!.title.contains("USB"))
            for entry in actions.items where entry.action != nil {
                precondition(selectedBoard(entry)?.id == id)
            }
        }
        let wifi = WifiSettingsController(endpoint: installation.endpoint, tokenFile: installation.configFile,
                                         helper: installation.host, language: installation.language)
        for name in ["--wifi-allow-keychain", "--wifi-current-only", "--wifi-ssid", "--wifi-radio",
                     "--wifi-target", "--unregister-login", "--wifi-credentials", "--wifi-prefer-current"] {
            let request = ["--wifi-form-profile", "--wifi-target", name]
            let silent = wifiProbeOptions(request)
            precondition(silent.flags == ["--wifi-form-profile"] && silent.target == name)
            let visible = wifiProbeOptions(request + ["--wifi-allow-keychain", "--wifi-current-only"])
            precondition(visible.flags == ["--wifi-form-profile", "--wifi-allow-keychain", "--wifi-current-only"])
            precondition(visible.target == name)
        }
        precondition(supportsCurrentWifi(.wpa3Personal) { $0 == .wpa3Transition })
        precondition(supportsCurrentWifi(.wpa2Personal) { $0 == .wpa3Transition })
        precondition(!supportsCurrentWifi(.wpa3Personal) { $0 == .wpa2Personal })
        precondition(!supportsCurrentWifi(.wpa3Personal) { $0 == .none })
        precondition(!supportsCurrentWifi(.wpa2Enterprise) { $0 == .wpa3Transition })
        precondition(!supportsCurrentWifi(.unknown) { _ in true })
        precondition(matchesCurrentWifi("Home", current: "Home", compatible: true))
        precondition(!matchesCurrentWifi("Home", current: "Home", compatible: false))
        precondition(!matchesCurrentWifi("Home-2.4G", current: "Home-5G", compatible: true))
        precondition(!matchesCurrentWifi("Home", current: "home", compatible: true))
        precondition(!matchesCurrentWifi("Café", current: "Cafe\u{301}", compatible: true))
        precondition(!matchesCurrentWifi(nil, current: "", compatible: true))
        wifi.verifyCompletion()
        wifi.deviceName = deviceNames.name(for:)
        wifi.selectDevice(waveID, optionalBackup: false, manualPairing: false)
        precondition(wifi.window?.title.contains("办公桌 ABCD") == true)
        wifi.selectDevice(passportID, optionalBackup: false, manualPairing: false)
        precondition(wifi.window?.title.contains("办公桌 DCBA") == true)
        precondition(deviceNames.save("   ", for: passportID))
        wifi.refreshDeviceTitle()
        precondition(wifi.window?.title.contains("办公桌") == false)
        precondition(deviceNames.name(for: passportID) == nil)
        precondition(menu.item(withTitle: agents)?.submenu?.items.count == AgentIntegration.allCases.count)
        func waveUSB(_ version: String) -> [[String: String]] {
            [["id": waveID, "board": FirmwareBoard.waveshare.rawValue, "phase": "paired", "fw": version]]
        }
        var usb = waveUSB(FirmwareBoard.waveshare.version)
        wave["usb"] = true
        var offers = waveUSB(FirmwareBoard.waveshare.version)
        offers[0]["wifiOffer"] = "first"
        var attachedPassport = passport
        attachedPassport["usb"] = true
        offers.append(["id": passportID, "board": FirmwareBoard.passport.rawValue, "phase": "paired", "fw": FirmwareBoard.passport.version, "wifiOffer": "second"])
        try render([wave, attachedPassport], pending: true, usb: offers)
        precondition(nextUSBWifiOffer() == nil)
        try render([wave, attachedPassport], usb: offers)
        precondition(nextUSBWifiOffer()?.id == waveID)
        shownUSBWifiOffers[waveID] = "first"
        precondition(nextUSBWifiOffer()?.id == passportID)
        shownUSBWifiOffers[passportID] = "second"
        precondition(nextUSBWifiOffer() == nil)
        try render([wave, attachedPassport], usb: usb + [offers[1]])
        precondition(nextUSBWifiOffer() == nil)
        try render([wave, attachedPassport], usb: offers)
        precondition(nextUSBWifiOffer() == nil)
        try render([wave], usb: [])
        precondition(nextUSBWifiOffer() == nil && shownUSBWifiOffers.isEmpty)
        var linkedWave = wave
        linkedWave["wifiService"] = true
        try render([linkedWave], usb: [offers[0]])
        precondition(nextUSBWifiOffer() == nil)
        wave["batteryPower"] = "charging"
        try render([wave, passport], notices: [first], pending: true, usb: usb)
        precondition(boardRows[passportID]!.title.hasPrefix("AI Passport DCBA"))
        let waveActions = boardRows[waveID]!.submenu!
        precondition(waveActions.item(withTitle: pair)?.isHidden == false)
        precondition(waveActions.items.last!.isEnabled)
        precondition(!boardRows[passportID]!.submenu!.items.last!.isEnabled)
        precondition(!firmwareTargetMatches(waveID, model: .passport))
        precondition(!firmwareTargetMatches(passportID, model: .waveshare))
        let row = boardRows["00112233ABCD"]!
        precondition(row.title.contains(label("充电中", "Charging")))
        precondition(row.title.contains(label("固件 ", "Firmware ") + FirmwareBoard.waveshare.version))
        let list = notificationMenuItem!.submenu!
        let read = list.item(withTitle: mark)!
        precondition(menu.item(withTitle: mark) == nil && approvalMenuItem?.isEnabled == true)
        let quickRead = menu.items.first { $0.action == #selector(markAll(_:)) }!
        let dockWithRequests = applicationDockMenu(NSApp)!
        let dockRead = dockWithRequests.items.first { $0.action == #selector(markAll(_:)) }!
        precondition(quickRead.isEnabled && quickRead.representedObject as? [String] == ["n"])
        precondition(dockRead.target === self && dockRead.representedObject as? [String] == ["n"])
        let dockApproval = dockWithRequests.item(withTitle: approvalMenuItem!.title)!.submenu!
        checkCommands(dockApproval, approvalMenuItem!.submenu!)
        precondition((dockApproval.items.first?.representedObject as? Card)?.id == "a")
        let dockNotices = dockWithRequests.item(withTitle: notificationMenuItem!.title)!.submenu!
        checkCommands(dockNotices, list)
        precondition((dockNotices.items.last?.representedObject as? [String: [String]])?["notifications"] == ["n"])
        let clear = approvalMenuItem!.submenu!.items.last!.representedObject as! [String: [String]]
        precondition(clear["approvals"] == ["a"] && clear["notifications"] == ["n"])
        trackingMenu = true
        try render([wave, passport], notices: [first], pending: true, usb: usb + [
            ["id": passportID, "board": FirmwareBoard.passport.rawValue, "phase": "paired"]])
        precondition(!waveActions.items.last!.isEnabled)
        precondition(!boardRows[passportID]!.submenu!.items.last!.isEnabled)
        wave["transport"] = "offline"
        try render([wave, passport], notices: [first, next])
        precondition(!waveActions.items.last!.isEnabled && row.title.contains("办公桌"))
        precondition(waveActions.item(withTitle: label("解绑…", "Unpair…"))?.isEnabled == true)
        precondition(approvalMenuItem?.isHidden == true && !row.title.contains("%"))
        precondition(read.representedObject as? [String] == ["n"] && item.button?.title == "2")
        try render([wave, passport], notices: [next])
        precondition(!read.isEnabled && notificationMenuItem?.isEnabled == false)
        precondition(!quickRead.isEnabled && quickRead.representedObject as? [String] == ["n"])
        precondition(dockRead.representedObject as? [String] == ["n"])
        trackingMenu = false
        wave["transport"] = "usb"
        wave["fw"] = "0.0.1"
        wave["bluetoothState"] = "bluetooth-off"
        passport["bluetoothState"] = "bluetooth-off"
        passport["transport"] = "wifi"
        try render([wave, passport], notices: [next])
        precondition(deviceShortcuts.items.filter { $0.title == label("打开蓝牙设置…", "Open Bluetooth settings…") }.count == 1)
        precondition(item.button?.title.contains("↑") == true && notificationMenuItem?.isEnabled == true)
        let sha = String(repeating: "0", count: 40)
        let bundled = Dictionary(uniqueKeysWithValues: FirmwareBoard.allCases.map { ($0.rawValue, $0.version) })
        let same = UpdateCheck.Release(revision: sha, version: "1.0.0", firmware: bundled, repository: .smart, metadataHash: "", installer: nil)
        updates.record(same)
        let (wireless, noUSB) = firmwareSummary()
        precondition(wireless.messageText == label("有可用固件", "Firmware available"))
        precondition(wireless.informativeText.contains("0.0.1 → " + FirmwareBoard.waveshare.version))
        precondition(wireless.informativeText.contains("USB") && noUSB.isEmpty)
        usb = waveUSB("0.0.1")
        try render([wave, passport], usb: usb)
        let (direct, actions) = firmwareSummary()
        guard actions.count == 1, case .flash(let selected) = actions[0] else { fatalError("Missing flash action") }
        precondition(selected.id == waveID && direct.buttons.first!.title.contains("办公桌"))
        precondition(canFlash(selected, model: .waveshare))
        try render([wave], pending: true, usb: usb)
        precondition(firmwareSummary().1.isEmpty)
        try render([wave], usb: usb + [["id": passportID, "board": FirmwareBoard.passport.rawValue, "phase":"paired"]])
        precondition(!canFlash(selected, model: .waveshare) && firmwareSummary().1.isEmpty)
        // A new USB handshake overrides stale wireless firmware, even in an open menu.
        wave["transport"] = "ble"
        try render([wave], usb: usb)
        trackingMenu = true
        try render([wave], usb: waveUSB("9.0.0"))
        precondition(boardRows[waveID]!.title.contains("9.0.0") && item.button!.title == "")
        precondition(!boardRows[waveID]!.submenu!.items.last!.isEnabled)
        precondition(!canFlash(selected, model: .waveshare))
        for invalid in ["invalid", ""] {
            try render([wave], usb: waveUSB(invalid))
            precondition(boardRows[waveID]!.title.contains(label("未读到固件版本", "Firmware version unknown")))
            precondition(!boardRows[waveID]!.submenu!.items.last!.isEnabled && !canFlash(selected, model: .waveshare))
            precondition(firmwareSummary().1.isEmpty)
        }
        var swapped = waveUSB("0.2.0")
        swapped[0]["board"] = FirmwareBoard.passport.rawValue
        try render([wave], usb: swapped)
        precondition(!canFlash(selected, model: .waveshare) && item.button!.title == "")
        wave["fw"] = nil
        try render([wave], usb: usb)
        precondition(boardRows[waveID]!.title.contains("0.0.1 → " + FirmwareBoard.waveshare.version))
        precondition(canFlash(selected, model: .waveshare) && item.button!.title == "↑")
        wave["usb"] = false
        try render([wave])
        precondition(!boardRows[waveID]!.title.contains("0.0.1") && item.button!.title == "")
        let newPassport = [["id": passportID, "board": FirmwareBoard.passport.rawValue, "fw": "0.3.20", "phase": "confirm"]]
        try render([wave], usb: newPassport)
        precondition(menu.items.contains { $0.title.contains("DCBA") && $0.title.contains("0.3.20") })
        trackingMenu = false
        var legacy = passport
        legacy["usb"] = true
        legacy["wifiSaved"] = false
        legacy["wifiSupported"] = false
        legacy["usbUpdateSupported"] = false
        legacy["fw"] = "0.3.21"
        try render([legacy], usb: [["id": passportID, "board": FirmwareBoard.passport.rawValue,
                                   "fw": "0.3.21", "phase": "paired"]])
        precondition(boardRows[passportID]!.title.contains("AI Passport"))
        precondition(boardRows[passportID]!.title.contains("0.3.21"))
        precondition(boardRows[passportID]!.submenu!.items.last!.title != label("无法识别固件型号", "Unknown firmware model"))
        let legacyMenu = boardRows[passportID]!.submenu!
        precondition(!legacyMenu.items.last!.isEnabled && !boardRows[passportID]!.title.contains("→"))
        precondition(legacyMenu.items.allSatisfy { $0.isHidden || !$0.title.contains("Wi-Fi") })
        let (legacySummary, legacyActions) = firmwareSummary()
        precondition(legacyActions.isEmpty && legacySummary.messageText == label("设备固件检查", "Device firmware check"))
        precondition(legacySummary.informativeText.contains(label("不支持 USB 验证", "USB verification unavailable")))
        legacy["legacyUpgrade"] = "ready"
        try render([legacy], usb: [["id": passportID, "board": FirmwareBoard.passport.rawValue,
                                   "fw": "0.3.21", "phase": "paired"]])
        let (migration, options) = firmwareSummary()
        guard options.count == 1, case .guide = options.first else { fatalError("Expected upgrade guide") }
        precondition(migration.informativeText.contains(FirmwareBoard.passport.version))
        precondition(boardRows[passportID]!.submenu!.items.last!.isEnabled)
        precondition(!canFlash(inbox!.boards!.first!, model: .passport))
        var wiredPassport = passport
        wiredPassport["usb"] = true
        try render([wiredPassport], usb: [newPassport[0].merging(["phase": "paired"]) { _, next in next }])
        precondition(boardRows[passportID]!.title.contains("0.3.20 → " + FirmwareBoard.passport.version))
        precondition(firmwareSummary().1.count == 1)
        let local = firmwareSummary()
        precondition(local.0.informativeText.contains(label("静音", "muted")))
        precondition(local.0.informativeText.contains(label("录音中", "Recording")))
        precondition(local.1.count == 1)
        let passportUSB = ["id": passportID, "board": FirmwareBoard.passport.rawValue, "phase": "paired", "fw": "0.3.50"]
        try render([wiredPassport, wave], usb: waveUSB("0.3.35") + [passportUSB])
        let dual = firmwareSummary()
        precondition(dual.0.informativeText.contains(label("多台 USB", "Multiple USB")))
        precondition(dual.0.informativeText.contains(FirmwareBoard.waveshare.version))
        precondition(dual.0.informativeText.contains(FirmwareBoard.passport.version))
        for model in FirmwareBoard.allCases {
            guard let changes = notes.text(for: model, version: model.version, english: installation.language == "en")
            else { fatalError("Missing board-specific upgrade notes") }
            precondition(dual.0.informativeText.contains(changes))
        }
        precondition(dual.1.isEmpty)
        precondition(inbox!.boards!.allSatisfy { !canFlash($0, model: $0.model!) })
        try render([wiredPassport, wave], usb: [passportUSB.merging(["fw": "0.3.33"]) { _, next in next }] + waveUSB("0.3.35"))
        precondition(firmwareSummary().1.isEmpty)
        wave["usb"] = true
        wave["fw"] = "9.0.0"
        usb = waveUSB("9.0.0")
        try render([wave], usb: usb)
        precondition(!canFlash(selected, model: .waveshare) && firmwareSummary().1.isEmpty)
        wave["transport"] = "offline"
        try render([wave])
        precondition(firmwareSummary().0.informativeText.contains(label("离线", "Offline")))
        var newer = bundled
        newer[FirmwareBoard.waveshare.rawValue] = "0.4.0"
        let firmwareOnly = UpdateCheck.Release(revision: sha, version: same.version, firmware: newer, repository: .smart, metadataHash: "", installer: nil)
        updates.record(firmwareOnly)
        wave["transport"] = "ble"
        wave["fw"] = FirmwareBoard.waveshare.version
        usb = waveUSB(FirmwareBoard.waveshare.version)
        try render([wave, passport], usb: usb)
        let (package, packageActions) = updateSummary(firmwareOnly)
        guard case .install(let ref) = packageActions.first else { fatalError("Missing package upgrade") }
        precondition(ref.revision == sha && !package.informativeText.contains("0.4.0"))
        precondition(package.buttons[0].title == label("安装固件包", "Install firmware package"))
        precondition(item.button!.title.contains("↑") && boardRows[waveID]!.title.contains("0.4.0"))
        verifyGroups(label("有新固件包…", "Firmware update available…"))
        var combined = UpdateCheck.Release(revision: sha, version: "1.0.1", firmware: newer, repository: .smart, metadataHash: "", installer: nil)
        combined.notes = UpgradeNotes(["SmartReminderChanges": [
            "service": ["version": "1.0.1", "zh": "新版服务说明", "en": "New service features"],
            FirmwareBoard.waveshare.rawValue: ["version": "0.4.0", "zh": "新版设备说明", "en": "New device features"]
        ]])
        updates.record(combined)
        let (preview, choices) = updateSummary(combined)
        guard case .install = choices.first else { preconditionFailure("Return must offer the Mac update") }
        precondition(preview.buttons.first?.keyEquivalent == "\r")
        precondition(preview.buttons.last?.keyEquivalent == "\u{1b}")
        precondition(preview.buttons.count == choices.count + 1)
        precondition(preview.messageText == "SmartReminder 1.0.0 → 1.0.1")
        precondition(preview.informativeText == label("新版服务说明", "New service features"))
        precondition(choices.count == 2)
        // Public notices cannot depend on locally connected boards or their aliases.
        var candidate = combined
        changes["service"]?["version"] = candidate.version
        catalog["SmartReminderChanges"] = changes
        candidate.notes = UpgradeNotes(catalog)
        for boards in [[], [wave], [passport], [wave, passport], [legacy]] {
            try render(boards, usb: boards.isEmpty ? [] : usb)
            let (summary, options) = updateSummary(combined)
            precondition(summary.messageText == preview.messageText && summary.informativeText == preview.informativeText)
            precondition(summary.buttons.map(\.title) == preview.buttons.map(\.title) && options.count == 2)
            precondition(updateSummary(candidate).0.informativeText == notice.informativeText)
            precondition(versionSummary(afterUpgrade: true).informativeText == notice.informativeText)
            verifyAbout(versionSummary(afterUpgrade: false))
        }
        var noNotes = combined
        noNotes.notes = notes
        precondition(updateSummary(noNotes).0.informativeText == label("有新版 SmartReminder 可供安装。", "A new version of SmartReminder is available."))
        wave["fw"] = "0.0.1"
        try render([wave], usb: waveUSB("0.0.1"))
        let (failed, localActions) = updateSummary(nil)
        precondition((failed.informativeText.contains("无法读取在线版本") || failed.informativeText.contains("Update service unavailable")) && !failed.informativeText.contains("0.4.0"))
        precondition(localActions.isEmpty && failed.buttons.last?.title == label("检查设备固件…", "Check device firmware…"))
        guard case .flash = firmwareSummary().1.first else { fatalError("Offline firmware update missing") }
        let timeout = updateSummary(nil, failure: .network(URLError.timedOut.rawValue))
        precondition(timeout.0.informativeText.contains("updates.teneva.ai") &&
                     timeout.0.informativeText.contains("-1001") && timeout.1.isEmpty)
        let http = updateSummary(nil, failure: .http(503)).0.informativeText
        precondition(http.contains("updates.teneva.ai") && http.contains("HTTP 503") && !http.contains("https://"))
        precondition(!firmwareSummary().0.informativeText.contains("updates.teneva.ai"))

        updates.record(same)
        wave["fw"] = FirmwareBoard.waveshare.version
        try render([wave, passport])
        let (latest, noUpdates) = updateSummary(same)
        precondition(noUpdates.isEmpty && latest.messageText == label("未发现可用更新", "No updates found"))
        // Reproduce the upgrade sequence with both informational windows left
        // open, then click while an automatic check is already in flight.
        showVersionSummary(afterUpgrade: true)
        showAlert(hookReviewTitle, hookReviewDetail)
        var fetches = 0
        checkUpdates(manual: false) { _ in fetches += 1; return same }
        verifyGroups(check)
        appShortcuts.performActionForItem(at: appShortcuts.indexOfItem(withTitle: check))
        verifyGroups(label("正在检查更新…", "Checking for updates…"), checking: true)
        checkUpdates(manual: true) { _ in fatalError("Duplicate update request") }
        let deadline = Date().addingTimeInterval(3)
        while checkingUpdates && Date() < deadline {
            RunLoop.main.run(until: Date().addingTimeInterval(0.01))
        }
        precondition(fetches == 1 && !checkingUpdates && NSApp.modalWindow == nil)
        precondition(InformationWindow.open.count == 3)
        precondition(InformationWindow.open.last?.alert.messageText == latest.messageText)
        for notice in InformationWindow.open { notice.alert.buttons[0].performClick(nil) }
        precondition(InformationWindow.open.isEmpty)
        // A joined request must surface a failure too, including the failing host.
        checkUpdates(manual: false) { _ in throw UpdateFetchFailure.http(503) }
        checkForUpdates()
        let errorDeadline = Date().addingTimeInterval(3)
        while checkingUpdates && Date() < errorDeadline {
            RunLoop.main.run(until: Date().addingTimeInterval(0.01))
        }
        precondition(!checkingUpdates && NSApp.modalWindow == nil && InformationWindow.open.count == 1)
        let errorAlert = InformationWindow.open[0].alert
        precondition(errorAlert.informativeText.contains("updates.teneva.ai") && errorAlert.informativeText.contains("HTTP 503"))
        errorAlert.buttons[0].performClick(nil)
        updates.record(same)

        // The secondary action should dismiss the summary and open the firmware result.
        let (localResult, availableActions) = firmwareSummary()
        precondition(availableActions.isEmpty)
        appShortcuts.performActionForItem(at: appShortcuts.indexOfItem(withTitle: aboutTitle))
        verifyAbout(InformationWindow.open[0].alert)
        InformationWindow.open[0].alert.buttons[0].performClick(nil)
        precondition(InformationWindow.open.isEmpty)
        showVersionSummary(afterUpgrade: true)
        InformationWindow.open[0].alert.buttons[1].performClick(nil)
        let firmwareDeadline = Date().addingTimeInterval(3)
        while InformationWindow.open.isEmpty && Date() < firmwareDeadline {
            RunLoop.main.run(until: Date().addingTimeInterval(0.01))
        }
        precondition(NSApp.modalWindow == nil && InformationWindow.open.count == 1)
        precondition(InformationWindow.open[0].alert.messageText == localResult.messageText)
        InformationWindow.open[0].alert.buttons[0].performClick(nil)
        var disconnected = passport
        disconnected["transport"] = "offline"
        try render([disconnected])
        let reconnectHint = versionSummary(afterUpgrade: true).informativeText
        precondition(reconnectHint == notice.informativeText)
        precondition(firmwareSummary().0.informativeText.contains(label("离线", "Offline")))
        disconnected["needsPairing"] = true
        try render([disconnected])
        precondition(versionSummary(afterUpgrade: true).informativeText == notice.informativeText)
        precondition(firmwareSummary().0.informativeText.contains(label("需重新配对", "Pair again")))
        try render([wave, passport])
        updates.record(.init(revision: sha, version: "1.0.1", firmware: bundled, repository: .smart, metadataHash: "", installer: nil))
        updates.record(nil)
        try render([passport])
        verifyGroups(label("发现新版 1.0.1…", "Version 1.0.1 available…"))
        wave["needsPairing"] = true
        try render([wave], usb: [["id": waveID, "board": FirmwareBoard.waveshare.rawValue, "phase": "retry"]])
        let resume = label("继续配对…", "Continue pairing…")
        precondition(menu.item(withTitle: resume)?.isEnabled == true)
        precondition(deviceShortcuts.item(withTitle: resume)?.action == #selector(showGuide))
        precondition(applicationDockMenu(NSApp)?.item(withTitle: resume)?.action == #selector(showGuide))
        precondition(!boardRows[waveID]!.submenu!.items.last!.isEnabled)
        inbox = nil
        redraw()
        precondition(boardRows.isEmpty && menu.item(withTitle: label("重试连接", "Retry connection")) != nil)
        precondition(deviceShortcuts.item(withTitle: setup)?.isEnabled == true)
        trackingMenu = true
        startService(force: true)
        redraw()
        precondition(starting == nil && menu.items.first?.title.contains("Node.js") == true)
        precondition(guideServiceIssue?.contains("Node.js") == true)
        precondition(tailnetMenuItem?.submenu?.items.first?.title == connectionTitle)

        try render([])
        precondition(menu.items.first?.title == label("本机服务已连接", "Local service connected"))
        precondition(menu.item(withTitle: label("重试连接", "Retry connection"))?.isHidden == true)
        trackingMenu = false
        inbox = nil
        let stalled = Process()
        stalled.executableURL = URL(fileURLWithPath: "/bin/sleep")
        stalled.arguments = ["5"]
        try stalled.run()
        starting = stalled
        expireStartup()
        stalled.waitUntilExit()
        precondition(starting == nil && stalled.terminationReason == .uncaughtSignal)
        precondition(menu.items.first?.title == label("本机服务启动超时，正在自动重试", "Local service startup timed out. Retrying automatically."))
        startService(force: true)
        precondition(connectionTitle.contains("Node.js"))
        desktopInbox?.close()
        precondition(InformationWindow.open.isEmpty && DialogDock.desktop == nil)
        print("Menu checks passed", installation.language)
    }
}

@main struct MenuTests {
    @MainActor static func main() throws {
        if CommandLine.arguments.count == 3, CommandLine.arguments[1] == "--hub-session" {
            let directory = URL(fileURLWithPath: CommandLine.arguments[2], isDirectory: true)
            HubAccount(key: HubAccount.secret(), deviceToken: HubAccount.secret()).connect(in: directory)
            return
        }
        NSApplication.shared.setActivationPolicy(.prohibited)
        try LoginFixture().verify()
        try HubAccount.verifyMarkerIdentity(in: URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true))
        for language in ["zh", "en"] {
            try verifyDesktopInbox(english: language == "en")
            let installation = Installation(node: CommandLine.arguments[1] + "/missing-node", python: nil, revision: nil,
                                            statePath: CommandLine.arguments[1], language: language)
            try MenuBar(installation: installation).verifyMenu()
            precondition(NSApp.activationPolicy() == .prohibited)
        }
    }
}
