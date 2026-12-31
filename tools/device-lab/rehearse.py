"""Optional application rollback drill. Only ESP-EMU, loopback UART and disposable files."""
import argparse
from contextlib import contextmanager
import os
from pathlib import Path
import signal
import socket
import subprocess
import tempfile
import time

import build
from device import reserve, run_name, save_json
from trial import (APP, MODELS, digest, require, save_original, validate_image, validate_table,
                   write_app)


@contextmanager
def rom(board, flash, table, log):
    import esptool
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        address = '127.0.0.1:' + str(sock.getsockname()[1])
    name, _, exponent, _, _ = MODELS[board]
    command = build.emulator_command(flash.parent) + [
        '--chip', name.lower().replace('-', ''), '--firmware', flash, '--save-state',
        '--net', 'user,restrict=yes,net=10.0.2.0/24', '--strap-mode', '0x04', '--uart-tcp', address]
    with log.open('xb') as output, subprocess.Popen(
            command, cwd=flash.parent, stdin=subprocess.PIPE, stdout=output, stderr=output) as chip:
        try:
            time.sleep(.6)
            require(chip.poll() is None, 'Virtual ROM did not start')
            esp = esptool.detect_chip('socket://' + address, connect_mode='no_reset', connect_attempts=4)
            try:
                require(esp.CHIP_NAME == name and not esp.IS_STUB, 'Unexpected virtual chip')
                esp = esp.run_stub()
                require((esp.flash_id() >> 16 & 255) == exponent, 'Wrong virtual flash size')
                esp.flash_set_parameters(1 << exponent)
                require(esp.read_flash(0x8000, len(table)) == table, 'Virtual partition mismatch')
                yield esp
            finally:
                esp._port.close()
        finally:
            if chip.poll() is None:
                chip.send_signal(signal.SIGINT)
            try:
                require(chip.wait(timeout=10) == 0, 'Virtual chip shutdown failed')
            except subprocess.TimeoutExpired:
                chip.kill()
                raise


def rehearse(board):
    import esptool
    from esptool.loader import StubFlasher
    require(esptool.__version__ == '4.9.0', 'Use esptool==4.9.0 in the lab environment')
    # The default v1 stub faults on the virtual C3 at flash_begin. The
    # physical trial runs in a different process and keeps esptool's defaults.
    stub = '2' if board == 'passport' else '1'
    StubFlasher.set_preferred_stub_subdir(stub)
    folder = build.CACHE / 'drills' / run_name(board, 'rom')
    folder.mkdir(mode=0o700, parents=True)
    print('Simulator rollback evidence', folder, flush=True)
    started = time.monotonic()
    with tempfile.TemporaryDirectory(dir=folder) as tmp:
        release = build.release(board)
        flash, _ = build.image(board, release, Path(tmp), 'release')
        staged = build.project_for(board, 'stream', prepare=False) / '.pio/build' / build.TARGETS[board]
        hashes = build.current_stream(staged, build.source_digest())
        table = (staged / 'partitions.bin').read_bytes()
        new = (staged / 'firmware.bin').read_bytes()
        old = build.app_binary(board, release, 'release').read_bytes()
        validate_table(board, table)
        validate_image(board, new)
        validate_image(board, old)
        require(digest(new) == hashes['app'] and digest(table) == hashes['partitions'], 'Build changed')
        length = (max(len(old), len(new)) + 4095) & ~4095
        end = APP + length
        size = 1 << MODELS[board][2]
        before = bytearray(flash.read_bytes().ljust(size, b'\xff'))
        # Erasing a sector already full of FF would otherwise be invisible.
        guard = b'SIMULATION-OUTSIDE-APP-CONTROL-ONLY'
        before[end:end + len(guard)] = before[-len(guard):] = guard
        flash.write_bytes(before)
        with rom(board, flash, table, folder / 'write.log') as esp:
            original = save_original(esp, length, old, Path(tmp) / 'sectors.bin')
            write_app(esp, new)
        current = flash.read_bytes()
        require(current[APP:APP + len(new)] == new and current[:APP] == before[:APP]
                and current[end:] == before[end:], 'Wrong application or modified neighboring sectors')
        with rom(board, flash, table, folder / 'restore.log') as esp:
            write_app(esp, original)
        restored = flash.read_bytes()
        require(restored == before, 'Rollback did not restore the entire simulated flash')
        save_json(folder / 'simulation.json', dict(
            board=board, physical=False, emulator=build.VERSION, esptool=esptool.__version__, stub=stub,
            affected=length, before=digest(before), application=digest(new), restored=digest(restored),
            seconds=round(time.monotonic() - started, 2)))
        print(f'{board} virtual rollback passed ({size} bytes compared). No physical device used.')


if __name__ == '__main__':
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('board', choices=build.BOARDS)
    args = parser.parse_args()
    with reserve('emu:' + args.board):
        rehearse(args.board)
