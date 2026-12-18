import CryptoKit
import AppKit

@main
struct DeviceSetupTest {
    @MainActor static func main() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: root) }
        let marker = root.appendingPathComponent("seen")
        precondition(!GuideStage.autoStart(marker: marker, paired: false, skip: true))
        precondition(GuideStage.autoStart(marker: marker, paired: false, skip: false))
        precondition(!GuideStage.autoStart(marker: marker, paired: false, skip: false))
        let manual = root.appendingPathComponent("opened-during-startup")
        precondition(GuideStage.markShown(manual))
        precondition(!GuideStage.autoStart(marker: manual, paired: false, skip: false))
        let existing = root.appendingPathComponent("existing")
        precondition(!GuideStage.autoStart(marker: existing, paired: true, skip: false))
        precondition(!GuideStage.autoStart(marker: existing, paired: false, skip: false))

        for model in FirmwareBoard.allCases {
            let manifest = try Data(contentsOf: URL(fileURLWithPath: "firmware/release/\(model.folder)/SHA256SUMS"))
            let package = try FirmwarePackage(board: model, root: root, manifest: manifest)
            precondition(!package.ready)
            do {
                try await package.restore { _ in Data("damaged".utf8) }
                fatalError("accepted corrupt data")
            } catch { precondition(!package.ready) }
            try await package.restore { path in
                let data = try Data(contentsOf: URL(fileURLWithPath: path))
                let hash = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
                let revision = String(repeating: "a", count: 40)
                let object = try package.repairPath(path, revision: nil)
                let pinned = try package.repairPath(path, revision: revision)
                precondition(object == "objects/\(hash).bin" && pinned == "releases/\(revision)/\(path)")
                precondition((try? package.repairPath(path, revision: "../")) == nil)
                return data
            }
            precondition(package.ready)
            do {
                try await package.restore { _ in Data() }
                fatalError("replaced working package")
            } catch { precondition(package.ready) }
        }
        let status = WirelessBoardStatus(board: FirmwareBoard.waveshare.rawValue, id: "00112233ABCD",
            transport: "ble", usb: true, bluetooth: true, bluetoothState: "connected", wifiSaved: true,
            needsPairing: nil, batteryPercent: 0, batteryPower: "charging")
        precondition(status.title(english: false) == "微雪 ABCD  ·  低功耗蓝牙  ·  USB 已接入  ·  0%  ·  充电中")
        let passport = WirelessBoardStatus(board: nil, id: "001122334455", transport: "wifi",
            usb: false, bluetooth: true, bluetoothState: "unavailable", wifiSaved: true,
            needsPairing: nil, batteryPercent: 100, batteryPower: "usb-host")
        precondition(passport.title(english: true) == "AI Passport 4455  ·  Backup Wi-Fi  ·  USB attached  ·  100%")
        precondition(GuideStage.resolve(devices: nil, count: 1, elapsed: 100, writing: false, restarting: false) == .connecting)
        print("Guide policy, firmware verification, recovery and device rows passed")
        guard CommandLine.arguments.contains("--appkit") else { return }
        NSApplication.shared.setActivationPolicy(.prohibited)
        print("Espressif USB boards detected", attachedEspressifBoards())
        for english in [true, false] {
            let guide = DeviceGuideController(english: english)
            guide.packageReady = { $0 == .waveshare }
            guide.firmwareTarget = { board in
                board.model == .waveshare ? "0.4.0" : "0.3.33"
            }
            let content = guide.window!.contentView!
            var openedHelp = false
            guide.onHelp = { openedHelp = true }
            let help = content.subviews.compactMap { $0 as? NSButton }.first { $0.bezelStyle == .helpButton }!
            help.performClick(nil)
            precondition(openedHelp && guide.stage == .connecting)
            let picker = content.subviews.compactMap { $0 as? NSPopUpButton }.first!
            var testIDs: [String] = []
            guide.onTest = { id in testIDs.append(id); return testIDs.count == 1 }
            let testButton = content.subviews.compactMap { $0 as? NSButton }.first {
                $0.title == (english ? "Send test notification" : "发送测试通知")
            }!
            let now = Date()
            guide.update(devices: nil, count: 1, writing: false, serviceIssue: "Node.js")
            precondition(guide.action == .retryService && picker.isHidden && testButton.isHidden)
            precondition(content.subviews.compactMap { $0 as? NSTextField }.contains { $0.stringValue == "Node.js" })
            guide.update(devices: [], count: 0, writing: false)
            precondition(guide.stage == .unplugged && guide.action == nil)
            guide.update(devices: [], count: 2, writing: false)
            precondition(guide.stage == .multiple && guide.action == nil)
            func pick(_ index: Int) {
                picker.selectItem(at: index)
                picker.sendAction(picker.action, to: picker.target)
            }
            func detect(_ seconds: Double, _ identity: UInt64) {
                guide.update(devices: [], count: 1, writing: false, now: now.addingTimeInterval(seconds), attachmentID: identity)
            }
            detect(0, 1)
            precondition(guide.stage == .detecting && !picker.isHidden && guide.action == nil)
            pick(1)
            detect(4, 1)
            precondition(picker.indexOfSelectedItem == 1 && guide.action == nil)
            detect(10, 1)
            precondition(guide.stage == .choose && guide.action == .install(.waveshare))
            detect(12, 2)
            precondition(guide.stage == .detecting && picker.indexOfSelectedItem == 0 && guide.action == nil)
            pick(2)
            let late = SetupDevice(id: "ABCDEF001234", board: "unknown", fw: nil, phase: "waiting")
            guide.update(devices: [late], count: 1, writing: false, now: now.addingTimeInterval(14), attachmentID: 2)
            precondition(guide.stage == .waiting && picker.isHidden && guide.action == .pair)
            let pairingButtons = content.subviews.compactMap { $0 as? NSButton }.filter { !$0.isHidden }
            let start = pairingButtons.first { $0.title == (english ? "Start pairing" : "开始配对") }
            precondition(start?.keyEquivalent == "\r" && guide.window?.defaultButtonCell === start?.cell)
            let later = pairingButtons.first { $0.title == (english ? "Set up later" : "稍后设置") }
            precondition(later?.keyEquivalent == "\u{1b}")
            var picked: DeviceGuideController.Action?
            guide.onAction = { picked = $0 }
            start?.performClick(nil)
            precondition(picked == .pair)
            guide.onAction = nil
            detect(16, 2)
            detect(26, 2)
            precondition(guide.stage == .choose && !picker.isHidden && guide.action == nil)
            pick(2)
            precondition(guide.action == .download(.passport))
            guide.downloaded(false, failure: .network(-1001))
            let failure = content.subviews.compactMap { $0 as? NSTextField }.map(\.stringValue).joined()
            precondition(failure.contains("updates.teneva.ai") && failure.contains("-1001"))
            precondition(guide.action == .download(.passport))
            guide.downloaded(true)
            precondition(guide.action == .install(.passport))
            pick(1)
            precondition(guide.action == .install(.waveshare))
            guide.update(devices: [], count: 1, writing: true)
            precondition(guide.stage == .flashing && guide.action == nil)
            guide.flashed()
            precondition(guide.stage == .restarting)
            detect(30, 3)
            detect(42, 3)
            precondition(guide.stage == .reconnect && guide.action == nil && picker.isHidden)
            var old = WirelessBoardStatus(board: FirmwareBoard.passport.rawValue, id: "00112233114C",
                transport: "ble", usb: true, bluetooth: true, bluetoothState: "connected", wifiSaved: false,
                wifiSupported: false, usbUpdateSupported: false, needsPairing: nil, batteryPercent: nil, batteryPower: nil)
            old.fw = "0.3.21"
            let legacy = SetupDevice(id: old.id, board: FirmwareBoard.passport.rawValue, fw: old.fw, phase: "paired")
            guide.update(devices: [legacy], count: 1, writing: false, board: old)
            let labels = content.subviews.compactMap { $0 as? NSTextField }.map(\.stringValue).joined()
            precondition(guide.action == .finish && labels.contains("0.3.21") && !labels.contains("0.3.33"))
            precondition(labels.contains(english ? "USB verification unavailable" : "不支持 USB 验证"))
            precondition(labels.contains(english ? "Firmware found" : "已检测到固件") && !labels.contains("Wi-Fi"))
            var upgrades: [String] = []
            guide.onLegacyUpgrade = { upgrades.append($0.id) }
            old.legacyUpgrade = "bluetooth"
            guide.update(devices: [legacy], count: 1, writing: false, attachmentID: 4, board: old)
            let upgrade = content.subviews.compactMap { $0 as? NSButton }.first {
                $0.title == (english ? "Upgrade firmware…" : "升级旧固件…")
            }!
            precondition(!upgrade.isHidden && !upgrade.isEnabled)
            old.legacyUpgrade = "ready"
            guide.update(devices: [legacy], count: 1, writing: false, attachmentID: 4, board: old)
            precondition(upgrade.isEnabled && !testButton.isHidden)
            upgrade.performClick(nil)
            precondition(upgrades == [old.id])
            guide.downloaded(false, failure: .http(503))
            let legacyFailure = content.subviews.compactMap { $0 as? NSTextField }.map(\.stringValue).joined()
            precondition(legacyFailure.contains("updates.teneva.ai") && legacyFailure.contains("HTTP 503"))
            guide.update(devices: [legacy], count: 2, writing: false, board: old)
            precondition(guide.stage == .multiple && guide.action == nil)
            guide.flashed(migrationID: old.id)
            precondition(guide.stage == .restarting)
            var updated = old
            updated.legacyUpgrade = nil
            updated.usbUpdateSupported = nil
            updated.fw = FirmwareBoard.passport.version
            let rebooted = SetupDevice(id: old.id, board: legacy.board, fw: updated.fw, phase: "paired")
            guide.update(devices: [rebooted], count: 1, writing: false, attachmentID: 5, board: updated)
            precondition(upgrade.isHidden && content.subviews.compactMap { $0 as? NSTextField }.contains {
                $0.stringValue.contains(english ? "Firmware updated" : "固件已升级")
            })
            var online = status
            for model in FirmwareBoard.allCases {
                func check(_ device: SetupDevice, _ text: String, action: DeviceGuideController.Action? = nil) {
                    guide.update(devices: [device], count: 1, writing: false)
                    precondition(guide.action == action)
                    precondition(content.subviews.compactMap { $0 as? NSTextField }.contains {
                        $0.stringValue.contains(text)
                    })
                }
                check(SetupDevice(macCount: 1, pairCode: "007002", id: status.id, board: model.rawValue,
                                  fw: model.version, phase: "confirm"), "007002")
                check(SetupDevice(macCount: 2, standby: true, id: status.id, board: model.rawValue,
                                  fw: model.version, phase: "waiting"), english ? "waiting to switch" : "等待切换")
                check(SetupDevice(macCount: 4, id: status.id, board: model.rawValue,
                                  fw: model.version, phase: "retry"), english ? "Four Macs" : "4 台电脑")
                let token = UUID().uuidString
                let portable = SetupDevice(macCount: 2, keyAttachment: token, hubKeySaved: true,
                                           id: status.id, board: model.rawValue, fw: model.version, phase: "paired")
                var clicked = false
                guide.onHubLogin = { id, attachment in clicked = id == status.id && attachment == token }
                let login = content.subviews.compactMap { $0 as? NSButton }.first { $0.title.contains("Teneva Hub") }!
                guide.update(devices: [portable], count: 1, writing: false)
                precondition(login.isHidden)
                guide.update(devices: [portable], count: 1, writing: false, canSignIn: true)
                precondition(!login.isHidden && login.keyEquivalent.isEmpty && login.frame.maxY <= 132)
                login.performClick(nil)
                precondition(clicked && guide.action == .finish)
                guide.update(devices: [portable], count: 2, writing: false, canSignIn: true)
                precondition(login.isHidden)
            }
            for (version, button) in [("0.3.35", english ? "right button" : "右键"),
                                      ("0.3.36", english ? "middle button" : "中键")] {
                online.fw = version
                let d = SetupDevice(id: status.id, board: FirmwareBoard.waveshare.rawValue, fw: version, phase: "confirm")
                guide.update(devices: [d], count: 1, writing: false, board: online)
                precondition(content.subviews.compactMap { $0 as? NSTextField }.contains { $0.stringValue.contains(button) })
            }
            online.fw = "0.3.35"
            for phase in ["confirm", "retry", "syncing", "paired"] {
                let d = SetupDevice(id: status.id, board: FirmwareBoard.waveshare.rawValue, fw: "0.3.35", phase: phase)
                guide.update(devices: [d], count: 1, writing: false, board: online)
                precondition(guide.action == (phase == "paired" ? .finish : phase == "retry" ? .pair : nil))
                precondition(picker.isHidden)
                precondition(content.subviews.compactMap { $0 as? NSTextField }.contains {
                    $0.stringValue.contains(english ? "Firmware 0.3.35" : "固件 0.3.35") && $0.stringValue.contains("0.4.0") == (phase == "paired")
                })
                let hasPrimary = content.subviews.compactMap { $0 as? NSButton }.contains { !$0.isHidden && $0.keyEquivalent == "\r" }
                precondition(hasPrimary == (phase == "paired" || phase == "retry"))
                precondition((guide.window?.defaultButtonCell != nil) == hasPrimary)
                precondition(testButton.isHidden == (phase != "paired"))
            }
            for attempt in 1...2 {
                testButton.performClick(nil)
                for _ in 0..<50 where !testButton.isEnabled { await Task.yield() }
                precondition(testIDs.count == attempt && testIDs.last == status.id)
                let expected = attempt == 1 ? (english ? "Sent." : "已发送") : (english ? "Could not send" : "未能发送")
                precondition(content.subviews.compactMap { $0 as? NSTextField }.contains { $0.stringValue.contains(expected) })
            }
            guide.update(devices: [], count: 0, writing: false)
            precondition(testButton.isHidden)
            precondition(guide.action == nil && picker.indexOfSelectedItem == 0)
            guide.close()
        }
        print("AppKit guide transitions and controls passed")
    }
}
