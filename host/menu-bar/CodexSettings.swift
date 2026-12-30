import AppKit

/// Settings and the Agents menu share one desktop page. A setting can be unknown, so
/// leave both choices unselected until its owner reports a value.
@MainActor
final class CodexSettingsWindow: NSObject, NSWindowDelegate {
    @MainActor
    final class Section {
        let title = NSTextField(labelWithString: "")
        let detail = NSTextField(wrappingLabelWithString: "")
        let status = NSTextField(wrappingLabelWithString: "")
        let choice = NSSegmentedControl(labels: ["", ""], trackingMode: .selectOne, target: nil, action: nil)

        func localize(_ heading: String, _ explanation: String, off: String, on: String) {
            title.stringValue = heading
            detail.stringValue = explanation
            choice.setAccessibilityLabel(heading)
            choice.setLabel(off, forSegment: 0)
            choice.setLabel(on, forSegment: 1)
        }

        func display(_ enabled: Bool?, editable: Bool, message: String) {
            choice.selectedSegment = enabled.map { $0 ? 1 : 0 } ?? -1
            choice.isEnabled = editable
            status.stringValue = message
            status.toolTip = message
            status.isHidden = message.isEmpty
        }

        func view(symbol: String, buttons: [NSButton], width: CGFloat) -> NSStackView {
            let icon = NSImageView()
            icon.image = NSImage(systemSymbolName: symbol, accessibilityDescription: nil)
            icon.contentTintColor = .controlAccentColor
            icon.symbolConfiguration = .init(pointSize: 17, weight: .medium)
            title.font = .systemFont(ofSize: 14, weight: .semibold)
            choice.segmentStyle = .rounded
            for i in 0...1 { choice.setWidth(54, forSegment: i) }
            let header = NSStackView(views: [icon, title, NSView(), choice])
            header.alignment = .centerY
            header.spacing = 10
            detail.textColor = .secondaryLabelColor
            detail.preferredMaxLayoutWidth = width - 32
            detail.setContentCompressionResistancePriority(.required, for: .vertical)
            status.font = .systemFont(ofSize: 12, weight: .medium)
            status.preferredMaxLayoutWidth = width - 32
            status.setContentCompressionResistancePriority(.required, for: .vertical)
            var rows: [NSView] = [detail, status]
            if !buttons.isEmpty {
                let actions = NSStackView(views: buttons)
                actions.spacing = 8
                rows.append(actions)
            }
            let body = NSStackView(views: rows)
            body.orientation = .vertical
            body.alignment = .leading
            body.spacing = 8
            let section = NSStackView(views: [header, body])
            section.orientation = .vertical
            section.alignment = .trailing
            section.spacing = 5
            NSLayoutConstraint.activate([
                icon.widthAnchor.constraint(equalToConstant: 22),
                header.widthAnchor.constraint(equalToConstant: width),
                body.widthAnchor.constraint(equalToConstant: width - 32),
                detail.widthAnchor.constraint(equalTo: body.widthAnchor),
                status.widthAnchor.constraint(equalTo: body.widthAnchor)
            ])
            return section
        }
    }

    let window = NSWindow(contentRect: .zero, styleMask: [.titled, .closable, .miniaturizable],
                          backing: .buffered, defer: false)
    let content = NSView()
    let hooks = Section()
    let desktop = Section()
    let voice = Section()
    let review = NSButton()
    let check = NSButton()
    let repair = NSButton()
    let chooseApp = NSButton()
    let reconnect = NSButton()
    var onClose: (() -> Void)?
    var onFocus: (() -> Void)?

    override init() {
        super.init()
        window.delegate = self
        window.isReleasedWhenClosed = false
        let width: CGFloat = 526
        func separator() -> NSBox {
            let line = NSBox()
            line.boxType = .separator
            line.widthAnchor.constraint(equalToConstant: width).isActive = true
            return line
        }
        for button in [review, check, repair, chooseApp, reconnect] {
            button.bezelStyle = .rounded
        }
        let stack = NSStackView(views: [
            hooks.view(symbol: "bell", buttons: [review, check, repair], width: width),
            separator(),
            desktop.view(symbol: "desktopcomputer", buttons: [chooseApp, reconnect], width: width),
            separator(),
            voice.view(symbol: "mic", buttons: [], width: width)
        ])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 18
        stack.translatesAutoresizingMaskIntoConstraints = false
        window.contentView = content
        content.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: content.leadingAnchor, constant: 24),
            stack.trailingAnchor.constraint(equalTo: content.trailingAnchor, constant: -24),
            stack.topAnchor.constraint(equalTo: content.topAnchor, constant: 20),
            stack.bottomAnchor.constraint(equalTo: content.bottomAnchor, constant: -24)
        ])
    }

    // Once embedded, the desktop owns the content view. Resize its scrolling
    // page as status text, language and recovery actions change.
    func fitContent(in workspace: DesktopWorkspace?) {
        let size = content.fittingSize
        guard content.frame.size != size else { return }
        if let workspace, workspace.contains(window) {
            workspace.resize(window, to: size)
        } else {
            window.setContentSize(size)
        }
    }

    func localize(_ label: (String, String) -> String) {
        window.title = label("SmartReminder · Codex 设置", "SmartReminder · Codex Settings")
        let off = label("关闭", "Off"), on = label("开启", "On")
        hooks.localize(label("任务通知与命令行审批", "Task notifications and CLI approvals"),
            label("接收任务完成提醒，在铃铛或设备上审批终端操作。Hooks 信任由 Codex 管理。",
                  "Get notified when a task finishes and approve terminal requests from the bell or a device. You manage hook trust in Codex."), off: off, on: on)
        desktop.localize(label("同步桌面端审批与提问", "Sync desktop approvals and questions"),
            label("在 Codex、铃铛或设备上任选一处处理。更改后请重开桌面应用。",
                  "Respond once in Codex, the bell or on a paired device. Reopen the desktop app for changes to take effect."), off: off, on: on)
        voice.localize(label("设备语音回复（试用）", "Device voice replies (preview)"),
            label("用配对设备回复本机原会话。需在设备上开启「显示详情」并使用支持音频的模型。",
                  "Reply to the original chat on this Mac from a paired device. Turn on Show Details on the device and use a model that accepts audio."), off: off, on: on)
        repair.title = label("补全配置", "Install missing hooks")
        check.toolTip = label("查看两项 Hooks 的信任状态、检查来源和下一步。检查不会授权。",
                              "See both hooks, the source of the check and next steps. Checking never grants trust.")
        chooseApp.title = label("选择桌面应用…", "Choose Desktop App…")
    }

    func windowWillClose(_ notification: Notification) { onClose?() }
}
