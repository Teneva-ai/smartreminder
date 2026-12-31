"""USB test image driver. Same byte protocol on virtual USB and a dedicated serial bench."""
from array import array
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import struct
import threading
import time
import zlib

from build import BLE_STREAM, CACHE, PHYSICAL, assisted
from screen import Screen


def radio_id(ident):
    if not re.fullmatch('[0-9a-f]{12}', ident):
        raise ValueError('Missing USB chip identity')
    return f'{(int(ident, 16) | 2) ^ 0x8000:012x}'


def usb_identity(path):
    """Enumerate without opening. ESP32 USB-JTAG exposes its base MAC in wire order."""
    from serial.tools.list_ports import comports
    callout = path.replace('/dev/tty.', '/dev/cu.')
    entries = [p for p in comports() if p.device == callout and (p.vid, p.pid) == (0x303a, 0x1001)]
    if len(entries) != 1 or not re.fullmatch(r'(?:[0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}', entries[0].serial_number or ''):
        raise ValueError('Expected one identifiable Espressif USB-JTAG device at the named port')
    return bytes.fromhex(entries[0].serial_number.replace(':', ''))[::-1].hex()


def active_trial():
    return CACHE / 'backups' / 'active.json'


def trial_target(pid, board, port, ident, firmware):
    return dict(pid=pid, board=board, port=port.replace('/dev/tty.', '/dev/cu.'),
                chip=hashlib.sha256(ident.encode()).hexdigest(), firmware=firmware)


def check_trial_target(board, port, ident, firmware):
    """Bind a separate viewer or suite to the programmer's verified USB target."""
    try:
        owner = (Path.home() / '.agentreminder/firmware-update.pid').read_text().strip()
    except FileNotFoundError:
        owner = ''
    marker = active_trial()
    if not owner and not marker.exists():
        return  # Standalone, already provisioned bench.
    if not owner.isdecimal() or int(owner) <= 0 or not marker.is_file() or (
            json.loads(marker.read_text()) != trial_target(int(owner), board, port, ident, firmware)):
        raise RuntimeError('Active firmware update or wrong temporary test target')
    os.kill(int(owner), 0)  # A stale marker never authorizes a session.


class Receiver(Screen):
    def __init__(self, board, log):
        super().__init__(board)
        self.board, self.log = board, log
        self.cookie = self.rect = self.coverage = self.error = None
        self.buffer = Screen(board)  # Host-side assembly. Publish only complete LVGL refreshes.
        self.wait_sync = True
        self.sync_cookie = None
        self.last_beacon = None
        self.valid = self.pressed = False
        self.sequence = self.frames = self.strips = self.releases = 0
        self.full_strip = None
        self.total_bytes = self.strip_us = self.raw_bytes = 0
        self.min_heap = None
        self.expected_usb = None
        self.identity = None
        self.ble_only = False
        self.restarting = None
        self.drops = self.arms = self.received = 0
        self.title_only = False
        self.published = self.idle_frame = self.version

    def title_strip(self, x, y, w, h, width):
        # The unpaired board name scrolls in a narrow band. No keys, prompts
        # or menu actions are in this band on the idle page.
        if self.board == 'wave':
            return 134 <= x and x + w <= 182 and 108 <= y and y + h <= 464
        return width == 240 and 8 <= x and x + w <= 118 and 96 <= y and y + h <= 118

    def consume(self, line):
        with self.lock:
            try:
                self.decode(line)
            except (ValueError, IndexError, struct.error) as exc:
                self.error = f'Bad USB stream at sequence {self.sequence}: {exc}'
                self.log('stream-error', error=self.error)
                self.valid = False
                self.rect = None
                self.version += 1

    def expire(self):
        with self.lock:
            if self.last_beacon is not None and time.monotonic() - self.last_beacon > 6:
                self.valid, self.wait_sync = False, True
                self.last_beacon = self.cookie = None
                self.error = 'USB test beacon expired. Request sync.'
                self.log('stream-error', error=self.error)
                self.version += 1

    def request_sync(self):
        with self.lock:
            self.valid, self.wait_sync = False, True
            self.sync_cookie, self.error = self.cookie, None

    def decode(self, line):
        parts = line.split()
        if not parts or parts[0] != '@SR1':
            raise ValueError('wrong USB prefix')
        if parts[1] == 'id':
            identity = tuple(v.lower() for v in parts[5:])
            if (len(parts) not in (5, 7) or parts[2] != self.board or not re.fullmatch('[0-9a-f]{16}', parts[3])
                    or not re.fullmatch('[0-9]{1,10}', parts[4])
                    or (self.expected_usb is not None and self.expected_usb != identity)):
                self.cookie = self.last_beacon = None
                self.wait_sync = True
                raise ValueError('wrong test device')
            tail = int(parts[4])
            self.last_beacon = time.monotonic()
            if self.cookie != parts[3]:
                self.identity = identity[0] if identity else None
                self.ble_only = False
                self.cookie = parts[3]
                self.valid, self.wait_sync, self.sequence = False, True, 0
                self.sync_cookie = None
                self.version += 1
                self.log('lab-boot', model=self.board, boot=hashlib.sha256(self.cookie.encode()).hexdigest(),
                         elf=identity[1] if identity else None)
            elif not self.wait_sync and tail != self.sequence and not self.error:
                raise ValueError('missing tail, request sync')
            return
        if not self.cookie or (self.wait_sync and self.sync_cookie != self.cookie):
            return
        seq, tag, values = int(parts[1]), parts[2], parts[3:]
        if tag == 'sync':
            if seq != 1 or not self.wait_sync or self.sync_cookie != self.cookie:
                raise ValueError('unexpected sync')
            self.sync_cookie = None
            self.sequence, self.valid, self.error, self.wait_sync = 0, False, None, False
            self.full_strip = None
            self.rect = self.coverage = None
            self.pressed = False
            self.raw_bytes = self.total_bytes = self.strip_us = 0
        if self.error or self.wait_sync:
            return
        if seq != self.sequence + 1:
            raise ValueError('sequence gap, request sync')
        self.sequence = seq
        self.total_bytes += len(line) + 1
        if tag in ('sync', 'lit'):
            if values not in (['0'], ['1']):
                raise ValueError('invalid panel power')
            self.power(values[0] == '1')
            if self.expected_usb:
                self.log('usb-power', lit=self.lit)
        elif tag == 'ble-only' and not values:
            self.ble_only = True
            self.arms += 1
            self.log('ble-only')
        elif tag == 'ble-down' and not values:
            self.drops += 1
            self.log('ble-down')
        elif tag == 'ble-mtu' and len(values) == 1 and 23 <= int(values[0]) <= 185:
            self.log('ble-mtu', mtu=int(values[0]))
        elif tag == 'ble-rx' and len(values) == 2 and values[0] in (
                'hello', 'approval', 'notify', 'resolved', 'ping', 'read', 'cancel', 'dismiss'):
            if not self.ble_only:
                raise ValueError('Radio message before USB lock')
            if not re.fullmatch('[0-9a-f-]{36}' if values[0] not in ('hello', 'ping') else '-', values[1]):
                raise ValueError('Invalid radio receipt')
            self.log('ble-rx', t=values[0], id=None if values[1] == '-' else values[1])
            self.received += 1
        elif tag == 'restarting' and values in (['0'], ['1']):
            self.restarting = values == ['1']
            self.log('restarting', clearedLab=self.restarting)
        elif tag == 'rect':
            if self.rect:
                raise ValueError('unterminated strip')
            x, y, w, h, width, height, crc = map(int, values)
            sizes = ((480, 480),) if self.board == 'wave' else ((240, 320), (320, 240))
            if ((width, height) not in sizes or not (0 <= x < x + w <= width and 0 <= y < y + h <= height)
                    or w * h > (7680 if self.board == 'wave' else 3840)):
                raise ValueError('strip outside panel or draw buffer')
            if self.buffer.size != (width, height):
                self.buffer.resize((width, height))
                self.valid, self.coverage = False, None
            if not self.valid and self.coverage is None:
                self.coverage = bytearray(width * height)
            if not self.raw_bytes:
                self.title_only = self.valid and self.lit
            self.title_only &= self.title_strip(x, y, w, h, width)
            self.rect = x, y, w, h, crc
            self.data = bytearray()
        elif tag == 'data' and self.rect:
            if len(values) != 1 or len(values[0]) > 512:
                raise ValueError('overlong run packet')
            payload = base64.b64decode(values[0], validate=True)
            if not payload or len(payload) % 4:
                raise ValueError(f'incomplete RGB565 run packet ({len(payload)} bytes), request sync')
            for count, word in struct.iter_unpack('<H2s', payload):
                if not count or len(self.data) + 2 * count > self.rect[2] * self.rect[3] * 2:
                    raise ValueError('invalid run length')
                self.data.extend(word * count)
        elif tag == 'end' and self.rect:
            x, y, w, h, crc = self.rect
            if len(self.data) != w * h * 2 or zlib.crc32(self.data) != crc:
                raise ValueError('short strip or CRC mismatch')
            words = array('H', self.data)
            words.byteswap()
            self.buffer.region(x, y, w, h, words.tobytes())
            if self.coverage is not None:
                for row in range(y, y + h):
                    start = row * self.buffer.size[0] + x
                    self.coverage[start:start+w] = b'\1' * w
            self.rect = None
            last, elapsed, heap = map(int, values)
            if last not in (0, 1) or min(elapsed, heap) < 0:
                raise ValueError('invalid strip metadata')
            self.strips += 1
            self.raw_bytes += len(self.data)
            self.strip_us += elapsed
            self.min_heap = min(heap, self.min_heap or heap)
            if last:
                if self.coverage is not None and not all(self.coverage):
                    raise ValueError('incomplete sync, request sync')
                if self.coverage is not None and self.full_strip is None:
                    self.full_strip = self.strips
                self.pixels = self.buffer.pixels.copy()
                self.size = self.buffer.size
                if not self.title_only or self.published != self.version:
                    self.idle_frame = self.version + 1
                self.version += 1
                self.published = self.version
                self.frames += 1
                physical = dict(rgb565=hashlib.sha256(self.pixels).hexdigest()) if self.expected_usb else {}
                self.log('usb-frame', frame=self.frames, raw=self.raw_bytes, encoded=self.total_bytes,
                         stripUs=self.strip_us, minHeap=self.min_heap, **physical)
                self.raw_bytes = self.total_bytes = self.strip_us = 0
                # Hashing the real frame releases the GIL. Publish readiness
                # only after the frame record, before sync can log a restart.
                self.coverage, self.valid = None, True
        elif tag == 'down' and not self.pressed:
            self.pressed = True
        elif tag == 'up' and self.pressed:
            samples, duration = map(int, values)
            if samples <= 0 or duration <= 0:
                raise ValueError('unobserved input')
            self.log('contact', samples=samples, durationMs=duration)
            self.duration = duration
            self.pressed = False
            self.releases += 1
        elif tag in ('missed', 'rejected'):
            raise ValueError('firmware did not sample the gesture')
        else:
            raise ValueError('unexpected test frame')


class SerialBench:
    """Only an explicitly named serial port. No auto-probe, flashing, DTR reset or modem commands."""
    def __init__(self, lab, path):
        self.lab = lab
        self.path = path
        self.port = None
        self.started = time.monotonic()
        self.reset_deadline = 0

    @property
    def ms(self):
        return int(1000 * (time.monotonic() - self.started))

    def start(self):
        if self.lab.backend in PHYSICAL:
            self.ident = usb_identity(self.path)
            self.lab.device.screen.expected_usb = (self.ident, self.lab.expected_elf)
        self.open_port()
        self.lab.worker(self.read)

    def open_port(self):
        import serial
        if self.lab.backend in PHYSICAL:
            check_trial_target(self.lab.board, self.path, self.ident, self.lab.firmware)
        if not stat.S_ISCHR(os.lstat(self.path).st_mode):
            raise ValueError('Expected a serial character device')
        self.port = serial.Serial(port=None, baudrate=115200, timeout=.25, write_timeout=1, exclusive=True)
        self.port.dtr = self.port.rts = False
        self.port.port = self.path
        self.port.open()
        if self.lab.backend in PHYSICAL:
            if usb_identity(self.path) != self.ident:
                self.close()
                raise RuntimeError('USB device changed during open')
            self.lab.log('usb-port', vid=0x303a, pid=0x1001, matched=True)

    def reopen(self):
        # Only an expected ESP.restart may cause a temporary USB removal.
        # Never follow the first serial device to reappear.
        import serial
        self.close()
        while time.monotonic() < self.reset_deadline and not self.lab.closing:
            time.sleep(.2)
            try:
                ident = usb_identity(self.path)
            except ValueError:
                continue
            if ident != self.ident:
                raise RuntimeError('Another device appeared during USB reboot')
            try:
                self.open_port()
                return
            except (serial.SerialException, FileNotFoundError):
                self.close()
        if not self.lab.closing:
            raise RuntimeError('Lost USB device during reboot')

    def read(self):
        pending = bytearray()
        while not self.lab.closing:
            try:
                pending.extend(self.port.read(max(1, min(8192, self.port.in_waiting))))
            except OSError:
                if self.lab.closing:
                    return
                if time.monotonic() >= self.reset_deadline:
                    raise
                pending.clear()
                self.reopen()
                continue
            if self.lab.backend in PHYSICAL:
                if not self.reset_deadline:
                    self.lab.device.screen.expire()
            while b'\n' in pending:
                end = pending.index(b'\n')
                line = pending[:end].decode(errors='replace').strip()
                del pending[:end + 1]
                if line.startswith('@SR1 '):
                    self.on_stream(line)
                elif self.lab.device.armed or self.lab.backend not in PHYSICAL or (
                        self.reset_deadline and not line.startswith('{')):
                    self.lab.console(line)
            if len(pending) > 32768:
                raise ValueError('Serial line exceeds the device limit')

    def write(self, msg):
        data = (json.dumps(msg, separators=(',', ':'), ensure_ascii=False) + '\n').encode()
        if self.port.write(data) != len(data):
            raise RuntimeError('Short USB command write')

    def advance(self, ms):
        time.sleep(ms / 1000)
        self.lab.check()

    def close(self):
        if self.port:
            self.port.close()


class VirtualBench(SerialBench):
    """Give the firmware a private pseudo-terminal. Exercise the real serial reader both ways."""
    def __init__(self, lab, chip):
        super().__init__(lab, None)
        self.chip, self.screen = chip, chip.screen
        self.console = None

    @property
    def ms(self):
        return self.chip.ms

    def start(self):
        master, slave = os.openpty()
        try:
            self.path = os.ttyname(slave)
            super().start()
            if assisted(self.lab.board, self.lab.backend):
                self.console = os.dup(master)
            self.chip.start(console=self.console if self.console is not None else master)
        finally:
            os.close(master)
            os.close(slave)
        self.lab.log('pseudo-terminal', protocol='serial', physical=False)

    def advance(self, ms):
        self.chip.advance(ms)

    def close(self):
        self.chip.close()
        if self.console is not None:
            os.close(self.console)
            self.console = None
        super().close()


class NativeRadio:
    """Only the child Node process owns CoreBluetooth. No virtual HCI fallback."""
    def __init__(self, lab):
        self.lab = lab
        self.conn = self.dropping = False

    def event(self, event):
        self.lab.log('corebluetooth', **event)
        state = event.get('state')
        if state == 'ready' and not self.conn and not event.get('closed'):
            self.conn = True
            self.lab.log('gatt', state='subscribed', matchedService=True, central='CoreBluetooth')
        elif state == 'disconnected' and event.get('closed') and self.conn and self.dropping:
            self.conn = self.dropping = False
            self.lab.log('gatt', state='disconnected', central='CoreBluetooth')
        elif event.get('closed') or (state and state not in ('scanning', 'connecting')):
            self.lab.fail('Unexpected CoreBluetooth event: ' + str(state))
        elif event.get('session') not in (None, 'scanning', 'connecting', 'authenticating',
                                          'connected', 'disconnected'):
            self.lab.fail('Bluetooth session failed: ' + str(event['session']))


class StreamDevice:

    def __init__(self, lab, transport):
        self.lab, self.transport = lab, transport
        self.screen = Receiver(lab.board, lab.log)
        self.transport.on_stream = self.screen.consume
        self.panel_offset = None
        self.native = NativeRadio(lab) if lab.backend == 'serial-ble' else None
        self.armed = False
        self.write_lock = threading.Lock()

    @property
    def radio(self):
        if self.lab.backend == 'stream-ble':
            return self.transport.chip.radio
        return self.native

    def radio_call(self, task):
        return self.transport.chip.radio_call(task)

    def select_ble(self, target):
        if not self.screen.identity or target.lower() != radio_id(self.screen.identity):
            raise RuntimeError('The enrolled service does not match this test chip')
        before = self.screen.arms
        self.write({'t': 'lab-radio'})
        self.lab.until(lambda: self.screen.arms > before, 'device USB application lock')
        if self.native:
            self.lab.request('native', id=target)
        else:
            self.radio_call(self.radio.connect(target))
            self.lab.request('radio')

    def drop_ble(self):
        before = self.screen.drops
        if self.native:
            self.native.dropping = True
        self.write({'t': 'lab-drop'})
        self.lab.until(lambda: self.screen.drops > before and not self.radio.conn,
                       'peripheral and central disconnect callbacks', 12000)

    @property
    def ms(self):
        return self.transport.ms

    def start(self):
        self.transport.start()
        self.sync()

    def sync(self):
        # The first byte we write follows a passive test-image identity check.
        self.lab.until(lambda: self.screen.cookie, 'test-only USB beacon', 8000)
        panel = getattr(self.transport, 'screen', None)
        before = panel.windows if panel is not None else 0
        with self.screen.lock:
            self.screen.request_sync()
            self.armed = True
            self.panel_offset = None
            self.write({'t': 'lab-sync'})
        self.lab.until(lambda: self.screen.valid or self.screen.error, 'full serial refresh', 10000)
        if panel is not None and not self.screen.error:
            # Establish alignment from independently completed full refreshes,
            # not from whichever pixels happen to match during a moving title.
            if panel.full_window <= before or self.screen.full_strip is None:
                raise AssertionError('No new full panel scan for USB sync')
            self.panel_offset = panel.full_window - self.screen.full_strip
        self.verify()

    def advance(self, ms):
        self.transport.advance(ms)

    def write(self, msg):
        with self.screen.lock:
            if self.lab.backend in PHYSICAL:
                self.screen.expire()
            if not self.armed or not self.screen.cookie:
                raise RuntimeError(self.screen.error or 'No test device handshake')
            if self.screen.ble_only and not msg.get('t', '').startswith('lab-'):
                raise RuntimeError('USB application traffic is locked until reboot')
            if msg.get('t') != 'lab-sync' and (self.screen.error or self.screen.wait_sync):
                raise RuntimeError(self.screen.error or 'New USB boot. Request sync.')
            cookie = self.screen.cookie
        with self.write_lock:
            self.transport.write({**msg, '_sr': cookie})

    def verify(self):
        screen = self.screen
        if screen.error:
            raise RuntimeError(screen.error)
        if not screen.valid:
            raise RuntimeError('No complete USB screen, request sync')
        if hasattr(self.transport, 'screen'):
            panel = self.transport.screen
            panel.verify()
            self.compare_panel(panel)

    def compare_panel(self, panel):
        # LabDisplay writes a panel window before each USB strip. The panel
        # publishes each window, USB publishes only the final strip of a frame.
        # A paused virtual clock cannot finish a transfer by waiting on the OS.
        screen = self.screen
        start = self.ms
        end = time.monotonic() + .5
        drained = None
        while True:
            with screen.lock:
                if screen.error:
                    raise RuntimeError(screen.error)
                sequence = screen.sequence
                offset = panel.windows - screen.strips
                partial = (screen.rect is not None or screen.raw_bytes > 0 or
                           (self.panel_offset is not None and offset > self.panel_offset))
                if not partial:
                    if (screen.valid and self.panel_offset in (None, offset) and screen.size == panel.size
                            and screen.lit == panel.lit and panel.pixels == screen.pixels):
                        self.panel_offset = offset
                        self.lab.log('panel-match', frame=screen.frames, pixels=len(screen.pixels) // 2,
                                     sha256=hashlib.sha256(panel.png()).hexdigest(),
                                     settledMs=self.ms - start)
                        return
                    # Aligned complete frames must agree. Never advance past a
                    # real discrepancy to look for a later passing frame.
                    if self.panel_offset == offset:
                        break
            if time.monotonic() >= end or self.ms - start >= 200:
                break
            if partial and sequence == drained:
                # Advance only a stalled in-flight refresh on the virtual bench.
                self.advance(1)
                drained = None
            else:
                drained = sequence
                time.sleep(.002)
        (self.lab.dest / 'panel-mismatch.png').write_bytes(panel.png())
        (self.lab.dest / 'usb-mismatch.png').write_bytes(screen.png())
        raise AssertionError('USB image differs from independent panel capture')

    def interact(self, gesture):
        self.verify()
        before = self.screen.releases
        g = gesture
        if self.lab.board == 'wave' and g.key is not None:
            raise ValueError('Serial Waveshare supports touch injection only')
        self.write(dict(t='lab-contact', x=g.x, y=g.y, x2=g.end_x, y2=g.end_y, ms=g.ms, key=g.key))
        self.advance(g.ms + 250)
        self.lab.until(lambda: self.screen.releases > before or self.screen.error, 'sampled release', 2000)
        if self.screen.error:
            raise RuntimeError(self.screen.error)
        if g.ms >= 600 and self.screen.duration < 500:
            raise RuntimeError('Requested hold was too short at the firmware input sampler')
        if g.ms <= 400 and self.screen.duration >= 500:
            raise RuntimeError('Requested short contact reached the hold threshold at the firmware input sampler')

    def reboot(self, clear=False):
        try:
            self._restart(clear)
        finally:
            self.transport.reset_deadline = 0
        self.sync()
        self.lab.log('usb-restart', clearedLab=clear)

    def _restart(self, clear):
        # The USB driver can still contain a queued beacon from the old boot.
        # Never resync using it, even if it arrives after we sent the reset.
        with self.screen.lock:
            previous = self.screen.cookie
            overlay = assisted(self.lab.board, self.lab.backend)
            if isinstance(self.transport, VirtualBench) and not overlay:
                self.transport.chip.bus.expect_reset = True
            if self.lab.backend in PHYSICAL:
                self.transport.reset_deadline = time.monotonic() + 12
            self.screen.restarting = None
            self.write({'t': 'lab-fresh' if clear else 'lab-reboot'})
        if self.lab.backend in BLE_STREAM:
            self.lab.until(lambda: self.screen.restarting is not None or self.screen.cookie != previous,
                           'restart acknowledgement', 2500)
        with self.screen.lock:
            if self.lab.backend in BLE_STREAM:
                if self.screen.restarting is not clear or self.screen.cookie != previous:
                    raise RuntimeError('Wrong boot or clear flag in restart acknowledgement')
                if not overlay:
                    self.write({'t': 'lab-commit', 'fresh': clear})
                self.lab.log('restart-commit', clearedLab=clear, method='power-cycle' if overlay else 'usb')
            self.screen.valid = self.armed = False
            # Retire this boot's decoder immediately. Queued final strips
            # and sync packets cannot begin a refresh on the next boot.
            self.screen.wait_sync, self.screen.sync_cookie = True, None
        if overlay:
            self.transport.chip.reboot()
            self.transport.screen = self.transport.chip.screen
        self.lab.until(lambda: self.screen.cookie and self.screen.cookie != previous,
                       'a new test boot identity', 15000)

    def close(self):
        self.transport.close()
