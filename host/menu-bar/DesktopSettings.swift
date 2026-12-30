import AppKit
import SwiftUI

/// The status menu and the Settings page use the same targets, values and
/// availability. The form never writes preferences or invokes a service itself.
@MainActor
final class DesktopSettingsController: NSWindowController, NSWindowDelegate {
    enum Option: Hashable {
        case language, retention, voice, codex, login, dock, sleep, updates, test
    }

    private struct Row: Equatable {
        let title: String
        let enabled: Bool
        let state: NSControl.StateValue
        let choices: [String]
        let selected: Int

        init(_ item: NSMenuItem) {
            title = item.title
            state = item.state
            let options = item.submenu?.items ?? []
            enabled = item.isEnabled && (options.isEmpty || options.contains(where: \.isEnabled))
            choices = options.map(\.title)
            selected = options.firstIndex { $0.state == .on } ?? 0
        }
    }

    @MainActor private final class Model: ObservableObject {
        @Published var english = true
        @Published var rows: [Option: Row] = [:]
        var commands: [Option: NSMenuItem] = [:]

        func perform(_ key: Option, selection: Int? = nil) {
            guard var item = commands[key], item.isEnabled else { return }
            if let selection {
                guard let choices = item.submenu?.items, choices.indices.contains(selection) else { return }
                item = choices[selection]
            }
            guard item.isEnabled, let action = item.action, let target = item.target else { return }
            NSApp.sendAction(action, to: target, from: item)
        }
    }

    private let model = Model()
    var onClose: (() -> Void)?

    init() {
        let panel = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 620, height: 520),
                             styleMask: [.titled, .closable], backing: .buffered, defer: false)
        super.init(window: panel)
        panel.isReleasedWhenClosed = false
        panel.delegate = self
        panel.contentView = NSHostingView(rootView: SettingsView(model: model))
    }

    required init?(coder: NSCoder) { fatalError() }

    func update(english: Bool, commands: [Option: NSMenuItem]) {
        window?.title = english ? "Settings" : "设置"
        model.commands = commands
        let rows = commands.mapValues(Row.init)
        if model.english != english { model.english = english }
        if model.rows != rows { model.rows = rows }
    }

    func windowWillClose(_ notification: Notification) {
        model.commands.removeAll()
        onClose?()
    }

    @MainActor private struct SettingsView: View {
        @ObservedObject var model: Model
        private func label(_ zh: String, _ en: String) -> String { model.english ? en : zh }

        var body: some View {
            Form {
                Section(label("通用", "General")) {
                    option(.language)
                    option(.login)
                    option(.dock)
                    option(.sleep)
                    option(.updates)
                }
                Section(label("通知与回复", "Notifications and Replies")) {
                    option(.retention)
                    option(.codex)
                    option(.voice)
                    option(.test)
                }
            }
            .formStyle(.grouped)
            .frame(maxWidth: 620)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Color(nsColor: .windowBackgroundColor))
            .environment(\.locale, Locale(identifier: model.english ? "en" : "zh-Hans"))
        }

        @ViewBuilder private func option(_ key: Option) -> some View {
            if let row = model.rows[key] {
                Group {
                    if !row.choices.isEmpty {
                        Picker(row.title, selection: Binding(get: { row.selected }, set: { index in
                            if index != row.selected { model.perform(key, selection: index) }
                        })) {
                            ForEach(row.choices.indices, id: \.self) { index in Text(row.choices[index]).tag(index) }
                        }
                    } else if key == .codex {
                        LabeledContent(label("任务通知、审批与桌面同步", "Task notifications, approvals and desktop sync")) {
                            Button(row.title) { model.perform(key) }
                        }
                    } else if key == .test {
                        HStack {
                            Text(label("仅发送到本机和本机连接的设备", "Only this Mac and its connected devices"))
                                .foregroundStyle(.secondary).font(.callout)
                            Spacer()
                            Button(row.title) { model.perform(key) }
                        }
                    } else if key == .login && row.state == .mixed {
                        LabeledContent(row.title) {
                            Button(label("打开系统设置…", "Open System Settings…")) { model.perform(key) }
                        }
                    } else {
                        Toggle(isOn: Binding(get: { row.state != .off }, set: { value in
                            if value != (row.state != .off) { model.perform(key) }
                        })) {
                            VStack(alignment: .leading, spacing: 3) {
                                Text(row.title)
                                if key == .voice {
                                    Text(label("允许配对设备向本机的 Codex 原会话发送语音回复。", "Allow paired devices to send voice replies to the original Codex chat on this Mac."))
                                        .font(.caption).foregroundStyle(.secondary)
                                } else if key == .sleep && row.state == .mixed {
                                    Text(label("已启用，暂未生效", "Enabled but currently inactive"))
                                        .font(.caption).foregroundStyle(.secondary)
                                }
                            }
                        }.toggleStyle(.switch)
                    }
                }.disabled(!row.enabled)
            }
        }
    }
}
