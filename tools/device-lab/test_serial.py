"""Offline guard and evidence tests. No access to the service, USB or a programmer."""
from hashlib import md5, sha256
from contextlib import nullcontext
import json
import os
from pathlib import Path
from types import SimpleNamespace
import tempfile
import unittest
from unittest.mock import Mock, call, patch

from PIL import Image

from accept import RETAIN_LANGUAGE, regions, screen_reference, silent_bench
import build
from device import Lab
from build import app_binary, release
import evidence
from screen import Screen
from stream import Receiver, usb_identity
import suite
import trial


class SerialTests(unittest.TestCase):
    def test_only_the_same_target_can_confirm_original_volume(self):
        def status(level):
            return dict(usbDevices=[dict(info=dict(id='A', soundLevel='muted')),
                                    dict(info=dict(id='B', soundLevel=level))])
        for level in ('muted', 'quiet', 'soft', 'loud'):
            self.assertTrue(trial.verify_volume(status(level), status(level), 'b'))
        self.assertFalse(trial.verify_volume(status(None), status('quiet'), 'b'))
        for level in ('loud', None):
            with self.assertRaisesRegex(RuntimeError, 'volume'):
                trial.verify_volume(status('muted'), status(level), 'b')

    def test_no_settings_adjustment_or_speaker_output_on_hardware(self):
        quiet = dict(category='firmware', message='lab-cue-suppressed')
        self.assertTrue(silent_bench([quiet]))
        self.assertFalse(silent_bench([]))
        for message in ('Notification sound loud: 2 PCM bursts written in 802 ms', 'Notification sound soft'):
            self.assertFalse(silent_bench([quiet, dict(quiet, message=message)]))
        def actions(names):
            return [dict(category='action', op=o) for o in names.split()]
        for board, wake in (('wave', 'tap'), ('passport', 'key')):
            sleep = 'sleep, wake and settings'
            groups = {sleep: actions('tap wait sync ' + wake + ' reboot'),
                      RETAIN_LANGUAGE: actions('reboot approval tap')}
            cases = [dict(host=dict(volume='loud'))]
            evidence.review_preserved_settings(board, groups, cases)
            for name in groups:
                changed = dict(groups)
                changed[name] = actions('tap tap') + groups[name]
                with self.assertRaisesRegex(AssertionError, 'settings action'):
                    evidence.review_preserved_settings(board, changed, cases)
            with self.assertRaisesRegex(AssertionError, 'volume changed'):
                evidence.review_preserved_settings(board, groups, cases + [dict(host=dict(volume='soft'))])

    def test_physical_passport_rearms_after_actual_refresh(self):
        for latency, expected in [(380, 1300), (1250, 1470), (1500, 1720)]:
            lab = Lab('passport', None, None, 'serial')
            dev = lab.device = SimpleNamespace(ms=0)
            lab.last_frame = dict(ms=0)
            lab.heartbeat = Mock()
            lab.request = Mock(return_value=dict(delivered=1))
            def advance(ms):
                if dev.ms < latency <= dev.ms + ms:
                    lab.last_frame = dict(ms=latency)
                dev.ms += ms
            dev.advance = advance
            lab.perform('notify', {})
            self.assertEqual(dev.ms, expected)
            # No new foreground card when an approval is already visible.
            lab.state = dict(pending=['busy'])
            lab.perform('notify', {})
            self.assertEqual(dev.ms, expected + 1300)

    def test_automatic_or_premature_read_cannot_prove_an_explicit_tap(self):
        groups = {'completion': [dict(category='usb-frame', ms=1200, frame=5),
                                 dict(category='screen', frame=5)],
                  'read receipt': [dict(category='action', op='tap', ms=1440),
                                   dict(category='contact', ms=1620),
                                   dict(category='wire', t='read', direction='in', transport='usb', ms=1740)]}
        evidence.review_serial_read('passport', groups)
        for index, time in [(0, 1260), (1, 1800), (2, 1350), (2, 3200)]:
            with self.subTest(index=index, ms=time), patch.dict(groups['read receipt'][index], ms=time):
                with self.assertRaisesRegex(AssertionError, 'automatic read'):
                    evidence.review_serial_read('passport', groups)

    def test_exit_checks_the_new_hello_and_never_answers_an_outstanding_request(self):
        lab = Lab('wave', None, None, 'serial')
        lab.device = Mock()
        lab.log, lab.connect_usb, lab.request = Mock(), Mock(), Mock()
        lab.state = dict(pending=['approval'])
        with self.assertRaisesRegex(ValueError, 'Resolve'):
            lab.clear_usb()
        lab.device.reboot.assert_not_called()
        lab.clear_usb(closing=True)
        lab.device.reboot.assert_called_once_with(clear=True)
        lab.request.assert_called_once_with('detach')
        lab.connect_usb.assert_not_called()
        self.assertEqual(lab.log.call_args.args[0], 'cleanup-unconfirmed')
        for state in ({}, dict(macCount=1), dict(macCount=0, usbVerified=True)):
            lab.state = state
            with self.assertRaisesRegex(RuntimeError, 'survived'):
                lab.clear_usb(closing=True)
        lab.state = dict(macCount=0, usbVerified=False)
        lab.clear_usb(closing=True)
        self.assertEqual(lab.request.call_args_list[-2:], [call('detach'), call('new-usb-host')])
        self.assertEqual(lab.connect_usb.call_count, 4)

    def test_a_consistent_but_stale_elf_and_application_cannot_enter_the_bench(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            for name in ('bootloader.bin', 'partitions.bin', 'firmware.elf'):
                (folder / name).write_bytes(name.encode())
            def application():
                (folder / 'firmware.bin').write_bytes(bytes(176) + bytes.fromhex(build.sha(folder / 'firmware.elf')))
            application()
            with self.assertRaisesRegex(ValueError, 'missing build'):
                build.current_stream(folder, 'first')
            original = build.artifacts(folder)
            (folder / 'lab-build.json').write_text(json.dumps(dict(sources='first', artifacts=original)))
            self.assertEqual(build.current_stream(folder, 'first'), original)
            with self.assertRaisesRegex(ValueError, 'Stale USB'):
                build.current_stream(folder, 'next')
            (folder / 'firmware.elf').write_bytes(b'another valid executable')
            application()
            with self.assertRaisesRegex(ValueError, 'Stale USB'):
                build.current_stream(folder, 'first')

    def test_only_the_dynamic_battery_slot_is_separate_on_waveshare(self):
        ordinary, physical = regions('wave', 'stream'), regions('wave', 'serial')
        self.assertEqual([k for k in ordinary if physical[k] != ordinary[k]], ['home'])
        def pixels(box):
            l, t, r, b = box
            return {(x, y) for y in range(t, b) for x in range(l, r)}
        excluded = pixels((372, 196, 456, 214))
        checked = set().union(*(pixels(box) for box in physical['home'][0]))
        self.assertEqual(checked, pixels(ordinary['home'][0]) - excluded)
        blank = Image.new('RGB', (480, 480), (16, 16, 16))
        def reference(info):
            return screen_reference(physical, 'home', blank, info, 'wave')
        reference({})
        with self.assertRaisesRegex(AssertionError, 'Missing'):
            reference(dict(batteryPercent=68))
        blank.paste((200, 200, 200), (388, 197, 424, 207))
        with self.assertRaisesRegex(AssertionError, 'color'):
            reference(dict(batteryPercent=68, batteryPower='charging'))
        with self.assertRaisesRegex(AssertionError, 'without a device reading'):
            reference({})

    def test_passport_requires_a_real_gauge_reading_before_replacing_the_home_crop(self):
        regular, serial = regions('passport', 'stream'), regions('passport', 'serial')
        self.assertTrue(all(serial[label] == crop for label, crop in regular.items()))
        for label, size in (('home', (240, 320)), ('rotated_home', (320, 240))):
            blank = Image.new('RGB', size, (16, 16, 16))
            def reference(info):
                return screen_reference(serial, label, blank, info, 'passport')
            self.assertEqual(reference(dict(batteryPower='usb-host')), regular[label])
            with self.assertRaisesRegex(AssertionError, 'Missing power'):
                reference(None)
            with self.assertRaisesRegex(AssertionError, 'Invalid USB'):
                reference(dict(batteryPercent=0, batteryPower='charging'))
            for n in (0, 15, 16, 40, 65, 90, 100):
                with self.assertRaisesRegex(AssertionError, 'battery level'):
                    reference(dict(batteryPercent=n, batteryPower='usb-host'))

    def test_usb_serial_is_bound_to_the_named_port(self):
        port = SimpleNamespace(device='/dev/cu.usbmodem124', vid=0x303a, pid=0x1001,
                               serial_number='0a:11:22:33:44:5B')
        with patch('serial.tools.list_ports.comports', return_value=[port]):
            self.assertEqual(usb_identity(port.device), '5b443322110a')
            with self.assertRaises(ValueError):
                usb_identity('/dev/cu.usbmodem999')
            port.pid = 0
            with self.assertRaises(ValueError):
                usb_identity(port.device)

    def test_wrong_board_elf_or_silicon_cannot_activate_a_session(self):
        screen = Receiver('wave', Mock())
        ident, elf = 'b8' * 6, 'ab' * 32
        screen.expected_usb = (ident, elf)
        for suffix in ('', f' {ident} {elf[:16]}', f' {ident} {"c" * 64}', f' {"a" * 12} {elf}'):
            screen.consume('@SR1 id wave 0123456789abcdef 0' + suffix)
            self.assertIsNone(screen.cookie)
            self.assertFalse(screen.valid)
        screen.consume(f'@SR1 id wave 0123456789abcdef 0 {ident} {elf}')
        self.assertTrue(screen.cookie)
        self.assertNotIn(ident, str(screen.log.mock_calls))
        self.assertNotIn(screen.cookie, str(screen.log.mock_calls))

    def test_serial_cli_rejects_implicit_board_or_virtual_evidence(self):
        with patch.object(suite, 'session') as start:
            for board, port in [('boards', '/dev/ttyACM1'), ('passport', None)]:
                with self.assertRaises(ValueError):
                    suite.run(board, 'serial', False, False, port=port)
            start.assert_not_called()
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'suite.json'
            path.write_text('{"status":"pass","selection":"wave","runs":[{}],"evidence":"simulator"}')
            with self.assertRaisesRegex(ValueError, 'physical USB'):
                suite.verify(path, require_serial=True)
        with self.assertRaisesRegex(AssertionError, 'sound failed'):
            evidence.diagnostics([dict(category='firmware', message='Notification sound failed')],
                                 'wave', physical=True)

    def test_physical_pixels_must_match_the_current_frame(self):
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp)
            screen = Screen('passport')
            screen.pixels[:8] = bytes.fromhex('1234f80007e0001f')
            (dest / 'lit.png').write_bytes(screen.png())
            frame = dict(category='usb-frame', frame=7, rgb565=sha256(screen.pixels).hexdigest())
            shot = dict(category='screen', frame=7, file='lit.png', lit=True)
            power = dict(category='usb-power', lit=True)
            evidence.review_serial_frames(dest, [power, frame, shot], 'passport')
            with self.assertRaisesRegex(AssertionError, 'geometry'):
                evidence.review_serial_frames(dest, [power, frame, shot], 'wave')
            for preceding in ([power], [power, frame, dict(category='stream-error')],
                              [dict(power, lit=None), frame], [power, frame, frame],
                              [power, frame, dict(frame, frame=8)], [power, dict(frame, rgb565='bad')]):
                with self.assertRaises(AssertionError):
                    evidence.review_serial_frames(dest, [*preceding, shot], 'passport')

    def test_end_user_pairing_cannot_be_assumed(self):
        info = dict(board='folotoy-passport', id='FA0000000000', fw='0.1.0', usbPairVerified=True)
        link = dict(kind='usb', name='cu.usbmodem101', info=info)
        def check(links):
            return trial.check_link(dict(usbDevices=links), 'passport', '/dev/cu.usbmodem101',
                                    info['id'].lower(), info['fw'])
        self.assertEqual(check([link]), info)
        for links in ([], [link, link], [dict(link, name='cu.usbmodem201')]):
            with self.assertRaises(RuntimeError):
                check(links)
        for error in (dict(board='other'), dict(fw='0.2.0'), dict(id='FB0000000000'), dict(usbPairVerified=False)):
            with self.assertRaises(RuntimeError):
                check([dict(link, info={**info, **error})])

    def test_only_the_matching_application_and_unmodified_layout_are_eligible(self):
        for model, other in [('wave', 'passport'), ('passport', 'wave')]:
            folder = release(model)
            app = app_binary(model, folder, 'release').read_bytes()
            trial.validate_image(model, app)
            table = ((folder / 'partitions.bin').read_bytes() if model == 'wave' else
                     next(folder.glob('*-full.bin')).read_bytes()[0x8000:0x8c00])
            trial.validate_table(model, table)
            padded = table.ljust(4096, b'\xff')
            self.assertEqual(trial.partition_hash(model, table, padded), sha256(padded).hexdigest())
            for bad in (table, padded[:-1] + b'\0', padded + b'\xff'):
                with self.assertRaises(RuntimeError):
                    trial.partition_hash(model, table, bad)
            with self.assertRaises(RuntimeError):
                trial.validate_image(other, app)
            with self.assertRaises(RuntimeError):
                trial.validate_image(model, app[:-1])
            with self.assertRaises(RuntimeError):
                trial.validate_table(other, table)
            changed = bytearray(table)
            changed[4:8] = (0x10000).to_bytes(4, 'little')
            checksum = changed.index(b'\xeb\xeb' + b'\xff' * 14)
            changed[checksum + 16:checksum + 32] = md5(changed[:checksum]).digest()
            with self.assertRaisesRegex(RuntimeError, 'overlap'):
                trial.validate_table(model, changed)

    def test_original_passport_table_does_not_expand_writable_space(self):
        table = next(release('passport').glob('*-full.bin')).read_bytes()[0x8000:0x8c00]
        factory = bytearray(table.ljust(4096, b'\xff'))
        factory[72:76] = (0x7f0000).to_bytes(4, 'little')
        factory[112:128] = md5(factory[:96]).digest()
        self.assertEqual(trial.partition_hash('passport', table, factory), sha256(factory).hexdigest())
        # Even a valid checksum cannot authorize different data partitions, an
        # OTA slot, a shifted app, other sizes, flags or an extra record.
        for offset in (4, 8, 12, 36, 40, 65, 66, 67, 68, 74, 92, 96, 112, 128, 4095):
            changed = factory.copy()
            changed[offset] ^= 1
            if offset < 96:
                changed[112:128] = md5(changed[:96]).digest()
            with self.subTest(offset=offset), self.assertRaises(RuntimeError):
                trial.partition_hash('passport', table, changed)
        with self.assertRaises(RuntimeError):
            trial.validate_table('passport', factory[:0xc00])
        self.assertEqual(trial.APP + trial.MODELS['passport'][3], 0x310000)
        with self.assertRaisesRegex(RuntimeError, 'exceed'):
            trial.write_app(SimpleNamespace(CHIP_NAME='ESP32-C3'), bytes(0x300001))

    def test_read_progress_does_not_expose_contents_or_interrupt_rollback(self):
        size = 1024 * 1024
        data = b'original' + bytes(size)
        def read(offset, length, progress):
            self.assertEqual((offset, length), (trial.APP, len(data)))
            for position in (4096, size, length, length):
                progress(position, length)
            return data
        for failure in (None, BrokenPipeError(), ValueError('closed')):
            with self.subTest(failure=failure), patch('builtins.print', side_effect=failure) as output:
                self.assertEqual(trial.read_app(SimpleNamespace(read_flash=read), len(data), 'Readback'), data)
                self.assertEqual(output.call_args_list, [
                    call('Readback 1,048,576 / 1,048,584 bytes', flush=True),
                    call('Readback 1,048,584 / 1,048,584 bytes', flush=True)])

    def test_backup_must_match_flash_and_the_recognized_release(self):
        esp = Mock()
        with tempfile.TemporaryDirectory() as tmp:
            backup = Path(tmp) / 'backup'
            for data, wrong_sum in [(b'old', False), (b'other', False), (b'old00', True)]:
                esp.read_flash.return_value = data
                esp.flash_md5sum.return_value = 'wrong' if wrong_sum else md5(data).hexdigest()
                with self.assertRaisesRegex(RuntimeError, 'Nothing written'):
                    trial.save_original(esp, 5, b'old', backup)
                self.assertFalse(backup.exists())

    def test_restore_exact_sectors_on_partial_write_and_interruption(self):
        # In-memory programmer doubles exercise control flow only.
        saved = (b'old' + bytes(range(256))).ljust(8192, b'\x88')
        for failure in ('write', 'session', 'log', 'closed', 'layout', 'replacement', 'busy', 'guard', 'none'):
            with self.subTest(failure=failure), tempfile.TemporaryDirectory() as tmp:
                first, second = Mock(), Mock()
                first.read_flash.return_value = saved
                first.flash_md5sum.return_value = md5(saved).hexdigest()
                second.flash_md5sum.return_value = md5(b'test'.ljust(4096, b'\xff') + saved[4096:]).hexdigest()
                layout = 'different' if failure == 'layout' else 'verified'
                check = Mock(side_effect=[nullcontext((first, 'verified')), nullcontext((second, layout))])
                write = Mock(side_effect=[RuntimeError('partial write'), None] if failure == 'write' else None)
                def log(stage, **record):
                    if failure == 'log' and stage.startswith('Restoring'):
                        raise OSError('lost log')
                    if failure == 'closed' and stage.startswith('Restoring'):
                        raise ValueError('I/O operation on closed file')
                backup = Path(tmp) / 'original.bin'
                target = ('wave', '/dev/cu.usbmodemTEST', 'abc', b'layout')
                error = {'write': RuntimeError, 'session': KeyboardInterrupt, 'layout': RuntimeError, 'guard': RuntimeError,
                         'replacement': RuntimeError, 'busy': RuntimeError}.get(failure)
                def guard():
                    self.assertEqual(backup.read_bytes(), saved)
                    write.assert_not_called()
                    if failure == 'guard':
                        raise RuntimeError('handoff changed')
                missing = failure == 'write'
                stopped = failure in ('replacement', 'busy')
                port_check = Mock(side_effect=[False, False, True] if missing else [True])
                with patch.object(trial, 'reserve', side_effect=lambda *a, **k: nullcontext()), \
                        patch.object(trial, 'loader', check), patch.object(trial, 'write_app', write), \
                        patch('trial.os.path.exists', port_check), \
                        patch('trial.usb_identity', return_value='changed' if failure == 'replacement' else 'abc'), \
                        patch('trial.mac_usb.owners', return_value={1} if failure == 'busy' else set()), \
                        patch.object(trial.time, 'sleep'), self.assertRaises(error) if error else nullcontext():
                    with trial.temporary_app(*target, b'old', b'test', len(saved), backup, log, guard=guard):
                        self.assertEqual(backup.read_bytes(), saved)
                        if failure == 'session':
                            raise KeyboardInterrupt
                if failure == 'guard':
                    write.assert_not_called()
                    port_check.assert_not_called()
                    continue
                self.assertEqual(port_check.call_args_list, [call(target[1])] * (3 if missing else 1))
                self.assertEqual(check.call_args_list, [call(*target)] * (1 if stopped else 2))
                expected = [call(first, b'test')]
                if not stopped and failure != 'layout':
                    expected.append(call(second, saved))
                self.assertEqual(write.call_args_list, expected)

    def test_rollback_rejects_foreign_writes_even_with_matching_chip_and_layout(self):
        saved = b'old'.ljust(8192, b'\x22')
        test = b'new'
        complete = test.ljust(4096, b'\xff') + saved[4096:]
        partial = b'ne\xff' + saved[3:]
        for verified in (True, False):
            for live in [complete, saved, partial, b'bad' + saved[3:], complete[:-1] + b'\xff']:
                esp = Mock()
                esp.read_flash.return_value = live
                esp.flash_md5sum.return_value = md5(live).hexdigest()
                with self.subTest(verified=verified, prefix=live[:4], tail=live[-1]), patch('trial.write_app') as write:
                    if live == complete or (live == partial and not verified):
                        trial.restore_app(esp, saved, test, verified)
                        write.assert_called_once_with(esp, saved)
                    elif live == saved:
                        trial.restore_app(esp, saved, test, verified)
                        esp.read_flash.assert_called_once()
                        esp.read_flash.return_value = partial
                        with self.assertRaisesRegex(RuntimeError, 'readback'):
                            trial.restore_app(esp, saved, test, verified)
                        write.assert_not_called()
                    else:
                        with self.assertRaisesRegex(RuntimeError, 'Keep the backup'):
                            trial.restore_app(esp, saved, test, verified)
                        write.assert_not_called()

    def test_callout_and_dialin_owners_are_both_checked(self):
        port = '/dev/cu.usbmodemTEST'
        idle = SimpleNamespace(returncode=1, stdout='', stderr='')
        busy = SimpleNamespace(returncode=0, stdout='42\n', stderr='')
        with patch('mac_usb.Path.exists', return_value=True), \
                patch('mac_usb.subprocess.run', side_effect=[idle, busy]) as run:
            self.assertEqual(trial.mac_usb.owners(port), {42})
            self.assertEqual([c.args[0][-1] for c in run.call_args_list], [port, '/dev/tty.usbmodemTEST'])

    def test_active_handoff_pins_viewer_to_same_chip_port_image_and_owner(self):
        from stream import check_trial_target, trial_target
        port, ident, app = '/dev/cu.usbmodemTEST', 'a' * 12, 'b' * 64
        with tempfile.TemporaryDirectory() as tmp, patch('stream.Path.home', return_value=Path(tmp)), \
                patch('stream.CACHE', Path(tmp)), patch('stream.os.kill') as alive:
            from stream import active_trial
            lock = Path(tmp) / '.agentreminder/firmware-update.pid'
            lock.parent.mkdir()
            lock.write_text('42\n')
            marker = active_trial()
            marker.parent.mkdir()
            with self.assertRaises(RuntimeError):
                check_trial_target('wave', port, ident, app)
            marker.write_text(json.dumps(trial_target(42, 'wave', port, ident, app)))
            check_trial_target('wave', port.replace('cu.', 'tty.'), ident, app)
            alive.assert_called_once_with(42, 0)
            for target in [('passport', port, ident, app), ('wave', port + '1', ident, app),
                           ('wave', port, 'c' * 12, app), ('wave', port, ident, 'd' * 64)]:
                with self.subTest(target=target), self.assertRaises(RuntimeError):
                    check_trial_target(*target)
            lock.write_text('43\n')
            with self.assertRaises(RuntimeError):
                check_trial_target('wave', port, ident, app)

    def test_restore_wait_expires_without_opening_or_selecting_another_port(self):
        port = '/dev/cu.usbmodemTEST'
        with patch('trial.os.path.exists', return_value=False) as exists, \
                patch('trial.time.monotonic', side_effect=[0, 1, 20]), patch('trial.time.sleep'), \
                patch('trial.usb_identity') as identity, patch('trial.mac_usb.owners') as owners, \
                self.assertRaisesRegex(RuntimeError, 'original USB port'):
            trial.wait_for_restore_port(port, 'a' * 12)
        self.assertEqual(exists.call_args_list, [call(port), call(port)])
        identity.assert_not_called()
        owners.assert_not_called()

    def test_serial_reattach_refuses_a_changed_board(self):
        from stream import SerialBench
        port = SerialBench(SimpleNamespace(closing=False), '/dev/cu.usbmodemTEST')
        port.ident = 'a' * 12
        port.reset_deadline = float('inf')
        with patch('stream.usb_identity', return_value='b' * 12), patch('stream.time.sleep'), \
                patch.object(port, 'open_port') as opened:
            with self.assertRaisesRegex(RuntimeError, 'Another device'):
                port.reopen()
            opened.assert_not_called()

    def test_installed_service_has_exclusive_handoff_and_can_veto_the_write(self):
        port = SimpleNamespace(device='/dev/cu.usbmodemTEST', vid=0x303a, pid=0x1001)
        info = dict(board='folotoy-passport', id='FA0000000000', fw='0.1.0', usbPairVerified=True)
        state = dict(pending=[], pid=42, usbDevices=[dict(kind='usb', name='cu.usbmodemTEST', info=info)])
        target = ('passport', port.device, info['id'].lower(), info['fw'])
        with tempfile.TemporaryDirectory() as tmp, patch.object(trial, 'HOME', Path(tmp)), \
                patch('serial.tools.list_ports.comports', return_value=[port]) as ports, \
                patch.object(trial, 'status', return_value=state), patch('trial.subprocess.run') as run:
            (Path(tmp) / 'daemon.pid').write_text('42')
            lock = Path(tmp) / 'firmware-update.pid'
            with trial.update_lock():
                with self.assertRaisesRegex(RuntimeError, 'already active'), trial.handoff(*target):
                    self.fail('another updater owns the board')
                self.assertEqual(lock.read_text().strip(), str(os.getpid()))
            ports.return_value = [port, port]
            with self.assertRaisesRegex(RuntimeError, 'just one'), trial.handoff(*target):
                self.fail('ambiguous target')
            ports.return_value = [port]
            state['pending'] = [{}]
            with self.assertRaisesRegex(RuntimeError, 'Pending'), trial.handoff(*target):
                self.fail('pending work must be preserved')
            run.assert_not_called()
            state['pending'] = []
            run.return_value.returncode = 1
            with self.assertRaisesRegex(RuntimeError, 'refused'), trial.handoff(*target):
                self.fail('the service refused')
            self.assertEqual(lock.read_text(), '')
            run.return_value.returncode = 0
            with trial.handoff(*target):
                self.assertEqual(lock.read_text().strip(), str(os.getpid()))
            self.assertEqual(lock.read_text(), '')


class PairedHandoffTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        home = Path(tmp.name)
        (home / 'daemon.pid').write_text('42')
        self.devices = {}
        self.links, self.ports = [], []
        for i, board in enumerate(('passport', 'wave')):
            port, ident = f'/dev/cu.usbmodem{i}', f'01020304050{i}'
            self.ports.append(SimpleNamespace(device=port, vid=0x303a, pid=0x1001))
            self.devices[port] = ident
            info = dict(board=trial.BOARDS[board], id=ident, fw='0.1.0', usbPairVerified=True)
            self.links.append(dict(name=Path(port).name, kind='usb', info=info))
        self.state = dict(pid=42, usbDevices=self.links, pending=[], pairedDeviceIds=list(self.devices.values()),
                          devices=[dict(link, kind='ble') for link in self.links])
        self.released = dict(self.state, usbDevices=self.links[1:])
        self.target = ('passport', self.ports[0].device, self.devices[self.ports[0].device], '0.1.0')
        self.reconnect = Mock()
        self.pair = trial.OnlinePair()
        for p in (patch.object(trial, 'HOME', home), patch('trial.time.sleep'), patch('trial.reserve'),
                  patch('trial.os.path.exists', side_effect=self.devices.__contains__),
                  patch('serial.tools.list_ports.comports', return_value=self.ports),
                  patch('trial.usb_identity', side_effect=self.devices.__getitem__),
                  patch('mac_usb.helper', return_value=nullcontext(self.reconnect))):
            p.start()
            self.addCleanup(p.stop)

    def test_refuse_ambiguous_or_busy_service_before_reconnect(self):
        for state in [dict(self.state, pid=43), dict(self.state, pending=[{}]),
                      dict(self.state, pairedDeviceIds=[]), dict(self.state, devices=[]),
                      dict(self.state, usbDevices=self.links * 2), self.released]:
            with patch('trial.status', return_value=state), patch('mac_usb.owners', return_value={42}), \
                    self.assertRaises(RuntimeError), self.pair.acquire(*self.target):
                self.fail('accepted wrong initial service state')
        self.reconnect.assert_not_called()

    def test_guard_after_backup_requires_same_idle_service_and_programmer(self):
        _, port, ident, _ = self.target
        owner = {os.getpid()}
        released = dict(self.state, usbDevices=[])
        with patch('serial.tools.list_ports.comports', return_value=self.ports[:1]), \
                patch('trial.status', return_value=released) as status, \
                patch('mac_usb.owners', return_value=owner) as owners:
            def check():
                trial.before_write(port, ident, self.state, None)
            with self.assertRaises((FileNotFoundError, RuntimeError)):
                check()
            with trial.update_lock():
                check()
                for change in [dict(pid=99), dict(pending=[{}]), dict(pairedDeviceIds=[]), dict(usbDevices=self.links)]:
                    status.return_value = dict(released, **change)
                    with self.subTest(change=change), self.assertRaises(RuntimeError):
                        check()
                status.return_value = released
                owners.return_value = owner | {100}
                with self.assertRaisesRegex(RuntimeError, 'ownership'):
                    check()
            with self.assertRaisesRegex(RuntimeError, 'lock'):
                check()

    def test_guard_after_backup_requires_untouched_peer(self):
        _, port, ident, _ = self.target
        self.pair.pid, self.pair.pairings = 42, set(self.devices.values())
        self.pair.target = self.target
        other = self.ports[1].device
        self.pair.peer = 'wave', other, self.devices[other], '0.1.0'
        with trial.update_lock(), patch('trial.status', return_value=self.released) as status, \
                patch('mac_usb.owners', side_effect=lambda p: {os.getpid() if p == port else 42}):
            trial.before_write(port, ident, self.state, self.pair)
            status.return_value = dict(self.released, devices=[])
            with self.assertRaisesRegex(RuntimeError, 'BLE link'):
                trial.before_write(port, ident, self.state, self.pair)

    def test_require_one_matching_ble_version_for_each_usb_board_before_and_after_trial(self):
        self.pair.pid, self.pair.pairings = self.state['pid'], set(self.state['pairedDeviceIds'])
        self.pair.target = self.target
        peer = self.ports[1].device
        self.pair.peer = 'wave', peer, self.devices[peer], '0.1.0'
        with patch('mac_usb.owners', return_value={42}):
            self.pair.check(self.state)
            for i, link in enumerate(self.state['devices']):
                for fault in ({'fw': '0.2.0'}, {'board': 'other'}, None):
                    links = self.state['devices'].copy()
                    if fault:
                        links[i] = dict(link, info={**link['info'], **fault})
                    else:
                        links.append(link)
                    for returning in (False, True):
                        with self.subTest(port=i, fault=fault, returning=returning), \
                                self.assertRaisesRegex(RuntimeError, 'BLE link'):
                            self.pair.check(dict(self.state, devices=links), returning=returning)

    def test_single_target_handoff_refuses_an_in_progress_service_upgrade(self):
        (trial.HOME / 'inbox-upgrade.json').write_text('{}')
        with patch('serial.tools.list_ports.comports', return_value=self.ports[:1]), \
                patch('trial.status', return_value=dict(self.state, usbDevices=self.links[:1])), \
                patch('trial.subprocess.run') as prepare, self.assertRaisesRegex(RuntimeError, 'service upgrade'), \
                trial.handoff(*self.target):
            self.fail('released a device during service upgrade')
        prepare.assert_not_called()

    def test_refuse_a_busy_replacement_or_a_reconnected_peer(self):
        for owners, ids, state in [({42}, [10, 11], self.released), (set(), [10, 11, 10, 11], self.released),
                                   (set(), [10, 11, 12, 13], self.released),
                                   (set(), [10, 11, 12, 11], dict(self.released, pending=[{}]))]:
            with patch('trial.status', side_effect=[self.state, self.released, state]), \
                    patch('mac_usb.owners', side_effect=[{42}, {42}, {42}, owners]), \
                    patch('mac_usb.registry_id', side_effect=ids), \
                    self.assertRaisesRegex(RuntimeError, 'not released|re-enumerated|requests changed'), \
                    self.pair.acquire(*self.target):
                self.fail('unsafe USB transition')

    def test_one_port_reconnect_and_both_pairings_return(self):
        with patch('trial.status', side_effect=[self.state, self.released, self.released, self.state]), \
                patch('mac_usb.owners', side_effect=[{42}, {42}, {42}, set(), {42}, {42}]), \
                patch('mac_usb.registry_id', side_effect=[10, 11, 12, 11]):
            with self.pair.acquire(*self.target):
                self.reconnect.assert_called_once_with(*self.target[1:3], 10)
            done = Mock()
            self.pair.confirm(*self.target, done)
            self.assertTrue(done.call_args.kwargs['paired'] and done.call_args.kwargs['peerVerified'])
