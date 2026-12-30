"""Narrow ESP-EMU 1.7.0 workaround for VHCI callbacks on the S3 idle stack.

Only the virtual loader sees the two byte overlays. Never write an image or ELF.
Refuse a different IDF layout instead of searching for a byte pattern to edit.
"""
import hashlib
import struct

from elftools.elf.elffile import ELFFile

from build import VERSION, sha

STACK = 1536
APP = 0x10000
FLASH_SIZE = 16 * 1024 * 1024
IDLE = 'vApplicationGetIdleTaskMemory'
ASSIST = dict(kind='esp-emu-iram', rom=False, bootloader=False, reset='power-cycle',
              symbol=IDLE, originalBytesPerCore=1024, bytesPerCore=STACK)


def _check(ok, message):
    if not ok:
        raise ValueError('S3 simulation refused: ' + message)


def _check_code(address, code, malloc):
    # Arduino-ESP32 2.0.17 / IDF 4.4.7, Xtensa windowed ABI.
    # movi a10,1024 ; mov a11,a6 ; call8 heap_caps_malloc
    # ... movi a5,1024 ; s32i.n a5,a4,0 ; retw.n
    _check(0x40370000 <= address < 0x403e0000 and len(code) == 67
           and code[:4] == bytes.fromhex('36410061')
           and code[6:12] == bytes.fromhex('a2a40060b620')
           and code[15:22] == bytes.fromhex('5d0abd06a2a158')
           and code[25:28] == bytes.fromhex('ccdad1') and code[30] == 0xc1
           and code[33:37] == bytes.fromhex('b2a0c2a1') and code[39] & 63 == 0x25
           and code[42:45] == bytes.fromhex('cca5d1') and code[47] == 0xc1
           and code[50:] == bytes.fromhex('b2a0c3c6faffa902590352a40059041df0'), 'unknown idle allocator')
    for offset in (12, 22):
        call = int.from_bytes(code[offset:offset + 3], 'little', signed=True)
        target = ((address + offset) & ~3) + 4 + (call >> 6) * 4
        _check(call & 63 == 0x25 and target == malloc, 'unexpected allocation call')


def _segment(app, pc, size):
    _check(len(app) > 208 and app[0] == 0xe9 and app[12:14] == b'\x09\x00'
           and app[48:64] == b'esp-idf: v4.4.7 ', 'expected an S3 ESP-IDF 4.4.7 image')
    cursor = 24
    for _ in range(app[1]):
        _check(cursor + 8 <= len(app), 'truncated segment header')
        base, length = struct.unpack_from('<II', app, cursor)
        cursor += 8
        _check(cursor + length <= len(app), 'truncated segment')
        if base <= pc and pc + size <= base + length:
            start = cursor + pc - base
            return app[start:start + size]
        cursor += length
    raise ValueError('S3 simulation refused: idle allocator outside app segments')


def _allocator(elf, app):
    with elf.open('rb') as stream:
        obj = ELFFile(stream)
        table = obj.get_section_by_name('.symtab')
        _check(obj['e_machine'] == 'EM_XTENSA' and obj.elfclass == 32 and obj.little_endian and table
               and not table.get_symbol_by_name('__wrap_' + IDLE), 'expected an ordinary Xtensa ELF')

        def symbol(name):
            found = table.get_symbol_by_name(name) or []
            _check(len(found) == 1 and found[0]['st_info']['type'] == 'STT_FUNC'
                   and isinstance(found[0]['st_shndx'], int), 'missing or ambiguous ' + name)
            return found[0]

        symbol('vPortSetStackWatchpoint')
        allocator = symbol(IDLE)
        section = obj.get_section(allocator['st_shndx'])
        _check(section.name == '.iram0.text', 'expected an IRAM allocator')
        pc, size = allocator['st_value'], allocator['st_size']
        start = pc - section['sh_addr']
        code = section.data()[start:start + size]
        _check_code(pc, code, symbol('heap_caps_malloc')['st_value'])
        _check(code == _segment(app, pc, size), 'ELF and loaded code differ')
        return pc


def overlay(work, flash, elf, app_hash):
    _check(VERSION == '1.7.0', 'review the new emulator before applying this workaround')
    # --save-state writes its input file on exit. Only a disposable, single-link
    # copy is acceptable. The application occupies the tail of our initial image.
    _check(flash == work / 'flash.bin' and not flash.is_symlink() and flash.stat().st_nlink == 1,
           'expected private scratch flash')
    app = flash.read_bytes()[APP:]
    digest = sha(elf)
    _check(hashlib.sha256(app).hexdigest() == app_hash and app[176:208].hex() == digest,
           'expected the matching build and ELF')
    pc = _allocator(elf, app)
    byte = work / 'idle-size'
    byte.write_bytes(bytes([0xa0 + STACK // 256]))
    addresses = [hex(pc + offset) for offset in (7, 61)]
    args = ['--skip-rom', '--skip-bootloader', '--save-state']
    for address in addresses:
        args += ['--load', f'{address}:{byte}']
    return args, dict(**ASSIST, addresses=addresses, firmware=app_hash, elf=digest)


def check_saved(before, after):
    # ESP-EMU expands the raw flash to its nominal size. Only NVS may change.
    _check(APP < len(before) <= FLASH_SIZE and len(after) == FLASH_SIZE
           and before[:0x9000] == after[:0x9000]
           and before[0xe000:].ljust(FLASH_SIZE - 0xe000, b'\xff') == after[0xe000:],
           'saved flash differs outside NVS')
    return before[0x9000:0xe000] != after[0x9000:0xe000]
