"""Isolate ESP-EMU BLE startup from the SmartReminder app, panel and host."""
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile

from build import CACHE, HERE, VERSION, compile_board, emulator_command, image, sha
from device import reserve, run_name, save_json, stamp
from s3 import overlay

GUARD = 'Stack canary watchpoint triggered (IDLE0)'


def outcome(code, output, mode):
    if code == 1 and f'Debug exception reason: {GUARD}' in output:
        return 'blocked' if mode in ('stock', 'silent', 'direct') else 'fail'
    if code == 0 and not any(s in output for s in
                             ('Guru Meditation', 'Stack canary', 'abort()', 'BLE FAILED', 'panic_info')):
        if mode == 'silent' and 'before BLE' in output and 'BLE ADVERTISING' not in output:
            return 'reply withheld'
        if mode != 'silent' and 'BLE ADVERTISING' in output and 'Loop alive' in output:
            return 'advertising'
    return 'fail'


def probe(dest, board, build, mode):
    chip = 'esp32s3' if board == 'wave' else 'esp32c3'
    name = f'{chip}-{mode}'
    log = dest / (name + '.log')
    trace = dest / (name + '.trace.json')
    with tempfile.TemporaryDirectory() as folder, socket.socket() as listener:
        work = Path(folder).resolve()
        flash, elf = image(board, build, work, 'stock-hci' if board == 'wave' else 'emu')
        row = dict(chip=chip, mode=mode, firmware=sha(build / 'firmware.bin'), elf=sha(elf))
        args = emulator_command(work) + [
            '--chip', chip, '--firmware', flash, '--elf', elf, '--console', 'usb-jtag',
            '--net', 'user,restrict=yes,net=10.0.2.0/24', '--trace', trace,
            '--timeout', '7s', '--no-panic-intercept', '--fail-text', GUARD, '--exit-on', 'Loop alive']
        if mode == 'silent':
            # Queue the HCI command in the kernel. Only read it after the VM
            # stops, so even a fast controller cannot supply an early reply.
            listener.bind(('127.0.0.1', 0))
            listener.listen(1)
            listener.settimeout(2)
            args.extend(['--ble-hci', f'tcp:127.0.0.1:{listener.getsockname()[1]}'])
        elif mode == 'direct':
            args.extend(['--skip-rom', '--skip-bootloader'])
        elif mode == 'assisted':
            options, row['s3Assist'] = overlay(work, flash, elf, row['firmware'])
            args.extend(options)
        with log.open('wb') as out:
            process = subprocess.run(args, cwd=work, stdin=subprocess.DEVNULL, stdout=out,
                                     stderr=subprocess.STDOUT, timeout=30)
        output = log.read_text(errors='replace')
        row.update(exit=process.returncode, log=log.name, trace=trace.name, logSha256=sha(log),
                   traceSha256=sha(trace), observation=outcome(process.returncode, output, mode))
        if mode == 'silent':
            conn, _ = listener.accept()
            with conn:
                conn.settimeout(2)
                row.update(firstH4=conn.recv(4, socket.MSG_WAITALL).hex(), replies=0)
            if row['firstH4'] != '01030c00':  # H4 command, HCI_Reset, no parameters
                row['observation'] = 'fail'
        return row


def run():
    dest = CACHE / 'runs' / run_name('minimal', 'ble')
    dest.mkdir(parents=True, mode=0o700)
    print(f'Evidence  {dest}', flush=True)
    report = dict(started=stamp(), emulator=VERSION, evidence='standalone Arduino BLE simulator',
                  hardware='not run', application='not run', observations=[])
    path = dest / 'diagnosis.json'
    with reserve('emu:wave'), reserve('emu:passport'):
        project = CACHE / 'variants/ble-control'
        project.mkdir(parents=True, exist_ok=True)
        if (project / 'src').exists():
            shutil.rmtree(project / 'src')
        shutil.copytree(HERE / 'repro/src', project / 'src')
        shutil.copyfile(HERE / 'repro/platformio.ini', project / 'platformio.ini')
        report['sources'] = {f: sha(project / f) for f in ('platformio.ini', 'src/main.cpp')}
        for board, modes in [('wave', ['stock', 'silent', 'direct', 'assisted']), ('passport', ['control'])]:
            build = compile_board(board, project, dest / (board + '-build.log'))
            for mode in modes:
                row = probe(dest, board, build, mode)
                report['observations'].append(row)
                print(row['chip'], mode, row['observation'], flush=True)
                save_json(path, report)
    states = {r['observation'] for r in report['observations']}
    report.update(ended=stamp(), status='fail' if 'fail' in states else 'blocked' if 'blocked' in states else 'review')
    save_json(path, report)
    print(f"Diagnosis  {report['status']}  {path}")
    return {'blocked': 2, 'fail': 1, 'review': 0}[report['status']]
