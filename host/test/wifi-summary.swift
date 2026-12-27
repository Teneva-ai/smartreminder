
// Appended to WiFiSettings.swift by menu-bar.sh. No live USB or network writes.
extension WifiSettingsController {
    func verifyEmbeddedForm(_ workspace: DesktopWorkspace) {
        let source = window!
        let size = workspace.window.frame.size
        onPageSize = { [weak workspace] page, size in workspace?.resize(page, to: size) }
        workspace.present(source)
        updateFields()
        precondition(!source.isVisible && formVisible && network.window === workspace.window)
        let form = network.window!
        password.stringValue = "fixture"
        toggleAdvanced()
        form.contentView!.layoutSubtreeIfNeeded()
        precondition(form.frame.size == size && advanced && certificateButton.window === form)
        workspace.showInbox()
        precondition(!formVisible && workspace.contains(source))
        workspace.present(source)
        precondition(formVisible && password.stringValue == "fixture")
        serviceConnected = true
        editingConfiguration = false
        updateFields()
        precondition(doneButton.window === form && form.defaultButtonCell === doneButton.cell)
        close()
        precondition(password.stringValue.isEmpty && !workspace.contains(source) && !formVisible)
        precondition(workspace.isInbox && network.window === source && form.defaultButtonCell == nil)
    }

    func verifyCompletion() {
        let id = "00112233ABCD"
        var opened = 0
        precondition(bellButton.isHidden)
        onShowBell = { button in
            precondition(button.accessibilityLabel() == "SmartReminder")
            opened += 1
        }
        precondition(!bellButton.isHidden && bellButton.window === window)
        precondition(bellButton.toolTip == text("打开 SmartReminder 菜单", "Open the SmartReminder menu"))
        bellButton.performClick(nil)
        precondition(opened == 1)
        precondition(wifiSummary([:]) == nil)
        precondition(wifiSummary(["profiles": 2, "connected": true, "service": true]) == text("Wi-Fi 服务在线 · 已保存 2/4", "Wi-Fi linked to Mac · 2/4 saved"))
        precondition(wifiSummary(["profiles": 1, "connected": true, "service": false]) == text("已连接 Wi-Fi，等待服务 · 已保存 1/4", "Wi-Fi joined, waiting for Mac · 1/4 saved"))
        precondition(wifiSummary(["profiles": 4, "enabled": false, "checking": true])?.contains(text("重启", "restarting")) == true)
        selectDevice(id, optionalBackup: true, manualPairing: false, deviceSync: true)
        func request(_ current: String, edited: Set<String> = [], enterprise: Bool = false,
                     background: Bool = false) -> Bool {
            keychain.begin(id: id, ssid: "Home", phase: "credentials-required", attached: true, edited: edited,
                           currentSSID: current, enterprise: enterprise, background: background)
        }
        precondition(!request("Other") && !request("Home", edited: ["password"]))
        precondition(!request("Home", enterprise: true) && !request("Home", background: true))
        precondition(request("Home") && !request("Home"))
        // An old sync action cannot authorize the next network.
        for _ in 0..<2 {
            macNetworkChanged()
            precondition(pendingConnect == nil && !request("Home"))
        }
        showNetworks(["Café"], selected: "Café")
        showNetworks(["Cafe\u{301}"], selected: "Cafe\u{301}")
        precondition((network.objectValues.first as? String)?.utf8.elementsEqual("Cafe\u{301}".utf8) == true)
        loadedSSID = "Café"
        password.stringValue = "fixture"
        controlTextDidChange(Notification(name: NSControl.textDidChangeNotification, object: network))
        precondition(password.stringValue.isEmpty)
        selectDevice(id, optionalBackup: true, manualPairing: false)
        precondition(!request("Home"))
        selectDevice(id, optionalBackup: false, manualPairing: false)
        showNetworks(["Guest", "Home"], selected: "Home")
        precondition(network.indexOfSelectedItem == 1 && network.stringValue == "Home")
        showNetworks(["Guest", "Home"], selected: "Guest")
        precondition(network.indexOfSelectedItem == 0 && network.stringValue == "Guest")
        showNetworks(["Guest"], selected: "Typed")
        precondition(network.indexOfSelectedItem == -1 && network.stringValue == "Typed")
        showNetworks(["Guest"], selected: "")
        precondition(network.indexOfSelectedItem == -1 && network.stringValue.isEmpty)
        ids = [id]
        device.addItem(withTitle: "AI Passport · ABCD")
        device.selectItem(at: 0)
        bluetoothConnected = true
        backupSaved = true
        finishConnection()
        window?.contentView?.layoutSubtreeIfNeeded()
        precondition(formGrid?.isHidden == true && status.isHidden && !checkmark.isHidden)
        precondition(descriptionLabel?.stringValue.contains("ABCD") == true)
        precondition(descriptionLabel?.stringValue.contains("USB") == false)
        precondition(window?.defaultButtonCell === doneButton.cell && saveButton.isHidden)
        setBusy(true)
        precondition(!changeButton.isEnabled)
        precondition(!bellButton.isEnabled)
        openBell()
        precondition(opened == 1)
        renderedViewMode = nil
        updateFields()
        setBusy(false)
        precondition(changeButton.isEnabled)
        precondition(bellButton.isEnabled)
        bellButton.performClick(nil)
        precondition(opened == 2 && window?.defaultButtonCell === doneButton.cell)
        changeNetwork()
        precondition(dismissAction == .cancelChange && changeButton.isHidden && checkmark.isHidden)
        precondition(headerLabel?.stringValue.contains("USB") == true && window?.defaultButtonCell == nil)
        macNetworkChanged()
        precondition(changeRequestedID == id && pendingConnect == nil)
        finish()
        precondition(changeRequestedID == nil && dismissAction == .done && !changeButton.isHidden)
        usbIds = [id]
        precondition(!resumeNetworkChange()) // Cancelled requests stay cancelled.
        updateFields()
        precondition(descriptionLabel?.stringValue.contains("USB") == true)
        usbIds = []
        serviceConnected = false
        updateFields()
        precondition(!doneButton.isEnabled && window?.defaultButtonCell == nil && checkmark.isHidden)
        bluetoothConnected = false
        serviceConnected = true
        updateFields()
        precondition(headerLabel?.stringValue == text("Wi-Fi 已连接", "Wi-Fi connected"))
        changeNetwork()
        usbIds = ["00112233DCBA"]
        precondition(!resumeNetworkChange() && dismissAction == .cancelChange)
        syncBleIds = ["00112233DCBA"]
        precondition(!resumeNetworkChange())
        syncBleIds.insert(id)
        precondition(provisionIds.contains(id) && !usbIds.contains(id))
        syncBleIds.remove(id)
        precondition(!resumeNetworkChange())
        usbIds.insert(id)
        precondition(resumeNetworkChange())
        precondition(viewMode == .configuration && changeRequestedID == nil && pendingConnect == nil)
        precondition(!saveButton.isHidden && changeButton.isHidden && !doneButton.isEnabled)
        precondition(!resumeNetworkChange())
        windowWillClose(Notification(name: NSWindow.willCloseNotification))
    }
}
