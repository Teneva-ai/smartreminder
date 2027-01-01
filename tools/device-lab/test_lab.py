"""Fast contract checks, no hardware, simulator process, downloads or real service."""
import base64
from concurrent.futures import Future, ThreadPoolExecutor
import http.client
from io import BytesIO
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile
import threading
import time
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch
import zlib

from PIL import Image

import build
import evidence
import lab
import server
import suite
from device import Lab, reserve, session, validate
from screen import Panel, Screen, gesture
from stream import Receiver, StreamDevice
from suite import review, verify


class InputTests(unittest.TestCase):
    def test_ble_filter_requires_the_exact_connectable_advertised_service(self):
        from bumble.core import AdvertisingData, UUID
        from radio import advertises
        service = UUID('B623A0C0-5E48-46D3-BA39-112233445566')
        other = UUID('B623A0C0-5E48-46D3-BA39-112233445567')
        ad = SimpleNamespace(is_connectable=True, data=AdvertisingData.from_bytes(b'\x02\x01\x06'))
        self.assertFalse(advertises(ad, service))
        for kind in (0x06, 0x07):
            ad.data = AdvertisingData.from_bytes(bytes((17, kind)) + service.to_bytes())
            self.assertTrue(advertises(ad, service))
            self.assertFalse(advertises(ad, other))
        ad.is_connectable = False
        self.assertFalse(advertises(ad, service))

    def test_passport_labels_follow_madctl(self):
        for i, center in enumerate((56, 160, 272)):
            self.assertEqual(gesture('passport', (240, 320), 'tap', dict(x=213, y=center)).key, i)
            self.assertEqual(gesture('passport', (320, 240), 'hold', dict(x=center, y=26)).key, i)
        for op, data in [('tap', dict(x=50, y=160)), ('hold', dict(x=213, y=105)), ('tap', dict(x=213, y=312)),
                         ('swipe', dict(x=213, y=56, x2=213, y2=160))]:
            with self.assertRaises(ValueError):
                gesture('passport', (240, 320), op, data)

    def test_interpolation_and_bounds(self):
        size = (480, 480)
        g = gesture('wave', size, 'swipe', dict(x=10, y=230, x2=210, y2=30, ms=300))
        self.assertEqual([g.point(t) for t in (0, 150, 300)], [(10, 230), (110, 130), (210, 30)])
        for op, data in [('tap', dict(x=True, y=2)), ('hold', dict(x=479, y=480)), ('key', dict(index=3)),
                         ('key', dict(index=-1)), ('tap', dict(x=20, y=-1)), ('tap', dict(x=20)),
                         ('swipe', dict(x=0, y=12, x2=12, y2=1.1)), ('hold', dict(x=1, y=1, ms=599)),
                         ('tap', dict(x=20, y=20, ms=401)), ('key', dict(index=1, ms=0))]:
            with self.assertRaises(ValueError):
                gesture('wave', size, op, data)

    def test_closed_action_vocabulary(self):
        validate('question', dict(prompt='选一个', options=['一', '二']))
        validate('notify', dict(title='Ready', detail='one\ntwo'))
        for op, data in [('flash', {}), ('notify', dict(title=' ')), ('usb', dict(port='/dev/no')),
                         ('question', dict(options=['x'])), ('question', dict(options=['x'] * 17)),
                         ('question', dict(sessionId='elsewhere')), ('approval', dict(key='x')),
                         ('tap', dict(x=False)), ('capture', dict(name='../escape')), ('key', [])]:
            with self.assertRaises(ValueError):
                validate(op, data)


def initialized_panel(board):
    panel = Panel(board)
    for cmd in (0x11, 0x21 if board == 'passport' else 0x20, 0x29):
        panel.command(cmd)
    if board == 'wave':
        panel.command(0xc4)
        panel.data(b'\x80')
    for cmd, value in [(0x36, 0xa0 if board == 'wave' else 0), (0x3a, 0x55)]:
        panel.command(cmd)
        panel.data(bytes([value]))
    panel.power(True)
    panel.verify(boot=True)
    return panel


class PanelTests(unittest.TestCase):
    def test_contiguous_scan_after_waveshare_rotation(self):
        panel = initialized_panel('wave')
        def draw(x, y, w, h):
            panel.cols, panel.rows = (x, x + w - 1), (y, y + h - 1)
            panel.command(0x2c)
            panel.data(bytes(w * h * 2))
        draw(0, 0, 16, 480)
        draw(32, 0, 448, 480)  # missing column band
        self.assertEqual(panel.full_window, 0)
        draw(0, 0, 480, 16)
        draw(16, 0, 464, 480)  # changing axes cannot complete a scan
        self.assertEqual(panel.full_window, 0)
        for x in range(0, 480, 16):
            draw(x, 0, 16, 480)
        self.assertEqual(panel.full_window, 34)
        draw(8, 96, 96, 22)
        self.assertEqual((panel.full_window, panel.windows), (34, 35))

    def test_qspi_command_width_and_wiring_are_not_inferred_from_pixels(self):
        from emulator import Bus, wire
        bus = Bus('wave', Mock())
        bus.panel.command(0x2c)
        transfer = {3: b'\xf8\0', 6: wire.ld(3, b'\x32'), 7: wire.ld(3, b'\x00\x3c\x00'),
                    9: 4, 13: bytes([4, 5, 6, 7])}
        for error in ({6: wire.ld(3, b'\x02')}, {7: wire.ld(3, b'\x00\x3c')},
                      {9: 1}, {11: 1}, {13: bytes([4, 5, 7, 6])}):
            with self.subTest(error=error), self.assertRaises(ValueError):
                bus.spi({**transfer, **error})
        self.assertEqual(bus.panel.windows, 0)
        bus.spi(transfer)
        self.assertEqual(bus.panel.windows, 1)

    def test_controller_state_is_required_even_with_valid_ram(self):
        for board in ('passport', 'wave'):
            for cmd in (0x10, 0x28, 0x01, 0x3a, 0x36, 0x20):
                if board == 'wave' and cmd == 0x20:
                    continue
                with self.subTest(board=board, cmd=cmd):
                    p = initialized_panel(board)
                    p.region(0, 0, 1, 1, b'\xff\xff')
                    p.command(cmd)
                    if cmd in (0x3a, 0x36):
                        p.data(b'\x08')
                    with self.assertRaisesRegex(RuntimeError, 'Panel'):
                        p.verify(boot=True)
                    if cmd in (0x10, 0x28, 0x01):
                        self.assertFalse(Image.open(BytesIO(p.png())).getbbox())

    def test_split_transfers_and_screen_off(self):
        p = initialized_panel('wave')
        for cmd, value in [(0x2a, (3, 4)), (0x2b, (5, 5))]:
            p.command(cmd)
            p.data(struct.pack('>HH', *value))
        p.command(0x2c)
        p.data(b'\xf8')
        self.assertEqual(p.windows, 0)
        p.command(0x3c)
        p.data(b'\0\0\x1f')
        self.assertEqual(p.windows, 1)
        view = Image.open(BytesIO(p.png()))
        self.assertEqual(view.getpixel((3, 5)), (255, 0, 0))
        self.assertEqual(view.getpixel((4, 5)), (0, 0, 255))
        p.command(0x51)
        p.data(b'\0')
        self.assertFalse(Image.open(BytesIO(p.png())).getbbox())
        p.data(b'\x44')
        self.assertTrue(p.lit)

    def test_orientation_and_region_checks(self):
        p = Panel('passport')
        p.command(0x36)
        p.data(b'\x60')
        self.assertEqual(p.size, (320, 240))
        with self.assertRaises(ValueError):
            p.region(320, 200, 1, 1, b'\0\0')
        with self.assertRaises(ValueError):
            p.region(319, 239, 1, 1, b'\0')


class ReceiverTests(unittest.TestCase):
    def setUp(self):
        self.log = Mock()
        self.r = Receiver('passport', self.log)
        self.r.consume('@SR1 id passport 0123456789abcdef 0')
        self.r.request_sync()
        self.r.consume('@SR1 1 sync 1')

    def emit(self, text):
        self.r.consume(f'@SR1 {self.r.sequence + 1} {text}')

    def strip(self, y, last, *, corrupt=False, color=0xf800):
        word = struct.pack('<H', color)
        count = 240 * 16
        crc = zlib.crc32(word * count) ^ int(corrupt)
        self.emit(f'rect 0 {y} 240 16 240 320 {crc}')
        packed = struct.pack('<H', count) + word
        self.emit('data ' + base64.b64encode(packed).decode())
        self.emit(f'end {int(last)} 38 100000')

    def test_assemble_then_publish(self):
        for y in range(0, 320, 16):
            self.assertFalse(self.r.valid)
            self.assertEqual(self.r.pixels[:2], b'\0\0')
            self.strip(y, y == 304)
        self.assertTrue(self.r.valid)
        self.assertEqual(self.r.pixels[-2:], b'\xf8\0')
        self.strip(0, False, color=0x1f)
        self.assertEqual(self.r.pixels[:2], b'\xf8\0')
        self.strip(16, True, color=0x1f)
        self.assertEqual(self.r.pixels[:2], b'\0\x1f')
        self.assertEqual(self.r.frames, 2)
        self.assertNotIn('0123456789abcdef', repr(self.log.mock_calls))

    def test_usb_sync_waits_for_the_physical_frame_record(self):
        observed = []
        self.r.expected_usb = ('0' * 12, 'a' * 64)
        def record(category, **data):
            if category == 'usb-frame':
                observed.append((self.r.valid, data['frame'], len(data['rgb565'])))
        self.log.side_effect = record
        for y in range(0, 320, 16):
            self.strip(y, y == 304)
        self.assertEqual(observed, [(False, 1, 64)])
        self.assertTrue(self.r.valid)

    def test_incomplete_rgb565_pair_blocks_input_until_fresh_scan(self):
        for y in range(0, 320, 16):
            self.strip(y, y == 304)
        self.assertTrue(self.r.valid)
        self.emit('rect 0 0 240 16 240 320 0')
        self.emit('data ' + base64.b64encode(bytes(255)).decode())
        self.assertIn('incomplete RGB565 run packet (255 bytes)', self.r.error)
        self.assertFalse(self.r.valid)
        self.assertEqual(self.r.frames, 1)
        self.assertEqual(self.r.data, bytearray())
        self.r.request_sync()
        self.r.consume('@SR1 1 sync 1')
        for y in range(0, 320, 16):
            self.strip(y, y == 304)
        self.assertTrue(self.r.valid)
        self.assertEqual(self.r.frames, 2)

    def test_consecutive_refreshes_require_new_complete_scans_without_retry(self):
        import probe_usb
        for y in range(0, 320, 16):
            self.strip(y, y == 304)
        def refresh():
            self.r.request_sync()
            self.r.consume('@SR1 1 sync 1')
            for y in range(0, 320, 16):
                self.strip(y, y == 304)
        dev = SimpleNamespace(screen=self.r, ms=0, sync=refresh)
        owner = SimpleNamespace(device=dev, actions=threading.Lock(), exchange=threading.Lock(),
                                heartbeat=Mock(), check=Mock(), log=Mock())
        self.assertEqual(probe_usb.measure(owner, 2), [0, 0])
        self.assertEqual(owner.log.call_count, 2)
        # A partial update advances the strip counter but cannot satisfy a new sync.
        dev.sync = Mock(side_effect=lambda: self.strip(0, True))
        with self.assertRaisesRegex(RuntimeError, 'fresh full USB scan'):
            probe_usb.measure(owner, 2)
        dev.sync.assert_called_once()
        self.assertEqual(owner.log.call_count, 2)

    def test_truncated_packet_and_beacon_cannot_complete_a_partial_scan(self):
        # Real C3 trace: a 192-character packet was cut to 128, which still
        # decodes to whole RGB565 pairs. The next beacon exposed the missing tail.
        self.emit('rect 0 0 240 16 240 320 0')
        payload = base64.b64encode(struct.pack('<HH', 1, 0xf800) * 36).decode()
        self.emit('data ' + payload[:128])
        self.assertIsNone(self.r.error)
        self.r.consume(f'@SR1 id passport 0123456789abcdef {self.r.sequence + 1}')
        self.assertIn('missing tail', self.r.error)
        self.assertFalse(self.r.valid)
        self.assertEqual(self.r.frames, 0)

    def test_crc_and_bounded_decode(self):
        self.strip(0, False, corrupt=True)
        self.assertIn('CRC', self.r.error)
        self.r.request_sync()
        self.r.consume('@SR1 1 sync 1')
        self.emit('rect 0 0 1 1 240 320 0')
        self.emit('data ' + base64.b64encode(struct.pack('<HH', 65535, 0)).decode())
        self.assertIn('run length', self.r.error)
        self.assertFalse(self.r.valid)
        self.assertEqual(len(self.r.data), 0)

    def test_only_idle_title_strips_can_keep_a_view_across_usb_updates(self):
        lab = Lab('passport', None, None, 'serial')
        dev = SimpleNamespace(screen=self.r)
        lab.state = dict(paired=False, pending=[], inbox=[], macCount=0)
        for y in range(0, 320, 16):
            self.strip(y, y == 304)

        def title():
            word = struct.pack('<H', self.r.frames)
            self.emit(f'rect 8 96 98 22 240 320 {zlib.crc32(word * 2156)}')
            self.emit('data ' + base64.b64encode(struct.pack('<H', 2156) + word).decode())
            self.emit('end 1 120 87000')

        before, version = lab.view_id(dev), self.r.version
        title()
        self.assertGreater(self.r.version, version)
        self.assertEqual(lab.view_id(dev), before)
        for state in (dict(pending=['item']), dict(paired=True), dict(inbox=['note']), dict(macCount=1)):
            with patch.dict(lab.state, state):
                current = lab.view_id(dev)
                title()
                self.assertNotEqual(lab.view_id(dev), current)
        self.strip(0, False)
        title()
        self.assertNotEqual(lab.view_id(dev), before)
        after = lab.view_id(dev)
        self.emit('lit 0')
        self.emit('lit 1')
        title()
        self.assertNotEqual(lab.view_id(dev), after)

    def test_incomplete_refresh_and_resync(self):
        self.strip(0, True)
        self.assertFalse(self.r.valid)
        self.assertIn('incomplete', self.r.error)
        self.r.request_sync()
        self.r.consume('@SR1 1 sync 0')
        self.assertFalse(self.r.lit)
        self.assertIsNone(self.r.error)
        self.r.consume('@SR1 3 lit 1')
        self.assertIn('sequence gap', self.r.error)
        self.r.request_sync()
        self.r.consume('@SR1 1 sync 1')
        self.r.consume('@SR1 id passport 0123456789abcdef 2')
        self.assertIn('missing tail', self.r.error)

    def test_wrong_device_and_invalid_rectangles(self):
        self.r.consume('@SR1 id wave 0123456789abcdef 0')
        self.assertIn('wrong test device', self.r.error)
        self.assertIsNone(self.r.cookie)
        for bad in ('rect -1 0 1 1 240 320 5', 'rect 0 0 241 1 240 320 5', 'rect 0 0 240 320 240 320 2',
                    'rect 0 0 10 10 16 16 0', 'end 1 2 3', 'up', 'lit 2'):
            self.r.consume('@SR1 id passport 0123456789abcdef 0')
            self.r.request_sync()
            self.r.consume('@SR1 1 sync 1')
            self.emit(bad)
            self.assertFalse(self.r.valid)
            self.assertTrue(self.r.error)

    def test_only_sampled_inputs_are_acknowledged(self):
        self.emit('down')
        self.assertTrue(self.r.pressed)
        self.emit('up 17 745')
        self.assertEqual(self.r.releases, 1)
        self.assertEqual(self.r.duration, 745)
        self.assertFalse(self.r.pressed)
        self.emit('missed')
        self.assertIn('did not sample', self.r.error)
        self.assertEqual(self.r.releases, 1)

    def test_expired_or_unexpected_boot_cannot_drive_the_new_device(self):
        owner = SimpleNamespace(board='passport', backend='serial', log=self.log)
        port = Mock()
        dev = StreamDevice(owner, port)
        dev.armed = True
        screen = dev.screen
        port.on_stream('@SR1 id passport 0123456789abcdef 0')
        dev.screen.request_sync()
        port.on_stream('@SR1 1 sync 1')
        screen.valid = True
        screen.last_beacon -= 7
        with self.assertRaisesRegex(RuntimeError, 'expired'):
            dev.write({'t': 'lab-contact'})
        self.assertFalse(screen.valid)
        self.assertIsNone(screen.cookie)
        port.on_stream('@SR1 id passport 2222222222222222 0')
        with self.assertRaises(RuntimeError):
            dev.write({'t': 'lab-contact'})
        port.write.assert_not_called()

    def test_passive_discovery_no_first_write(self):
        owner = SimpleNamespace(board='passport', backend='serial', log=self.log)
        port = Mock()
        dev = StreamDevice(owner, port)
        def timeout(condition, *args):
            self.assertFalse(condition())
            raise RuntimeError('no beacon')
        owner.until = timeout
        for line in ('@SR1 id wave 0123456789abcdef 0', '@SR1 id passport not-a-boot-id 0', '@SR1 1 sync 1'):
            port.on_stream(line)
            with self.assertRaises(RuntimeError):
                dev.sync()
            with self.assertRaises(RuntimeError):
                dev.write({'t': 'hello'})
        port.write.assert_not_called()

    def test_sync_establishes_alignment_before_the_first_scrolling_title(self):
        panel = initialized_panel('passport')
        panel.windows = 30  # boot writes, before USB starts
        port = SimpleNamespace(screen=panel, ms=0)
        owner = SimpleNamespace(board='passport', backend='stream', log=self.log,
                                until=lambda ready, *_: self.assertTrue(ready()))
        dev = StreamDevice(owner, port)
        self.r = dev.screen
        port.on_stream('@SR1 id passport 0123456789abcdef 0')

        def window(row, rgb):
            panel.cols, panel.rows = (0, 239), (row, row + 15)
            panel.command(0x2c)
            panel.data(rgb * (240 * 16))

        def redraw(msg):
            port.on_stream('@SR1 1 sync 1')
            for row in range(0, 320, 16):
                window(row, b'\xf8\x00')
                self.strip(row, row == 304)
            window(96, b'\x00\x1f')  # the panel is ahead of the USB header

        port.write = redraw
        port.advance = Mock(side_effect=lambda ms: self.strip(96, True, color=0x1f))
        dev.sync()
        self.assertEqual((panel.full_window, panel.windows, dev.panel_offset), (50, 51, 30))
        port.advance.assert_called_once_with(1)
        # A repeated USB refresh cannot use the previous panel scan.
        def stale(msg):
            port.on_stream('@SR1 1 sync 1')
            for row in range(0, 320, 16):
                self.strip(row, row == 304)
        port.write = stale
        with self.assertRaisesRegex(AssertionError, 'No new full panel scan'):
            dev.sync()

    def test_virtual_panel_finishes_the_current_refresh_only(self):
        panel = initialized_panel('passport')
        port = SimpleNamespace(screen=panel, ms=10)
        owner = SimpleNamespace(board='passport', backend='stream', log=self.log)
        dev = StreamDevice(owner, port)
        dev.screen.valid = True
        panel.windows = 30  # unstreamed boot writes
        dev.verify()
        self.assertEqual(dev.panel_offset, 30)
        panel.pixels[0] = 0xff

        def finish(ms):
            port.ms += ms
            dev.screen.strips = panel.windows - 30
            dev.screen.rect, dev.screen.raw_bytes = None, 0
            dev.screen.pixels[:] = panel.pixels
            dev.screen.frames += 1

        port.advance = Mock(side_effect=finish)
        for case in ('panel ahead', 'open strip', 'between strips'):
            panel.windows += 1
            panel.pixels[1] += 1
            if case == 'open strip':
                dev.screen.rect = (0, 0, 1, 1, 0)
            elif case == 'between strips':
                dev.screen.strips += 1
                dev.screen.raw_bytes = 2
            dev.verify()
            self.assertEqual(dev.screen.pixels, panel.pixels)
        self.assertEqual(port.advance.call_count, 3)
        self.assertEqual(port.ms, 13)

    def test_aligned_pixel_error_or_stalled_strip_cannot_pass(self):
        with tempfile.TemporaryDirectory() as tmp:
            panel = initialized_panel('wave')
            port = SimpleNamespace(screen=panel, ms=0, advance=Mock())
            owner = SimpleNamespace(board='wave', backend='stream', log=self.log, dest=Path(tmp))
            dev = StreamDevice(owner, port)
            dev.screen.valid = True
            dev.verify()
            panel.pixels[0] = 0xff
            with self.assertRaisesRegex(AssertionError, 'differs'):
                dev.verify()
            port.advance.assert_not_called()
            for file in ('panel-mismatch.png', 'usb-mismatch.png'):
                self.assertTrue((owner.dest / file).exists())
            dev.screen.raw_bytes = 2
            port.advance.side_effect = lambda ms: setattr(port, 'ms', 200)
            with self.assertRaisesRegex(AssertionError, 'differs'):
                dev.verify()
            port.advance.assert_called_once_with(1)

    def test_reboot_ignores_beacon_already_in_flight(self):
        owner = SimpleNamespace(board='passport', backend='stream', log=self.log)
        port = Mock()
        dev = StreamDevice(owner, port)
        dev.armed = True
        old = '@SR1 id passport 0123456789abcdef 0'
        port.on_stream(old)
        dev.screen.request_sync()
        port.on_stream('@SR1 1 sync 1')
        dev.sync = Mock()
        def until(condition, *args):
            port.on_stream('@SR1 2 end 1 80 100000')
            port.on_stream('@SR1 1 sync 1')
            self.assertTrue(dev.screen.wait_sync)
            self.assertFalse(dev.screen.valid)
            self.assertIsNone(dev.screen.error)
            port.on_stream(old)
            self.assertFalse(condition())
            port.on_stream('@SR1 id passport 1111111111111111 0')
            self.assertTrue(condition())
            port.on_stream('@SR1 1 sync 1')
            self.assertTrue(dev.screen.wait_sync)
            self.assertFalse(dev.screen.valid)
        owner.until = until
        dev.reboot()
        self.assertEqual(port.write.call_args.args[0]['t'], 'lab-reboot')
        dev.sync.assert_called_once()


class FirmwareCheckTests(unittest.TestCase):
    def test_cancelled_ble_write_fails_only_a_live_session(self):
        owner = Lab('passport', None, None)
        owner.log = Mock()
        delivery = Future()
        delivery.cancel()
        owner.closing = True
        owner.ble_written(delivery)
        owner.check()
        owner.closing = False
        owner.ble_written(delivery)
        with self.assertRaisesRegex(RuntimeError, 'BLE write cancelled'):
            owner.check()

    def test_ble_render_window_starts_after_write_response(self):
        owner = Lab('passport', None, None)
        owner.last_ping = 0
        owner.state = {'links': ['ble']}
        owner.request = Mock(return_value={'id': 'first'})
        owner.ble_write = Future()

        def advance(ms):
            owner.device.ms += ms
            if owner.device.ms >= 2300 and not owner.ble_write.done():
                owner.ble_write.set_result(None)

        owner.device = SimpleNamespace(ms=0, advance=advance)
        with patch('device.time.sleep'):
            self.assertEqual(owner.perform('question', {}), {'id': 'first'})
            self.assertEqual(owner.device.ms, 2300 + 2100)
            owner.ble_write = Future()
            owner.ble_write.set_exception(RuntimeError('BLE write failed'))
            with self.assertRaisesRegex(RuntimeError, 'BLE write failed'):
                owner.perform('approval', {})

    def test_the_second_question_cannot_cover_a_stale_first_screen(self):
        name = 'two original callers in the rotated layout'
        case = dict(name=name, actions=[], checks=['checked'], host=dict(results=[], pending=[]))
        events = [dict(category='check', name='checked')]
        for file in ('one.png', 'two.png'):
            case['actions'].append(dict(op='question', data={}, file=file))
            events.extend([dict(category='action', op='question', data={}),
                           dict(category='screen', file=file),
                           dict(category='done', op='question', result=dict(file=file))])
        for file in ('one.png', 'two.png'):
            with self.subTest(missing=file), self.assertRaisesRegex(AssertionError, 'First question'):
                evidence.review_case(case, events + [dict(category='pixels', label='rotated_first', file=file)])

    def test_known_diagnostics_are_counted_but_new_failures_stop_acceptance(self):
        sound = dict(category='firmware', message='Notification sound failed')
        partition = dict(category='console', message='E (223) esp_core_dump_flash: No core dump partition found!')
        counts = evidence.diagnostics([sound, sound, partition], 'passport')
        self.assertEqual(sorted(counts.values()), [1, 2])
        for issue in (partition, dict(sound, message='BLE subscription failed'),
                      dict(partition, message='E (246) nvs: write error')):
            with self.subTest(issue=issue), self.assertRaisesRegex(AssertionError, 'Unexpected device'):
                evidence.diagnostics([sound, issue], 'wave')

    def test_both_pending_requests_must_reach_the_restarted_device_in_order(self):
        approval = dict(category='wire', t='approval', id='a', direction='out', transport='ble')
        question = dict(approval, id='q', choices=3)
        before = [approval, dict(category='done', op='approval', result=dict(id='a', session='one')),
                  question, dict(category='done', op='question', result=dict(id='q', session='two')),
                  dict(category='action', op='reboot', data={'link': 'ble'}),
                  dict(category='gatt', state='subscribed')]
        evidence.review_pending_restart(before + [approval, question])
        for replay in ([approval], [question, approval], [approval, question, question],
                       [approval, dict(question, id='other')], [approval, dict(question, choices=2)]):
            with self.subTest(replay=replay), self.assertRaises(AssertionError):
                evidence.review_pending_restart(before + list(replay))

    def test_source_digest_tracks_uncommitted_inputs(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(build, 'ROOT', Path(tmp)):
            root = Path(tmp)
            subprocess.run(['git', 'init', '-q'], cwd=root, check=True)
            source = root / 'firmware/src/demo.cpp'
            source.parent.mkdir(parents=True)
            empty = build.source_digest()
            source.write_text('original')
            before = build.source_digest()
            self.assertNotEqual(before, empty)
            subprocess.run(['git', 'add', '--', str(source)], cwd=root, check=True)
            self.assertEqual(before, build.source_digest())
            source.write_text('modified')
            self.assertNotEqual(before, build.source_digest())
            source.unlink()
            self.assertEqual(empty, build.source_digest())

    def test_panel_comparison_cannot_be_reused_for_a_later_screen(self):
        match = dict(category='panel-match', sha256='frame-1')
        shot = dict(category='screen', file='test.png', sha256='frame-1')
        for changes in ([match, dict(category='usb-frame'), shot], [match, shot, shot],
                        [match, dict(shot, sha256='frame-2')]):
            with self.assertRaisesRegex(AssertionError, 'matching panel'):
                evidence.review_stream(changes)

    def test_actions_require_their_own_input_samples(self):
        tap = dict(category='action', op='tap', data={})
        hold = dict(tap, op='hold')
        done = dict(category='done')
        rejected = dict(category='rejected')
        contact = dict(category='contact', samples=9, durationMs=180)
        touch = dict(category='touch', samples=9)
        evidence.review_inputs([tap, contact, done, tap, rejected], 'passport', True)
        evidence.review_inputs([hold, dict(contact, durationMs=750), done], 'wave', True)
        evidence.review_inputs([tap, touch, done], 'wave', False)
        for events in ([tap, done], [tap, contact, contact, done], [tap, contact, rejected],
                       [tap, dict(contact, durationMs=500), done], [hold, contact, done],
                       [tap, dict(contact, samples=0), done], [contact, tap, done]):
            with self.subTest(events=events), self.assertRaises(AssertionError):
                evidence.review_inputs(events, 'passport', True)
        with self.assertRaises(AssertionError):
            evidence.review_inputs([tap, done], 'wave', False)

    def test_duplicate_reply_and_wrong_caller_are_rejected(self):
        cases = [dict(actions=[dict(id='a', op='question', session='first')])]
        request = dict(category='wire', t='approval', id='a', direction='out', transport='ble', choices=3)
        reply = dict(category='wire', t='decision', id='a', direction='in', transport='ble',
                     decision='choice', index=1)
        ack = dict(reply, direction='out', t='resolved', decision='answered')
        outcome = dict(category='outcome', id='a', kind='question', session='first', index=1, answer='Second')
        evidence.review_decisions([request, reply, ack, outcome], cases)
        for events in ([request, reply, reply, ack, outcome], [request, reply, ack, dict(outcome, session='other')],
                       [request, reply, dict(ack, transport='usb'), outcome], [request, ack, outcome],
                       [reply, ack, outcome], [reply, request, ack, outcome],
                       [dict(request, choices=2), reply, ack, outcome]):
            with self.assertRaises(AssertionError):
                evidence.review_decisions(events, cases)

    def test_read_requires_the_original_id_and_ordered_ack_on_the_same_link(self):
        read = dict(category='wire', t='read', transport='usb', ids=['a'], direction='in')
        ack = dict(read, direction='out')
        evidence.review_read([read, ack], 'a', 'usb')
        for events in ([read], [read, ack, ack], [ack, read], [read, dict(ack, ids=['b'])],
                       [read, dict(ack, transport='ble')]):
            with self.subTest(events=events), self.assertRaises(AssertionError):
                evidence.review_read(events, 'a', 'usb')

    def test_consistent_but_wrong_host_result_cannot_pass(self):
        # Even if both the trace and the result agree, hand-back cannot grant permission.
        action = dict(op='approval', data={}, file='x.png')
        result = dict(kind='approval', decision=None)
        case = dict(name='return approval to Mac', actions=[action], checks=['checked'],
                    host=dict(results=[result], pending=[]))
        events = [dict(category='action', op='approval', data={}),
                  dict(category='screen', file='x.png'),
                  dict(category='done', op='approval', result=dict(file='x.png')),
                  dict(category='pixels', file='x.png', label='approval_controls'),
                  dict(category='check', name='checked'), dict(category='outcome', **result)]
        evidence.review_case(case, events)
        result['decision'] = events[-1]['decision'] = 'allow'
        with self.assertRaisesRegex(AssertionError, 'Wrong decision'):
            evidence.review_case(case, events)

    def test_pixel_failure_names_the_image_and_both_hashes(self):
        with tempfile.TemporaryDirectory() as tmp:
            owner = SimpleNamespace(board='passport', backend='emu', dest=Path(tmp), log=Mock())
            test = suite.Acceptance(owner)
            test.file = 'sample.png'
            Image.new('RGB', (240, 320)).save(owner.dest / test.file)
            expected = test.regions['home'][1]
            with self.assertRaisesRegex(AssertionError, f'home pixel mismatch in sample.png .*Expected {expected}, got'):
                test.screen('home')

    def test_only_passing_dual_board_suites_are_eligible(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / 'suite.json'
            report = dict(selection='boards', status='pass', hardware='not run', evidence='simulator',
                          runs=[dict(board='passport', backend='emu')])
            for change in ({'status': 'partial'}, {'selection': 'all'}, {'selection': 'passport'},
                           {'hardware': 'tested'}, {'evidence': 'other'}, {},
                           {'runs': report['runs'] + [dict(board='wave', backend='hci')]}):
                source.write_text(json.dumps({**report, **change}))
                with self.subTest(change=change), self.assertRaisesRegex(ValueError, 'boards suite|profiles'):
                    verify(source, require_boards=True)

    def test_scoped_evidence_requires_the_selected_board_and_backend(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / 'suite.json'
            for group in ('boards', 'streams', 'radios'):
                for board, backend in suite.GROUPS[group]:
                    required = {'require_' + group: True}
                    row = dict(board=board, backend=backend)
                    report = dict(selection=board, status='pass', hardware='not run',
                                  evidence='simulator', runs=[row])
                    for change in ({'runs': [dict(row, backend='serial')]},
                                   {'runs': [row, row]}, {'selection': group}, {'status': 'partial'}):
                        source.write_text(json.dumps({**report, **change}))
                        with self.assertRaisesRegex(ValueError, 'profiles|suite'):
                            verify(source, only=board, **required)
                    source.write_text(json.dumps(report))
                    with self.assertRaisesRegex(ValueError, 'suite'):
                        verify(source, **required)
                    with self.assertRaisesRegex(ValueError, 'suite'):
                        verify(source, only='passport' if board == 'wave' else 'wave', **required)
                    with self.assertRaisesRegex(ValueError, 'strict simulator'):
                        verify(source, only=board)
                    # Even a matching board must still have complete evidence, not just a row.
                    with self.assertRaisesRegex(ValueError, 'Incomplete evidence'):
                        verify(source, only=board, **required)

    def test_current_build_and_every_required_scenario_must_pass(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(suite, 'ROOT', Path(tmp)):
            dest = Path(tmp)
            image = dest / 'firmware/.pio/build/esp32s3/firmware.bin'
            image.parent.mkdir(parents=True)
            for filename in ('firmware.elf', 'partitions.bin', 'bootloader.bin'):
                (image.parent / filename).write_bytes(filename.encode())
            image.write_bytes(bytes(176) + bytes.fromhex(build.sha(image.with_suffix('.elf'))))
            (dest / 'build.log').write_text('test build')
            meta = dict(board='wave', commit='current', built=True, firmware=build.sha(image),
                        artifacts=build.artifacts(image.parent), sources='sources', buildLog=build.sha(dest / 'build.log'),
                        virtualBle=True, btDisabledInVirtualNvs=False, testStream=False)
            cases = [dict(name=n, status='pass', checks=['checked']) for n in sorted(suite.REQUIRED)]
            result = dict(status='pass', assertion='deterministic', scenarios=cases)
            path = dest / 'result.json'
            path.write_text(json.dumps(result))
            suite.require_current_board(dest, meta, 'current', 'sources')
            for change in ({'commit': 'stale'}, {'built': False}, {'firmware': 'stale'}, {'sources': 'changed'},
                           {'artifacts': {}}, {'buildLog': 'modified'},
                           {'virtualBle': False}, {'btDisabledInVirtualNvs': True}, {'testStream': True}):
                with self.subTest(change=change), self.assertRaisesRegex(ValueError, 'current build'):
                    suite.require_current_board(dest, {**meta, **change}, 'current', 'sources')
            for other in ([c for c in cases if c['name'] != 'BLE replay'], cases + cases[:1],
                          [dict(cases[0], status='excluded'), *cases[1:]],
                          [dict(cases[0], checks=[]), *cases[1:]]):
                path.write_text(json.dumps(dict(result, scenarios=other)))
                with self.assertRaisesRegex(ValueError, 'required scenarios|every scenario'):
                    suite.require_current_board(dest, meta, 'current', 'sources')
            image.with_suffix('.elf').write_bytes(b'stale symbols')
            with self.assertRaisesRegex(ValueError, 'ELF do not match'):
                build.artifacts(image.parent)

    def test_output_refuses_a_preexisting_directory(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(suite, 'session') as start:
            with self.assertRaises(FileExistsError):
                suite.run('boards', 'emu', False, False, Path(tmp))
            start.assert_not_called()

    def test_failed_run_keeps_the_first_failure_and_actual_progress(self):
        def fail(board, no_build, backend, *, name, runs):
            dest = runs / name
            dest.mkdir()
            (dest / 'manifest.json').write_text('{}')
            data = dict(status='fail', phase='build')
            if board == 'passport':
                data = dict(status='fail', scenarios=[
                    dict(status='pass', name='boot', checks=['hello', 'dimensions']),
                    dict(status='fail', name='USB enrollment', checks=['pending'], screenshot='failure.png'),
                ])
                Image.new('RGB', (240, 320)).save(dest / 'failure.png')
            (dest / 'result.json').write_text(json.dumps(data))
            raise RuntimeError('test failure')

        with tempfile.TemporaryDirectory() as tmp, patch.object(suite, 'session', side_effect=fail):
            folder = Path(tmp) / 'boards'
            with patch('builtins.print'):
                self.assertEqual(suite.run('boards', None, False, False, folder), 1)
            source = folder / 'suite.json'
            first, second = json.loads(source.read_text())['runs']
            self.assertEqual(first['failedStep'], 'USB enrollment')
            self.assertEqual(first['counts'], {'pass': 1, 'fail': 1})
            self.assertEqual((first['checks'], first['screenshots']), (3, 1))
            self.assertEqual((second['failedStep'], second['screenshots']), ('build', 0))
            page = (folder / 'suite.html').read_text()
            self.assertIn('Checks passed 3 · Screenshots 1', page)
            self.assertIn('First failure · <strong>USB enrollment</strong>', page)
            with self.assertRaisesRegex(ValueError, 'without failures'):
                verify(source, require_boards=True)


class IsolationTests(unittest.TestCase):
    def test_no_unknown_serial_or_automatic_device(self):
        for path in (None, '/dev/null', '/dev/tty', 'auto', '/tmp/fake'):
            with self.assertRaisesRegex(ValueError, 'dedicated'):
                with session('passport', backend='serial', port=path):
                    self.fail('Opened a non-lab endpoint')

    def test_reserved_in_another_process_and_released(self):
        resource = f'unittest:{os.getpid()}'
        probe = [sys.executable, '-c', f"from device import reserve\nwith reserve({resource!r}): pass"]
        with reserve(resource):
            conflict = subprocess.run(probe, cwd=build.HERE, capture_output=True)
            self.assertIn(b'Device in use', conflict.stderr)
        subprocess.run(probe, cwd=build.HERE, check=True)

    def test_test_build_only_modifies_staged_sources(self):
        src = build.ROOT / 'firmware/src'
        with tempfile.TemporaryDirectory() as tmp:
            staged = Path(tmp)
            for path in src.glob('*.cpp'):
                shutil.copy(path, staged / path.name)
            before = {p: build.sha(p) for p in src.glob('*.cpp')}
            build.stage_stream(staged)
            self.assertEqual(before, {p: build.sha(p) for p in before})
            self.assertNotIn('"ar"', ''.join(p.read_text() for p in staged.glob('*.cpp')))
            self.assertIn('LabStream::accept', (staged / 'main.cpp').read_text())
            self.assertIn('bool enabled = false;', (staged / 'ble_transport.cpp').read_text())
            self.assertIn('WifiPolicy mode = WifiPolicy::off;', (staged / 'wifi_transport.cpp').read_text())
            with self.assertRaisesRegex(RuntimeError, 'attachment point'):
                build.stage_stream(staged)

    def test_bundles_and_test_commands_cannot_be_confused(self):
        for model in build.TARGETS:
            app = build.app_binary(model, build.release(model), 'release')
            build.check_profile(app, False)
            with self.assertRaisesRegex(ValueError, 'test profile'):
                build.check_profile(app, True)
        with tempfile.TemporaryDirectory() as tmp:
            image = Path(tmp) / 'unexpected.bin'
            image.write_bytes(b'lab-contact')
            with self.assertRaisesRegex(ValueError, 'test profile'):
                build.check_profile(image, False)

    def test_firmware_panic_stops_input(self):
        with tempfile.TemporaryDirectory() as tmp:
            owner = Lab('wave', None, Path(tmp))
            owner.console('Debug exception reason: Stack canary watchpoint triggered (IDLE0)')
            with self.assertRaisesRegex(RuntimeError, 'panic'):
                owner.action('key', dict(index=1))
            self.assertIn('IDLE0', (owner.dest / 'events.jsonl').read_text())

    def test_edited_results_and_incomplete_suites_are_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            source = folder / 'suite.json'
            row = dict(board='wave', backend='emu', run='lab-wave-emu', sha256={})
            dest = folder / row['run']
            dest.mkdir()
            for path in ('manifest.json', 'result.json', 'events.jsonl'):
                (dest / path).write_text('{}')
                row['sha256'][path] = build.sha(dest / path)
            source.write_text(json.dumps(dict(status='pass', runs=[row])))
            (dest / 'result.json').write_text('{"status":"pass"}')
            with self.assertRaisesRegex(ValueError, 'Changed evidence'):
                verify(source)
            source.write_text('{"runs":[]}')
            with self.assertRaisesRegex(ValueError, 'completed'):
                verify(source)

    def test_evidence_tamper_detected(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            (folder / 'result.json').write_text('{"scenarios":[]}')
            (folder / 'events.jsonl').write_text('{"category":"screen","file":"a.png","valid":true,"sha256":"0"}')
            (folder / 'a.png').write_bytes(b'changed')
            with self.assertRaisesRegex(AssertionError, 'invalid frame'):
                review(folder)


class ApiTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        self.owner = Lab('wave', None, self.folder)
        self.owner.device = SimpleNamespace(ms=0, screen=Screen('wave'), radio=None)
        self.owner.request = Mock(return_value={})
        self.enterContext(patch.object(server, 'CACHE', self.folder))
        httpd, url = self.enterContext(server.controller(self.owner))
        self.origin, self.token = url.split('/#')
        self.port = httpd.server_port
        self.thread = threading.Thread(target=httpd.serve_forever, args=(.02,), daemon=True)
        self.thread.start()
        self.addCleanup(self.thread.join, 1)
        self.addCleanup(httpd.shutdown)

    def call(self, path='/state', body=None, **extra):
        headers = {'Authorization': 'Bearer ' + self.token, 'Content-Type': 'application/json', **extra}
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=2)
        try:
            conn.request('POST' if body is not None else 'GET', path, body=body, headers=headers)
            response = conn.getresponse()
            return response.status, response.read()
        finally:
            conn.close()

    def test_session_credentials_are_local_and_private(self):
        self.assertEqual(self.call('/favicon.ico', Authorization=''), (204, b''))
        self.assertEqual(self.call('/favicon.ico', Host='not-this-session')[0], 403)
        self.assertEqual(server.active('wave').stat().st_mode & 0o777, 0o600)
        self.assertNotIn(self.token.encode(), self.call('/')[1])
        with self.assertRaisesRegex(ValueError, 'RUN_ID'):
            lab.remote(SimpleNamespace(board='wave', session='obsolete', op='url'))
        for path in ('/state', '/logs', '/screen.png'):
            for extra in ({'Authorization': ''}, {'Host': 'not-this-session'}, {'Origin': 'https://example.org'}):
                self.assertEqual(self.call(path, **extra)[0], 403)
            self.assertEqual(self.call(path, Origin=self.origin)[0], 200)
        self.assertEqual(self.call('/../manifest.json')[0], 404)
        self.assertEqual(self.call('/action', '{}', Origin='null')[0], 403)

    def test_changed_frame_or_caller_cancels_browser_action(self):
        state = json.loads(self.call('/state')[1])
        action = json.dumps(dict(op='tap', x=240, y=56, view=state['view']))
        self.owner.state['pending'] = ['replacement']
        self.assertEqual(self.call('/action', action)[0], 400)
        self.owner.state['pending'] = []
        self.owner.device.screen.version += 1
        self.assertEqual(self.call('/action', action)[0], 400)
        self.owner.request.assert_not_called()

    def test_actions_are_bounded_and_serial(self):
        for bad in ('[]', '{}', '{"op":"capture","name":"../file"}', '{"op":"tap","x":false}', 'x' * 8193):
            self.assertEqual(self.call('/action', bad)[0], 400)
        request = '{"op":"capture","name":"test"}'
        with self.owner.actions:
            self.assertEqual(self.call('/action', request)[0], 400)
        self.assertFalse(list(self.folder.glob('*.png')))
        code, body = self.call('/action', request)
        self.assertEqual(code, 200)
        shot = self.folder / json.loads(body)['result']['file']
        self.assertEqual(shot.read_bytes(), self.call('/screen.png')[1])
        self.assertNotIn(self.token, (self.folder / 'events.jsonl').read_text())
        self.owner.device.screen.valid = False
        self.assertEqual(self.call('/screen.png')[0], 409)

    def test_one_caller_can_wait_for_a_ping_but_two_cannot_queue(self):
        request = '{"op":"capture","name":"test"}'
        started, resume = threading.Event(), threading.Event()

        def ping():
            started.set()
            self.assertTrue(resume.wait(3))
            self.owner.closing = True

        self.owner.device.screen.valid = True
        self.owner.heartbeat = ping
        with ThreadPoolExecutor(max_workers=2) as pool:
            background = pool.submit(self.owner.keepalive)
            try:
                self.assertTrue(started.wait(2))
                first = pool.submit(self.call, '/action', request)
                deadline = time.monotonic() + 1
                while not self.owner.actions.locked() and time.monotonic() < deadline:
                    time.sleep(.002)
                self.assertTrue(self.owner.actions.locked())
                self.assertFalse(first.done())
                self.assertEqual(self.call('/action', request)[0], 400)
                self.owner.request.assert_not_called()
            finally:
                self.owner.closing = True
                resume.set()
            background.result(timeout=2)
            self.assertEqual(first.result(timeout=2)[0], 200)
        self.owner.request.assert_called_once_with('barrier')

    def test_inline_ping_cannot_redirect_a_gesture_to_another_request(self):
        view = self.owner.view_id(self.owner.device)
        self.owner.heartbeat = Mock(side_effect=lambda: self.owner.state.update(pending=['new']))
        self.owner.device.interact = Mock()
        code, body = self.call('/action', json.dumps(dict(op='tap', x=240, y=58, view=view)))
        self.assertEqual(code, 400)
        self.assertIn('displayed frame', json.loads(body)['error'])
        self.owner.device.interact.assert_not_called()


if __name__ == '__main__':
    unittest.main()
