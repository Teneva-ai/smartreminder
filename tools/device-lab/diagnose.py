"""Isolate ESP-EMU BLE startup from the SmartReminder app, panel and host."""
from collections import Counter
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import tempfile

from elftools.elf.elffile import ELFFile

from build import CACHE, HERE, VERSION, compile_board, emulator_command, image, sha
from device import reserve, run_name, save_json, stamp
from s3 import IDLE, STACK, overlay

GUARD = 'Stack canary watchpoint triggered (IDLE0)'


def after_waiti(elf):
    """Locate the return after Xtensa WAITI or RISC-V WFI in the tested ELF."""
    with elf.open('rb') as stream:
        obj = ELFFile(stream)
        table = obj.get_section_by_name('.symtab')
        found = table.get_symbol_by_name('esp_pm_impl_waiti') if table else None
        if not found or len(found) != 1 or not isinstance(found[0]['st_shndx'], int):
            return None
        symbol = found[0]
        section = obj.get_section(symbol['st_shndx'])
        pc = symbol['st_value']
        start = pc - section['sh_addr']
        code = section.data()[start:start + symbol['st_size']]
        # Require the pinned SDK's wait/return sequence. Report an unknown PC
        # instead of assuming the same instruction offset on a changed build.
        if obj['e_machine'] == 'EM_XTENSA' and code == bytes.fromhex('3641000070001df0'):
            return hex(pc + 6)
        if obj['e_machine'] == 'EM_RISCV' and len(code) == 28 and code.endswith(bytes.fromhex('730050108280')):
            return hex(pc + 26)
        return None


def callback_context(debug, resume):
    # Keep diagnostic lines distinct from the firmware console. Never export
    # emulator startup paths, network configuration, or controller payloads.
    lines = [line for line in debug.splitlines() if re.fullmatch(
        r'\[DEBUG (?:machine::rom_stubs|periph::radio::ble_hci)\] BLE: '
        r'(?:vhci_register_callback\(send_avail=0x[\da-fA-F]+, recv=0x[\da-fA-F]+\)|'
        r'calling notify_host_send_available \(0x[\da-fA-F]+\)|'
        r'delivering HCI event \(\d+ bytes\) via 0x[\da-fA-F]+|trampoline return → PC=0x[\da-fA-F]+)|'
        r'\[WARN +periph::radio::ble_hci\] BLE HCI: unhandled 0x[\da-fA-F]+', line)]
    pcs = Counter(hex(int(m[1], 16)) for line in lines
                  if (m := re.search(r'trampoline return .*PC=(0x[0-9a-fA-F]+)$', line)))
    return lines, dict(returnPCs=dict(pcs), afterWaitiPC=resume,
                       afterWaitiReturns=pcs[resume] if resume else None)


def idle_allocations(debug):
    # The emulator groups live allocations by caller and source line. The
    # stacks and task control blocks are separate requests from this symbol.
    return [dict(bytes=int(size), blocks=int(count))
            for size, count in re.findall(rf'^\s*(\d+)\s+(\d+)\s+{IDLE}\b', debug, re.MULTILINE)]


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
            '--net', 'user,restrict=yes,net=10.0.2.0/24', '--trace', trace, '--heap-trace',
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
        # A listener that never responds may cause the very first callback
        # to fault. Zero completed returns are evidence too.
        debug = work / 'emulator.log'
        with log.open('wb') as out, debug.open('wb') as err:
            process = subprocess.run(args, cwd=work, stdin=subprocess.DEVNULL, stdout=out,
                                     stderr=err, timeout=30, env=dict(os.environ, RUST_LOG='debug'))
        output = log.read_text(errors='replace')
        diagnostics = debug.read_text(errors='replace')
        lines, row['vhci'] = callback_context(diagnostics, after_waiti(elf))
        row['idleAllocations'] = idle_allocations(diagnostics)
        with log.open('a', encoding='utf-8') as out:
            out.write('\n--- ESP-EMU VHCI observations (separate stderr) ---\n')
            out.writelines(line + '\n' for line in lines)
            out.write('\n--- ESP-EMU idle allocations (bytes, blocks, caller) ---\n')
            for entry in row['idleAllocations']:
                out.write(f"{entry['bytes']} {entry['blocks']} {IDLE}\n")
        row.update(exit=process.returncode, log=log.name, trace=trace.name, logSha256=sha(log),
                   traceSha256=sha(trace), observation=outcome(process.returncode, output + '\n' + diagnostics, mode))
        if mode == 'assisted' and dict(bytes=STACK * 2, blocks=2) not in row['idleAllocations']:
            row.update(observation='fail', error='Missing heap evidence for both virtual S3 idle stacks')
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
                context = row['vhci']
                count = sum(context['returnPCs'].values())
                print(row['chip'], mode, row['observation'],
                      f"after wait {context['afterWaitiReturns']}/{count} at {context['afterWaitiPC']}"
                      if count and context['afterWaitiPC'] else f'{count} observed callback returns',
                      flush=True)
                save_json(path, report)
    states = {r['observation'] for r in report['observations']}
    report.update(ended=stamp(), status='fail' if 'fail' in states else 'blocked' if 'blocked' in states else 'review')
    save_json(path, report)
    print(f"Diagnosis  {report['status']}  {path}")
    return {'blocked': 2, 'fail': 1, 'review': 0}[report['status']]
