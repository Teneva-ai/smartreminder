"""Opt-in Apple Silicon USB trial. Never called by the lab server, ordinary verification or CI."""
import argparse
from contextlib import contextmanager, redirect_stdout
import fcntl
from hashlib import md5, sha256
import io
import json
import os
from pathlib import Path
import re
import select
import signal
import subprocess
import sys
import time

from build import (BOARDS, CACHE, ROOT, TARGETS, app_binary, artifacts, check_profile, current_stream,
                   project_for, release, source_digest)
from device import reserve, run_name, save_json, stamp
import mac_usb
from stream import active_trial, trial_target, usb_identity

HOME = Path.home() / '.agentreminder'
HOST = HOME / 'app/host/agentreminder.js'
APP = 0x10000
# chip, application chip ID, JEDEC capacity exponent, safe app write limit, subtype
MODELS = {'passport': ('ESP32-C3', 5, 23, 0x300000, 0), 'wave': ('ESP32-S3', 9, 24, 0x600000, 16)}


def require(ok, reason):
    if not ok:
        raise RuntimeError(reason)


def digest(data):
    return sha256(data).hexdigest()


def validate_image(board, data):
    _, chip, _, size, _ = MODELS[board]
    require(256 < len(data) <= size and data[0] == 0xe9 and int.from_bytes(data[12:14], 'little') == chip
            and data[23] == 1 and sha256(data[:-32]).digest() == data[-32:], 'Wrong application type, size or hash')


def validate_table(board, table):
    import struct
    _, _, capacity, length, subtype = MODELS[board]
    require(len(table) == 0xc00, 'Unexpected build partition table size')
    spans, apps = [], []
    for i in range(0, len(table), 32):
        magic, kind, sub, start, size, label, flags = struct.unpack_from('<HBBII16sI', table, i)
        if magic == 0xebeb:
            require(i and table[i:i+16] == b'\xeb\xeb' + b'\xff' * 14
                    and table[i+16:i+32] == md5(table[:i]).digest()
                    and table[i+32:] == b'\xff' * (len(table) - i - 32), 'Partition checksum mismatch')
            break
        require(magic == 0x50aa and start >= 0x9000 and size and start + size <= 1 << capacity
                and not (start % 4096 or size % 4096),
                'Unexpected partition entry')
        spans.append((start, start + size))
        if kind == 0:
            apps.append((start, size, sub, flags))
            app_entry = i
    else:
        raise RuntimeError('No partition checksum')
    spans.sort()
    require(apps == [(APP, length, subtype, 0)] and all(a[1] <= b[0] for a, b in zip(spans, spans[1:])),
            'Unexpected application partition or overlap')
    return app_entry, i


def partition_hash(board, table, sector):
    """Compare a read-only sector with the build or the original Passport factory layout."""
    app_entry, checksum = validate_table(board, table)
    expected = table.ljust(4096, b'\xff')
    if board == 'passport' and sector != expected:
        # The factory table describes the rest of flash as a single app. Identity
        # and assets can live inside that span. Never extend the 3 MiB write limit.
        require(app_entry == 64 and checksum == 96, 'Unexpected Passport partition order')
        expected = bytearray(expected)
        expected[app_entry+8:app_entry+12] = (0x7f0000).to_bytes(4, 'little')
        expected[checksum+16:checksum+32] = md5(expected[:checksum]).digest()
    require(sector == expected, 'Unrecognized physical partition table')
    return digest(sector)


def status():
    output = subprocess.check_output(['node', HOST, 'status'], text=True, timeout=5)
    if not output.startswith('{'):
        raise RuntimeError('The installed service is unavailable')
    return json.loads(output)


def check_link(state, board, port, ident, version):
    links = state['usbDevices']
    require(len(links) == 1, 'Keep only the selected board on USB')
    link, = links
    info = link['info']
    require(link['kind'] == 'usb' and link['name'] == Path(port).name and info.get('usbPairVerified') is True
            and info['id'].lower() == ident and info['board'] == BOARDS[board] and info['fw'] == version,
            'Paired USB identity, model, port or version changed')
    return info


@contextmanager
def update_lock():
    path = HOME / 'firmware-update.pid'
    with open(path, 'a+') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        lock.seek(0)
        owner = lock.read().strip()
        if owner:
            require(owner.isdecimal() and int(owner) > 0, 'Unexpected update lock')
            try:
                os.kill(int(owner), 0)
            except ProcessLookupError:
                pass
            else:
                raise RuntimeError('Firmware update already active')
        lock.seek(0)
        lock.truncate()
        lock.write(str(os.getpid()) + '\n')
        lock.flush()
        fcntl.flock(lock, fcntl.LOCK_UN)
        try:
            yield
        finally:
            fcntl.flock(lock, fcntl.LOCK_EX)
            lock.seek(0)
            if lock.read().strip() == str(os.getpid()):
                lock.seek(0)
                lock.truncate()


@contextmanager
def handoff(board, port, ident, version, *, ble=False):
    # Same lock and target-aware handoff as flash.sh --menu-update. Keep the service running.
    from serial.tools.list_ports import comports
    require([p.device for p in comports() if p.vid == 0x303a and p.pid == 0x1001] == [port],
            'Connect just one USB-JTAG board before handoff')
    with update_lock():
        state = status()
        info = check_link(state, board, port, ident, version)
        require(not state['pending'] and not (HOME / 'inbox-upgrade.json').exists()
                and state['pid'] == int((HOME / 'daemon.pid').read_text()),
                'Pending approval, service upgrade or wrong local service')
        if ble:
            require(ble_returned(state, board, ident, version)
                    and ident in {v.lower() for v in state['pairedDeviceIds']}
                    and mac_usb.owners(port) == {state['pid']}, 'Unconfirmed USB and BLE ownership')
        result = subprocess.run(['node', HOST, 'firmware-prepare', 'en', info['id'], info['board'],
                                 port, version], timeout=8, capture_output=True)
        require(result.returncode == 0, 'The installed service refused to release this USB target')
        yield state


def verify_volume(before, after, ident):
    """Compare only the target's authenticated USB reports. Never send a preference."""
    def reported(state):
        return next((link['info'].get('soundLevel') for link in state['usbDevices']
                     if link['info']['id'].lower() == ident), None)
    level = reported(before)
    if level is None:
        return False  # Older firmware may not expose a level.
    require(level in ('muted', 'quiet', 'soft', 'loud') and reported(after) == level,
            'Original volume was not confirmed')
    return True


class OnlinePair:
    """Standalone bench handoff, separate from a menu upgrade. The peer stays on USB and BLE."""

    def check(self, state, *, released=False, returning=False, programming=False):
        from serial.tools.list_ports import comports
        ports = [p.device for p in comports() if (p.vid, p.pid) == (0x303a, 0x1001)]
        require(len(ports) == 2 and set(ports) == {self.target[1], self.peer[1]},
                'Expected both named USB ports')
        require(state['pid'] == self.pid == int((HOME / 'daemon.pid').read_text())
                and set(state['pairedDeviceIds']) == self.pairings, 'Local service or pairings changed')
        require(returning or (not state['pending'] and not (HOME / 'inbox-upgrade.json').exists()),
                'Pending requests or service upgrade')
        expected = [self.peer] if released else [self.target, self.peer]
        require(len(state['usbDevices']) == len(expected), 'Unexpected USB link count')
        for key, port, ident, version in expected:
            links = [link for link in state['usbDevices'] if link['name'] == Path(port).name]
            check_link(dict(usbDevices=links), key, port, ident, version)
            require(ble_returned(state, key, ident, version) and ident in {p.lower() for p in self.pairings}
                    and usb_identity(port) == ident and mac_usb.owners(port) == {self.pid},
                    'Unconfirmed USB owner, pairing or BLE link')
        if released:
            owners = {os.getpid()} if programming else set()
            require(usb_identity(self.target[1]) == self.target[2] and mac_usb.owners(self.target[1]) == owners,
                    'Selected port not released or identity changed')

    @contextmanager
    def acquire(self, board, port, ident, version):
        with mac_usb.helper() as reconnect, update_lock():
            with reserve('usb:' + port.replace('/dev/cu.', '/dev/')):
                state = status()
                self.target = board, port, ident, version
                self.original = state
                self.pid, self.pairings = state['pid'], set(state['pairedDeviceIds'])
                other = next(key for key in BOARDS if key != board)
                peers = [link for link in state['usbDevices'] if link['info']['board'] == BOARDS[other]]
                require(len(peers) == 1 and re.fullmatch(r'cu\.usbmodem[\w.-]+', peers[0]['name']),
                        'Expected a verified board of the other model')
                info = peers[0]['info']
                self.peer = other, '/dev/' + peers[0]['name'], info['id'].lower(), info['fw']
                require(self.peer[2] != ident, 'Duplicate USB identity')
                self.check(state)
                prior, peer = mac_usb.registry_id(ident), mac_usb.registry_id(self.peer[2])
                require(prior != peer, 'Ambiguous USB selection')
                # The service keeps existing links and suspends new scans while the
                # firmware lock is live. Only the selected USB device reconnects.
                reconnect(port, ident, prior)
                end = time.monotonic() + 15
                while time.monotonic() < end:
                    time.sleep(.5)
                    state = status()
                    if len(state['usbDevices']) == 1 and os.path.exists(port):
                        break
                else:
                    raise RuntimeError('Timed out waiting for the selected USB port to return')
                self.check(state, released=True)
                require(mac_usb.registry_id(ident) != prior and mac_usb.registry_id(self.peer[2]) == peer,
                        'Wrong USB device re-enumerated')
                final = status()
                require(final['pid'] == self.pid and not final['pending'], 'Service or requests changed during USB handoff')
                check_link(final, *self.peer)
                print('Selected USB port released. Service and peer remain online.', flush=True)
            yield final

    def confirm(self, board, port, ident, version, log):
        end = time.monotonic() + 85
        while time.monotonic() < end:
            time.sleep(2)
            try:
                state = status()
                self.check(state, returning=True)
                volume = verify_volume(self.original, state, ident)
            except (RuntimeError, ValueError, OSError, subprocess.SubprocessError):
                continue
            log('Verified both original USB versions, pairings and BLE on the same running service.',
                paired=True, peerVerified=True, bleReturned=True, serviceUnchanged=True, volumeVerified=volume)
            return
        raise RuntimeError('Check the return of both production links')


def before_write(port, ident, initial, pair):
    """The release handshake may be several minutes old by the end of backup."""
    from serial.tools.list_ports import comports
    state = status()
    require((HOME / 'firmware-update.pid').read_text().strip() == str(os.getpid()),
            'Lost the service firmware lock')
    if pair:
        pair.check(state, released=True, programming=True)
        return
    require(state['pid'] == initial['pid'] == int((HOME / 'daemon.pid').read_text())
            and set(state['pairedDeviceIds']) == set(initial['pairedDeviceIds'])
            and not state['pending'] and not (HOME / 'inbox-upgrade.json').exists(),
            'Service, pairings or pending work changed during backup')
    require([p.device for p in comports() if (p.vid, p.pid) == (0x303a, 0x1001)] == [port]
            and not state['usbDevices'] and usb_identity(port) == ident and mac_usb.owners(port) == {os.getpid()},
            'USB target or programmer ownership changed during backup')


@contextmanager
def loader(board, port, ident, table):
    import esptool
    require(esptool.__version__ == '4.9.0', 'Use esptool==4.9.0 in the lab environment')
    require(usb_identity(port) == ident, 'USB serial changed')
    validate_table(board, table)
    name, _, capacity, _, _ = MODELS[board]
    # Keep one live descriptor from the ROM identity check through read, write and verification.
    with redirect_stdout(io.StringIO()):
        esp = esptool.detect_chip(port)
    try:
        require(esp.CHIP_NAME == name and not esp.secure_download_mode and not esp.IS_STUB
                and bytes(esp.read_mac())[::-1].hex() == ident and not esp.get_secure_boot_enabled()
                and not esp.get_flash_encryption_enabled(), 'Unexpected chip, identity or protected target')
        with redirect_stdout(io.StringIO()):
            esp = esp.run_stub()
        require(esp.IS_STUB and (esp.flash_id() >> 16 & 255) == capacity, 'Unexpected flash capacity')
        esp.flash_set_parameters(1 << capacity)
        layout = partition_hash(board, table, esp.read_flash(0x8000, 4096))
        yield esp, layout
    finally:
        try:
            esp.hard_reset()
        finally:
            esp._port.close()


def read_app(esp, length, phase):
    """Keep long reads observable even while the board is in the ROM loader."""
    reported = 0

    def progress(done, total):
        nonlocal reported
        if done > reported and (done == total or done - reported >= 1024 * 1024):
            reported = done
            try:
                print(f'{phase} {done:,} / {total:,} bytes', flush=True)
            except (OSError, ValueError):
                pass  # A closed terminal must not interrupt the restore.
    return esp.read_flash(APP, length, progress)


def write_app(esp, data):
    require(esp.CHIP_NAME in {c[0] for c in MODELS.values()}
            and 0 < len(data) <= next(c[3] for c in MODELS.values() if c[0] == esp.CHIP_NAME),
            'Application would exceed the selected partition')
    from esptool.cmds import write_flash
    original = io.BytesIO(data)
    original.name = 'app.bin'
    args = argparse.Namespace(addr_filename=[(APP, original)], compress=True, no_compress=False,
                              no_stub=False, force=False, erase_all=False, encrypt=False, encrypt_files=None,
                              flash_mode='keep', flash_freq='keep', flash_size='keep')
    # A reconnect must re-check chip identity and partition layout.
    esp.WRITE_FLASH_ATTEMPTS = 1
    with redirect_stdout(io.StringIO()):
        write_flash(esp, args)
    require(read_app(esp, len(data), 'Readback') == data, 'Application readback mismatch')


def save_original(esp, length, old, backup):
    saved = read_app(esp, length, 'Backup')
    require(len(saved) == length and saved.startswith(old) and esp.flash_md5sum(APP, length) == md5(saved).hexdigest(),
            'Backup differs from the released application or device checksum. Nothing written.')
    with backup.open('xb') as f:
        f.write(saved)
        f.flush()
        os.fsync(f.fileno())
    require(saved == backup.read_bytes(), 'Backup verification failed')
    return saved


def wait_for_restore_port(port, ident):
    """A reset or interrupted read may temporarily remove the USB callout."""
    end = time.monotonic() + 20
    while not os.path.exists(port):
        require(time.monotonic() < end, 'Timed out waiting for the original USB port. Keep the verified backup.')
        time.sleep(.25)
    # Wait only for absence. Never retry a different device, a busy port or
    # an ambiguous identity. The loader rechecks the ROM on its live handle.
    require(usb_identity(port) == ident, 'USB identity changed before restoration')
    require(not mac_usb.owners(port), 'USB port in use before restoration')


def restore_app(esp, saved, test, verified):
    """Never replace a different application, even on the same chip and partition."""
    # Flashing erases whole sectors. The end of a longer original remains untouched.
    written = test.ljust((len(test) + 4095) & ~4095, b'\xff')
    expected = written[:len(saved)] + saved[len(written):]
    checksum = esp.flash_md5sum(APP, len(saved))
    if checksum == md5(saved).hexdigest():
        require(read_app(esp, len(saved), 'Original') == saved, 'Original readback mismatch')
        return
    if checksum != md5(expected).hexdigest():
        require(not verified, 'Test application changed during trial. Keep the backup.')
        # The initial write may have stopped mid-sector. Only permit original,
        # erased or attempted bytes, with no unrelated change outside the write.
        current = read_app(esp, len(saved), 'Interrupted write')
        require(len(current) == len(saved) and md5(current).hexdigest() == checksum
                and current[len(written):] == saved[len(written):]
                and all(b in (old, new, 0xff) for b, old, new in zip(current, saved, written)),
                'Unknown data after interrupted write. Keep the backup.')
    write_app(esp, saved)


@contextmanager
def temporary_app(board, port, ident, table, old, test, length, backup, log, *, guard):
    key = 'usb:' + port.replace('/dev/cu.', '/dev/')
    rollback = verified = False
    try:
        with reserve(f'emu:{board}'), reserve(key), loader(board, port, ident, table) as (esp, layout):
            log('Chip and partitions verified. The screen and input are offline during backup and programming.',
                physicalPartitions=layout)
            saved = save_original(esp, length, old, backup)
            original_hash = digest(saved)
            log('Backup verified. Rechecking the handoff before programming.', backup=original_hash)
            guard()
            rollback = True
            write_app(esp, test)
            verified = True
        log('Test application verified. Waiting for USB.', testVerified=True)
        time.sleep(3)
        yield
    finally:
        if rollback:
            # An interruption during the trial must not skip restoration.
            try:
                log('Restoring the original application.')
            except (OSError, ValueError):
                pass  # Losing the log or terminal must not prevent a verified restore.
            require(digest(saved) == original_hash and backup.read_bytes() == saved, 'Backup changed')
            with reserve(key, wait=10):
                wait_for_restore_port(port, ident)
                with loader(board, port, ident, table) as (esp, returning):
                    require(returning == layout, 'Physical partition table changed during trial')
                    restore_app(esp, saved, test, verified)
            log('Original application restored and read back.', restored=True)


def ble_returned(state, board, ident, version):
    links = [link['info'] for link in state['devices']
             if link['kind'] == 'ble' and link['info'].get('id', '').lower() == ident]
    return len(links) == 1 and links[0].get('board') == BOARDS[board] and links[0].get('fw') == version


def confirm_return(board, port, ident, version, log, *, original=None, ble=True):
    end = time.monotonic() + 65
    while time.monotonic() < end:
        time.sleep(2)
        try:
            state = status()
            # A second paired board may have arrived after a single-board
            # handoff. Verify only the original target on its original port.
            links = [link for link in state['usbDevices'] if link['name'] == Path(port).name]
            check_link(dict(usbDevices=links), board, port, ident, version)
            volume = original is not None and verify_volume(original, state, ident)
            if original is not None:
                require(state['pid'] == original['pid'] == int((HOME / 'daemon.pid').read_text())
                        and set(state['pairedDeviceIds']) == set(original['pairedDeviceIds'])
                        and ident in {v.lower() for v in state['pairedDeviceIds']}
                        and usb_identity(port) == ident and mac_usb.owners(port) == {state['pid']}
                        and (not ble or ble_returned(state, board, ident, version)), 'Waiting for original pairing')
        except (RuntimeError, ValueError, OSError, subprocess.SubprocessError):
            continue
        log('Original service, version and required links verified.', paired=True,
            bleReturned=original is not None and ble, serviceUnchanged=original is not None, volumeVerified=volume)
        return
    raise RuntimeError('Original application restored. Could not confirm all original links.')


def original_app(board, version, table, *, build=None, confirmed=None):
    """Use the release by default. A development board needs its own reviewed ordinary build."""
    if build is None:
        require(confirmed is None, 'An original build path is required with the original digest')
        path = app_binary(board, release(board), 'release')
    else:
        path = build / 'firmware.bin'
        require(confirmed and build.name == TARGETS[board] and artifacts(build)['app'] == confirmed
                and (build / 'partitions.bin').read_bytes() == table, 'Wrong original build, hash or layout')
    check_profile(path, False)
    data = path.read_bytes()
    validate_image(board, data)
    require((build is None or digest(data) == confirmed) and re.fullmatch(r'\d+\.\d+\.\d+', version)
            and (version + '\0').encode() in data, 'Original version or digest mismatch')
    return data


def trial(args):
    import esptool
    require(not os.getenv('CI'), 'Never run the programmer in CI')
    require(sys.platform == 'darwin' and esptool.__version__ == '4.9.0', 'Requires macOS and esptool 4.9.0')
    require(os.environ.get('AGENTREMINDER_HOME', str(HOME)) == str(HOME), 'Expected the installed service home')
    require(args.hold and sys.stdin.isatty() or args.output and not args.output.exists(),
            'Use a terminal for --hold or select a new --output directory')
    board, port = args.board, args.port
    require(re.fullmatch(r'/dev/cu\.usbmodem[\w.-]+', port), 'Expected a named macOS USB port')
    ident = usb_identity(port)
    require(re.fullmatch('[a-f0-9]{4,12}', args.suffix.lower()) and ident.endswith(args.suffix.lower()),
            'Wrong USB target')
    if args.ble:
        from suite import verify
        require(args.radio_suite and verify(args.radio_suite, require_radios=True) == 0,
                'Verify both virtual BLE streaming images before a physical trial')
        helper = ROOT / 'host/bluetooth/smartreminder-helper'
        require(os.access(helper, os.X_OK) and subprocess.run(
            ['codesign', '--verify', '--strict', helper], timeout=8).returncode == 0, 'Invalid Bluetooth helper')
    else:
        require(not (args.radio_suite or args.original_build or args.confirm_original),
                'USB-only trials require the bundled release')
    profile = 'stream-ble' if args.ble else 'stream'
    build = project_for(board, profile, prepare=False) / '.pio/build' / TARGETS[board]
    app = build / 'firmware.bin'
    check_profile(app, True, ble=args.ble)
    hashes = current_stream(build, source_digest())
    test = app.read_bytes()
    require(digest(test) == hashes['app'] == args.confirm_write, 'Review the exact test build SHA-256 before writing')
    table = (build / 'partitions.bin').read_bytes()
    require(digest(table) == hashes['partitions'], 'Partitions changed')
    validate_table(board, table)
    old = original_app(board, args.version, table, build=args.original_build, confirmed=args.confirm_original)
    validate_image(board, test)
    length = (max(len(old), len(test)) + 4095) & ~4095
    require(length <= MODELS[board][3], 'Write beyond application partition')
    history = CACHE / 'backups' / run_name(board, 'trial')
    history.mkdir(parents=True, mode=0o700)
    backup = history / 'original.bin'
    pair = OnlinePair() if args.keep_peer_online else None
    params = board, port, ident, args.version
    acquire = pair.acquire(*params) if pair else handoff(*params, ble=args.ble)
    writing = handed_off = False

    def guard():
        nonlocal writing
        before_write(port, ident, baseline, pair)
        writing = True

    def confirm(*params):
        if pair:
            pair.confirm(*params)
        else:
            confirm_return(*params, original=baseline, ble=args.ble)
    record = dict(started=stamp(), trialId=os.urandom(16).hex(), board=board, version=args.version, application=hashes['app'],
                  handoff='online-pair' if pair else 'service', profile=profile,
                  originalSource='reviewed build' if args.original_build else 'release',
                  original=digest(old), partitions=digest(table), offset=APP, bytes=length)
    def log(phase, **data):
        record.update(phase=phase, updated=stamp(), **data)
        save_json(history / 'trial.json', record)
        print(phase, flush=True)

    print('Private backup', history, flush=True)
    log('Checking service and USB handoff.')
    try:
        with acquire as baseline:
            handed_off = True
            require(not mac_usb.owners(port), 'Another task owns the USB device')
            with temporary_app(board, port, ident, table, old, test, length, backup, log, guard=guard):
                marker = active_trial()
                save_json(marker, trial_target(os.getpid(), board, port, ident, hashes['app']))
                try:
                    if args.hold:
                        print('BENCH READY. Enter to restore. Auto-restore after 30 minutes.', flush=True)
                        if select.select([sys.stdin], [], [], 1800)[0]:
                            sys.stdin.readline()
                        return 0
                    from suite import finish_trial, run
                    result = run(board, 'serial-ble' if args.ble else 'serial', False, False, args.output,
                                 port=port, trial=dict(id=record['trialId'], handoff=record['handoff']))
                finally:
                    marker.unlink(missing_ok=True)
    finally:
        if record.get('restored'):
            confirm(*params, log)
        elif handed_off and not writing:
            # Entering the ROM resets the board even if a guard rejects it before writing.
            def returned(_, **fields):
                log('Preflight stopped before writing. Production link verified.', written=False, **fields)
            confirm(*params, returned)
    return result or finish_trial(args.output / 'suite.json', record)


if __name__ == '__main__':
    os.umask(0o077)
    def interrupt(*_):
        raise KeyboardInterrupt
    for signum in (signal.SIGHUP, signal.SIGTERM):
        signal.signal(signum, interrupt)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('board', choices=BOARDS)
    parser.add_argument('--port', required=True)
    parser.add_argument('--suffix', required=True)
    parser.add_argument('--version', required=True)
    parser.add_argument('--confirm-write', required=True, help='authorized test firmware SHA-256')
    parser.add_argument('--ble', action='store_true', help='explicitly select the isolated CoreBluetooth trial')
    parser.add_argument('--radio-suite', type=Path, help='current radios/suite.json for --ble')
    parser.add_argument('--original-build', type=Path, help='authorized ordinary development build to match in flash')
    parser.add_argument('--confirm-original', help='reviewed SHA-256 of that exact original application')
    parser.add_argument('--keep-peer-online', action='store_true',
                        help='two paired boards on USB and BLE, reconnect only the selected USB device')
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument('--hold', action='store_true', help='run a separate lab session, exit it before restoring')
    action.add_argument('--output', type=Path, help='run a serial suite then restore automatically')
    sys.exit(trial(parser.parse_args()))
