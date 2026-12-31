"""Offline cross-checks for completed runs, independent of their summary counters."""

from collections import Counter
from array import array
import hashlib
import json
import re
import sys

from PIL import Image

from accept import BLE_RESTART, BLE_SCENARIOS, RETAIN_LANGUAGE, silent_bench
from build import BLE_STREAM, BOARDS, PHYSICAL, STREAM, assisted, virtual_ble
from screen import controls, gesture

# The body of a card and its actions can regress independently. A single
# matching home crop is never evidence for a complete interaction.
CROPS = {
    'boot': 'home home_controls',
    'USB enrollment': '',
    'completion': 'completion completion_controls',
    'read receipt': 'details detail_controls',
    'approval safeguards': 'approval approval_controls',
    'return approval to Mac': 'approval_controls',
    'answer a question': 'question question_controls first second picker_controls',
    'BLE replay': 'offline',
    BLE_RESTART: 'approval approval_controls replayed_question question_controls replayed_second picker_controls',
    'pending approval after BLE reconnect': 'approval approval_controls',
    'reboot and restore': '',
    'sleep, wake and settings': '',
    'complete voice prompt': 'voice_phrase voice_prompt',
    'Chinese approval after restart': 'zh_language zh_approval_controls',
    'clean start': 'home',
    'layout change and restart': 'layout_changed rotated_home',
    'two original callers in the rotated layout': 'rotated_first rotated_staging rotated_second rotated_amber',
}
STREAM_LOSS = 'USB stream loss and resync'

# A consistent decision, acknowledgement and result can all describe the wrong
# action. Check the expected meaning independently of the logged check names.
OUTCOMES = {
    'USB enrollment': ['allow'],
    'approval safeguards': ['deny', 'allow'],
    'return approval to Mac': [None],
    'answer a question': [(1, 'Full suite')],
    BLE_RESTART: ['deny', (1, 'Staging')],
    'pending approval after BLE reconnect': ['allow'],
    'Chinese approval after restart': ['deny'],
    RETAIN_LANGUAGE: ['deny'],
    'two original callers in the rotated layout': ['allow', (1, 'Staging build'), (0, 'Amber')],
}


def require(ok, message):
    if not ok:
        raise AssertionError(message)


def matches(events, category, **fields):
    return [e for e in events if e['category'] == category and all(e.get(k) == v for k, v in fields.items())]


def diagnostics(events, board, *, physical=False):
    """Keep observed simulator limitations visible without ignoring new device errors."""
    warnings = Counter()
    for event in events:
        category, message = event['category'], event.get('message', '')
        if not physical and category == 'firmware' and message == 'Notification sound failed':
            warnings['Notification sound failed (audio not simulated)'] += 1
        elif category == 'console' and board == 'passport' and re.fullmatch(
                r'E \(\d+\) esp_core_dump_flash: No core dump partition found!', message):
            warnings['Passport has no core dump partition'] += 1
        elif ((category == 'console' and message.startswith('E ('))
              or (category == 'firmware' and re.search(r'\b(failed|unavailable)\b', message, re.I))):
            raise AssertionError('Unexpected device diagnostic: ' + message)
    return dict(warnings)


def review_case(case, events):
    name, actions = case['name'], case['actions']
    checks = [e['name'] for e in matches(events, 'check')]
    require(checks and all(checks) and checks == case['checks'], f'Incomplete assertions in {name}')
    starts = [(e['op'], e['data']) for e in matches(events, 'action')]
    require(starts and starts == [(a['op'], a['data']) for a in actions], f'Missing operations in {name}')
    boundaries = [i for i, e in enumerate(events) if e['category'] in ('action', 'done', 'rejected')]
    require(len(boundaries) == 2 * len(actions), f'Unfinished action in {name}')
    for action, start, stop in zip(actions, boundaries[::2], boundaries[1::2]):
        end = events[stop]
        require(events[start]['category'] == 'action' and end['category'] != 'action',
                f'Overlapping actions in {name}')
        op = action['op']
        if end['category'] == 'rejected':
            require(name == STREAM_LOSS and op == end['op'] and action['rejected'] == end['error'],
                    f'Unexpected rejected action in {name}')
            continue
        require(end['op'] == op and action == {'op': op, 'data': action['data'], **end['result']},
                f'Inconsistent result for {op} in {name}')
        # Pairing screens contain a transient code, so the lab does not capture them.
        if op != 'pair':
            require(len(matches(events[start:stop], 'screen', file=action.get('file'))) == 1,
                    f'No screen for {op} in {name}')
        if op == 'approval':
            label = 'zh_approval_controls' if name == 'Chinese approval after restart' else 'approval_controls'
            require(matches(events, 'pixels', label=label, file=action['file']),
                    f'Unchecked approval controls in {name}')
        if op == 'question' and name == 'two original callers in the rotated layout':
            require(matches(events, 'pixels', label='rotated_first', file=action['file']),
                    'First question must be visible before and after queuing the second')
    labels = {e['label'] for e in matches(events, 'pixels') if any(a.get('file') == e['file'] for a in actions)}
    extra = {STREAM_LOSS: 'home', RETAIN_LANGUAGE: 'approval_controls'}
    required = set((extra[name] if name in extra else CROPS[name]).split())
    require(required <= labels, f'Missing crops in {name} {sorted(required - labels)}')
    outcomes = matches(events, 'outcome')
    answers = [(e['index'], e['answer']) if e['kind'] == 'question' else e['decision'] for e in outcomes]
    require(answers == OUTCOMES.get(name, []), f'Wrong decision or answer in {name}')
    require(not case['host']['pending'], f'Unresolved host requests in {name}')
    for event in outcomes:
        outcome = {k: v for k, v in event.items() if k not in ('utc', 'ms', 'category')}
        require(case['host']['results'].count(outcome) == 1, f'Host result differs from trace in {name}')


def review_decisions(events, cases):
    requests = [a for c in cases for a in c['actions'] if a['op'] in ('pair', 'approval', 'question')]
    replies = matches(events, 'wire', direction='in', t='decision')
    resolved = matches(events, 'wire', direction='out', t='resolved')
    outcomes = matches(events, 'outcome')
    ids = [r['id'] for r in requests]
    require(ids and len(ids) == len(set(ids)) and all([e['id'] for e in group] == ids
            for group in (replies, resolved, outcomes)), 'Missing, duplicate or reordered device/host decisions')
    for req, reply, ack, result in zip(requests, replies, resolved, outcomes):
        decision = reply['decision']
        sent = matches(events, 'wire', direction='out', id=req['id'],
                       t='ble-pair' if req['op'] == 'pair' else 'approval')
        require(sent and all(events.index(item) < events.index(reply)
                             and item['transport'] == reply['transport'] for item in sent)
                and (req['op'] != 'question' or sent[0].get('choices') == 3),
                'Missing request or mismatched transport before decision')
        require(events.index(reply) < events.index(ack) < events.index(result)
                and reply['transport'] == ack['transport'] and result['kind'] == req['op']
                and ack['decision'] == ('answered' if decision == 'choice' else decision),
                'Mismatched device decision and acknowledgement')
        if req['op'] != 'pair':
            require(result['session'] == req['session'], 'Decision returned to the wrong caller')
        if req['op'] == 'question':
            require(decision == 'choice' and result['answer']
                    and reply['index'] == result['index'], 'Question returned to the wrong caller or choice')
        else:
            require(decision in ('allow', 'deny', 'skip') and
                    result['decision'] == (None if decision == 'skip' else decision), 'Wrong host resolution')


def review_read(events, ident, transport):
    receipt = matches(events, 'wire', t='read', transport=transport)
    require([e['direction'] for e in receipt] == ['in', 'out'] and all(e['ids'] == [ident] for e in receipt),
            f'Expected the device read and host acknowledgement for the same {transport} notification')


def review_inbox(cases, groups, radio, path='usb'):
    enrolled = cases['USB enrollment']['host']
    require(enrolled['usbVerified'] and enrolled['paired'] and enrolled['links'] == ['usb'],
            'Missing USB enrollment proof')
    note, = matches(groups['completion'], 'done', op='notify')
    ident = note['result']['id']
    sent = matches(groups['completion'], 'wire', direction='out', transport=path, t='notify', kind='done')
    require(note['result']['delivered'] == 1 and len(sent) == 1 and sent[0]['id'] == ident and not sent[0].get('history'),
            'Missing or duplicate completion dispatch')
    review_read(groups['read receipt'], ident, path)
    # The settings reboot returns all profiles to USB before this card.
    prompts = groups['complete voice prompt']
    prompt, = matches(prompts, 'done', op='notify')
    delivery, = matches(prompts, 'wire', direction='out', transport='usb', t='notify', kind='done')
    require(prompt['result']['delivered'] == 1 and delivery['id'] == prompt['result']['id']
            and not delivery.get('history'), 'Missing or duplicate prompt dispatch')
    review_read(prompts, prompt['result']['id'], 'usb')
    for name, unread in [('completion', True), ('read receipt', False)]:
        inbox = cases[name]['host']['inbox']
        require(len(inbox) == 1 and inbox[0]['id'] == ident and inbox[0]['unread'] is unread,
                f'Incorrect host inbox in {name}')
    items = [ident]
    if radio:
        offline, = matches(groups['BLE replay'], 'done', op='notify')
        items.append(offline['result']['id'])
    restored = groups['reboot and restore']
    host = cases['reboot and restore']['host']
    history = matches(restored, 'wire', direction='out', transport='usb', t='notify', history=True)
    require(host['paired'] and host['usbVerified'] and host['links'] == ['usb']
            and sorted(e['id'] for e in history) == sorted(items)
            and [e['id'] for e in host['inbox']] == items
            and all(e['unread'] is False for e in history + host['inbox'])
            and matches(restored, 'pixels', label='offline' if radio else 'completion'),
            'Missing read history or displayed notification after reboot')


def review_pending_restart(events):
    requests = [e for e in matches(events, 'done') if e['op'] in ('approval', 'question')]
    require([e['op'] for e in requests] == ['approval', 'question']
            and requests[0]['result']['session'] != requests[1]['result']['session'],
            'Expected two distinct callers before restart')
    expected = [(requests[0]['result']['id'], None), (requests[1]['result']['id'], 3)]
    reboot, = matches(events, 'action', op='reboot', data={'link': 'ble'})
    subscription, = matches(events, 'gatt', state='subscribed')
    start, ready = events.index(reboot), events.index(subscription)
    require(events.index(requests[-1]) < start < ready
            and not matches(events[:ready], 'wire', t='decision'), 'Premature decision or missing BLE restart')
    for batch in (events[:start], events[ready:]):
        sent = matches(batch, 'wire', direction='out', transport='ble', t='approval')
        require([(e['id'], e.get('choices')) for e in sent] == expected, 'Missing or reordered BLE requests')
    require(not matches(events[start:ready], 'wire', t='approval'), 'Dispatch before BLE subscription')


def review_ble(groups, *, combined=False, native=False):
    replay, restart, pending = (groups[k] for k in BLE_SCENARIOS)
    first = [] if combined else ['subscribed']
    for group, states in [(replay, first + ['disconnected', 'subscribed']),
                          (restart, ['disconnected', 'subscribed']), (pending, ['disconnected', 'subscribed'])]:
        require([e['state'] for e in matches(group, 'gatt')] == states, 'Incomplete BLE link transition')
        require(not matches(group, 'wire', transport='usb'), 'Unexpected USB fallback during BLE acceptance')
        transitions = matches(group, 'gatt')
        for index, event in enumerate(transitions):
            if event['state'] != 'subscribed':
                continue
            require(event.get('matchedService') is True and (event.get('central') == 'CoreBluetooth'
                    if native else event['mtu'] == 185 and event['writeLimit'] == 180),
                    'Incomplete BLE discovery or write limits')
            end = group.index(transitions[index + 1]) if index + 1 < len(transitions) else len(group)
            link = group[group.index(event):end]
            require({e['direction'] for e in matches(link, 'wire', t='hello', transport='ble')}
                    == {'in', 'out'}, 'Missing two-way BLE hello')
    note, = matches(replay, 'done', op='notify')
    ident = note['result']['id']
    require(note['result']['delivered'] == 0, 'Missing offline dispatch')
    drop, = matches(replay, 'gatt', state='disconnected')
    resumed = matches(replay, 'gatt', state='subscribed')[-1]
    begin, end = replay.index(drop), replay.index(resumed)
    require(begin < replay.index(note) < end and not matches(replay[begin:end], 'wire'),
            'Notification must be queued while disconnected')
    review_pending_restart(restart)
    for group, unread in [(replay, True), (restart, False)]:
        history = matches(group, 'wire', direction='out', transport='ble', t='notify', id=ident)
        require(len(history) == 1 and history[0]['history'] and history[0]['unread'] is unread,
                'Missing or duplicate BLE history, or wrong read state')
    review_read(replay, ident, 'ble')
    sent = matches(pending, 'wire', direction='out', transport='ble', t='approval')
    subscription, = matches(pending, 'gatt', state='subscribed')
    require(len(sent) == 2 and sent[0]['id'] == sent[1]['id']
            and pending.index(sent[0]) < pending.index(subscription) < pending.index(sent[1]),
            'Missing original approval on BLE reconnect')


def review_inputs(events, board, stream):
    """Every injected contact must be sampled in the action that sent it."""
    if not stream and board != 'wave':
        return  # The C3 ADC is driven directly, with no separate touch controller.
    sample = 'contact' if stream else 'touch'
    gestures = ('tap', 'hold', 'swipe', 'key') if stream else ('tap', 'hold', 'swipe')
    action = observed = None
    for event in events:
        category = event['category']
        if category == 'action' and event['op'] in gestures:
            action = event
        elif category == sample:
            require(action and not observed and event['samples'] > 0, 'Unexpected or unsampled input')
            if stream:
                hold = action['op'] == 'hold' or action['data'].get('ms', 0) >= 500
                require(event['durationMs'] > 0 and (event['durationMs'] >= 500) == hold,
                        'Wrong contact duration at the firmware sampler')
            observed = event
        elif action and category in ('done', 'rejected'):
            require(bool(observed) == (category == 'done'), 'Contact does not match input result')
            action = observed = None
    require(action is None, 'Unfinished input')


def review_stream(events, physical=False, *, combined=False):
    """A comparison for an earlier USB refresh cannot vouch for a later PNG."""
    expected = None
    for event in events:
        if event['category'] in ('action', 'usb-frame', 'stream-error', 'lab-boot'):
            expected = None
        elif event['category'] == 'panel-match':
            expected = event['sha256']
        elif event['category'] == 'screen' and not physical:
            require(expected and expected == event['sha256'], 'No matching panel image for ' + event['file'])
            expected = None
    errors = [e['error'] for e in matches(events, 'stream-error')]
    require(len(errors) == 1 and 'sequence gap' in errors[0] and len(matches(events, 'fault')) == 1
            and [e['op'] for e in matches(events, 'rejected')] == ['sync', 'tap'],
            f'Expected one deliberate USB packet loss and refusal before resync. Observed {errors}')
    if not combined:
        require(not matches(events, 'gatt') and not matches(events, 'wire', transport='ble')
                and not any(e['category'].startswith('ble-') for e in events),
                'Unexpected Bluetooth traffic in the USB-only image')
    if not physical:
        boots = len(matches(events, 'power-on')) + len(matches(events, 'chip-reset')) + len(matches(events, 'power-cycle'))
        require(len(matches(events, 'lab-boot')) == boots,
                'Missing or unexpected USB boot identity')


def review_serial_frames(dest, events, board):
    """Recreate RGB565 from each lit PNG. Never claim an independent panel comparison."""
    frame = lit = None
    previous = 0
    sizes = ((480, 480),) if board == 'wave' else ((240, 320), (320, 240))
    for event in events:
        category = event['category']
        if category in ('lab-boot', 'stream-error'):
            frame = lit = None
        elif category == 'usb-frame':
            require(type(event['frame']) is int and event['frame'] > previous
                    and re.fullmatch('[0-9a-f]{64}', event['rgb565']), 'Invalid USB frame identity')
            previous = event['frame']
            frame = event
        elif category == 'usb-power':
            lit = event['lit']
            require(type(lit) is bool, 'Missing USB panel power')
        elif category == 'screen':
            require(frame and event['frame'] == frame['frame'] and event['lit'] is lit,
                    'Screenshot has no matching complete serial frame')
            with Image.open(dest / event['file']) as image:
                require(image.size in sizes and image.mode == 'RGB' and image.format == 'PNG',
                        'Wrong USB panel geometry or image format')
                if not lit:
                    require(not image.getbbox(), 'Stale lit pixels during sleep')
                    continue
                words = array('H', ((r >> 3) << 11 | (g >> 2) << 5 | (b >> 3)
                                    for r, g, b in image.convert('RGB').getdata()))
                if sys.byteorder == 'little':
                    words.byteswap()
                require(hashlib.sha256(words).hexdigest() == frame['rgb565'], 'PNG differs from USB RGB565 frame')


def review_usb_resets(manifest, events, groups):
    # A new virtual disk or a serial reattachment cannot prove that the
    # firmware cleared its own test records. Keep one chip for the whole run.
    boots = matches(events, 'lab-boot')
    resets = matches(events, 'usb-restart')
    combined = manifest['backend'] in BLE_STREAM
    expected = [True, False, False, False, True, False, True]
    if combined:
        expected.insert(1, False)
        require([e['clearedLab'] for e in matches(events, 'restarting')] == expected,
                'Missing test reset commit or unexpected restart')
        method = 'power-cycle' if assisted(manifest['board'], manifest['backend']) else 'usb'
        commits = matches(events, 'restart-commit')
        require([(e['clearedLab'], e['method']) for e in commits] == [(v, method) for v in expected],
                'Missing host acknowledgement or wrong restart mechanism')
    require(len(boots) == len(expected) + 1 and len({e['boot'] for e in boots}) == len(boots) and all(
            e['model'] == manifest['board'] and e['elf'] == manifest['artifacts']['elf']
            and re.fullmatch('[0-9a-f]{64}', e['boot']) for e in boots), 'Unexpected USB images or boot identities')
    require([r['clearedLab'] for r in resets] == expected
            and events.index(resets[0]) < events.index(matches(events, 'scenario')[0])
            and events.index(resets[-1]) > events.index(matches(events, 'done')[-1]),
            'Unexpected restart or test reset sequence')
    for i, reset in enumerate(resets):
        begin = events.index(boots[i + 1])
        finish = events.index(reset)
        require(begin < finish and (not i or events.index(resets[i - 1]) < begin)
                and matches(events[begin:finish], 'usb-frame'), 'Expected a fresh USB boot and a complete refresh')
        if combined:
            request = matches(events, 'restarting')[i]
            require(events.index(boots[i]) < events.index(request) < events.index(commits[i]) < begin,
                    'Wrong boot for restart acknowledgement')
            if 0 < i < len(resets) - 1:
                op = 'fresh' if reset['clearedLab'] else 'reboot'
                actions = matches(events[:begin], 'action')
                require(actions and actions[-1]['op'] == op and events.index(actions[-1]) < events.index(request)
                        and not matches(events[events.index(actions[-1]):finish], 'done'),
                        'Restart acknowledgement outside the requested operation')
        if reset['clearedLab']:
            limit = events.index(boots[i + 2]) if i + 2 < len(boots) else len(events)
            greetings = matches(events[finish:limit], 'wire', t='hello', direction='in', transport='usb')
            require(greetings and greetings[0].get('macCount') == 0,
                    'No empty test enrollment confirmed after reset')
    language_case = RETAIN_LANGUAGE if RETAIN_LANGUAGE in groups else 'Chinese approval after restart'
    for case in ('reboot and restore', 'sleep, wake and settings', language_case,
                 'clean start', 'layout change and restart'):
        segment = groups[case]
        clear = case == 'clean start'
        op = 'fresh' if clear else 'reboot'
        started, = matches(segment, 'action', op=op)
        restart, = matches(segment, 'usb-restart', clearedLab=clear)
        finished, = matches(segment, 'done', op=op)
        booted = segment[segment.index(restart):segment.index(finished)]
        require(segment.index(started) < segment.index(restart)
                and matches(booted, 'wire', t='hello', direction='in', transport='usb'),
                'Missing USB hello after restart')


def review_serial_read(board, groups, path='usb'):
    # The firmware also marks a card read after 2 s of exposure. Require the
    # user's sampled Details gesture to precede the matching receipt within
    # that window, in addition to checking the actual details pixels.
    summary, details = groups['completion'], groups['read receipt']
    if path == 'ble':
        note, = matches(summary, 'done', op='notify')
        screen, = matches(summary, 'screen', file=note['result']['file'])
    else:
        screen, = matches(summary, 'screen')
    frame, = matches(summary, 'usb-frame', frame=screen['frame'])
    tap, = matches(details, 'action', op='tap')
    contact, = matches(details, 'contact')
    receipt, = matches(details, 'wire', t='read', direction='in', transport=path)
    quiet = 120 if board == 'passport' else 0
    require(frame['ms'] + quiet <= tap['ms'] <= contact['ms'] <= receipt['ms'] < frame['ms'] + 2000
            and details.index(tap) < details.index(contact) < details.index(receipt),
            'Expected a sampled Details tap before the automatic read deadline')


def review_preserved_settings(board, groups, cases):
    # An extra adjustment followed by a change back must fail too.
    sleep = groups['sleep, wake and settings']
    wake = 'tap' if board == 'wave' else 'key'
    require([a['op'] for a in matches(sleep, 'action')] == ['tap', 'wait', 'sync', wake, 'reboot']
            and [a['op'] for a in matches(groups[RETAIN_LANGUAGE], 'action')] == ['reboot', 'approval', 'tap'],
            'Unexpected physical settings action')
    levels = {c['host']['volume'] for c in cases}
    require(len(levels) == 1 and levels <= {'loud', 'quiet', 'soft', 'muted'},
            'Isolated volume changed on a physical bench')


def review_physical(manifest, events, groups):
    forbidden = {'power-on', 'power-cycle', 'pseudo-terminal', 'panel-ready', 'panel-match', 's3-overlay', 'chip-reset'}
    require(manifest['physical'] and manifest['emulator'] is None and not manifest['built']
            and manifest['firmware'] == manifest['artifacts']['app']
            and not any(e['category'] in forbidden for e in events), 'Invalid serial provenance')
    ports = matches(events, 'usb-port')
    starts = matches(events, 'attach', backend=manifest['backend'])
    require(len(ports) >= len(starts) == 1 and all(e['vid'] == 0x303a and e['pid'] == 0x1001 and e['matched']
            for e in ports), 'Missing physical USB session or wrong adapter')
    review_serial_read(manifest['board'], groups, 'ble' if manifest['backend'] == 'serial-ble' else 'usb')
    if manifest['backend'] == 'serial-ble':
        review_replay_read(groups['BLE replay'])
    sleep = groups['sleep, wake and settings']
    wait, = matches(sleep, 'action', op='wait', data={'ms': 32000})
    end, = matches(sleep, 'done', op='wait')
    require(end['ms'] - wait['ms'] >= 32000 and not matches(events, 'action', op='step')
            and matches(sleep, 'screen', lit=False, file=end['result']['file']), 'Missing real display timeout')


def review_replay_read(replay):
    # The device marks the card read in the Details handler. The encrypted
    # receipt may arrive later. Require a sampled tap and the *device's*
    # Details render before the independent two-second exposure timeout.
    summary, = matches(replay, 'pixels', label='offline')
    screen, = matches(replay, 'screen', file=summary['file'])
    frame, = matches(replay, 'usb-frame', frame=screen['frame'])
    opened = replay[replay.index(summary) + 1:]
    tap, = matches(opened, 'action', op='tap')
    contact, = matches(opened, 'contact')
    rendered = matches(opened, 'firmware', message='detail reply 0')
    require(rendered and opened.index(tap) < opened.index(contact) < opened.index(rendered[0])
            and frame['ms'] <= tap['ms'] <= contact['ms'] <= rendered[0]['ms'] < frame['ms'] + 2000,
            'Missing explicit Details on the unread replay before automatic read')


def review_corebluetooth(events):
    """Require the real helper's callbacks around each encrypted exchange, including automatic retry."""
    pending_scan = None
    connected = False
    lifecycle = []
    for event in events:
        if event['category'] != 'corebluetooth':
            continue
        if event.get('controller'):
            require(not connected, 'Central stopped before a real disconnect')
            lifecycle.append(event['controller'])
            pending_scan = None
        elif event.get('state') == 'scanning':
            require(not connected and not pending_scan, 'Unexpected native scan')
            pending_scan = event
        elif event.get('state') == 'ready':
            require(pending_scan and pending_scan['channel'] == event['channel'], 'No matching native scan')
            lifecycle.append('ready')
            pending_scan = None
            connected = True
        elif event.get('closed'):
            require(connected and event.get('state') == 'disconnected', 'Unexpected CoreBluetooth closure')
            connected = False
        elif 'direction' in event:
            require(connected and event['direction'] in ('in', 'out')
                    and type(event.get('bytes')) is int and event['bytes'] > 0,
                    'Invalid or disconnected native traffic')
    require(not connected, 'Unclosed native link')
    require(lifecycle == ['start', *(['ready'] * 4), 'stop', 'start', 'ready', 'stop'],
            'Expected automatic retry on the original controller and a separate clean enrollment')
    ready = matches(events, 'corebluetooth', state='ready')
    ended = matches(events, 'corebluetooth', state='disconnected')
    require(len(ready) == len(ended) == 5 and [e['channel'] for e in ready] == [1, 2, 3, 4, 1],
            'Missing or reused native BLE connection attempts')
    for i, (up, down) in enumerate(zip(ready, ended)):
        start, end = events.index(up), events.index(down)
        begin = events.index(ended[i-1]) + 1 if i else 0
        channel = up['channel']
        starts = matches(events[begin:start], 'corebluetooth', controller='start')
        if starts:
            begin = events.index(starts[-1]) + 1
        scans = matches(events[begin:start], 'corebluetooth', state='scanning')
        connecting = matches(events[begin:start], 'corebluetooth', state='connecting')
        require(begin < start < end and type(channel) is int and down['channel'] == channel and down['closed']
                and len(scans) == len(connecting) == 1 and connecting[0]['channel'] == channel
                and events.index(scans[0]) < events.index(connecting[0]) and not up['closed'],
                'Incomplete BLE discovery or disconnect callback')
        link = events[start:end]
        require(all(e['channel'] == channel for e in matches(link, 'corebluetooth'))
                and len(matches(link, 'gatt', state='subscribed', central='CoreBluetooth')) == 1
                and len(matches(link, 'corebluetooth', session='connected')) == 1
                and len(matches(link, 'corebluetooth', session='authenticating')) == 1,
                'Wrong native channel or missing authenticated session')
        review_native_frames(link)


def review_native_frames(link):
    """Check the framing observed by MacHelper without retaining packet contents."""
    def positions(category, **attrs):
        return [i for i, e in enumerate(link) if e['category'] == category
                and all(e.get(k) == v for k, v in attrs.items())]

    auth, = positions('corebluetooth', session='authenticating')
    ready, = positions('corebluetooth', session='connected')
    hello, reply = positions('wire', transport='ble', t='hello')
    outgoing = positions('wire', transport='ble', direction='out')
    incoming = positions('wire', transport='ble', direction='in')
    writes = positions('corebluetooth', direction='out')
    reads = positions('corebluetooth', direction='in')
    mtu, = matches(link, 'ble-mtu')
    require(all(link[i]['bytes'] <= mtu['mtu'] - 3 for i in reads), 'Native chunk exceeds peer payload')
    # Session.start sends a 2-byte length and 16-byte challenge. The return
    # challenge can arrive in fragments. No application traffic precedes it.
    require(outgoing and incoming and outgoing[0] == hello and incoming[0] == reply
            and len(writes) == len(outgoing) + 1 and reads
            and auth < writes[0] < reads[0] < hello < writes[1] < reply < ready
            and link[writes[0]]['bytes'] == 18
            and sum(link[i]['bytes'] for i in reads if i < hello) == 18
            and sum(link[i]['bytes'] for i in reads if writes[1] < i < reply) > 18,
            'Missing native challenge, reply or ordered authentication')
    # Each Link write becomes one Session frame before the next Link write.
    # The helper may split it into several lower-level GATT writes.
    require(all(start < write < limit and 18 < link[write]['bytes'] <= 16384 + 18
                for start, write, limit in zip(outgoing, writes[1:], outgoing[1:] + [len(link)])),
            'Native write does not match the application frame')


def review_bench_gestures(board, name, events, native):
    """Check what the firmware sampled when a read or decision reached the Hub."""
    rotated = name == 'two original callers in the rotated layout'
    size = (480, 480) if board == 'wave' else (320, 240) if rotated else (240, 320)
    def hit(x, y):
        return next((i for i, (l, t, r, b) in enumerate(controls(board, size))
                     if l <= x < r and t <= y < b), None)

    presses = []
    choices = {'answer a question': ['second'], BLE_RESTART: ['replayed_second'],
               'two original callers in the rotated layout': ['rotated_staging', 'rotated_amber']}.get(name, [])
    selected = 0
    last_screen = None
    action = sampled = None
    received = 0
    for event in events:
        category = event['category']
        if category == 'pixels' and board == 'passport' and event['label'] == 'layout_changed':
            size = (320, 240)
        elif category == 'action' and event['op'] in ('key', 'tap', 'hold', 'swipe'):
            action = event
            g = gesture(board, size, event['op'], event['data'])
            key = g.key if g.key is not None else hit(g.x, g.y)
            held = g.ms >= 500
            if event['op'] == 'swipe':
                presses.append(('swipe', key, hit(g.end_x, g.end_y)))
            else:
                presses.append(('hold' if held else 'press', key))
        elif category == 'contact':
            sampled, received = event, 0
        elif category == 'corebluetooth' and event.get('direction') == 'in':
            received += event['bytes']
        elif category == 'wire' and event['direction'] == 'in':
            if event['t'] not in ('read', 'decision'):
                received = 0  # A pong is not a read receipt.
                continue
            expected = {'deny': 0, 'allow': 1, 'choice': 1, 'skip': 2}[event['decision']] if event['t'] == 'decision' else 1
            require(action and sampled and action['op'] in ('key', 'tap') and not held and key == expected
                    and action['ms'] <= sampled['ms'] <= event['ms'],
                    'Reply without a sampled short press on its own control')
            if native and event['transport'] == 'ble':
                # These two firmware messages have no redacted fields. Include
                # the newline, two-byte length and 16-byte Session overhead.
                line = {k: event[k] for k in ('t', 'ids', 'id', 'decision', 'index') if k in event}
                length = len(json.dumps(line, separators=(',', ':')).encode()) + 1 + 2 + 16
                require(received == length, 'Wrong native framed reply after the sampled control')
            if event.get('decision') == 'choice':
                require(selected < len(choices) and last_screen, 'Unexpected picker confirmation')
                pixel, = matches(events, 'pixels', label=choices[selected], file=last_screen['result']['file'])
                require(events.index(last_screen) < events.index(pixel) < events.index(action),
                        'The selected option was not visible before confirmation')
                selected += 1
            sampled = None
        elif category in ('done', 'rejected'):
            last_screen = event if category == 'done' else None
            action = sampled = None
    require(selected == len(choices), 'Missing picker confirmation')
    if name == 'approval safeguards':
        swipes = [('swipe', 1, 0), ('swipe', 1, None)] if board == 'wave' else []
        require(presses == [('hold', 1), *swipes, ('press', 0), ('press', 1)],
                'Missing Allow hold, slide cancellation, denial or short approval')
    if name == 'pending approval after BLE reconnect':
        require(presses == [('hold', 1), ('press', 1)], 'Expected hold protection on the replayed approval')


def review_bench_states(board, cases, groups):
    """Reconstruct the isolated Hub from the observed requests, outcomes and resets."""
    results, inbox, titles = [], [], []
    default, rotated = ('portrait', 'landscape') if board == 'passport' else ('landscape', 'portrait')
    initial = cases[0]['host']['volume'] if RETAIN_LANGUAGE in groups else 'loud'
    volume, layout = initial, default
    for case in cases:
        name, state = case['name'], case['host']
        group = groups[name]
        if name == 'clean start':
            results, inbox, titles, volume = [], [], [], initial
        if name == 'sleep, wake and settings' and RETAIN_LANGUAGE not in groups:
            volume = 'soft'
        if name == 'layout change and restart':
            layout = rotated
        outcomes = matches(group, 'outcome')
        callers = [e['session'] for e in outcomes if e['kind'] == 'question']
        require(len(set(callers)) == len(callers) and all(callers)
                and all(e.get('saved') is True for e in outcomes if e['kind'] == 'pair'),
                'Repeated question caller or unconfirmed enrollment')
        results.extend({k: v for k, v in e.items() if k not in ('utc', 'ms', 'category')} for e in outcomes)
        for note in matches(group, 'done', op='notify'):
            ident = note['result']['id']
            require(ident and ident not in inbox, 'Reused notification identity')
            inbox.append(ident)
            if name == 'complete voice prompt':
                titles.append('白云九朵' if board == 'wave' else '红色六号')
            else:
                titles.append('Offline build' if name == 'BLE replay' else 'Build complete')
        notes = matches(group, 'wire', t='notify')
        post_restart = name in ('Chinese approval after restart', RETAIN_LANGUAGE)
        if post_restart or name in (*BLE_SCENARIOS, 'reboot and restore', 'sleep, wake and settings'):
            count = 3 if post_restart else 2
            require(len(inbox) == count and [e['id'] for e in notes] == inbox[::-1] and all(
                    e['direction'] == 'out' and e.get('kind') == 'done' and e.get('history') is True
                    and e.get('unread') is (name == 'BLE replay' and e['id'] == inbox[-1]) for e in notes),
                    'Missing, reordered or stale notification history')
        else:
            require(len(notes) == int(name in ('completion', 'complete voice prompt')), 'Unexpected notification traffic')
        paired = bool(results)
        ble = name in ('completion', 'read receipt', 'approval safeguards', 'return approval to Mac',
                       'answer a question', *BLE_SCENARIOS, 'two original callers in the rotated layout')
        transport = ['ble'] if ble else ['usb']
        require(state['connected'] == transport and state['links'] == (transport if paired else [])
                and state['paired'] is paired and state['usbVerified'] is (paired and not ble)
                and state['bluetooth'] is True and state['wifi'] is False and state['font'] is True,
                f'Unexpected host connection or enrollment in {name}')
        require(state['results'] == results and [n['id'] for n in state['inbox']] == inbox
                and state['picker'] == 1 and state['history'] >= 2
                and [n['title'] for n in state['inbox']] == titles
                and all(n['unread'] is (name == 'completion') for n in state['inbox']),
                f'Unexpected caller results or inbox in {name}')
        require(state['volume'] == volume and state['orientation'] == layout, f'Wrong retained settings in {name}')


def review_radio_stream(events, groups, *, native):
    """Trace the USB control channel separately from the isolated BLE data path."""
    starts = matches(events, 'ble-only')
    drops = matches(events, 'ble-down')
    expected = ['subscribed', 'disconnected'] * 5
    require(len(starts) == len(drops) == 5 and [e['state'] for e in matches(events, 'gatt')] == expected,
            'Expected five BLE sessions with both disconnect callbacks')
    require(len(matches(events, 'ble-mtu')) == len(starts), 'Missing peer MTU observations')
    locked = False
    for event in events:
        if event['category'] == 'ble-only':
            locked = True
        elif event['category'] == 'lab-boot':
            locked = False
        elif event['category'] == 'wire':
            require(event['transport'] == ('ble' if locked else 'usb'), 'Application message on the wrong link')
            if event['direction'] == 'in' and event['t'] == 'hello':
                require(event.get('link') == event['transport'], 'Firmware reported a different active transport')
    cuts = matches(events, 'gatt', state='disconnected')
    for i, (start, down, cut) in enumerate(zip(starts, drops, cuts)):
        left = events.index(start)
        right = min(events.index(cut), events.index(down))
        limit = events.index(starts[i + 1]) if i + 1 < len(starts) else len(events)
        require(left < right and max(events.index(cut), events.index(down)) < limit,
                'Wrong order for the two BLE disconnect callbacks')
        link = events[left:right]
        sub, = matches(link, 'gatt', state='subscribed', matchedService=True)
        mtu, = matches(link, 'ble-mtu')
        require(link.index(sub) < link.index(mtu) and type(mtu['mtu']) is int and 23 <= mtu['mtu'] <= 185
                and (native or (sub['mtu'] == mtu['mtu'] == 185 and sub['writeLimit'] == 180)),
                'Wrong service or peer MTU')
        hello = matches(link, 'wire', t='hello', transport='ble')
        require(hello and hello[0]['direction'] == 'out' and hello[-1]['direction'] == 'in'
                and link.index(sub) < link.index(hello[0]), 'Missing authenticated BLE session')
        require(matches(link, 'contact') and matches(link, 'usb-frame'), 'BLE session without stream or input')
        sent = matches(link, 'wire', direction='out', transport='ble')
        received = matches(link, 'ble-rx')
        require(len(sent) == len(received) and all(
                a['t'] == b['t'] and a.get('id', (a.get('ids') or [None])[0]) == b['id']
                and link.index(a) < link.index(b) for a, b in zip(sent, received)),
                'Missing, reordered or misdirected BLE frame at firmware')
        require(not matches(events[right:limit], 'wire', transport='ble')
                and not matches(events[right:limit], 'ble-rx'), 'BLE traffic during a disconnect')
    for name in ('completion', 'read receipt', 'approval safeguards', 'return approval to Mac',
                 'answer a question', *BLE_SCENARIOS):
        require(not matches(groups[name], 'wire', transport='usb'), f'USB fallback in {name}')
    restart = groups[BLE_RESTART]
    boot, = matches(restart, 'usb-restart', clearedLab=False)
    require(restart.index(matches(restart, 'ble-down')[0]) < restart.index(boot)
            < restart.index(matches(restart, 'ble-only')[0]), 'No fresh BLE-only boot with pending requests')
    if native:
        review_corebluetooth(events)


def review_trace(manifest, result, events):
    board, backend = manifest['board'], manifest['backend']
    physical = backend in PHYSICAL
    stream = backend in STREAM
    combined = backend in BLE_STREAM
    native = backend == 'serial-ble'
    radio = native or virtual_ble(board, backend)
    blocked = board == 'wave' and backend == 'emu'
    require(result['hardware'] == ('CoreBluetooth and USB test image' if native else 'USB test image' if physical else 'not run')
            and result['evidence'] == ('physical BLE and USB' if native else 'physical serial' if physical else 'simulator')
            and result['visual'] == 'not evaluated by this program'
            and result['assertion'] == 'deterministic' and manifest['virtualBle'] is virtual_ble(board, backend)
            and manifest.get('nativeBle', False) is native and bool(matches(events, 'corebluetooth')) is native
            and manifest['testStream'] is stream
            and manifest['btDisabledInVirtualNvs'] is (blocked or backend == 'release')
            and result['status'] == ('partial' if blocked else 'pass'), 'Incorrect simulator verdict or scope')
    require(events[-1]['category'] == 'end' and not events[-1].get('error')
            and not any(e['category'] in ('panic', 'failure', 'serial-error') for e in events),
            'Unfinished trace or firmware failure')
    expected = set(CROPS) | ({STREAM_LOSS} if stream else set())
    preserve = physical and manifest.get('silentCues') is True
    if preserve:
        expected.remove('Chinese approval after restart')
        expected.add(RETAIN_LANGUAGE)
        require(silent_bench(events) and {'volume changes', 'language changes'} <= set(result['unchecked']),
                'Missing speaker suppression or wrong physical coverage')
    cases = result['scenarios']
    require(len(cases) == len(expected) and {s['name'] for s in cases} == expected, 'Incomplete scenario list')
    active = []
    for case in cases:
        if case['name'] in BLE_SCENARIOS and not radio:
            require(case['status'] == ('blocked' if blocked else 'excluded') and case['reason'],
                    'A disabled radio cannot pass BLE acceptance')
        else:
            require(case['status'] == 'pass', 'Incomplete required scenario')
            active.append(case)
    groups = {}
    for event in events:
        if event['category'] == 'scenario':
            name = event['name']
            require(name not in groups, 'Duplicate scenario trace')
            groups[name] = []
        if groups:
            groups[name].append(event)
    require(list(groups) == [s['name'] for s in active], 'Missing or reordered scenario events')
    for case in active:
        review_case(case, groups[case['name']])
    if preserve:
        review_preserved_settings(board, groups, active)
    by_name = {s['name']: s for s in active}
    controls = groups['approval safeguards']
    require(len(matches(controls, 'done', op='hold')) == 1
            and len(matches(controls, 'done', op='swipe')) == (2 if board == 'wave' else 0),
            'Missing hold or cancelled swipe coverage')
    hello = matches(events, 'wire', t='hello')
    require({e['direction'] for e in hello if e['transport'] == 'usb'} == {'in', 'out'}
            and all(e['board'] == BOARDS[board] and e['fw'] == manifest['reportedVersion'] and e['font_ok']
                    for e in hello if e['direction'] == 'in')
            and all(s['host']['board'] == BOARDS[board] and s['host']['fw'] == manifest['reportedVersion']
                    for s in active), 'Wrong or missing USB hello, model, firmware or font')
    review_inbox(by_name, groups, radio, 'ble' if combined else 'usb')
    review_inputs(events, board, stream)
    review_decisions(events, active)
    if radio:
        review_ble(groups, combined=combined, native=native)
    if stream:
        boot = by_name['boot']['host']
        require(boot['bluetooth'] is combined and boot['wifi'] is False and all(
                e.get('bluetooth') is combined and e.get('wifi') is False
                for e in hello if e['direction'] == 'in'), 'Unexpected BLE or Wi-Fi state on USB test image')
        require(boot['macCount'] == by_name['clean start']['host']['macCount'] == 0
                and by_name['USB enrollment']['host']['macCount'] == 1, 'Unexpected test enrollment count')
        review_stream(events, physical, combined=combined)
        review_usb_resets(manifest, events, groups)
        if combined:
            review_radio_stream(events, groups, native=native)
            review_bench_states(board, active, groups)
            for name, group in groups.items():
                review_bench_gestures(board, name, group, native)
            require(all(type(e[k]) is int and e[k] >= minimum for e in matches(events, 'usb-frame')
                        for k, minimum in [('raw', 2), ('encoded', 1), ('stripUs', 0), ('minHeap', 0)]),
                    'Invalid stream telemetry')
        if physical:
            return review_physical(manifest, events, groups)
    else:
        require(not matches(events, 'rejected'), 'Unexpected rejected operation')
    resets = len(matches(events, 'usb-restart') if stream else matches(events, 'done', op='reboot'))
    require(resets and len(matches(events, 'chip-reset')) == (0 if assisted(board, backend) else resets),
            'Missing or unexpected chip reset')
    boots = matches(events, 'power-on')
    if backend != 'release':
        require(boots and all(e['elf'] == manifest['artifacts']['elf'] for e in boots)
                and manifest['firmware'] == manifest['artifacts']['app'], 'Booted different firmware or symbols')
    ready = matches(events, 'panel-ready')
    require(len(ready) == len(boots) + (0 if stream and not assisted(board, backend) else resets)
            and all(e['lit'] and e['format'] == 0x55 and
                    (e['madctl'] == 0xa0 if board == 'wave' else e['inverted'] and e['madctl'] in (0, 0x60))
                    for e in ready), 'Missing panel initialization evidence')
