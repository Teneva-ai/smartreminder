"""Virtual ESP32 with the bus peripherals used by the two production boards."""
import json
import signal
import socket
import subprocess
import sys
import threading
import time

from build import CACHE, assisted, emulator_command, virtual_ble
from screen import Panel

sys.path.insert(0, str(CACHE))
from cosim_tcp import wire
from cosim_tcp.device import Device, Session

NS = 1000000


class PanelSession(Session):
    def frame(self, topic, payload):
        # The pinned Python binding exposes GPIO levels but not PwmState.
        if len(payload) < 100 and not self.devices[0].wave:
            msg = wire.decode(payload)
            if 12 in msg:
                pwm = wire.decode(msg[12])
                if pwm.get(1) == 21 and pwm.get(2):
                    self.devices[0].panel.power(bool(pwm.get(3, 0)))
        super().frame(topic, payload)


class Bus(Device):
    def __init__(self, board, lab):
        super().__init__(None)
        self.lab = lab
        self.wave = board == 'wave'
        self.panel = Panel(board)
        self.clock = threading.Condition()
        self.ms = self.target = self.reset_count = 0
        self.epoch = self.last_tick = 0
        self.reset_requested = False
        self.expect_reset = False
        self.press = self.touch = None
        self.reg = self.offset = self.samples = 0
        self.pmic_reg, self.pmic = 0, {0x41: 0, 0x49: 0}

    def claims(self):
        # BoardDisplay uses software CS. Route transfers by clock/data pins too.
        pins = [12, 38, 4, 5, 6, 7] if self.wave else [1, 8, 9]
        spi = wire.ld(3, b''.join(wire.field(i, wire.varint(pin)) for i, pin in enumerate(pins, 1)))
        controls = ([wire.i2c_claim(0x5a, 14, 15), wire.i2c_claim(0x34, 14, 15),
                     wire.gpio_claim((1 << 11) | (1 << 18) | 1)] if self.wave
                    else [wire.analog_claim(0), wire.ld(1, wire.field(3, wire.varint(1 << 21)))])
        return [wire.time_claim(), wire.en_claim(), spi, *controls]

    def start(self, now):
        if self.wave:
            for pin in (0, 11, 18):
                self.bus.drive(pin, True)
        else:
            self.bus.send(wire.analog_drive(now, 0, 2400))

    def reset(self):
        if not self.expect_reset:
            self.lab.fail('Unexpected chip reset during device acceptance')
        self.expect_reset = False
        self.panel.reset()
        self.reset_count += 1
        self.lab.log('chip-reset', count=self.reset_count)
        self.start(self.bus.now)

    def spi(self, transaction):
        data = transaction.get(3, b'')
        if transaction.get(11):
            raise ValueError('Panel requires MSB-first transfers')
        if self.wave:
            # CO5300 register writes use 02 00 <cmd> 00. The first pixel
            # block uses 32 00 3C 00, followed by headerless quad blocks.
            if 6 in transaction or 7 in transaction:
                opcode = wire.decode(transaction.get(6, b'')).get(3, b'')
                address = wire.decode(transaction.get(7, b'')).get(3, b'')
                if len(address) != 3 or address[::2] != b'\0\0':
                    raise ValueError('Malformed CO5300 QSPI address')
                if opcode != (b'\x32' if address[1] == 0x3c else b'\x02'):
                    raise ValueError(f'Incorrect CO5300 QSPI opcode {opcode.hex()} for {address.hex()}')
                self.panel.command(address[1])
            elif self.panel.cmd != 0x3c:
                raise ValueError('Missing CO5300 QSPI command')
            if data:
                lines = 4 if self.panel.cmd == 0x3c else 1
                if transaction.get(9) != lines or not transaction.get(13, b'').startswith(b'\x04\x05\x06\x07'[:lines]):
                    raise ValueError('Wrong CO5300 QSPI data width or pins')
                self.panel.data(data)
        elif transaction.get(9) != 1 or not transaction.get(13, b'').startswith(b'\x09'):
            raise ValueError('Wrong ST7789P3 SPI data width or MOSI pin')
        elif transaction.get(5, 0) & (1 << 20):
            self.panel.data(data)
        else:
            for cmd in data:
                self.panel.command(cmd)

    def i2c(self, req):
        if req.addr == 0x34:
            # AXP2101 key IRQ enable and write-one-to-clear status only.
            # No simulated battery reading or charging status.
            if req.write:
                self.pmic_reg = req.write[0]
                if len(req.write) > 1:
                    if self.pmic_reg == 0x49:
                        self.pmic[0x49] &= ~req.write[1]
                    elif self.pmic_reg == 0x41:
                        self.pmic[0x41] = req.write[1]
            return True, bytes([self.pmic.get(self.pmic_reg, 0)]) * req.read_len
        if len(req.write) >= 2:
            self.reg = int.from_bytes(req.write[:2], 'big')
        if self.touch:
            x, y = self.touch
            report = bytes([6, x >> 4, y >> 4, (x & 15) << 4 | (y & 15), 0, 1, 0xab])
        else:
            report = bytes([0, 0, 0, 0, 0, 0, 0xab])
        value = {0xd000: report, 0xd1fc: b'\x12\x34\xca\xca', 0xd1f8: b'\xe0\x01\xe0\x01',
                 0xd204: b'\x54\x68\x20\x92'}.get(self.reg, b'')
        if not req.continues:
            self.offset = 0
            if self.touch and self.reg == 0xd000 and req.read_len:
                self.samples += 1
        data = value[self.offset:self.offset + req.read_len]
        self.offset += req.read_len
        return True, data.ljust(req.read_len, b'\0')

    def sample(self, at):
        g, start = self.press
        elapsed = self.ms - start
        down = elapsed < g.ms
        if self.wave and g.key is not None:
            if g.key == 1:
                if not elapsed or not down:
                    event = 2 if down else (4 if g.ms >= 500 else 8)
                    self.pmic[0x49] |= event & self.pmic[0x41]
            elif not elapsed or not down:
                self.bus.drive(0 if g.key == 0 else 18, not down, at)
        elif self.wave:
            if down and elapsed % 20 >= 10:
                return
            # Leave enough time for CST9220 polling to observe the last
            # point. Otherwise even a swipe off an edge can become a tap.
            x, y = g.point(g.ms if elapsed >= g.ms - 50 else elapsed)
            self.touch = (y, 480 - x) if down else None
            self.bus.drive(11, False, at)
            self.bus.drive(11, True, at + 2 * NS)
        elif not elapsed or not down:
            self.bus.send(wire.analog_drive(at, 0, (75, 280, 800)[g.key] if down else 2400))
        if not down:
            self.press = None

    def time_waiting(self, at):
        with self.clock:
            tick = at // NS
            # EN restarts the chip's timer at zero. Keep lab deadlines monotonic
            # without accidentally advancing a whole previous uptime on each reset.
            if tick < self.last_tick:
                self.epoch += self.last_tick
            self.last_tick = tick
            self.ms = self.epoch + tick
            if self.ms >= self.target:
                self.clock.notify_all()
                self.clock.wait_for(lambda: self.finished or self.target > self.ms)
            if self.finished:
                return
            if self.reset_requested:
                self.reset_requested = False
                self.bus.send(wire.en_drive(at, False))
                self.bus.send(wire.en_drive(at + 100 * NS, True))
            if self.press:
                self.sample(at)
            # A virtual USB capture may need a sub-strip step to finish the
            # current refresh without starting another animation frame.
            self.bus.grant(min(10, self.target - self.ms) * NS)

    def advance(self, ms):
        # Stop at an observation boundary. Slow human or model decisions cost no
        # simulated seconds. All debounce, render and timeout code still runs.
        with self.clock:
            self.target = self.ms + ms
            self.clock.notify_all()
            ok = self.clock.wait_for(lambda: self.ms >= self.target or self.finished or self.lab.failure, 20)
            self.lab.check()
            if not ok or self.finished:
                raise RuntimeError(f'Virtual clock stopped at {self.ms} ms')


class Emulator:
    def __init__(self, lab, flash, elf):
        self.lab = lab
        self.bus = Bus(lab.board, lab)
        self.screen = self.bus.panel
        self.radio = self.child = self.session = None
        self.write_lock = threading.Lock()
        self.flash, self.elf = flash, elf
        self.overlay = None
        self.powering_off = False
        self.workers = []

    @property
    def ms(self):
        return self.bus.ms

    def start(self, console=None):
        self.console = console
        with socket.socket() as s:
            s.bind(('127.0.0.1', 0))
            port = s.getsockname()[1]
        wave = self.lab.board == 'wave'
        args = emulator_command(self.lab.tmp)
        args += ['--chip', 'esp32s3' if wave else 'esp32c3', '--firmware', self.flash,
                 '--console', 'usb-jtag', '--batch-size', '50000',
                 '--net', 'user,restrict=yes,net=10.0.2.0/24', '--cosim-tcp', f'127.0.0.1:{port}']
        if assisted(self.lab.board, self.lab.backend):
            from s3 import overlay
            if not self.overlay:
                self.overlay = overlay(self.lab.tmp, self.flash, self.elf, self.lab.firmware)
            args.extend(self.overlay[0])
            self.lab.log('s3-overlay', **self.overlay[1])
        if self.elf:
            args.extend(['--elf', self.elf])
        if self.lab.backend == 'stock-hci':
            # Keep IDF's own diagnostic (task name and watchpoint) for this probe.
            args.append('--no-panic-intercept')
        if virtual_ble(self.lab.board, self.lab.backend):
            from radio import Radio
            self.radio = Radio(self.lab)
            args.extend(['--ble-hci', f'tcp:127.0.0.1:{self.radio.port}'])
        pipe = subprocess.PIPE if console is None else console
        self.child = subprocess.Popen(args, stdin=pipe, stdout=pipe, stderr=subprocess.STDOUT,
                                      cwd=self.lab.tmp, start_new_session=True)
        if console is None:
            self.workers.append(self.lab.worker(self.read))
        self.session = PanelSession(port, [self.bus])
        self.workers.append(self.lab.worker(self.run))
        self.boot()

    def boot(self):
        previous = self.bus.panel.windows
        self.advance(4600)
        if self.bus.panel.windows == previous:
            raise RuntimeError('The firmware produced no screen windows during boot')
        self.screen.verify(boot=True)
        self.lab.log('panel-ready', madctl=self.screen.madctl, format=self.screen.format,
                     inverted=self.screen.inverted, lit=self.screen.lit)

    def verify(self):
        self.screen.verify()

    def run(self):
        try:
            errors = self.session.run()
            if errors or not (self.bus.finished or self.powering_off):
                raise RuntimeError(f'Co-simulation disconnected {errors}')
        except ConnectionError:
            if not self.powering_off:
                raise
        finally:
            with self.bus.clock:
                self.bus.finish()
                self.bus.clock.notify_all()

    def read(self):
        for raw in self.child.stdout:
            line = raw.decode(errors='replace').strip()
            self.lab.console(line)
        if not (self.bus.finished or self.powering_off):
            raise RuntimeError('Emulator console closed')

    def write(self, msg):
        with self.write_lock:
            self.child.stdin.write((json.dumps(msg, separators=(',', ':')) + '\n').encode())
            self.child.stdin.flush()

    def advance(self, ms):
        self.bus.advance(ms)

    def interact(self, gesture):
        before = self.bus.samples
        self.bus.press = (gesture, self.ms)
        self.advance(gesture.ms + 250)
        if self.bus.wave and gesture.key is None:
            self.lab.log('touch', samples=self.bus.samples - before)
            if self.bus.samples == before:
                raise RuntimeError('The CST9220 contact was never sampled')

    def reboot(self):
        if self.overlay:
            try:
                return self.power_cycle()
            except Exception as exc:
                # Disallow further inputs on the previous, possibly dead chip.
                self.lab.fail(exc)
                raise
        prior = self.bus.reset_count
        self.bus.expect_reset = True
        self.bus.reset_requested = True
        self.boot()
        if self.bus.reset_count != prior + 1:
            raise RuntimeError('Expected exactly one chip reset')

    def power_cycle(self):
        # EN discards --load. Finish the current clock grant, let ESP-EMU save
        # NVS on SIGINT, then start a new chip on the same private flash.
        from s3 import check_saved
        before = self.flash.read_bytes()
        self.powering_off = True
        with self.bus.clock:
            self.child.send_signal(signal.SIGINT)
            self.bus.target += 1000
            self.bus.clock.notify_all()
        if self.child.wait(5) != 0:
            raise RuntimeError('ESP-EMU did not save state cleanly')
        self.close()
        for thread in self.workers:
            thread.join(2)
            if thread.is_alive():
                raise RuntimeError('Previous chip worker did not exit')
            self.lab.threads.remove(thread)
        self.workers.clear()
        self.lab.check()
        changed = check_saved(before, self.flash.read_bytes())
        self.lab.log('power-cycle', nvsChanged=changed, outsideNvsUnchanged=True, firmware=self.lab.firmware)
        bus = Bus(self.lab.board, self.lab)
        bus.ms = bus.epoch = self.ms
        bus.panel.version += self.screen.version
        self.bus, self.screen = bus, bus.panel
        self.powering_off = False
        self.start(self.console)

    def radio_call(self, task):
        future = self.radio.submit(task)
        end = time.monotonic() + 10
        while not future.done() and time.monotonic() < end:
            self.advance(40)
            time.sleep(0.004)
        return future.result(1)

    def close(self):
        with self.bus.clock:
            self.bus.finish()
            self.bus.clock.notify_all()
        if self.child and self.child.poll() is None:
            self.child.terminate()
            try:
                self.child.wait(3)
            except subprocess.TimeoutExpired:
                self.child.kill()
                self.child.wait()
        if self.child:
            for pipe in (self.child.stdin, self.child.stdout):
                if pipe:
                    pipe.close()
        if self.session and getattr(self.session, 'sock', None):
            self.session.sock.close()
        if self.radio:
            radio, self.radio = self.radio, None
            radio.close()
