import CoreBluetooth
import Foundation

private let rxID = CBUUID(string: "B623A0C1-5E48-46D3-BA39-000000000000")
private let txID = CBUUID(string: "B623A0C2-5E48-46D3-BA39-000000000000")

final class Bridge: NSObject, CBCentralManagerDelegate, CBPeripheralDelegate {
    private let service: CBUUID
    private var central: CBCentralManager!
    private var device: CBPeripheral?
    private var rx: CBCharacteristic?
    private var input = Data()
    private var awaitingWrite = false
    private var connected = false

    private let output: (String?, Data?, Bool) -> Void
    private var stopped = false

    init(deviceID: String, output: @escaping (String?, Data?, Bool) -> Void) {
        self.output = output
        service = CBUUID(string: "B623A0C0-5E48-46D3-BA39-" + deviceID)
        super.init()
        central = CBCentralManager(delegate: self, queue: .main, options: [CBCentralManagerOptionShowPowerAlertKey: false])
    }

    private func status(_ message: String) {
        if !stopped { output(message, nil, false) }
    }

    func close() {
        guard !stopped else { return }
        stopped = true
        central.delegate = nil
        device?.delegate = nil
        if central.state == .poweredOn {
            central.stopScan()
            if let device { central.cancelPeripheralConnection(device) }
        }
        device = nil
    }

    private func fail(_ message: String) {
        guard !stopped else { return }
        close()
        output(message, nil, true)
    }

    func centralManagerDidUpdateState(_ central: CBCentralManager) {
        switch central.state {
        case .poweredOn:
            status("scanning")
            central.scanForPeripherals(withServices: [service])
        case .poweredOff:
            if device != nil { return fail("bluetooth-off") }
            status("bluetooth-off")
        case .unauthorized: fail("bluetooth-permission")
        case .unsupported: fail("bluetooth-unavailable")
        case .resetting: fail("bluetooth-resetting")
        case .unknown: break
        @unknown default: fail("bluetooth-unavailable")
        }
    }

    func centralManager(_ central: CBCentralManager, didDiscover peripheral: CBPeripheral,
                        advertisementData: [String: Any], rssi RSSI: NSNumber) {
        guard !stopped, device == nil else { return }
        device = peripheral
        central.stopScan()
        status("connecting")
        central.connect(peripheral)
        DispatchQueue.main.asyncAfter(deadline: .now() + 10) { [weak self] in
            if let self, !self.connected { self.fail("gatt-timeout") }
        }
    }

    func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
        guard !stopped else { return }
        peripheral.delegate = self
        peripheral.discoverServices([service])
    }

    func centralManager(_ central: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: Error?) {
        fail("connect-failed")
    }

    func centralManager(_ central: CBCentralManager, didDisconnectPeripheral peripheral: CBPeripheral, error: Error?) {
        fail("disconnected")
    }

    func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: Error?) {
        guard error == nil, let target = peripheral.services?.first(where: { $0.uuid == service }) else {
            return fail("service-unavailable")
        }
        peripheral.discoverCharacteristics([rxID, txID], for: target)
    }

    func peripheral(_ peripheral: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
        guard error == nil, let rx = service.characteristics?.first(where: { $0.uuid == rxID }),
              let tx = service.characteristics?.first(where: { $0.uuid == txID }) else {
            return fail("characteristic-unavailable")
        }
        self.rx = rx
        peripheral.setNotifyValue(true, for: tx)
    }

    func peripheral(_ peripheral: CBPeripheral, didUpdateNotificationStateFor characteristic: CBCharacteristic, error: Error?) {
        guard error == nil, characteristic.isNotifying else { return fail("subscribe-failed") }
        connected = true
        status("ready")
    }

    func peripheral(_ peripheral: CBPeripheral, didUpdateValueFor characteristic: CBCharacteristic, error: Error?) {
        guard error == nil, let bytes = characteristic.value else { return fail("read-failed") }
        if !stopped { output(nil, bytes, false) }
    }

    func write(_ bytes: Data) {
        guard !stopped else { return }
        guard connected, input.count + bytes.count <= 65_536 else { return fail("write-overflow") }
        input.append(bytes)
        pumpWrite()
    }

    private func pumpWrite() {
        guard !awaitingWrite, !input.isEmpty, let device, let rx else { return }
        // The no-response limit is CoreBluetooth's single ATT packet size. Use it
        // for acknowledged writes as well to avoid ATT prepare/execute writes.
        let size = min(input.count, 180, device.maximumWriteValueLength(for: .withoutResponse))
        awaitingWrite = true
        device.writeValue(input.prefix(size), for: rx, type: .withResponse)
        input.removeFirst(size)
    }

    func peripheral(_ peripheral: CBPeripheral, didWriteValueFor characteristic: CBCharacteristic, error: Error?) {
        guard error == nil else { return fail("write-failed") }
        awaitingWrite = false
        pumpWrite()
    }
}


private func validDevice(_ id: String) -> Bool {
    id.utf8.count == 12 && id.allSatisfy { $0.isHexDigit }
}

// Each connection has its own channel, including after reconnecting to
// the same board. Only the local pipe uses this envelope. BLE is unchanged.
private struct Command: Decodable {
    let op: String
    let channel: Int
    var id: String?
    var data: Data?
    var enabled: Bool?
}

private struct Event: Encodable {
    let channel: Int
    var status: String?
    var data: Data?
    var closed = false
}

private final class Helper {
    private var bridges: [Int: Bridge] = [:]
    private var activity: NSObjectProtocol?
    private let encoder = JSONEncoder()

    private func send(_ event: Event) {
        guard var data = try? encoder.encode(event) else { exit(2) }
        data.append(0x0A)
        FileHandle.standardOutput.write(data)
    }

    func receive(_ command: Command) {
        let channel = command.channel
        switch command.op {
        case "power":
            guard let enabled = command.enabled else { exit(2) }
            if enabled && activity == nil {
                activity = ProcessInfo.processInfo.beginActivity(options: .idleSystemSleepDisabled,
                                                                reason: "SmartReminder")
            } else if !enabled, let token = activity {
                ProcessInfo.processInfo.endActivity(token)
                activity = nil
            }
            send(Event(channel: channel, status: activity == nil ? "idle" : "awake"))
        case "open":
            guard channel > 0, bridges[channel] == nil, let id = command.id, validDevice(id) else {
                send(Event(channel: channel, status: "invalid-device", closed: true))
                return
            }
            bridges[channel] = Bridge(deviceID: id) { [weak self] status, bytes, closed in
                if closed { self?.bridges.removeValue(forKey: channel) }
                self?.send(Event(channel: channel, status: status, data: bytes, closed: closed))
            }
        case "close": bridges.removeValue(forKey: channel)?.close()
        case "write":
            // The daemon can already have sent the next frame when a
            // disconnect was reported. Never redirect it to another channel.
            if let bytes = command.data { bridges[channel]?.write(bytes) }
        default: exit(2)
        }
    }
}

guard CommandLine.arguments.count == 2 else { exit(2) }
let argument = CommandLine.arguments[1]
if argument == "--shared" {
    let helper = Helper()
    // No CoreBluetooth manager is created until the first paired device
    // connects. Sleep prevention alone must never prompt for Bluetooth.
    DispatchQueue.global().async {
        let decoder = JSONDecoder()
        while let line = readLine() {
            guard line.utf8.count <= 100_000,
                  let command = try? decoder.decode(Command.self, from: Data(line.utf8)) else { exit(2) }
            DispatchQueue.main.sync { helper.receive(command) }
        }
        // EOF also releases the power assertion if the owner crashed.
        exit(0)
    }
    dispatchMain()
}

// An old daemon can still be using the original single-board byte stream
// during an update. Keep that invocation working through the compatibility link.
guard validDevice(argument) else { exit(2) }
let bridge = Bridge(deviceID: argument) { status, bytes, closed in
    if let status { FileHandle.standardError.write(Data((status + "\n").utf8)) }
    if let bytes { FileHandle.standardOutput.write(bytes) }
    if closed { exit(1) }
}
FileHandle.standardInput.readabilityHandler = { handle in
    let bytes = handle.availableData
    if bytes.isEmpty { exit(0) }
    DispatchQueue.main.async { bridge.write(bytes) }
}
withExtendedLifetime(bridge) { dispatchMain() }
