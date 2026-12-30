import AppKit
import Carbon.HIToolbox
import SwiftUI

enum InboxPane { case list, detail }

// This marker sits inside the reader's scroll view. Only page the message,
// even when it contains an image or a second scroll view for a long title.
struct InboxScrollAnchor: NSViewRepresentable {
    final class Anchor: NSView {
        override func hitTest(_ point: NSPoint) -> NSView? { nil }
        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            (window as? InboxWindow)?.detailAnchor = self
        }
    }

    func makeNSView(context: Context) -> Anchor { Anchor() }
    func updateNSView(_ nsView: Anchor, context: Context) {}
}

// Route keys at this window, without a global monitor. The same window hosts
// Settings, Help and setup pages, which keep their own responder chains.
final class InboxWindow: NSWindow {
    weak var model: DesktopInboxModel?
    weak var owner: DesktopInboxController?
    weak var detailAnchor: NSView?

    var acceptsInboxKeys: Bool {
        isVisible && !isMiniaturized && owner?.isShowingInbox() == true && attachedSheet == nil && NSApp.modalWindow == nil
    }

    var listFocused: Bool {
        acceptsInboxKeys && model?.pane == .list && !(firstResponder is NSTextView)
    }

    override func miniaturize(_ sender: Any?) {
        // A minimized window tile would appear beside the app's Dock icon.
        if let minimize = owner?.onMinimize { minimize() }
        else { super.miniaturize(sender) }
    }

    func focusPane(_ pane: InboxPane, keyboard: Bool = true) {
        guard let model, makeFirstResponder(nil) else { return }
        model.pane = pane
        model.showPaneFocus = keyboard
    }

    private func cycle(backwards: Bool, editor: NSTextView?, model: DesktopInboxModel) {
        let detail = model.selected != nil || model.selectedKeys.count > 1
        let reply = model.canFocusTextReply
        if let editor, editor.isEditable {
            if !editor.isFieldEditor && backwards { focusPane(.detail) }
            else { focusPane(.list) }
        } else if !detail {
            focusPane(.list)
        } else if model.pane == .list {
            if backwards && reply { model.focusReply() }
            else { focusPane(.detail) }
        } else if !backwards && reply {
            model.focusReply()
        } else {
            focusPane(.list)
        }
    }

    private func pageDetail(backwards: Bool) {
        guard let anchor = detailAnchor, anchor.window === self, let scroll = anchor.enclosingScrollView else { return }
        let clip = scroll.contentView
        var bounds = clip.bounds
        let forward: CGFloat = clip.isFlipped ? 1 : -1
        bounds.origin.y += (backwards ? -forward : forward) * max(1, bounds.height - 30)
        clip.scroll(to: clip.constrainBoundsRect(bounds).origin)
        scroll.reflectScrolledClipView(clip)
    }

    @objc func copy(_ sender: Any?) {
        guard listFocused, let model, let target = model.selectionTargets else { return }
        model.copyNotifications(target.cards)
    }

    override func selectAll(_ sender: Any?) {
        guard listFocused else { super.selectAll(sender); return }
        model?.selectAllNotifications()
    }

    override func validateMenuItem(_ item: NSMenuItem) -> Bool {
        switch item.action {
        case #selector(copy(_:)): return listFocused && model?.selectionTargets != nil
        case #selector(selectAll(_:)):
            return listFocused && model?.status?.batchActions == true && model?.orderedCards.contains { !$0.isRequest } == true
        default: return super.validateMenuItem(item)
        }
    }

    override func sendEvent(_ event: NSEvent) {
        if event.type == .keyDown, handleKey(event) { return }
        if event.type == .leftMouseDown || event.type == .rightMouseDown, acceptsInboxKeys, let model {
            let point = event.locationInWindow
            // SwiftUI can keep a TextEditor as first responder after clicking
            // static text. Explicitly leave it before routing any further keys.
            if let editor = firstResponder as? NSTextView, editor.isEditable {
                let field: NSView = editor.enclosingScrollView ?? editor
                if !field.convert(field.bounds, to: nil).contains(point) { makeFirstResponder(nil) }
            }
            if model.showPaneFocus { model.showPaneFocus = false }
            if let scroll = detailAnchor?.enclosingScrollView, scroll.window === self {
                let pane: InboxPane = point.x < scroll.convert(scroll.bounds, to: nil).minX ? .list : .detail
                if pane != model.pane { model.pane = pane }
            }
        }
        super.sendEvent(event)
    }

    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        if event.type == .keyDown, handleKey(event) { return true }
        return super.performKeyEquivalent(with: event)
    }

    private func handleKey(_ event: NSEvent) -> Bool {
        guard let model, attachedSheet == nil, NSApp.modalWindow == nil else { return false }
        let flags = event.modifierFlags.intersection([.command, .option, .shift, .control])
        let key = event.charactersIgnoringModifiers?.lowercased() ?? ""
        let editor = firstResponder as? NSTextView
        let code = Int(event.keyCode)
        let enter = code == kVK_Return || code == kVK_ANSI_KeypadEnter
        // Also support standard commands while the app changes Dock visibility.
        if flags == .command {
            if key == "w" {
                if let closePage = owner?.onClosePage { closePage() } else { performClose(nil) }
                return true
            }
            if key == "f" {
                if let search = owner?.onSearch { search() } else { model.findRequest += 1 }
                return true
            }
            if let editor {
                switch key {
                case "a": editor.selectAll(nil); return true
                case "c": editor.copy(nil); return true
                case "x": editor.cut(nil); return true
                case "v": editor.pasteAsPlainText(nil); return true
                case "z": editor.undoManager?.undo(); return true
                default: break
                }
            }
        }
        if flags == [.command, .shift], key == "z", let editor {
            editor.undoManager?.redo()
            return true
        }
        guard acceptsInboxKeys else { return false }

        if flags == .command && enter {
            // TextField uses the shared field editor. Only an active TextEditor
            // bound to this exact card may send. Never submit an option, a
            // permission decision, a stale editor or uncommitted IME text.
            guard !event.isARepeat, let editor, editor.window === self, !editor.isFieldEditor,
                  editor.isEditable, !editor.hasMarkedText(), model.canCompose,
                  let card = model.selected, model.focusedReplyKey == card.key,
                  model.choice(card) == nil, model.draft(card) == editor.string else { return true }
            model.send(card)
            return true
        }

        if editor?.hasMarkedText() == true { return false }
        if flags == .command, let filter = DesktopInboxModel.Filter.allCases.first(where: { $0.shortcut == key }) {
            model.filter = filter
            return true
        }
        if flags == .command || flags == [.command, .shift] {
            if key == "+" || key == "=" { model.resizeDetail(by: 1); return true }
            if flags == .command, key == "-" || key == "0" {
                model.resizeDetail(by: key == "-" ? -1 : 0)
                return true
            }
        }
        if code == kVK_Tab, flags == [] || flags == .shift {
            cycle(backwards: flags == .shift, editor: editor, model: model)
            return true
        }
        if code == kVK_Escape && flags.isEmpty {
            if let editor {
                if editor.isFieldEditor && !model.query.isEmpty { model.query = "" }
                focusPane(.list)
            } else if model.pane == .detail {
                focusPane(.list)
            } else {
                model.cancelSelection()
            }
            return true
        }

        // Native text editing, selection and navigation always win in fields.
        guard editor?.isEditable != true else { return false }
        if code == kVK_Space, flags == [] || flags == .shift {
            pageDetail(backwards: flags == .shift)
            return true
        }
        if enter && flags.isEmpty {
            if !event.isARepeat && model.canFocusTextReply { model.focusReply() }
            return true
        }
        guard listFocused else { return false }
        switch code {
        case kVK_UpArrow, kVK_DownArrow:
            guard flags.isEmpty || flags == .shift || flags == .command else { return false }
            model.moveSelection(down: code == kVK_DownArrow, edge: flags == .command, extending: flags == .shift)
        case kVK_LeftArrow, kVK_RightArrow:
            guard flags.isEmpty, model.groupByProject else { return false }
            model.foldProject(code == kVK_LeftArrow)
        case kVK_Delete, kVK_ForwardDelete:
            guard flags.isEmpty else { return false }
            if !event.isARepeat, let target = model.selectionTargets { model.perform(.delete, on: target.cards) }
        default:
            if flags == .command && key == "a" { selectAll(nil) }
            else if flags == .command && key == "c" { copy(nil) }
            else if key == "t", flags == .command || flags == [.command, .shift] {
                if !event.isARepeat, let target = model.selectionTargets {
                    model.perform(flags.contains(.shift) ? .unread : .read, on: target.cards)
                }
            } else { return false }
        }
        return true
    }
}
