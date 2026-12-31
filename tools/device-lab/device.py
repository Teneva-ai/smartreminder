"""Coordinate an isolated host and one device. Screens and gestures stay bus-independent."""
from collections import deque
from contextlib import contextmanager, nullcontext
from datetime import datetime, timezone
import fcntl
import hashlib
import itertools
import json
import os
from pathlib import Path
import queue
import re
import subprocess
import sys
import tempfile
import threading
import time

from build import (BLE_STREAM, BOARDS, CACHE, HERE, PHYSICAL, ROOT, STREAM, TARGETS, VERSION, app_binary,
                   artifacts, assisted, check_profile, compile_board, current_stream, image, project_for,
                   release, sha, source_digest, staged_profile, virtual_ble)
from screen import controls, gesture


@contextmanager
def reserve(resource, *, wait=0):
    """Per-user OS lock, shared across worktrees. Closing the fd releases it after a crash."""
    name = hashlib.sha256(resource.encode()).hexdigest()
    file = f'/tmp/smartreminder-lab-{os.getuid()}-{name}.lock'
    fd = os.open(file, os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    try:
        deadline = time.monotonic() + wait
        while True:
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError as e:
                if time.monotonic() >= deadline:
                    raise RuntimeError(f'Device in use: {resource}') from e
                time.sleep(.25)
        yield
    finally:
        os.close(fd)


def stamp():
    return datetime.now(timezone.utc).isoformat(timespec='milliseconds')


def save_json(path, value):
    # Session credentials and evidence are readable only by the local owner.
    data = json.dumps(value, ensure_ascii=False, indent=2) + '\n'
    with tempfile.NamedTemporaryFile('w', dir=path.parent, delete=False) as file:
        file.write(data)
    os.replace(file.name, path)


FIELDS = {
    'tap': {'x', 'y', 'ms'}, 'hold': {'x', 'y', 'ms'}, 'swipe': {'x', 'y', 'x2', 'y2', 'ms'},
    'key': {'index', 'ms'}, 'step': {'ms'}, 'wait': {'ms'}, 'capture': {'name'}, 'notify': {'title', 'detail'},
    'question': {'prompt', 'options'}, 'approval': {'title', 'reason'},
    'reboot': {'link'},
    **dict.fromkeys(('pair', 'usb', 'detach', 'ble', 'disconnect', 'fresh', 'sync', 'tick'), ()),
}


def validate(op, data):
    if not isinstance(op, str) or op not in FIELDS:
        raise ValueError('Unknown action')
    if not isinstance(data, dict) or data.keys() - FIELDS[op]:
        raise ValueError('Unexpected action parameters')
    if any(type(value) is not int for k, value in data.items() if k in ('index', 'x', 'y', 'x2', 'y2', 'ms')):
        raise ValueError('Expected integer arguments')
    if op == 'reboot' and data.get('link', 'usb') not in ('usb', 'ble'):
        raise ValueError('Reboot link must be usb or ble')
    if 'name' in data and (not isinstance(data['name'], str) or
                           not re.fullmatch(r'[A-Za-z0-9_-]{1,64}', data['name'])):
        raise ValueError('Invalid screenshot label')
    def text_ok(value, limit):
        return (isinstance(value, str) and 0 < len(value) <= limit and value.strip() and
                all(c.isprintable() or c == '\n' for c in value))
    for key, limit in (('title', 80), ('detail', 1000), ('reason', 500), ('prompt', 240)):
        if key in data and not text_ok(data[key], limit):
            raise ValueError(f'Use synthetic text for {key} (up to {limit} characters)')
    if 'options' in data:
        choices = data['options']
        if (not isinstance(choices, list) or not 2 <= len(choices) <= 16 or
                not all(text_ok(label, 80) for label in choices)):
            raise ValueError('Use 2–16 non-empty synthetic options of at most 80 characters')


class Lab:
    def __init__(self, board, build, dest, backend='emu', port=None, firmware=None):
        self.firmware = firmware
        self.reset_lab = False
        self.port = port
        self.board, self.build, self.dest, self.backend = board, build, dest, backend
        self.physical = backend in PHYSICAL
        self.ble_sent = 0
        self.events = deque(maxlen=300)
        self.last_frame = self.ble_write = None
        self.replayed = set()
        self.event_lock = threading.Lock()
        self.actions = threading.Lock()
        self.exchange = threading.Lock()
        self.seq = itertools.count(1)
        self.shot = itertools.count(1)
        self.generation = 0
        self.device = self.host = self.failure = None
        self.host_lock = threading.Lock()
        self.inbox = queue.Queue()
        self.state = {}
        self.threads = []
        self.closing = False

    def log(self, category, **data):
        with self.event_lock:
            event = dict(utc=stamp(), ms=self.device.ms if self.device else 0, category=category, **data)
            if category == 'usb-frame':
                self.last_frame = event
            elif category not in ('panel-match', 'check') and event.get('op') != 'tick':
                self.events.append(event)
            with (self.dest / 'events.jsonl').open('a') as out:
                print(json.dumps(event, ensure_ascii=False), file=out)

    def fail(self, reason):
        if not self.closing:
            message = str(reason) or type(reason).__name__
            self.failure = self.failure or message
            self.log('failure', error=message)

    def check(self):
        if self.failure:
            raise RuntimeError(self.failure)

    def worker(self, action):
        def run():
            try:
                action()
            except Exception as exc:
                self.fail(exc)
        thread = threading.Thread(target=run, daemon=True)
        self.threads.append(thread)
        thread.start()
        return thread

    def start(self):
        self.generation += 1
        self.closing = False
        self.last_frame = self.ble_write = self.host = self.device = None
        self.state, self.failure, self.inbox = {}, None, queue.Queue()
        self.scratch = tempfile.TemporaryDirectory(prefix='sr-lab-')
        self.tmp = Path(self.scratch.name).resolve()
        from stream import SerialBench, StreamDevice, VirtualBench
        if self.physical:
            self.expected_elf = artifacts(self.build)['elf']
            self.device = StreamDevice(self, SerialBench(self, self.port))
            self.log('attach', backend=self.backend)
        else:
            from emulator import Emulator
            flash, elf = image(self.board, self.build, self.tmp, self.backend)
            if hashlib.sha256(flash.read_bytes()[0x10000:]).hexdigest() != self.firmware:
                raise RuntimeError('The application changed before virtual boot')
            chip = Emulator(self, flash, elf)
            self.device = StreamDevice(self, VirtualBench(self, chip)) if self.backend in STREAM else chip
            self.log('power-on', backend=self.backend, flash=sha(flash), elf=sha(elf) if elf else None)
        # Terminal Ctrl-C belongs to the controller. It still needs the Hub
        # to verify the empty enrollment after resetting the test namespace.
        self.host = subprocess.Popen(['node', HERE / 'host.js'], cwd=self.tmp, start_new_session=True,
                                     env={'PATH': os.environ['PATH'], 'HOME': str(self.tmp),
                                          'AGENTREMINDER_HOME': str(self.tmp / 'private-host'),
                                          'SR_LAB_NATIVE': '1' if self.backend == 'serial-ble' else '0',
                                          'AGENTREMINDER_LANG': 'en'},
                                     stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        self.worker(self.read_host)
        self.device.start()
        if self.reset_lab:
            self.device.reboot(clear=True)
        self.connect_usb()
        if self.reset_lab and self.state.get('macCount') != 0:
            raise RuntimeError('USB test namespace was not cleared')
        self.verify()
        if self.physical:
            self.worker(self.keepalive)

    def keepalive(self):
        while not self.closing:
            time.sleep(.5)
            if not self.closing and self.device.screen.valid and self.exchange.acquire(blocking=False):
                try:
                    self.heartbeat()
                finally:
                    self.exchange.release()

    def verify(self):
        if hasattr(self.device, 'verify'):
            self.device.verify()

    def console(self, line):
        if line.startswith('{'):
            try:
                msg = json.loads(line)
            except ValueError:
                self.log('serial-error', error='malformed JSON')
                return
            if msg.get('t') == 'log':
                self.log('firmware', message=msg.get('msg', '')[:200])
            else:
                self.send_host('serial', line=line)
        elif re.search(r'Guru Meditation|panicked|panic_info|assert failed|Stack canary|abort\(\)|Firmware abort', line, re.I):
            self.log('panic', message=line[:240])
            self.failure = 'Firmware panic, see events.jsonl'
        elif re.search(r'^E \(|^W \(|ESP-ROM|Backtrace:|rst:0x|^ELF file SHA|^#\d+ +0x|debug exception', line, re.I):
            self.log('console', message=line[:240])

    def connect_usb(self):
        if self.backend in BLE_STREAM and self.device.screen.ble_only:
            raise ValueError('Reboot before returning to USB application messages')
        self.replayed.clear()
        self.request('usb')
        self.until(lambda: 'usb' in self.state.get('connected', []) and
                   (not self.state.get('paired') or self.state.get('usbVerified')), 'USB hello')
        if self.state['board'] != BOARDS[self.board]:
            raise RuntimeError('Unexpected device model')
        self.last_ping = self.device.ms
        self.drain_replay()
        self.device.advance(400)

    def clear_usb(self, *, closing=False):
        # A reboot alone cannot prove the lab enrollment was removed.
        if self.state.get('pending') and not closing:
            raise ValueError('Resolve the isolated requests before clearing test state')
        if self.backend in BLE_STREAM:
            if self.device.radio.conn:
                self.perform('disconnect', {})
            if self.backend == 'serial-ble':
                self.request('native-stop')
        self.request('detach')
        self.device.reboot(clear=True)
        if self.state.get('pending'):
            self.log('cleanup-unconfirmed', reason='Viewer closed with pending requests')
            return
        self.request('new-usb-host')
        self.generation += 1
        self.connect_usb()
        if self.state.get('macCount') != 0 or self.state.get('usbVerified'):
            raise RuntimeError('The previous USB enrollment survived a test reset')

    def drain_replay(self):
        # Hub schedules replay one item per 100 ms of wall time. Give it a
        # chance to send every queued item before advancing the chip further.
        expected = {note['id'] for note in self.state['inbox']}
        if expected and self.state['links']:
            self.until(lambda: expected <= self.replayed, 'host history dispatch', 24000)
            self.device.advance(1200)

    def stop(self):
        self.closing = True
        try:
            if self.host and self.host.poll() is None:
                self.host.stdin.close()
                try:
                    self.host.wait(2)
                except subprocess.TimeoutExpired:
                    self.host.terminate()
                    self.host.wait()
        finally:
            try:
                if self.device:
                    self.device.close()
            finally:
                for thread in self.threads:
                    thread.join(2)
                self.threads.clear()
                if self.host:
                    self.host.stdout.close()
                self.scratch.cleanup()

    def send_host(self, op, **data):
        with self.host_lock:
            if not self.closing:
                self.host.stdin.write(json.dumps(dict(op=op, **data)) + '\n')
                self.host.stdin.flush()

    def request(self, op, **data):
        seq = next(self.seq)
        self.send_host(op, seq=seq, **data)
        try:
            reply = self.inbox.get(timeout=4)
        except queue.Empty as exc:
            self.check()
            raise RuntimeError('No reply from host') from exc
        if reply['seq'] != seq:
            raise RuntimeError('Host reply out of sequence')
        if 'error' in reply:
            raise ValueError(reply['error'])
        return reply.get('value') or {}

    def read_host(self):
        for line in self.host.stdout:
            msg = json.loads(line)
            if 'seq' in msg:
                self.inbox.put(msg)
            elif 'state' in msg:
                self.state = msg['state']
            elif 'usb' in msg:
                self.device.write(msg['usb'])
            elif 'native' in msg:
                self.device.native.event(msg['native'])
            elif 'ble' in msg:
                radio = self.device.radio
                future = radio.submit(radio.write(msg['ble']))
                self.ble_write = future
                future.add_done_callback(self.ble_written)
            elif 'outcome' in msg:
                self.log('outcome', **msg['outcome'])
            elif 'event' in msg:
                event = msg['event']
                self.log('wire', **event)
                if event['direction'] == 'out' and event['transport'] == 'ble':
                    self.ble_sent += 1
                if event.get('history') and event.get('t') == 'notify':
                    self.replayed.add(event['id'])
            elif 'error' in msg:
                self.fail(msg['error'])
        if not self.closing:
            raise RuntimeError('Host exited')

    def until(self, condition, name, limit=8000):
        end = self.device.ms + limit
        while not condition():
            self.check()
            if self.device.ms >= end:
                raise RuntimeError(f'Timed out waiting for {name}')
            self.device.advance(100)
            time.sleep(.005)

    def ble_written(self, delivery):
        # A cancelled future raises from exception(). Do not lose a dropped
        # write in an unobserved callback error. fail() ignores shutdown.
        if delivery.cancelled():
            self.fail('BLE write cancelled')
        elif error := delivery.exception():
            self.fail(error)

    def finish_ble_write(self):
        # The host acknowledges dispatch before Bumble has sent all fragments.
        # Radio.write serializes them. Wait for the last submitted write while
        # advancing the chip so it can return the GATT responses.
        delivery = self.ble_write
        if delivery is not None:
            self.until(delivery.done, 'BLE write acknowledgement')
            delivery.result()
        if self.backend in BLE_STREAM:
            self.until(lambda: self.device.screen.received == self.ble_sent, 'firmware BLE message receipt')

    def snapshot(self, name):
        if not re.fullmatch(r'[A-Za-z0-9_-]{1,64}', name):
            raise ValueError('Invalid screenshot label')
        file = f'{next(self.shot):03}-{name}.png'
        screen = self.device.screen
        with screen.lock:
            data = screen.png()
            physical = dict(frame=screen.frames, lit=screen.lit) if self.physical else {}
            self.log('screen', file=file, valid=getattr(screen, 'valid', True),
                     sha256=hashlib.sha256(data).hexdigest(), **physical)
        (self.dest / file).write_bytes(data)
        return file

    def view_id(self, dev):
        pending = self.state.get('pending') or []
        screen = dev.screen
        revision = screen.version
        # Only an unenrolled, empty lab may keep the gesture across a title
        # animation. Approvals, questions and enrolled hosts use the exact frame.
        if (self.state.get('paired') is False and self.state.get('inbox') == []
                and self.state.get('pending') == [] and self.state.get('macCount') == 0
                and getattr(screen, 'published', None) == revision and screen.valid and screen.lit):
            revision = screen.idle_frame
        return f'{self.generation}/{revision}/' + ','.join(pending)

    def status(self):
        dev = self.device
        if dev is None:
            return dict(board=self.board, backend=self.backend, restarting=True, events=[], host={})
        with self.event_lock:
            events = list(self.events)[-24:]
            if self.last_frame:
                events.append(self.last_frame)
                events.sort(key=lambda e: e['utc'])
        return dict(board=self.board, backend=self.backend, size=dev.screen.size, frame=dev.screen.version,
                    controls=controls(self.board, dev.screen.size), view=self.view_id(dev),
                    ms=dev.ms, lit=dev.screen.lit, host=self.state, error=self.failure or getattr(dev.screen, 'error', None),
                    synced=getattr(dev.screen, 'valid', True), ble=bool(dev.radio),
                    bleOnly=getattr(dev.screen, 'ble_only', False),
                    events=events, directory=self.dest.name)

    def action(self, op, data=None, *, view=None):
        data = {} if data is None else data
        validate(op, data)
        if not self.actions.acquire(blocking=False):
            raise ValueError('Another action is in progress')
        try:
            # Wait out a background ping without queuing another user's input.
            # Check the displayed view only after the host exchange is free.
            with self.exchange:
                return self._action(op, data, view)
        finally:
            self.actions.release()

    def check_view(self, view):
        if view is not None and (self.device is None or view != self.view_id(self.device)):
            raise ValueError('The displayed frame or pending requests changed. Check the screen and retry.')

    def _action(self, op, data, view):
        try:
            self.log('action', op=op, data=data)
            self.check_view(view)
            if op != 'fresh':
                self.check()
                if op != 'sync' and not getattr(self.device.screen, 'valid', True):
                    raise RuntimeError(self.device.screen.error or 'No complete USB screen, request sync')
            result = self.perform(op, data, view=view) or {}
            self.request('barrier')
            if self.backend in BLE_STREAM:
                self.finish_ble_write()
            self.check()
            self.verify()
            if op not in ('pair', 'tick') and 'file' not in result:
                result['file'] = self.snapshot(data.get('name', op) if op == 'capture' else op)
            self.log('done', op=op, result=result)
            return result
        except Exception as exc:
            self.log('rejected', op=op, error=str(exc))
            raise

    def perform(self, op, data, *, view=None):
        dev = self.device
        if op == 'sync' and hasattr(dev, 'sync'):
            dev.sync()
        elif op == 'fresh':
            if self.reset_lab:
                # Keep the same serial descriptor and chip. Replacing virtual
                # flash here would conceal a broken reset on a physical board.
                self.clear_usb()
                return
            if self.physical:
                raise ValueError('Fresh start requires explicit --reset-lab')
            self.stop()
            self.start()
        elif op == 'reboot':
            link = data.get('link', 'usb')
            if link == 'ble' and (not dev.radio or not self.state.get('paired')):
                raise ValueError('BLE restart requires an enrolled radio')
            if dev.radio and dev.radio.conn:
                self.perform('disconnect', {})
            if self.backend == 'serial-ble' and link != 'ble':
                self.request('native-stop')
            self.request('detach')
            dev.reboot()
            if link == 'ble':
                self.perform('ble', {})
            else:
                self.connect_usb()
            dev.advance(1800)
        elif op == 'capture':
            return  # Snapshot only after verifying this frame, including any final USB strips.
        elif op in ('step', 'tick', 'wait'):
            if self.physical != (op == 'wait'):
                raise ValueError('A physical clock cannot be stepped')
            ms = 250 if op == 'tick' else data.get('ms', 1000)
            if type(ms) is not int or not 10 <= ms <= 120000:
                raise ValueError('Step must be 10–120000 ms')
            while ms > 0:
                self.heartbeat()
                amount = min(4000, ms)
                dev.advance(amount)
                ms -= amount
        elif op in ('tap', 'hold', 'swipe', 'key'):
            g = gesture(self.board, dev.screen.size, op, data)
            self.heartbeat()
            self.check_view(view)
            dev.interact(g)
            dev.advance(1600)
        elif op in ('pair', 'notify', 'approval', 'question'):
            self.heartbeat()
            previous = self.last_frame
            value = self.request(op, **data)
            if 'ble' in self.state.get('links', []):
                self.finish_ble_write()
            # Keep the summary open for inspection before the firmware's
            # 2 s intentional auto-read threshold.
            dev.advance(1300 if op == 'notify' else 2100)
            if (self.physical and self.board == 'passport' and op == 'notify'
                    and value.get('delivered') and not self.state.get('pending')):
                # The physical C3 can spend most of the first 1.3 s drawing the
                # card. PassportKeys needs 120 ms of neutral samples *after*
                # that redraw. Include time for the first poll and scheduling.
                self.until(lambda: self.last_frame is not previous, 'notification refresh', 3000)
                remaining = self.last_frame['ms'] + 220 - dev.ms
                if remaining > 0:
                    dev.advance(remaining)
            return value
        elif op == 'usb':
            self.connect_usb()
        elif op == 'detach':
            self.request('detach')
        elif op in ('ble', 'disconnect'):
            if not dev.radio:
                raise ValueError('BLE is unavailable on this target')
            if op == 'ble':
                if not self.state.get('paired') or dev.radio.conn:
                    raise ValueError('Pair over USB first and close any existing BLE session')
                target = self.request('radio-target')['id']
                self.request('detach')
                self.replayed.clear()
                if self.backend in BLE_STREAM:
                    dev.select_ble(target)
                else:
                    dev.radio_call(dev.radio.connect(target))
                    self.request('radio')
                self.until(lambda: self.state.get('links') == ['ble'], 'authenticated BLE hello',
                           20000 if self.physical else 8000)
                self.last_ping = dev.ms
                self.drain_replay()
                self.finish_ble_write()
                dev.advance(1400)
            else:
                if not dev.radio.conn:
                    raise ValueError('No BLE connection')
                if self.backend in BLE_STREAM:
                    self.finish_ble_write()
                    dev.drop_ble()
                else:
                    dev.radio_call(dev.radio.conn.disconnect())
                self.until(lambda: 'ble' not in self.state['connected'], 'GATT disconnect')
                dev.advance(500)
        else:
            raise ValueError('Unknown action')

    def heartbeat(self):
        if self.device.ms - self.last_ping >= 12000:
            self.request('heartbeat')
            self.last_ping = self.device.ms
            self.device.advance(300)


def run_name(board, backend):
    ident = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S.%fZ')
    return f'{ident}-{board}-{backend}'


@contextmanager
def session(board, no_build=False, backend='emu', port=None, *, name=None, runs=None, reset_lab=False, trial=None):
    physical = backend in PHYSICAL
    if backend == 'serial-ble' and (sys.platform != 'darwin' or not reset_lab or os.getenv('CI')):
        raise ValueError('Use a local macOS bench with --reset-lab for CoreBluetooth')
    if physical:
        if not port or not re.fullmatch(r'/dev/(?:(?:cu|tty)\.usbmodem[\w.-]+|ttyACM\d+)', port):
            raise ValueError('Supply a dedicated test USB device with --port')
        identity = re.sub(r'^/dev/(cu|tty)\.', '/dev/', os.path.realpath(port))
    # Independent worktrees can run a simulator suite at the same time.
    # Never queue an interactive session or a physical command for a later device.
    wait = 180 if runs and not physical else 0
    with reserve(f'emu:{board}', wait=wait), reserve(f'usb:{identity}') if physical else nullcontext():
        dest = (runs or CACHE / 'runs') / (name or run_name(board, backend))
        dest.mkdir(parents=True, mode=0o700)
        print(f'Evidence  {dest}', flush=True)
        def git(*args):
            return subprocess.check_output(['git', *args], cwd=ROOT, text=True).strip()

        manifest = dict(started=stamp(), board=board, backend=backend, physical=physical,
                        emulator=None if physical else VERSION, commit=git('rev-parse', 'HEAD'),
                        dirty=bool(git('status', '--porcelain')), sources=source_digest(),
                        virtualBle=virtual_ble(board, backend),
                        btDisabledInVirtualNvs=backend == 'release' or (board == 'wave' and backend == 'emu'),
                        testStream=backend in STREAM,
                        silentCues=backend in STREAM,
                        nativeBle=backend == 'serial-ble',
                        idleStackBytes=4096 if backend == 'hci' else None,
                        screenBaselines=sha(HERE / 'screens.json'),
                        notificationBaselines=sha(HERE / 'notification-states.json'),
                        replayBaselines=sha(HERE / 'replay-screens.json'),
                        node=subprocess.check_output(['node', '--version'], text=True).strip(),
                        built=False, firmware=None)
        if trial:
            manifest['trial'] = trial
        if assisted(board, backend):
            from s3 import ASSIST, STACK
            manifest.update(s3Assist=ASSIST, idleStackBytes=STACK)
            print(f'S3 assist  ESP-EMU direct app boot, {STACK} bytes per idle stack in virtual IRAM', flush=True)
        lab = None
        phase = 'prepare'
        try:
            build = None
            if backend == 'release':
                build = release(board)
            else:
                project = project_for(board, staged_profile(backend), prepare=not (physical or no_build))
                build = project / '.pio/build' / TARGETS[board]
                if not physical and not no_build:
                    phase = 'build'
                    build = compile_board(board, project, dest / 'build.log')
                    manifest['built'] = True
            if build:
                app = app_binary(board, build, backend)
                if not manifest['built']:
                    check_profile(app, backend in STREAM, ble=backend in BLE_STREAM)
                manifest['firmware'] = sha(app)
                if backend != 'release':
                    manifest['artifacts'] = current_stream(build, manifest['sources']) if physical else artifacts(build)
                if manifest['built']:
                    manifest['buildLog'] = sha(dest / 'build.log')
            save_json(dest / 'manifest.json', manifest)
            phase = 'start'
            lab = Lab(board, build, dest, backend, port, manifest['firmware'])
            lab.reset_lab = reset_lab and backend in STREAM
            lab.start()
            manifest['reportedVersion'] = lab.state.get('fw')
            lab.snapshot('boot')
            phase = 'run'
            try:
                yield lab
            finally:
                if lab.reset_lab:
                    with lab.actions, lab.exchange:
                        if lab.device.armed and lab.device.screen.valid and not lab.failure:
                            lab.clear_usb(closing=True)
                        else:
                            lab.log('cleanup-skipped', reason='No healthy test stream')
        except BaseException as exc:
            manifest.update(failedAt=phase, error=str(exc) or type(exc).__name__)
            raise
        finally:
            if lab:
                try:
                    lab.stop()
                except Exception as exc:
                    manifest.setdefault('error', str(exc) or type(exc).__name__)
                if lab.failure:
                    manifest.setdefault('error', lab.failure)
                lab.log('end', phase=phase, error=manifest.get('error'))
            manifest['ended'] = stamp()
            save_json(dest / 'manifest.json', manifest)
            if not (dest / 'result.json').exists():
                save_json(dest / 'result.json', dict(board=board, backend=backend,
                          status='fail' if 'error' in manifest else 'observed',
                          evidence=('physical BLE and USB' if backend == 'serial-ble' else
                                    'physical serial' if physical else 'simulator'),
                          phase=phase, error=manifest.get('error'), assertion='not evaluated',
                          visual='not evaluated by this program'))
            if 'error' in manifest and 'failedAt' not in manifest:
                raise RuntimeError(manifest['error'])
