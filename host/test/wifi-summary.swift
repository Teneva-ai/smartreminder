
// Appended to WiFiSettings.swift by menu-bar.sh. No live USB or network writes.
extension WifiSettingsController {
    func verifyCompletion() {
        let id = "00112233ABCD"
        selectDevice(id, optionalBackup: false, manualPairing: false)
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
        renderedViewMode = nil
        updateFields()
        setBusy(false)
        precondition(changeButton.isEnabled)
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
        usbIds.insert(id)
        precondition(resumeNetworkChange())
        precondition(viewMode == .configuration && changeRequestedID == nil && pendingConnect == nil)
        precondition(!saveButton.isHidden && changeButton.isHidden && !doneButton.isEnabled)
        precondition(!resumeNetworkChange())
        windowWillClose(Notification(name: NSWindow.willCloseNotification))
    }
}
