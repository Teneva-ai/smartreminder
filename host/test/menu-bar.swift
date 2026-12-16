
// Appended to Main.swift by menu-bar.sh to exercise its private AppKit menu.
extension MenuBar {
    func verifyMenu() throws {
        defer { NSStatusBar.system.removeStatusItem(item) }
        let suite = UUID().uuidString
        let isolated = UserDefaults(suiteName: suite)!
        defer { isolated.removePersistentDomain(forName: suite) }
        let data = try Data(contentsOf: URL(fileURLWithPath: "host/menu-bar/Info.plist"))
        let notes = UpgradeNotes(try PropertyListSerialization.propertyList(from: data, format: nil) as! [String: Any])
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
                    usb: [[String: String]] = []) throws {
            var data: [String: Any] = ["passports": boards, "devices": boards.count, "setupDevices": usb,
                "notifications": notices, "unread": notices.count, "approvals": pending ? [approval] : [],
                "canClear": true, "canSendTest": true, "canUpdateFirmware": true]
            data.merge(network) { _, value in value }
            inbox = try JSONDecoder().decode(Inbox.self, from: JSONSerialization.data(withJSONObject: data))
            redraw()
        }
        let help = label("帮助…", "Help…")
        inbox = nil
        redraw()
        precondition(menu.item(withTitle: help)?.isEnabled == true)
        let original = installation.language
        try FileManager.default.createDirectory(at: installation.languageFile.deletingLastPathComponent(), withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: installation.languageFile) }
        for code in [original == "en" ? "zh" : "en", original] {
            let settings = menu.item(withTitle: label("设置", "Settings"))!.submenu!
            let options = settings.item(withTitle: label("语言", "Language"))!.submenu!
            let item = options.item(withTitle: code == "en" ? "English" : "简体中文")!
            precondition(item.isEnabled && item.state == .off)
            chooseLanguage(item)
            precondition(installation.language == code && menu.item(withTitle: label("帮助…", "Help…")) != nil)
            var reopened = installation
            reopened.language = "invalid"
            reopened.loadLanguage()
            precondition(reopened.language == code)
        }
        let manual = HelpController(english: installation.language == "en", resources: URL(fileURLWithPath: "host"))
        let views = manual.window!.contentView!.subviews
        let topics = views.compactMap { $0 as? NSPopUpButton }.first!
        let page = views.compactMap { $0 as? NSScrollView }.first!.documentView as! NSTextView
        precondition(topics.numberOfItems == 10 && page.string.contains("AgentReminder.app") && !page.isEditable)
        manual.filter(label("未听到声音", "no voice is detected"))
        precondition(topics.numberOfItems == 1 && page.string.hasPrefix("06 · "))
        manual.filter("___nomatch___")
        precondition(!topics.isEnabled && page.string.contains(label("没有匹配", "No matching")))
        manual.openPairing()
        precondition(topics.numberOfItems == 10 && page.string.hasPrefix("02 · ") && page.string.contains("USB"))
        try render([])
        precondition(menu.item(withTitle: help)?.isEnabled == true)
        let firstSetup = updateSummary(nil, localCheck: true)
        guard case .guide = firstSetup.1.first else { fatalError("Missing first-device guide") }
        precondition(firstSetup.0.informativeText.contains("USB"))
        let settingsMenu = menu.item(withTitle: settings)?.submenu
        precondition(settingsMenu?.item(withTitle: label("检查设备固件…", "Check device firmware…")) != nil)
        precondition(settingsMenu?.item(withTitle: label("本版新功能…", "What’s new…")) != nil)
        precondition(menu.items.contains { $0.title.contains(label("本机服务已就绪", "Local service ready")) })
        let voiceLabel = label("Codex 语音回复（试用）", "Codex voice replies (preview)")
        network["codexVoicePeers"] = true  // Older preview daemon
        for enabled in [false, true] {
            network["codexVoiceReplies"] = enabled
            try render([])
            precondition(menu.item(withTitle: settings)?.submenu?.item(withTitle: voiceLabel)?.state == (enabled ? .on : .off))
            let remoteLabel = label("允许跨电脑语音回复", "Allow voice replies across computers")
            precondition(menu.item(withTitle: settings)?.submenu?.item(withTitle: remoteLabel) == nil)
        }
        network.removeValue(forKey: "codexVoicePeers")
        network.removeValue(forKey: "codexVoiceReplies")
        trackingMenu = true
        try render([], usb: [["id": waveID, "board": "unknown", "phase": "waiting"]])
        precondition(guideHint?.isHidden == true)
        try render([])
        precondition(guideHint?.isHidden == false)
        trackingMenu = false
        let hubTitle = "Teneva Hub · " + label("单机模式", "Local mode")
        let hubMenu = menu.item(withTitle: hubTitle)?.submenu
        precondition(hubMenu?.item(withTitle: label("注册账户…", "Register…")) != nil)
        let account = HubAccount(key: HubAccount.secret(), deviceToken: HubAccount.secret(), pending: nil)
        let registration = try account.request("register")
        precondition(registration.url?.absoluteString == "https://hub.teneva.ai/v1/register")
        let login = try account.request("login")
        let payload = try JSONDecoder().decode([String: String].self, from: login.httpBody!)
        precondition(payload["name"] != nil && payload["deviceToken"] == account.deviceToken)
        let access = try account.request("access")
        precondition(access.httpMethod == "GET" && access.value(forHTTPHeaderField: "Authorization") == "Bearer " + account.deviceToken)
        let joinID = UUID()
        let decision = try account.request("access/\(joinID.uuidString.lowercased())/allow")
        precondition(decision.httpMethod == "POST" && decision.url?.path == "/v1/access/\(joinID.uuidString.lowercased())/allow")
        let defaults = try JSONSerialization.jsonObject(with: registration.httpBody!) as! [String: Any]
        precondition(defaults["requireApproval"] as? Bool == false && payload["requireApproval"] == nil)
        var protected = account
        protected.registrationApproval = true
        let chosen = try JSONSerialization.jsonObject(with: protected.request("register").httpBody!) as! [String: Any]
        precondition(chosen["requireApproval"] as? Bool == true)
        hubAccount = account
        for setting in [true, false] {
            requireApproval = setting
            let options = NSMenu()
            addHubActions(to: options)
            let toggle = options.item(withTitle: label("新电脑加入需确认", "Require approval for new Macs"))
            precondition(toggle?.state == (setting ? .on : .off))
        }
        let localID = UUID(), remoteID = UUID()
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
        precondition(menu.item(withTitle: setup)?.isEnabled == true)
        precondition(approvalMenuItem == nil && item.button?.title == "")
        try render([wave, passport])
        precondition(menu.items.filter { !$0.isSeparatorItem }.count == 9)
        let service = "Teneva Hub"
        let agents = label("本地 Agent 接入", "Local agent integrations")
        let entry = menu.item(withTitle: hubTitle)!
        precondition(menu.index(of: entry) == menu.indexOfItem(withTitle: agents) + 1)
        precondition(entry.submenu?.items.filter { !$0.isHidden && $0.isEnabled }.count == 2)
        precondition(menu.item(withTitle: settings)!.submenu!.items.allSatisfy { !$0.title.contains(service) })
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
        trackingMenu = false
        network = ["tailnetConfigured": true, "tailnetListening": true, "tailnetNodeCount": 2]
        try render([wave, passport])
        precondition(menu.item(withTitle: setup)?.isEnabled == true)
        let test = label("发送测试通知", "Send test notification")
        precondition(menu.item(withTitle: test) == nil)
        precondition(menu.item(withTitle: settings)?.submenu?.item(withTitle: test)?.isEnabled == true)
        precondition(menu.item(withTitle: settings)?.submenu?.item(withTitle: check) != nil)
        for id in [waveID, passportID] {
            let row = boardRows[id]!
            precondition(row.title.hasPrefix("办公桌 " + id.suffix(4)))
            let actions = row.submenu!
            precondition(actions.item(withTitle: pair)?.isHidden == true)
            precondition(actions.item(withTitle: label("重命名…", "Rename…"))?.isEnabled == true)
            precondition(actions.items.last?.isEnabled == false && actions.items.last!.title.contains("USB"))
            for entry in actions.items where entry.action != nil {
                precondition(selectedBoard(entry)?.id == id)
            }
        }
        let wifi = WifiSettingsController(endpoint: installation.endpoint, tokenFile: installation.configFile,
                                         helper: installation.host, language: installation.language)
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
        precondition(menu.item(withTitle: agents)?.submenu?.items.count == 5)
        func waveUSB(_ version: String) -> [[String: String]] {
            [["id": waveID, "board": FirmwareBoard.waveshare.rawValue, "phase": "paired", "fw": version]]
        }
        var usb = waveUSB(FirmwareBoard.waveshare.version)
        wave["usb"] = true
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
        precondition(approvalMenuItem?.isHidden == true && !row.title.contains("%"))
        precondition(read.representedObject as? [String] == ["n"] && item.button?.title == "2")
        try render([wave, passport], notices: [next])
        precondition(!read.isEnabled && notificationMenuItem?.isEnabled == false)
        trackingMenu = false
        wave["transport"] = "usb"
        wave["fw"] = "0.0.1"
        wave["bluetoothState"] = "bluetooth-off"
        passport["bluetoothState"] = "bluetooth-off"
        passport["transport"] = "wifi"
        try render([wave, passport], notices: [next])
        precondition(menu.items.filter { $0.title == label("打开蓝牙设置…", "Open Bluetooth settings…") }.count == 1)
        precondition(item.button?.title.contains("↑") == true && notificationMenuItem?.isEnabled == true)
        let sha = String(repeating: "0", count: 40)
        let bundled = Dictionary(uniqueKeysWithValues: FirmwareBoard.allCases.map { ($0.rawValue, $0.version) })
        let same = UpdateCheck.Release(revision: sha, version: "1.0.0", firmware: bundled, repository: .smart, metadataHash: "", installer: nil)
        updates.record(same)
        let (wireless, noUSB) = updateSummary(same)
        precondition(wireless.messageText == label("有可用更新", "Updates available"))
        precondition(wireless.informativeText.contains("0.0.1 → " + FirmwareBoard.waveshare.version))
        precondition(wireless.informativeText.contains("USB") && noUSB.isEmpty)
        usb = waveUSB("0.0.1")
        try render([wave, passport], usb: usb)
        let (direct, actions) = updateSummary(same)
        guard actions.count == 1, case .flash(let selected) = actions[0] else { fatalError("Missing flash action") }
        precondition(selected.id == waveID && direct.buttons.last!.title.contains("办公桌"))
        precondition(canFlash(selected, model: .waveshare))
        try render([wave], pending: true, usb: usb)
        precondition(updateSummary(same).1.isEmpty)
        try render([wave], usb: usb + [["id": passportID, "board": FirmwareBoard.passport.rawValue, "phase":"paired"]])
        precondition(!canFlash(selected, model: .waveshare) && updateSummary(same).1.isEmpty)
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
            precondition(updateSummary(same).1.isEmpty)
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
        let (legacySummary, legacyActions) = updateSummary(same)
        precondition(legacyActions.isEmpty && legacySummary.messageText == label("更新检查结果", "Update check results"))
        precondition(legacySummary.informativeText.contains(label("不支持 USB 验证", "USB verification unavailable")))
        legacy["legacyUpgrade"] = "ready"
        try render([legacy], usb: [["id": passportID, "board": FirmwareBoard.passport.rawValue,
                                   "fw": "0.3.21", "phase": "paired"]])
        let (migration, options) = updateSummary(same)
        guard options.count == 1, case .guide = options.first else { fatalError("Expected upgrade guide") }
        precondition(migration.informativeText.contains(FirmwareBoard.passport.version))
        precondition(boardRows[passportID]!.submenu!.items.last!.isEnabled)
        precondition(!canFlash(inbox!.boards!.first!, model: .passport))
        var wiredPassport = passport
        wiredPassport["usb"] = true
        try render([wiredPassport], usb: [newPassport[0].merging(["phase": "paired"]) { _, next in next }])
        precondition(boardRows[passportID]!.title.contains("0.3.20 → " + FirmwareBoard.passport.version))
        precondition(updateSummary(same).1.count == 1)
        let local = updateSummary(nil, localCheck: true)
        precondition(local.0.informativeText.contains(label("最长 30 秒", "30 seconds")))
        precondition(local.1.count == 1)
        let passportUSB = ["id": passportID, "board": FirmwareBoard.passport.rawValue, "phase": "paired", "fw": "0.3.50"]
        try render([wiredPassport, wave], usb: waveUSB("0.3.35") + [passportUSB])
        let dual = updateSummary(nil, localCheck: true)
        precondition(dual.0.informativeText.contains(label("多台 USB", "Multiple USB")))
        precondition(dual.0.informativeText.contains(FirmwareBoard.waveshare.version))
        precondition(dual.0.informativeText.contains(FirmwareBoard.passport.version))
        precondition(dual.0.informativeText.contains(label("中键同意", "middle button")))
        precondition(dual.1.isEmpty)
        precondition(inbox!.boards!.allSatisfy { !canFlash($0, model: $0.model!) })
        try render([wiredPassport, wave], usb: [passportUSB.merging(["fw": "0.3.33"]) { _, next in next }] + waveUSB("0.3.35"))
        precondition(updateSummary(nil, localCheck: true).1.isEmpty)
        wave["usb"] = true
        wave["fw"] = "9.0.0"
        usb = waveUSB("9.0.0")
        try render([wave], usb: usb)
        precondition(!canFlash(selected, model: .waveshare) && updateSummary(same).1.isEmpty)
        wave["transport"] = "offline"
        try render([wave])
        precondition(updateSummary(same).0.informativeText.contains(label("离线", "Offline")))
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
        precondition(ref.revision == sha && package.informativeText.contains("0.4.0"))
        precondition(package.buttons[1].title == label("安装固件包", "Install firmware package"))
        precondition(item.button!.title.contains("↑") && boardRows[waveID]!.title.contains("0.4.0"))
        precondition(menu.item(withTitle: label("有新固件包…", "Firmware update available…")) != nil)
        var combined = UpdateCheck.Release(revision: sha, version: "1.0.1", firmware: newer, repository: .smart, metadataHash: "", installer: nil)
        combined.notes = UpgradeNotes(["SmartReminderChanges": [
            "service": ["version": "1.0.1", "zh": "新版服务说明", "en": "New service features"],
            FirmwareBoard.waveshare.rawValue: ["version": "0.4.0", "zh": "新版设备说明", "en": "New device features"]
        ]])
        updates.record(combined)
        let combinedText = updateSummary(combined).0.informativeText
        precondition(combinedText.contains("1.0.1") && combinedText.contains("0.4.0"))
        precondition(combinedText.contains(label("新版服务说明", "New service features")))
        precondition(combinedText.contains(label("新版设备说明", "New device features")))
        wave["fw"] = "0.0.1"
        try render([wave], usb: waveUSB("0.0.1"))
        let (failed, localActions) = updateSummary(nil)
        precondition((failed.informativeText.contains("无法读取在线版本") || failed.informativeText.contains("Update service unavailable")) && !failed.informativeText.contains("0.4.0"))
        guard localActions.count == 1, case .flash = localActions[0] else { fatalError("Offline install offered") }
        updates.record(same)
        wave["fw"] = FirmwareBoard.waveshare.version
        try render([wave, passport])
        let (latest, noUpdates) = updateSummary(same)
        precondition(noUpdates.isEmpty && latest.messageText == label("未发现可用更新", "No updates found"))
        updates.record(.init(revision: sha, version: "1.0.1", firmware: bundled, repository: .smart, metadataHash: "", installer: nil))
        updates.record(nil)
        try render([passport])
        precondition(menu.items.contains { $0.title.contains("1.0.1") })
        precondition(menu.item(withTitle: settings)?.submenu?.item(withTitle: check) == nil)
        wave["needsPairing"] = true
        try render([wave], usb: [["id": waveID, "board": FirmwareBoard.waveshare.rawValue, "phase": "retry"]])
        precondition(menu.item(withTitle: label("继续配对…", "Continue pairing…"))?.isEnabled == true)
        precondition(!boardRows[waveID]!.submenu!.items.last!.isEnabled)
        inbox = nil
        redraw()
        precondition(boardRows.isEmpty && menu.item(withTitle: label("重试连接", "Retry connection")) != nil)
        precondition(menu.item(withTitle: setup)?.isEnabled == true)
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
        print("Menu checks passed", installation.language)
    }
}

@main struct MenuTests {
    @MainActor static func main() throws {
        NSApplication.shared.setActivationPolicy(.prohibited)
        for language in ["zh", "en"] {
            let installation = Installation(node: CommandLine.arguments[1] + "/missing-node", python: nil, revision: nil,
                                            statePath: CommandLine.arguments[1], language: language)
            try MenuBar(installation: installation).verifyMenu()
        }
    }
}
