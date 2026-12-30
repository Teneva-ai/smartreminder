"""Fast S3 safety checks. No compiler, emulator or radio required."""
import hashlib
from pathlib import Path
import struct
import tempfile
import unittest
from unittest.mock import Mock, patch

import build
import diagnose
from device import Lab, validate
import s3
from suite import BOARDS, review_overlay


class LoaderTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.work = Path(self.tmp.name)
        self.flash = self.work / 'flash.bin'
        self.elf = self.work / 'firmware.elf'
        self.elf.write_bytes(b'test ELF')
        self.pc = 0x4038422c
        app = bytearray(256)
        app[0:2] = b'\xe9\x01'
        app[12] = 9
        app[48:64] = b'esp-idf: v4.4.7 '
        app[176:208] = hashlib.sha256(self.elf.read_bytes()).digest()
        struct.pack_into('<II', app, 24, self.pc - 192, len(app) - 32)
        self.app = bytes(app)
        self.digest = hashlib.sha256(app).hexdigest()
        self.flash.write_bytes(bytes(s3.APP) + app)

    def load(self):
        return s3.overlay(self.work, self.flash, self.elf, self.digest)

    def test_only_virtual_memory_on_the_matching_pair(self):
        original = (self.flash.read_bytes(), self.elf.read_bytes())
        with patch.object(s3, '_allocator', return_value=self.pc):
            args, meta = self.load()
        self.assertEqual(args[:3], ['--skip-rom', '--skip-bootloader', '--save-state'])
        self.assertEqual(args[3::2], ['--load', '--load'])
        self.assertEqual(meta['addresses'], ['0x40384233', '0x40384269'])
        for option, address in zip(args[4::2], meta['addresses']):
            where, path = option.split(':', 1)
            self.assertEqual(where, address)
            self.assertEqual(Path(path).read_bytes(), b'\xa6')
        self.assertEqual(original, (self.flash.read_bytes(), self.elf.read_bytes()))

    def test_incompatible_or_non_private_inputs_stop_before_loading(self):
        with patch.object(s3, 'VERSION', 'next'), self.assertRaisesRegex(ValueError, 'new emulator'):
            self.load()
        with self.assertRaisesRegex(ValueError, 'matching'):
            s3.overlay(self.work, self.flash, self.elf, 'wrong app')
        self.elf.write_bytes(b'stale ELF')
        with self.assertRaisesRegex(ValueError, 'matching'):
            self.load()
        (self.work / 'another-image').hardlink_to(self.flash)
        with self.assertRaisesRegex(ValueError, 'private'):
            self.load()
        self.assertFalse((self.work / 'idle-size').exists())

    def test_fail_closed_on_changed_sdk_instructions(self):
        # Only relocations are allowed to vary. The two immediates and
        # allocation targets must agree with the pinned SDK.
        code = bytes.fromhex('36410061c3c0a2a40060b6206587f45d0abd06a2a158e586f4ccdad1d2c3c1d2c3'
                             'b2a0c2a1ccc3258503cca5d1d0c3c1cec3b2a0c3c6faffa902590352a40059041df0')
        s3._check_code(self.pc, code, 0x40378ab0)
        for offset in (7, 12, 13, 22, 27, 39, 44, 54, 61, 65):
            invalid = bytearray(code)
            invalid[offset] ^= 1
            with self.subTest(offset=offset), self.assertRaises(ValueError):
                s3._check_code(self.pc, invalid, 0x40378ab0)
        with self.assertRaises(ValueError):
            s3._check_code(0x42000000, code, 0x40378ab0)

    def test_pinned_emulator_rejects_surprise_upgrades(self):
        with patch.object(build.subprocess, 'check_output', return_value='esp-emu 9.0.0'):
            with self.assertRaisesRegex(RuntimeError, 'emulator version'):
                build.emulator_command(self.work)
        self.assertIn('"autoupdate":false', (self.work / 'emulator.json').read_text())

    def test_segment_bounds_and_target(self):
        self.assertEqual(s3._segment(self.app, self.pc, 2), self.app[224:226])
        for app, pc in [(self.app[:-1], self.pc), (self.app, self.pc + 32), (self.app, self.pc - 193),
                        (self.app.replace(b'v4.4.7', b'v5.0.0'), self.pc)]:
            with self.assertRaises(ValueError):
                s3._segment(app, pc, 2)

    def test_only_nvs_can_change_on_power_cycle(self):
        initial = self.flash.read_bytes()
        saved = bytearray(initial.ljust(s3.FLASH_SIZE, b'\xff'))
        self.assertFalse(s3.check_saved(initial, saved))
        saved[0x9000] = 1
        self.assertTrue(s3.check_saved(initial, saved))
        for position in (0, 0x8000, 0xe000, s3.APP, -1):
            saved[position] ^= 1
            with self.subTest(position=position), self.assertRaises(ValueError):
                s3.check_saved(initial, saved)
            saved[position] ^= 1
        with self.assertRaises(ValueError):
            s3.check_saved(initial, initial)


class ProfileTests(unittest.TestCase):
    def test_boards_use_ordinary_projects_and_enable_ble(self):
        self.assertEqual(BOARDS, [('passport', 'emu'), ('wave', 'sim-hci')])
        for model, mode in BOARDS:
            self.assertEqual(build.project_for(model, mode), build.ROOT / 'firmware')
            self.assertTrue(build.virtual_ble(model, mode))
        self.assertFalse(build.virtual_ble('wave', 'emu'))
        self.assertTrue(build.virtual_ble('wave', 'stock-hci'))
        self.assertFalse(build.virtual_ble('wave', 'release'))
        with self.assertRaises(ValueError):
            build.project_for('passport', 'sim-hci')

    def test_reboot_rejects_invalid_links_before_reset(self):
        for bad in (False, 'wifi', 'BLE', None):
            with self.assertRaises(ValueError):
                validate('reboot', {'link': bad})
        validate('reboot', {'link': 'ble'})
        owner = Lab('wave', None, None)
        owner.device = Mock(radio=None)
        with self.assertRaisesRegex(ValueError, 'enrolled'):
            owner.perform('reboot', {'link': 'ble'})
        owner.device.reboot.assert_not_called()

    def test_no_panic_reclassified_as_success(self):
        output = 'Debug exception reason: ' + diagnose.GUARD
        self.assertEqual(diagnose.outcome(1, output, 'stock'), 'blocked')
        self.assertEqual(diagnose.outcome(1, output, 'assisted'), 'fail')
        self.assertEqual(diagnose.outcome(1, output.replace('IDLE0', 'other'), 'stock'), 'fail')
        self.assertEqual(diagnose.outcome(0, 'BLE ADVERTISING', 'control'), 'fail')
        success = 'BLE ADVERTISING\nLoop alive'
        self.assertEqual(diagnose.outcome(0, 'before BLE', 'silent'), 'reply withheld')
        self.assertEqual(diagnose.outcome(0, success, 'control'), 'advertising')
        self.assertEqual(diagnose.outcome(0, success + '\nGuru Meditation', 'control'), 'fail')

    def test_return_sites_do_not_assume_all_callbacks_use_the_idle_path(self):
        resume = '0x42095406'
        prefix = '[DEBUG machine::rom_stubs] BLE: trampoline return → PC='
        data = '\n'.join(['[INFO  cli::run] Loaded application ELF /unrelated/path',
                          'firmware: trampoline return → PC=' + resume,
                          prefix + resume + ' with unexpected content',
                          prefix + resume, prefix + '0x4209AB02', prefix + resume])
        lines, result = diagnose.callback_context(data, resume)
        self.assertEqual(len(lines), 3)
        self.assertEqual(result['returnPCs'], {resume: 2, '0x4209ab02': 1})
        self.assertEqual(result['afterWaitiReturns'], 2)
        self.assertIsNone(diagnose.callback_context(data, None)[1]['afterWaitiReturns'])
        self.assertEqual(diagnose.callback_context('', resume)[1]['afterWaitiReturns'], 0)

    def test_no_waiti_address_on_a_different_layout(self):
        symbol = dict(st_shndx=1, st_value=0x42000100, st_size=8)
        with patch.object(diagnose, 'ELFFile') as reader:
            elf = reader.return_value
            elf.__getitem__.return_value = 'EM_XTENSA'
            elf.get_section_by_name.return_value.get_symbol_by_name.return_value = [symbol]
            section = elf.get_section.return_value
            section.__getitem__.return_value = symbol['st_value']
            section.data.return_value = bytes.fromhex('3641000070001df0')
            self.assertEqual(diagnose.after_waiti(Path(__file__)), '0x42000106')
            section.data.return_value = bytes.fromhex('3641000071001df0')
            self.assertIsNone(diagnose.after_waiti(Path(__file__)))
            elf.__getitem__.return_value = 'EM_RISCV'
            symbol['st_size'] = 28
            section.data.return_value = bytes(22) + bytes.fromhex('730050108280')
            self.assertEqual(diagnose.after_waiti(Path(__file__)), '0x4200011a')
            symbol['st_size'] = 26
            self.assertIsNone(diagnose.after_waiti(Path(__file__)))

    def test_heap_attribution_requires_the_allocator_as_direct_caller(self):
        log = ('  3072   2  another_function < vApplicationGetIdleTaskMemory\n'
               '  3072   2  vApplicationGetIdleTaskMemory_copy\n'
               '  2048   2  vApplicationGetIdleTaskMemory (port_common.c:189)\n'
               '   688   2  vApplicationGetIdleTaskMemory (port_common.c:190)\n')
        self.assertEqual(diagnose.idle_allocations(log), [dict(bytes=2048, blocks=2), dict(bytes=688, blocks=2)])
        self.assertNotIn(dict(bytes=2 * s3.STACK, blocks=2), diagnose.idle_allocations(log))
        self.assertEqual(diagnose.idle_allocations('no trace'), [])

    def test_audit_rejects_missing_or_wrong_flash_evidence(self):
        meta = dict(backend='sim-hci', board='wave', firmware='app', virtualBle=True,
                    btDisabledInVirtualNvs=False, s3Assist=s3.ASSIST)
        load = dict(category='s3-overlay', elf='symbols', firmware='app', **s3.ASSIST)
        events = [dict(category='power-on', elf='symbols'), load,
                  dict(category='power-cycle', nvsChanged=True, outsideNvsUnchanged=True, firmware='app'),
                  load, dict(category='done', op='reboot')]
        review_overlay(meta, events)
        for bad in [events[1:], events[:-1], events[:3] + events[4:], events + [dict(category='panic')]]:
            with self.assertRaises(AssertionError):
                review_overlay(meta, bad)
        for changed in [dict(backend='emu'), dict(firmware='new'), dict(virtualBle=False), dict(s3Assist=None)]:
            with self.assertRaises(AssertionError):
                review_overlay({**meta, **changed}, events)


if __name__ == '__main__':
    unittest.main()
