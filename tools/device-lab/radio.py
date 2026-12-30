"""Local HCI link. No access to CoreBluetooth, BlueZ or a physical radio."""
import asyncio
import base64
import re
import socket
import threading

from bumble import hci
from bumble.controller import Controller
from bumble.core import AdvertisingData, UUID
from bumble.device import Device, Peer
from bumble.gatt import Characteristic
from bumble.host import Host
from bumble.link import LocalLink
from bumble.transport.tcp_server import open_tcp_server_transport_with_socket


class Peripheral(Controller):
    def on_hci_command_packet(self, command):
        # ESP32 asks about an optional vendor feature. Bumble leaves the command
        # outstanding, which prevents Bluedroid from finishing initialization.
        if command.op_code == 0xfd09:
            self.send_hci_packet(hci.HCI_Command_Complete_Event(
                num_hci_command_packets=1, command_opcode=command.op_code,
                return_parameters=hci.HCI_GenericReturnParameters(data=b'\x01')))
            return
        super().on_hci_command_packet(command)


def advertises(ad, service):
    # Match the service filter used by host/bluetooth/Bridge.swift, even
    # when the virtual radio only has one peripheral in range.
    lists = (AdvertisingData.COMPLETE_LIST_OF_128_BIT_SERVICE_CLASS_UUIDS,
             AdvertisingData.INCOMPLETE_LIST_OF_128_BIT_SERVICE_CLASS_UUIDS)
    return ad.is_connectable and any(service in values for kind in lists for values in ad.data.get_all(kind))


class Radio:
    def __init__(self, lab):
        self.lab = lab
        self.conn = None
        self.loop = asyncio.new_event_loop()
        self.worker = threading.Thread(target=self.loop.run_forever, daemon=True)
        self.worker.start()
        self.port = self.submit(self.start()).result(10)

    def submit(self, task):
        return asyncio.run_coroutine_threadsafe(task, self.loop)

    async def start(self):
        self.writing = asyncio.Lock()
        link = LocalLink()
        sock = socket.socket()
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
        self.transport = await open_tcp_server_transport_with_socket(sock)
        address = '00:11:22:33:44:55'
        peripheral = Peripheral('virtual', host_source=self.transport.source, host_sink=self.transport.sink,
                                link=link, public_address=address)
        peripheral.random_address = hci.Address(address, hci.Address.PUBLIC_DEVICE_ADDRESS)
        central = Controller('lab', link=link, public_address='AA:00:00:00:00:11')
        host = Host()
        host.controller = central
        central.host = host
        self.device = Device(name='Lab', host=host)
        await self.device.power_on()
        return port

    async def connect(self, device_id):
        if not re.fullmatch(r'[0-9a-fA-F]{12}', device_id):
            raise ValueError('Invalid enrolled BLE device ID')
        target = UUID('B623A0C0-5E48-46D3-BA39-' + device_id)
        seen = self.loop.create_future()

        def found(ad):
            if not seen.done() and advertises(ad, target):
                seen.set_result(ad.address)

        self.device.on('advertisement', found)
        try:
            await self.device.start_scanning()
            addr = await asyncio.wait_for(seen, 5)
        except asyncio.TimeoutError as exc:
            raise RuntimeError('No connectable BLE advertisement for the enrolled service UUID') from exc
        finally:
            self.device.remove_listener('advertisement', found)
            await self.device.stop_scanning()
        self.conn = await self.device.connect(addr, timeout=5)
        self.conn.on('disconnection', self.disconnected)
        peer = Peer(self.conn)
        self.mtu = await peer.request_mtu(185)
        await peer.discover_services()
        service, = [s for s in peer.services if s.uuid == target]
        await service.discover_characteristics()
        chars = {str(c.uuid): c for c in service.characteristics}
        self.rx = chars['B623A0C1-5E48-46D3-BA39-000000000000']
        tx = chars['B623A0C2-5E48-46D3-BA39-000000000000']
        if not (self.rx.properties & Characteristic.Properties.WRITE and
                tx.properties & Characteristic.Properties.NOTIFY):
            raise RuntimeError('Missing acknowledged RX writes or TX notifications')
        await tx.subscribe(lambda packet: self.lab.send_host('packet', data=base64.b64encode(packet).decode()))
        self.write_limit = min(180, self.mtu - 3)
        self.lab.log('gatt', state='subscribed', mtu=self.mtu, matchedService=True, writeLimit=self.write_limit)

    def disconnected(self, reason):
        self.conn = None
        self.lab.log('gatt', state='disconnected', reason=int(reason))
        self.lab.send_host('lost')

    async def write(self, encoded):
        async with self.writing:
            data = base64.b64decode(encoded)
            for pos in range(0, len(data), self.write_limit):
                await self.rx.write_value(data[pos:pos + self.write_limit], with_response=True)

    async def shutdown(self):
        self.transport.server.close()
        await self.transport.server.wait_closed()
        await self.transport.close()
        for task in asyncio.all_tasks():
            if task is not asyncio.current_task():
                task.cancel()

    def close(self):
        try:
            self.submit(self.shutdown()).result(3)
        finally:
            self.loop.call_soon_threadsafe(self.loop.stop)
            self.worker.join(3)
            self.loop.close()
