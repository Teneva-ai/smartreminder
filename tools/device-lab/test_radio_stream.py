"""Offline guard tests. Synthetic callbacks here never constitute bench evidence."""
from contextlib import nullcontext
from pathlib import Path
import json
import os
import shutil
import tempfile
import unittest
from unittest.mock import Mock, patch

import build
from accept import notification_state, replay_screens
import evidence
import suite
import trial
from device import session
from stream import NativeRadio, Receiver, StreamDevice, radio_id


class IsolationTests(unittest.TestCase):
    def test_ble_image_is_distinct_and_has_no_production_enrollment_or_wifi(self):
        with tempfile.TemporaryDirectory() as folder:
            src = Path(folder) / 'src'
            shutil.copytree(build.ROOT / 'firmware/src', src)
            build.stage_stream(src, ble=True)
            self.assertNotIn('"ar"', ''.join(path.read_text() for path in src.glob('*.cpp')))
            self.assertIn('WifiPolicy mode = WifiPolicy::off;', (src / 'wifi_transport.cpp').read_text())
            self.assertIn('LabStream::receive(m)', (src / 'main.cpp').read_text())
            self.assertIn('if (!LabStream::advertising()) return;', (src / 'ble_transport.cpp').read_text())
            self.assertIn('SmartReminder Lab', (src / 'ble_transport.cpp').read_text())
            self.assertNotIn('SR_LAB_S3_IDLE', (src / 'main.cpp').read_text())
            with self.assertRaisesRegex(RuntimeError, 'attachment point'):
                build.stage_stream(src, ble=True)
        for board in build.BOARDS:
            self.assertFalse(build.virtual_ble(board, 'serial-ble'))
            self.assertFalse(build.assisted(board, 'serial-ble'))
            self.assertTrue(build.virtual_ble(board, 'stream-ble'))
            self.assertNotEqual(build.project_for(board, 'stream-ble', False),
                                build.project_for(board, 'stream', False))

    def test_image_markers_and_original_version_are_not_interchangeable(self):
        with tempfile.TemporaryDirectory() as tmp:
            f = Path(tmp) / 'application'
            old = b'@SR1 id lab-contact lab-fresh lab-reboot sr-device-lab'
            plain = old + b' lab-cue-suppressed'
            extra = b' lab-radio lab-drop lab-commit SmartReminder Lab ble-rx %s'
            for stale in (old, plain + b' PCM bursts written'):
                for mode in (False, True):
                    f.write_bytes(stale + (extra if mode else b''))
                    with self.assertRaisesRegex(ValueError, 'speaker profile'):
                        build.check_profile(f, True, ble=mode)
            for payload, radio in [(plain, False), (plain + extra, True)]:
                f.write_bytes(payload)
                build.check_profile(f, True, ble=radio)
                with self.assertRaises(ValueError):
                    build.check_profile(f, True, ble=not radio)
                with self.assertRaises(ValueError):
                    build.check_profile(f, False)
            f.write_bytes(plain + b' lab-radio')
            for mode in (True, False):
                with self.assertRaises(ValueError):
                    build.check_profile(f, True, ble=mode)
        with self.assertRaisesRegex(RuntimeError, 'version'):
            trial.original_app('passport', '9.9.999', b'')
        with self.assertRaisesRegex(RuntimeError, 'original build'):
            trial.original_app('passport', '1.2.3', b'', build=Path('/tmp/unknown'))
        with self.assertRaisesRegex(RuntimeError, 'original build'):
            trial.original_app('passport', '1.2.3', b'', confirmed='0' * 64)

    def test_no_native_controller_in_ci_or_without_reset(self):
        for ci, reset in [('true', True), ('', False)]:
            with patch('device.sys.platform', 'darwin'), patch.dict(os.environ, CI=ci):
                with self.assertRaisesRegex(ValueError, 'macOS bench'), session(
                        'wave', backend='serial-ble', port='/dev/cu.usbmodemTEST', reset_lab=reset):
                    self.fail('Accessed the physical bench')
        with patch.dict(os.environ, CI='true'), patch.dict('sys.modules', esptool=Mock()):
            with self.assertRaisesRegex(RuntimeError, 'CI'):
                trial.trial(None)

    def test_corebluetooth_needs_matching_usb_chip_and_no_fallback(self):
        ident = '112233445588'
        self.assertEqual(radio_id(ident), '11223344d58a')
        owner = Mock(backend='serial-ble', board='passport')
        dev = StreamDevice(owner, Mock())
        dev.screen.identity = ident
        with self.assertRaisesRegex(RuntimeError, 'test chip'):
            dev.select_ble(ident)
        owner.request.assert_not_called()
        dev.screen.cookie = '1' * 16
        dev.armed = dev.screen.ble_only = True
        dev.screen.wait_sync = False
        for message in ('hello', 'notify', 'approval', 'ble-pair'):
            with self.assertRaisesRegex(RuntimeError, 'locked'):
                dev.write({'t': message})
        dev.transport.write.assert_not_called()

    def test_receiver_requires_control_lock_before_receipts_and_rejects_unexpected_ids(self):
        for lines, expected in [
            (['ble-rx hello -'], 'before USB lock'),
            (['ble-only', 'ble-rx notify -'], 'Invalid radio receipt'),
            (['ble-only', 'ble-rx approval secret'], 'Invalid radio receipt'),
            (['ble-only', 'ble-mtu 512'], 'unexpected test frame'),
            (['ble-only', 'ble-rx lab-fresh -'], 'unexpected test frame'),
        ]:
            receiver = Receiver('passport', Mock())
            receiver.consume('@SR1 id passport 0123456789abcdef 0')
            receiver.request_sync()
            receiver.consume('@SR1 1 sync 1')
            for n, line in enumerate(lines, 2):
                receiver.consume(f'@SR1 {n} {line}')
            self.assertIn(expected, receiver.error)
            self.assertEqual(receiver.received, 0)

    def test_spontaneous_disconnect_and_access_failure_are_not_success(self):
        for event in [dict(state='disconnected', closed=True), dict(state='bluetooth-permission', closed=True),
                      dict(session='authentication-timeout'), dict(state='bluetooth-off')]:
            owner = Mock()
            radio = NativeRadio(owner)
            radio.event(dict(state='ready', closed=False))
            radio.event(event)
            owner.fail.assert_called_once()

    def test_a_missing_restart_ack_does_not_leave_the_serial_port_in_recovery(self):
        owner = Mock(backend='serial-ble', board='wave')
        dev = StreamDevice(owner, Mock())
        owner.until.side_effect = TimeoutError('no restart ack')
        with patch.object(dev, 'write') as write, self.assertRaises(TimeoutError):
            dev.reboot()
        write.assert_called_once_with({'t': 'lab-reboot'})
        self.assertEqual(dev.transport.reset_deadline, 0)
        owner.log.assert_not_called()

    def test_restart_needs_same_boot_and_exact_clear_flag_before_commit(self):
        for clear in (True, False):
            for fault in ('early-boot', 'wrong-flag', None):
                owner = Mock(backend='serial-ble', board='passport')
                port = Mock()
                dev = StreamDevice(owner, port)
                dev.armed = True
                port.on_stream('@SR1 id passport 0123456789abcdef 0')
                dev.screen.request_sync()
                port.on_stream('@SR1 1 sync 1')
                def until(condition, name, limit):
                    if name == 'restart acknowledgement':
                        self.assertEqual(port.write.call_count, 1)
                        port.on_stream('@SR1 2 restarting ' + str(int(clear ^ (fault == 'wrong-flag'))))
                        if fault == 'early-boot':
                            port.on_stream('@SR1 id passport 1111111111111111 0')
                    else:
                        self.assertEqual(port.write.call_count, 2)
                        port.write.assert_called_with({'t': 'lab-commit', 'fresh': clear, '_sr': '0123456789abcdef'})
                        port.on_stream('@SR1 id passport 2222222222222222 0')
                    self.assertTrue(condition())
                owner.until = until
                with self.subTest(clear=clear, fault=fault), patch.object(dev, 'sync') as sync:
                    if fault:
                        with self.assertRaisesRegex(RuntimeError, 'Wrong boot'):
                            dev.reboot(clear)
                        self.assertEqual(port.write.call_count, 1)
                        sync.assert_not_called()
                    else:
                        dev.reboot(clear)
                        sync.assert_called_once()
                        owner.log.assert_any_call('restart-commit', clearedLab=clear, method='usb')

    def test_an_arriving_peer_cannot_replace_the_original_during_restore(self):
        info = dict(board='folotoy-passport', id='FA0000000000', fw='0.1.0', usbPairVerified=True)
        target = dict(kind='usb', name='cu.usbmodem101', info=info)
        peer = dict(kind='usb', name='cu.usbmodem201', info=dict(info, id='FB0000000000'))
        state = dict(pid=1, pairedDeviceIds=[info['id'], peer['info']['id']],
                     usbDevices=[peer, target], devices=[dict(kind='ble', info=info)])
        log = Mock()
        params = ('passport', '/dev/cu.usbmodem101', info['id'].lower(), info['fw'], log)
        with patch('trial.time.sleep'), patch('trial.status', return_value=state), \
                patch('trial.Path.read_text', return_value='1'), patch('trial.mac_usb.owners', return_value={1}), \
                patch('trial.usb_identity', return_value=params[2]):
            trial.confirm_return(*params, original=state)
            log.assert_called_once()
            state['usbDevices'] = [peer]
            with patch('trial.time.monotonic', side_effect=[0, 1, 70]), self.assertRaises(RuntimeError):
                trial.confirm_return(*params, original=state)
            log.assert_called_once()

    def test_simulation_and_usb_cannot_pass_the_ble_hardware_gate(self):
        with tempfile.TemporaryDirectory() as tmp:
            f = Path(tmp) / 'suite.json'
            for mode in ('simulator', 'physical serial'):
                f.write_text(json.dumps(dict(status='pass', runs=[{}], evidence=mode)))
                with self.assertRaisesRegex(ValueError, 'physical CoreBluetooth'):
                    suite.verify(f, require_serial_ble=True)

    def test_trial_needs_restore_pairing_and_both_original_links_before_success(self):
        manifest = dict(physical=True, trial=dict(id='this', handoff='online-pair'), backend='serial-ble',
                        board='wave', firmware='expected')
        receipt = dict(trialId='this', handoff='online-pair', board='wave', application='expected', testVerified=True,
                       restored=True, paired=True, serviceUnchanged=True, bleReturned=True, peerVerified=True)
        suite.review_return(manifest, receipt)
        for key in receipt:
            with self.subTest(key=key), patch.dict(receipt, {key: False}), self.assertRaises(ValueError):
                suite.review_return(manifest, receipt)
        with self.assertRaises(ValueError):
            suite.review_return(manifest, None)
        with self.assertRaisesRegex(ValueError, 'stale'):
            suite.review_return(manifest, dict(receipt, trialId='previous'))
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'suite.json'
            path.write_text(json.dumps(dict(status='pending-restore', runs=[{}])))
            with self.assertRaises(ValueError):
                suite.verify(path)
            with patch('suite.verify', side_effect=ValueError('changed evidence')), self.assertRaises(ValueError):
                suite.finish_trial(path, dict(receipt, profile='stream-ble'))
            self.assertEqual(json.loads(path.read_text())['status'], 'pending-restore')

    def test_green_bench_result_waits_for_the_matching_automatic_trial(self):
        # No serial driver, firmware or saved physical evidence participates.
        trial_id = dict(id='run', handoff='service')
        with tempfile.TemporaryDirectory() as tmp, patch('suite.session') as start, patch('suite.Acceptance'), \
                patch('suite.review', return_value=dict(status='pass')), patch('suite.records', return_value={}), \
                patch('suite.write_report'), patch('builtins.print'):
            folder = Path(tmp) / 'fixture'
            path = folder / 'suite.json'
            self.assertEqual(suite.run('wave', 'serial-ble', False, False, folder, port='fixture', trial=trial_id), 0)
            self.assertEqual(start.call_args.kwargs['trial'], trial_id)
            self.assertEqual(json.loads(path.read_text())['status'], 'pending-restore')
            with self.assertRaises(ValueError):
                suite.verify(path, require_serial_ble=True)
            record = dict(profile='stream-ble', board='wave', trialId='run', handoff='service', application='expected',
                          testVerified=True, restored=True, paired=True, serviceUnchanged=True, bleReturned=True,
                          backup='private')
            with patch('suite.verify', return_value=0) as check:
                self.assertEqual(suite.finish_trial(path, record), 0)
                self.assertTrue(check.call_args.kwargs['require_serial_ble'])
            result = json.loads(path.read_text())
            self.assertEqual(result['status'], 'pass')
            self.assertNotIn('backup', result['restoration'])
            suite.review_return(dict(trial=trial_id, board='wave', physical=True, backend='serial-ble',
                                     firmware='expected'), result['restoration'])


class BenchChecks(unittest.TestCase):
    def test_replay_screens_need_current_cards_and_unread_counts_in_order(self):
        table = json.loads((build.HERE / 'replay-screens.json').read_text())
        actions = [dict(op=op, file=f'{i}.png') for i, op in enumerate(('ble', 'tap', 'tap', 'tap', 'tap'))]
        for board in build.BOARDS:
            refs = list(table[board].values())
            self.assertEqual(len(set(key for boxes, key in refs)), 5)

            def sample(image, boxes):
                reference, key = refs[int(image.stem)]
                return key if boxes == reference else 'wrong pixels'

            def compare(items):
                with patch('accept.Image.open') as opened, patch('accept.pixel_digest', side_effect=sample):
                    opened.side_effect = nullcontext
                    return [match for match, _ in replay_screens(board, Path('.'), items)]

            self.assertEqual(compare(actions), [True] * 5)
            for i in range(5):
                for j in range(5):
                    if i != j:
                        wrong = [dict(a) for a in actions]
                        wrong[i]['file'] = actions[j]['file']
                        self.assertEqual(compare(wrong), [k != i for k in range(5)])
            with self.assertRaisesRegex(AssertionError, 'Incomplete navigation'):
                compare(actions[1:])

    def test_only_the_original_waveshare_body_may_scroll(self):
        refs = json.loads((build.HERE / 'replay-screens.json').read_text())['wave']
        actions = [dict(op=op, file='frame.png') for op in ('ble', 'tap', 'tap', 'tap', 'tap')]
        with patch('accept.Image.open'), patch('accept.pixel_digest', return_value='wrong') as digest:
            self.assertFalse(any(ok for ok, _ in replay_screens('wave', Path('.'), actions)))
        boxes = [args[1] for args, _ in digest.call_args_list]
        original, *rest = [rects for rects, _ in refs.values()]
        self.assertEqual(boxes[:19], [[[12, 171 - dy, 458, 298 - dy], *original[1:]] for dy in range(19)])
        self.assertEqual(boxes[19:], rest)

    def test_read_label_cannot_substitute_for_unread_replay_or_vice_versa(self):
        table = json.loads((build.HERE / 'notification-states.json').read_text())
        for board in build.BOARDS:
            reference = table[board]
            for scenario, expected in [('completion', 'New'), ('BLE replay', 'New'), ('reboot and restore', 'Read')]:
                for visible in ('New', 'Read'):
                    with self.subTest(board=board, scenario=scenario, visible=visible), \
                            patch('accept.pixel_digest', return_value=reference[visible]) as pixels:
                        image = object()
                        self.assertEqual(notification_state(board, scenario, image), (expected, visible == expected))
                        pixels.assert_called_once_with(image, reference['region'])

    def test_decisions_require_correct_sampled_short_key_and_native_callback(self):
        tap = dict(category='action', op='tap', data=dict(x=90, y=56), ms=10)
        sample = dict(category='contact', ms=22)
        rx = dict(category='corebluetooth', direction='in', bytes=97, ms=40)
        reply = dict(category='wire', direction='in', transport='ble', t='decision', decision='deny', id='a'*36, ms=40)
        done = dict(category='done', op='tap', ms=90)
        def check(*events):
            evidence.review_bench_gestures('wave', 'answer', events, True)
        check(tap, sample, rx, reply, done)
        check(tap, sample, dict(rx, bytes=80), dict(rx, bytes=17), reply, done)
        for events in [(tap, sample, reply), (tap, rx, sample, reply), (tap, sample, rx, done, reply),
                       (tap, sample, dict(rx, bytes=96), reply),
                       (dict(tap, op='hold'), sample, rx, reply), (tap, sample, rx, dict(reply, decision='allow')),
                       (tap, rx, reply, sample), (tap, sample, rx, dict(reply, t='read'))]:
            with self.subTest(events=events), self.assertRaises(AssertionError):
                check(*events)

    def test_approval_safeguards_exercise_real_allow_and_drag_boundaries(self):
        def action(op, x, **rest):
            return dict(category='action', op=op, data=dict(x=x, y=56, **rest))
        actions = [action('hold', 240), action('swipe', 240, x2=90, y2=56),
                   action('swipe', 240, x2=240, y2=240), action('tap', 90), action('tap', 240)]
        def check():
            evidence.review_bench_gestures('wave', 'approval safeguards', actions, False)
        check()
        for i, change in [(0, dict(x=90)), (1, dict(x2=240)), (2, dict(y2=56)), (4, dict(x=390))]:
            with patch.dict(actions[i]['data'], change), self.assertRaises(AssertionError):
                check()

    def test_replay_needs_explicit_details_before_automatic_read(self):
        replay = [dict(category='usb-frame', frame=4, ms=50),
                  dict(category='screen', frame=4, file='note'), dict(category='pixels', label='offline', file='note'),
                  dict(category='action', op='tap', ms=100), dict(category='contact', ms=400),
                  dict(category='firmware', message='detail reply 0', ms=2000)]
        evidence.review_replay_read(replay)
        with patch.dict(replay[-1], ms=2050), self.assertRaises(AssertionError):
            evidence.review_replay_read(replay)
        with self.assertRaises(AssertionError):
            evidence.review_replay_read(replay[:-1])

    def test_host_results_cannot_lose_prior_callers_or_acquire_a_usb_fallback(self):
        result = dict(kind='pair', id='p', saved=True)
        state = dict(results=[result], inbox=[], connected=['ble'], links=['ble'], paired=True, usbVerified=False,
                     bluetooth=True, wifi=False, font=True, volume='loud', orientation='portrait', picker=1, history=10)
        cases = [dict(name='USB enrollment', host=dict(state, connected=['usb'], links=['usb'], usbVerified=True)),
                 dict(name='read receipt', host=state.copy())]
        groups = {'USB enrollment': [dict(category='outcome', **result)], 'read receipt': []}
        def check():
            evidence.review_bench_states('passport', cases, groups)
        check()
        for change in [dict(results=[]), dict(links=['ble', 'usb']), dict(volume='soft'), dict(wifi=True),
                       dict(picker=0), dict(history=0)]:
            with patch.dict(cases[1]['host'], change), self.assertRaises(AssertionError):
                check()
        for calls in ([dict(kind='pair', saved=False)], [dict(kind='question', session='shared')] * 2):
            events = [dict(category='outcome', **call) for call in calls]
            with patch.dict(groups, {'USB enrollment': events}), self.assertRaisesRegex(AssertionError, 'caller'):
                check()

    def test_selection_must_be_on_the_previous_confirmed_frame_before_the_answer(self):
        screen = dict(category='done', op='key', result=dict(file='selected.png'))
        crop = dict(category='pixels', label='second', file='selected.png')
        press = dict(category='action', op='key', data=dict(index=1), ms=10)
        contact = dict(category='contact', ms=11)
        choice = dict(category='wire', direction='in', t='decision', decision='choice', ms=12)
        def check(*events):
            evidence.review_bench_gestures('wave', 'answer a question', events, False)
        check(screen, crop, press, contact, choice)
        with self.assertRaisesRegex(AssertionError, 'visible before'):
            check(screen, press, contact, choice, crop)


class CallbackTests(unittest.TestCase):
    @staticmethod
    def trace():
        events = []
        def add(category='corebluetooth', **data):
            events.append(dict(category=category, ms=len(events), **data))
        for count in [4, 1]:
            add(controller='start')
            for channel in range(1, count + 1):
                for state in ('scanning', 'connecting', 'ready'):
                    add(channel=channel, state=state, closed=False)
                add('gatt', state='subscribed', central='CoreBluetooth')
                add('ble-mtu', mtu=185)
                add(channel=channel, session='authenticating')
                add(channel=channel, direction='out', bytes=18)
                add(channel=channel, direction='in', bytes=18)
                add('wire', direction='out', transport='ble', t='hello')
                add(channel=channel, direction='out', bytes=160)
                add(channel=channel, direction='in', bytes=164)
                add('wire', direction='in', transport='ble', t='hello')
                add(channel=channel, session='connected')
                add(channel=channel, state='disconnected', closed=True)
                add('gatt', state='disconnected', central='CoreBluetooth')
            add(controller='stop')
        return events

    def test_local_close_or_recreated_controller_cannot_substitute_for_a_native_retry(self):
        events = self.trace()
        evidence.review_corebluetooth(events)
        for key, value in [('state', 'ready'), ('state', 'connecting'), ('state', 'disconnected'),
                           ('session', 'connected'), ('bytes', 18), ('bytes', 164)]:
            broken = events.copy()
            broken.remove(next(e for e in broken if e.get(key) == value))
            with self.subTest(missing=value), self.assertRaises(AssertionError):
                evidence.review_corebluetooth(broken)
        cut = events.index(next(e for e in events if e.get('state') == 'disconnected')) + 1
        with self.assertRaises(AssertionError):
            evidence.review_corebluetooth(events[:cut] + [events[-1], events[0]] + events[cut:])
        wrong = next(e for e in events if e.get('state') == 'disconnected')
        with patch.dict(wrong, channel=99), self.assertRaises(AssertionError):
            evidence.review_corebluetooth(events)

    def test_return_challenge_may_fragment_but_cannot_disappear_into_later_data(self):
        events = self.trace()
        reply = next(e for e in events if e.get('direction') == 'in')
        i = events.index(reply)
        # A long device hello has several chunks, so counting all reads in
        # the session alone cannot detect a missing challenge response.
        data = next(e for e in events if e.get('bytes') == 164)
        events.insert(events.index(data), dict(data, bytes=40))
        events[i:i+1] = [dict(reply, bytes=7), dict(reply, bytes=11)]
        evidence.review_corebluetooth(events)
        for size in (0, 1, 17, 19):
            with self.subTest(size=size), self.assertRaisesRegex(AssertionError, 'challenge|traffic'):
                evidence.review_corebluetooth(events[:i] + [dict(reply, bytes=size)] + events[i+2:])
        with self.assertRaisesRegex(AssertionError, 'challenge'):
            evidence.review_corebluetooth(events[:i] + events[i+2:])

    def test_authentication_order_and_framed_writes_are_mandatory(self):
        events = self.trace()
        auth = next(e for e in events if e.get('session') == 'authenticating')
        ready = next(e for e in events if e.get('session') == 'connected')
        with patch.dict(auth, session='connected'), patch.dict(ready, session='authenticating'), \
                self.assertRaisesRegex(AssertionError, 'authentication'):
            evidence.review_corebluetooth(events)
        write = next(e for e in events if e.get('bytes') == 160)
        read = next(e for e in events if e.get('bytes') == 164)
        with patch.dict(read, bytes=183), self.assertRaisesRegex(AssertionError, 'peer payload'):
            evidence.review_corebluetooth(events)
        for bad in (dict(bytes=1), dict(bytes=18), dict(bytes=16403), dict(direction='unknown')):
            with self.subTest(bad=bad), patch.dict(write, bad), self.assertRaises(AssertionError):
                evidence.review_corebluetooth(events)
        bad = events.copy()
        i = bad.index(write)
        bad[i-1], bad[i] = bad[i], bad[i-1]
        with self.assertRaises(AssertionError):
            evidence.review_corebluetooth(bad)


if __name__ == '__main__':
    unittest.main()
