"""Black-box acceptance. Send real requests and physical gestures, never UI state."""
from contextlib import contextmanager
import hashlib
import json
import time

from PIL import Image

from build import BLE_STREAM, HERE, PHYSICAL, STREAM
from device import save_json, stamp

BLE_RESTART = 'BLE-only restart with two pending requests'
BLE_SCENARIOS = ('BLE replay', BLE_RESTART, 'pending approval after BLE reconnect')
NOTIFICATION_CARDS = ('completion', 'offline')
RETAIN_LANGUAGE = 'approval after restart without changing language'


def silent_bench(events):
    messages = [e.get('message', '') for e in events if e['category'] == 'firmware']
    return 'lab-cue-suppressed' in messages and not any(m.startswith('Notification sound ') for m in messages)


def regions(board, backend):
    table = json.loads((HERE / 'screens.json').read_text())
    if backend in BLE_STREAM:
        backend = backend.removesuffix('-ble')
    profile = {**table[board], **table.get(f'{board}-{backend}', {})}
    if backend == 'serial':
        profile['battery'] = table['battery']
    return profile


def pixel_digest(image, region):
    boxes = region if isinstance(region[0], list) else [region]
    return hashlib.sha256(b''.join(image.crop(box).convert('RGB').tobytes() for box in boxes)).hexdigest()


def notification_state(board, scenario, image):
    # The same card body appears on delivery and after reboot. Verify the
    # independently reviewed status line even when replaying older PNGs.
    table = json.loads((HERE / 'notification-states.json').read_text())[board]
    state = {'completion': 'New', 'BLE replay': 'New', 'reboot and restore': 'Read'}[scenario]
    return state, pixel_digest(image, table['region']) == table[state]


def replay_screens(board, dest, actions):
    """Tie each screen to the action that produced it, independent of the read receipt."""
    path = actions[-5:]
    if [a['op'] for a in path] != ['ble', 'tap', 'tap', 'tap', 'tap']:
        raise AssertionError('Incomplete navigation after BLE reconnect')
    table = json.loads((HERE / 'replay-screens.json').read_text())[board]
    steps = ('original details', 'read original 2/2', 'two recent and one new',
             'unread replay 1/2', 'replayed details')
    for step, action in zip(steps, path):
        boxes, expected = table[step]
        # The Waveshare reader scrolls the original title and body by up to
        # 18 px while disconnected. The controls and every other crop stay fixed.
        travel = 18 if board == 'wave' and step == 'original details' else 0
        x, y, right, bottom = boxes[0]
        with Image.open(dest / action['file']) as image:
            match = any(pixel_digest(image, [[x, y - offset, right, bottom - offset], *boxes[1:]]) == expected
                        for offset in range(travel + 1))
        yield match, f"BLE replay shows {step} in {action['file']}"


def screen_reference(table, label, image, info, physical_board=None):
    """Check power in both live and offline reviews, using the last USB report of this boot."""
    passport = physical_board == 'passport'
    if not physical_board or not (label == 'home' or passport and label == 'rotated_home'):
        return table[label]
    if info is None:
        raise AssertionError('Missing power status from this boot')
    percent, mode = info.get('batteryPercent'), info.get('batteryPower')
    background = (16, 16, 16)

    def pixels(box):
        return list(image.crop(box).convert('RGB').getdata())

    def shape(left, right, y):
        # Both boards use the same LVGL font, with different power hints
        # and colors. Compare the silhouette of every icon, digit and %.
        mask = bytes(p != background for p in pixels((left, y, right, y + 18)))
        return hashlib.sha256(mask).hexdigest()

    if percent is None:
        if not passport and (mode is not None or set(pixels((372, 196, 456, 214))) != {background}):
            raise AssertionError('Unexpected battery indicator without a device reading')
        return table[label]  # Passport retains its full original crop, including --%.
    if type(percent) is not int or not 0 <= percent <= 100:
        raise AssertionError('Invalid battery percentage')
    if (passport and mode != 'usb-host') or (not passport and mode not in (None, 'charging')):
        raise AssertionError('Invalid USB power sample')
    right, y = (455, 196)
    if passport:
        right, y = (185, 98) if label == 'home' else (303, 71)
    meter = table['battery']
    width, expected = meter['percent'][str(percent)]
    icon = right - width
    start = icon - {'usb-host': 24, 'charging': 14, None: 0}[mode]
    color = (255, 145, 106) if percent <= 15 else (213, 214, 213)
    if mode == 'charging':
        color = (98, 222, 172)
    if color not in pixels((icon, y, right, y + 18)) or shape(icon, right, y) != expected:
        raise AssertionError('Missing or incorrect battery level, digits or color')
    if start < icon and shape(start, icon, y) != meter['usb' if passport else 'charging']:
        raise AssertionError('Missing USB or charging indicator')
    if passport:
        # A valid reading can make the portrait title scroll. The landscape
        # title still fits and is included in the exact pixel comparison.
        if label == 'home' and pixels((8, 97, start - 6, 118)).count((255, 255, 255)) < 40:
            raise AssertionError('Missing scrolling Passport title')
        return table[label + '_with_gauge']
    if set(pixels((372, 196, start, 214)) + pixels((455, 196, 456, 214))) != {background}:
        raise AssertionError('Unexpected pixels around the Waveshare power indicator')
    return table[label]


class Acceptance:
    def __init__(self, lab):
        self.lab = lab
        self.wave = lab.board == 'wave'
        self.stream = lab.backend in STREAM
        self.physical = lab.backend in PHYSICAL
        self.combined = lab.backend in BLE_STREAM
        self.regions = regions(lab.board, lab.backend)
        self.result = dict(start=stamp(), board=lab.board, backend=lab.backend,
                           evidence='simulator', assertion='deterministic', scenarios=[],
                           visual='not evaluated by this program', hardware='not run',
                           unchecked=['physical display and controls', 'sound and voice', 'power', 'RF', 'OTA'])
        if self.physical:
            self.result.update(evidence='physical serial', hardware='USB test image',
                               unchecked=['optical display', 'mechanical keys and touch sensor', 'sound and voice',
                                          'power', 'RF', 'service-driven upgrades', 'live agent conversations'])
            self.result['unchecked'].extend(['volume changes', 'language changes'])
            if self.combined:
                self.result.update(evidence='physical BLE and USB', hardware='CoreBluetooth and USB test image')
                self.result['unchecked'][4] = 'Wi-Fi and RF range'

    @contextmanager
    def case(self, name):
        self.case_data = dict(name=name, status='running', actions=[], checks=[])
        self.result['scenarios'].append(self.case_data)
        self.lab.log('scenario', name=name)
        self.lab.check()
        start = time.monotonic()
        try:
            yield
            self.lab.check()
            self.case_data['status'] = 'pass'
        except Exception as exc:
            self.case_data.update(status='fail', error=str(exc) or type(exc).__name__)
            self.case_data['screenshot'] = self.lab.snapshot('failure')
            raise
        finally:
            self.case_data['seconds'] = round(time.monotonic() - start, 3)
            self.case_data['host'] = self.lab.state
            print(f"{self.lab.board}  {self.case_data['status']:4}  {name}", flush=True)

    def check(self, condition, name, failure=None):
        if not condition:
            raise AssertionError(failure or f'Failed assertion: {name}')
        self.case_data['checks'].append(name)
        self.lab.log('check', name=name)

    def screen(self, label):
        with Image.open(self.lab.dest / self.file) as image:
            box, expected = screen_reference(self.regions, label, image,
                                             self.lab.state if self.physical else None,
                                             self.lab.board if self.physical else None)
            actual = pixel_digest(image, box)
            if label in NOTIFICATION_CARDS:
                state, match = notification_state(self.lab.board, self.case_data['name'], image)
                self.check(match, f'{self.file} shows the {state} notification label')
        self.lab.log('pixels', label=label, file=self.file, region=box, expected=expected, actual=actual)
        self.check(actual == expected, f'{label} pixels in {self.file} {box} match the reviewed crop',
                   f'{label} pixel mismatch in {self.file} {box}. Expected {expected}, got {actual}')

    def do(self, op, **data):
        action = dict(op=op, data=data)
        self.case_data['actions'].append(action)
        try:
            result = self.lab.action(op, data)
        except Exception as exc:
            action['rejected'] = str(exc)
            raise
        self.file = result.get('file')
        action.update(result)
        return result

    def key(self, which, op='tap'):
        if self.wave:
            x, y = (90, 240, 390)[which], 56
        elif self.lab.device.screen.size[0] == 320:
            x, y = (56, 160, 272)[which], 26
        else:
            x, y = 213, (56, 160, 272)[which]
        self.do(op, x=x, y=y)

    def button(self, which, ms=180):
        # Use ADC and GPIO/PMIC on the board profiles. The Waveshare USB
        # test image only provides touch input.
        if self.wave and self.stream:
            self.key(which, 'hold' if ms >= 500 else 'tap')
        else:
            self.do('key', index=which, ms=ms)

    def wire(self, direction, message_type, ident, transport='usb', **fields):
        with self.lab.event_lock:
            return [e for e in self.lab.events if e.get('transport') == transport and
                    e.get('direction') == direction and e.get('t') == message_type and
                    (e.get('id') == ident or ident in e.get('ids', [])) and
                    all(e.get(k) == v for k, v in fields.items())]

    def pending(self, ident):
        self.check(self.lab.state['pending'] == [ident], 'Only the original request remains pending')
        self.check(not any(self.wire('in', 'decision', ident, link) for link in ('usb', 'ble')),
                   'No premature device decision on either link')

    def decision(self, ident, decision, transport='usb', **extra):
        self.lab.until(lambda: any(r['id'] == ident for r in self.lab.state.get('results', [])),
                       f'{decision} response')
        self.check(ident not in self.lab.state['pending'], 'This request left the pending queue')
        replies = [event for link in ('usb', 'ble') for event in self.wire('in', 'decision', ident, link)]
        self.check(len(replies) == 1 and replies == self.wire('in', 'decision', ident, transport,
                                                             decision=decision, **extra),
                   f'Exactly one device decision {decision} on {transport}')
        answers = [r for r in self.lab.state['results'] if r['id'] == ident]
        self.check(len(answers) == 1, 'Original host promise resolved once')
        return answers[0]

    def run(self):
        try:
            self.scenarios()
            blocked = any(x['status'] == 'blocked' for x in self.result['scenarios'])
            self.result['status'] = 'partial' if blocked else 'pass'
            return self.result
        except BaseException:
            self.result['status'] = 'fail'
            raise
        finally:
            self.result['end'] = stamp()
            save_json(self.lab.dest / 'result.json', self.result)

    def usb_recovery(self):
        # Deliberately discard one real USB packet at the receiver. No invented
        # pixels, host decisions or acknowledgments are fed into this test.
        device = self.lab.device
        receive = device.transport.on_stream
        dropped = False

        def lose_one(line):
            nonlocal dropped
            if not dropped and ' data ' in line:
                dropped = True
                self.lab.log('fault', injected='discard one RLE packet at the USB receiver')
                return
            receive(line)

        device.transport.on_stream = lose_one
        try:
            try:
                self.do('sync')
            except RuntimeError as exc:
                self.check(dropped and 'sequence gap' in str(exc), 'Missing packet invalidated the screen')
            else:
                raise AssertionError('Accepted a partial USB frame')
        finally:
            device.transport.on_stream = receive
        before = device.screen.releases
        try:
            self.key(1)
        except RuntimeError as exc:
            self.check('sequence gap' in str(exc) and before == device.screen.releases,
                       'Input refused while the screen was invalid')
        else:
            raise AssertionError('Accepted a tap on a damaged screen')
        self.do('sync')
        self.screen('home')
        self.check(device.screen.valid and not device.screen.error, 'Full refresh restored the screen')

    def scenarios(self):
        lab = self.lab
        path = 'ble' if self.combined else 'usb'
        with self.case('boot'):
            self.do('capture', name='initial')
            self.check(lab.state['font'] and lab.state['fw'], 'Firmware hello and packed font ready')
            self.check(lab.device.screen.size == ((480, 480) if self.wave else (240, 320)), 'Panel dimensions')
            self.check(not lab.state['paired'] and not lab.state['links'], 'No trusted link before enrollment')
            self.screen('home')
            self.screen('home_controls')
            if self.stream:
                self.check(lab.state.get('bluetooth') is self.combined and lab.state.get('wifi') is False,
                           'BLE enabled and Wi-Fi disabled' if self.combined else 'Test image reports both radios disabled')

        if self.stream:
            with self.case('USB stream loss and resync'):
                self.usb_recovery()
        with self.case('USB enrollment'):
            ident = self.do('pair')['id']
            self.pending(ident)
            self.key(1)
            answer = self.decision(ident, 'allow')
            self.check(answer.get('saved') and lab.state['usbVerified'] and lab.state['links'] == ['usb'],
                       'Device saved enrollment and passed a fresh two-way USB challenge')

        with self.case('completion'):
            if self.combined:
                self.do('ble')
                self.check(lab.device.screen.ble_only and lab.state['links'] == lab.state['connected'] == ['ble']
                           and not lab.state['usbVerified'], 'Only BLE can deliver application messages')
            note = self.do('notify')
            ident = note['id']
            self.check(note['delivered'] == 1 and len(self.wire('out', 'notify', ident, path, kind='done')) == 1,
                       'Exactly one notification dispatched')
            self.screen('completion')
            self.screen('completion_controls')
            self.check(lab.state['inbox'][0]['unread'], 'Unread before opening Details')
            if self.physical:
                self.check(silent_bench(list(lab.events)), 'Firmware suppressed the notification before speaker output')

        with self.case('read receipt'):
            self.key(1)
            self.screen('details')
            self.screen('detail_controls')
            self.check(self.wire('in', 'read', ident, path) and self.wire('out', 'read', ident, path),
                       'Read receipt and host acknowledgement match the notification')
            self.check(not lab.state['inbox'][0]['unread'], 'Host marked this item read')

        with self.case('approval safeguards'):
            approval = self.do('approval')['id']
            self.pending(approval)
            self.screen('approval')
            self.screen('approval_controls')
            self.key(1, 'hold')
            self.pending(approval)
            if self.wave:
                self.do('swipe', x=240, y=56, x2=90, y2=56, ms=400)
                self.pending(approval)
                self.do('swipe', x=306, y=56, x2=313, y2=56, ms=350)
                self.pending(approval)
            self.screen('approval_controls')
            self.key(0)
            self.check(self.decision(approval, 'deny', path)['decision'] == 'deny', 'Denial received')
            approval = self.do('approval')['id']
            self.screen('approval_controls')
            self.key(1)
            self.check(self.decision(approval, 'allow', path)['decision'] == 'allow', 'Short tap allowed')

        with self.case('return approval to Mac'):
            approval = self.do('approval')['id']
            self.pending(approval)
            self.screen('approval_controls')
            self.button(2)
            answer = self.decision(approval, 'skip', path)
            self.check(answer['decision'] is None and len(self.wire('out', 'resolved', approval, path, decision='skip')) == 1,
                       'Handed back to host without granting or denying permission')

        with self.case('answer a question'):
            question = self.do('question')['id']
            self.screen('question')
            self.screen('question_controls')
            self.check(self.wire('out', 'approval', question, path, choices=3), 'Three real picker options dispatched')
            self.key(1)
            self.screen('first')
            self.screen('picker_controls')
            self.key(2)
            self.screen('second')
            self.screen('picker_controls')
            self.pending(question)
            self.key(1)
            answer = self.decision(question, 'choice', path, index=1)
            self.check(answer.get('answer') == 'Full suite' and answer.get('session') == 'lab-turn-1',
                       'Second option returned to the same fixture caller')

        if not lab.device.radio:
            reason = ('Radios disabled in USB test firmware' if self.stream else
                      'No matching ELF in the release bundle' if lab.backend == 'release' else None)
            for name in BLE_SCENARIOS:
                self.result['scenarios'].append(dict(name=name, status='excluded' if reason else 'blocked',
                                                     reason=reason or 'S3 IDLE0 canary in ESP-EMU 1.7.0'))
        else:
            with self.case('BLE replay'):
                if not self.combined:
                    self.do('ble')
                self.check(lab.state['links'] == ['ble'], 'Encrypted GATT hello with USB detached')
                self.do('disconnect')
                self.check(not lab.state['connected'], 'No fallback link')
                offline = self.do('notify', title='Offline build')
                ident = offline['id']
                self.check(offline['delivered'] == 0 and lab.state['inbox'][-1]['unread'], 'Queued offline')
                self.do('ble')
                self.check(lab.state['links'] == ['ble'] and not self.wire('out', 'notify', ident),
                           'BLE-only reconnection')
                self.check(len(self.wire('out', 'notify', ident, 'ble', history=True, unread=True)) == 1,
                           'One history replay with the original unread ID')
                self.screen('detail_controls' if self.wave else 'details')  # Replays must leave the open card in place.
                self.key(0)  # Details → summary
                self.key(0)  # Summary → home
                self.key(2)  # Alerts → first unread
                self.screen('offline')
                self.check(lab.state['inbox'][-1]['unread'], 'Replay still unread before Details')
                self.key(1)
                self.check(self.wire('in', 'read', ident, 'ble') and not lab.state['inbox'][-1]['unread'],
                           'Opening the replay updated this host item via BLE')
                for match, name in replay_screens(lab.board, lab.dest, self.case_data['actions']):
                    self.check(match, name)

            with self.case(BLE_RESTART):
                previous = lab.state['fw']
                approval = self.do('approval')
                self.pending(approval['id'])
                self.screen('approval_controls')
                question = self.do('question', prompt='Pick the target after reboot?',
                                   options=['Local', 'Staging', 'Sandbox'])
                pending = [approval['id'], question['id']]
                self.check(approval['session'] != question['session'] and lab.state['pending'] == pending,
                           'Both callers are waiting before restart')
                # The firmware loses its RAM queue. The original host must
                # replay both requests over the newly authenticated link.
                self.do('reboot', link='ble')
                self.check(lab.state['fw'] == previous and lab.state['paired']
                           and lab.state['links'] == lab.state['connected'] == ['ble']
                           and not lab.state['usbVerified'], 'Same pairing authenticated without a USB link')
                with lab.event_lock:
                    events = list(lab.events)
                start = max(i for i, e in enumerate(events) if e['category'] == 'action' and e['op'] == 'reboot')
                reboot = events[start:]
                if self.physical:
                    self.check(any(e['category'] == 'gatt' and e['state'] == 'subscribed'
                                   and e['matchedService'] and e['central'] == 'CoreBluetooth' for e in reboot)
                               and any(e['category'] == 'ble-mtu' and 23 <= e['mtu'] <= 185 for e in reboot),
                               'CoreBluetooth subscribed and the peripheral reported its negotiated MTU')
                else:
                    self.check(any(e['category'] == 'gatt' and e['state'] == 'subscribed' and e['mtu'] == 185
                                   and e['matchedService'] and e['writeLimit'] == 180 for e in reboot),
                               'Enrolled service advertised and subscribed with MTU 185 and 180-byte writes')
                messages = [e for e in reboot if e['category'] == 'wire']
                self.check(all(e['transport'] == 'ble' for e in messages)
                           and {e['direction'] for e in messages if e['t'] == 'hello'} == {'in', 'out'},
                           'Two-way BLE hello after restart with no USB traffic')
                history = [e for e in messages if e['direction'] == 'out' and e.get('t') == 'notify'
                           and e.get('id') == ident]
                self.check(len(history) == 1 and history[0].get('history') and history[0].get('unread') is False,
                           'Original read history restored over BLE exactly once')
                sent = [e for e in messages if e['direction'] == 'out' and e['t'] == 'approval']
                self.check([e['id'] for e in sent] == pending and sent[1].get('choices') == 3
                           and lab.state['pending'] == pending, 'Both original requests replayed once in order')
                self.screen('approval')
                self.screen('approval_controls')
                self.key(0)
                answer = self.decision(approval['id'], 'deny', 'ble')
                self.check(answer['decision'] == 'deny' and answer['session'] == approval['session'],
                           'Denial reached the original approval caller')
                self.pending(question['id'])
                self.screen('replayed_question')
                self.screen('question_controls')
                self.key(1)
                self.key(2)
                self.pending(question['id'])
                self.screen('replayed_second')
                self.screen('picker_controls')
                self.key(1)
                answer = self.decision(question['id'], 'choice', 'ble', index=1)
                self.check(answer['session'] == question['session'] and answer['answer'] == 'Staging'
                           and not lab.state['pending'], 'Only the second caller received Staging')

            with self.case('pending approval after BLE reconnect'):
                approval = self.do('approval')['id']
                self.pending(approval)
                self.screen('approval_controls')
                self.do('disconnect')
                self.check(not lab.state['connected'], 'No transport while approval is pending')
                self.pending(approval)
                self.do('ble')
                self.pending(approval)
                self.check(lab.state['links'] == ['ble'] and not self.wire('out', 'approval', approval)
                           and len(self.wire('out', 'approval', approval, 'ble')) == 2,
                           'One initial dispatch and one BLE resend of the same approval')
                self.screen('approval')
                self.screen('approval_controls')
                self.button(1, 750)
                self.pending(approval)
                self.button(1)
                self.check(self.decision(approval, 'allow', 'ble')['decision'] == 'allow'
                           and len(self.wire('out', 'resolved', approval, 'ble', decision='allow')) == 1,
                           'Short press resolved the replay once')

        with self.case('reboot and restore'):
            previous = lab.state['fw']
            self.do('reboot')
            self.check(lab.state['usbVerified'] and lab.state['fw'] == previous, 'NVS pairing survived reset')
            self.check(self.wire('out', 'notify', ident, history=True, unread=False),
                       'Read history replayed after reset')
            self.key(2)
            self.screen('offline' if lab.device.radio else 'completion')
            self.check(not any(n['unread'] for n in lab.state['inbox']), 'Read state retained')
        with self.case('sleep, wake and settings'):
            self.key(0)  # summary → home
            self.do('wait' if self.physical else 'step', ms=32000)
            self.check(not lab.device.screen.lit, 'Display power off after timeout')
            with Image.open(lab.dest / self.file) as sleeping:
                self.check(not sleeping.getbbox(), 'No stale frame on the sleeping screen')
            if self.stream:
                self.do('sync')
                self.check(not lab.device.screen.lit, 'Full sync while asleep does not wake the display')

            self.button(1)
            self.check(lab.device.screen.lit, 'First input only wakes the screen')
            volume = lab.state['volume']
            if not self.physical:
                for index in (1, 1, 2, 0):
                    self.button(index)
            self.do('reboot')
            self.check(lab.state.get('volume') == (volume if self.physical else 'soft') and lab.state['usbVerified'],
                       'Unchanged volume and pairing after a second boot' if self.physical else
                       'High → Low retained with the same pairing after a second boot')

        with self.case('complete voice prompt'):
            # These crops verify the text only. Lab cards cannot record.
            phrase = '白云九朵' if self.wave else '红色六号'
            prompt = self.do('notify', title=phrase, detail='请念' + phrase)
            self.screen('voice_phrase')
            self.key(1)
            self.screen('voice_prompt')
            self.check(self.wire('in', 'read', prompt['id']) and self.wire('out', 'read', prompt['id']),
                       'Opened and acknowledged the same prompt')
            self.key(0)
            self.key(0)

        with self.case(RETAIN_LANGUAGE if self.physical else 'Chinese approval after restart'):
            if not self.physical:
                for index in (1, 2, 2, 2, 2, 2, 2, 1):  # Settings → Language → Adjust
                    self.key(index)
                self.screen('zh_language')
            self.do('reboot')
            self.check(lab.state['usbVerified'], 'Reconnected before the post-restart approval')
            approval = self.do('approval')['id']
            self.pending(approval)
            self.screen('approval_controls' if self.physical else 'zh_approval_controls')
            self.key(0)
            self.check(self.decision(approval, 'deny')['decision'] == 'deny', 'Deny returned a denial')

        with self.case('clean start'):
            self.do('fresh')
            self.screen('home')
            self.check(not lab.state['paired'] and not lab.state['inbox'], 'New host and empty test state')
            if self.stream:
                self.check(lab.state['macCount'] == 0, 'No test pairings after clearing only the lab namespace')

        with self.case('layout change and restart'):
            for index in (1, 2, 2, 1):  # Settings → Font → Layout → Adjust
                self.key(index)
            self.screen('layout_changed')
            size = (480, 480) if self.wave else (320, 240)
            self.check(lab.device.screen.size == size, 'Changed layout uses the correct panel coordinates')
            # The S3 rotates in software. Its touch targets stay near the same physical edge.
            self.key(0)
            self.screen('rotated_home')
            if self.wave and lab.backend == 'stream':
                # Stop during the scrolling board name, including mid-strip
                # boundaries. Every step must match the independent panel.
                view, frame = lab.view_id(lab.device), lab.device.screen.frames
                for _ in range(4):
                    self.do('step', ms=10)
                self.do('step', ms=900)
                self.check(view == lab.view_id(lab.device) and lab.device.screen.frames > frame,
                           'Rotated home title moved without invalidating the idle controls')
                self.screen('rotated_home')
            self.do('reboot')
            self.screen('rotated_home')
            self.check(lab.state.get('orientation') == ('portrait' if self.wave else 'landscape'),
                       'Firmware independently reported the saved orientation')

        with self.case('two original callers in the rotated layout'):
            pairing = self.do('pair')['id']
            self.key(1)
            self.decision(pairing, 'allow')
            path = 'ble' if lab.device.radio else 'usb'
            if path == 'ble':
                self.do('ble')
            self.check(lab.state['links'] == [path], 'Only the intended transport is available')
            first = self.do('question', prompt='First job. Which target?',
                            options=['Local build', 'Staging build', 'All builds'])
            self.screen('rotated_first')
            second = self.do('question', prompt='Second job. Which color?', options=['Amber', 'Blue', 'Green'])
            pending = [first['id'], second['id']]
            self.check(first['session'] != second['session'] and lab.state['pending'] == pending,
                       'Two distinct fixture callers waiting in order')
            self.screen('rotated_first')
            for index in (1, 2, 0, 1):  # Select the second option, Back, reopen
                self.key(index)
                self.check(lab.state['pending'] == pending, 'No early answer or reordered request')
            self.screen('rotated_staging')
            self.key(1)
            choice = self.decision(first['id'], 'choice', path, index=1)
            self.pending(second['id'])
            self.check(choice.get('answer') == 'Staging build' and choice['session'] == first['session'],
                       'Back preserved the selection for the first caller only')
            self.screen('rotated_second')
            self.key(1)
            self.screen('rotated_amber')
            self.key(1)
            choice = self.decision(second['id'], 'choice', path, index=0)
            self.check(choice.get('answer') == 'Amber' and choice['session'] == second['session'],
                       'The next question started at option one for the second caller')
            self.check(not lab.state['pending'] and all(
                len(self.wire('out', 'resolved', item, path, decision='answered')) == 1 for item in pending),
                'Both IDs resolved exactly once')
