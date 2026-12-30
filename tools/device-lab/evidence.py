"""Offline cross-checks for completed runs, independent of their summary counters."""

from collections import Counter
import re

from accept import BLE_RESTART, BLE_SCENARIOS
from build import BOARDS, virtual_ble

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
    'two original callers in the rotated layout': ['allow', (1, 'Staging build'), (0, 'Amber')],
}


def require(ok, message):
    if not ok:
        raise AssertionError(message)


def matches(events, category, **fields):
    return [e for e in events if e['category'] == category and all(e.get(k) == v for k, v in fields.items())]


def diagnostics(events, board):
    """Keep observed simulator limitations visible without ignoring new device errors."""
    warnings = Counter()
    for event in events:
        category, message = event['category'], event.get('message', '')
        if category == 'firmware' and message == 'Notification sound failed':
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
    required = {'home'} if name == STREAM_LOSS else set(CROPS[name].split())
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


def review_inbox(cases, groups, radio):
    enrolled = cases['USB enrollment']['host']
    require(enrolled['usbVerified'] and enrolled['paired'] and enrolled['links'] == ['usb'],
            'Missing USB enrollment proof')
    note, = matches(groups['completion'], 'done', op='notify')
    ident = note['result']['id']
    sent = matches(groups['completion'], 'wire', direction='out', transport='usb', t='notify', kind='done')
    require(len(sent) == 1 and sent[0]['id'] == ident and not sent[0].get('history'),
            'Missing or duplicate completion dispatch')
    review_read(groups['read receipt'], ident, 'usb')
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


def review_ble(groups):
    replay, restart, pending = (groups[k] for k in BLE_SCENARIOS)
    for group, states in [(replay, ['subscribed', 'disconnected', 'subscribed']),
                          (restart, ['disconnected', 'subscribed']), (pending, ['disconnected', 'subscribed'])]:
        require([e['state'] for e in matches(group, 'gatt')] == states, 'Incomplete BLE link transition')
        require(not matches(group, 'wire', transport='usb'), 'Unexpected USB fallback during BLE acceptance')
        transitions = matches(group, 'gatt')
        for index, event in enumerate(transitions):
            if event['state'] != 'subscribed':
                continue
            require(event.get('matchedService') is True and event['mtu'] == 185 and event['writeLimit'] == 180,
                    'Incomplete BLE discovery or write limits')
            end = group.index(transitions[index + 1]) if index + 1 < len(transitions) else len(group)
            link = group[group.index(event):end]
            require({e['direction'] for e in matches(link, 'wire', t='hello', transport='ble')}
                    == {'in', 'out'}, 'Missing two-way BLE hello')
    note, = matches(replay, 'done', op='notify')
    ident = note['result']['id']
    require(note['result']['delivered'] == 0, 'Missing offline dispatch')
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


def review_stream(events):
    """A comparison for an earlier USB refresh cannot vouch for a later PNG."""
    expected = None
    for event in events:
        if event['category'] in ('action', 'usb-frame', 'stream-error', 'lab-boot'):
            expected = None
        elif event['category'] == 'panel-match':
            expected = event['sha256']
        elif event['category'] == 'screen':
            require(expected and expected == event['sha256'], 'No matching panel image for ' + event['file'])
            expected = None
    errors = [e['error'] for e in matches(events, 'stream-error')]
    require(len(errors) == 1 and 'sequence gap' in errors[0] and len(matches(events, 'fault')) == 1
            and [e['op'] for e in matches(events, 'rejected')] == ['sync', 'tap'],
            f'Expected one deliberate USB packet loss and refusal before resync. Observed {errors}')
    require(not matches(events, 'gatt') and not matches(events, 'wire', transport='ble'),
            'Unexpected Bluetooth traffic in the USB-only image')
    require(len(matches(events, 'lab-boot')) == len(matches(events, 'power-on')) + len(matches(events, 'chip-reset')),
            'Missing or unexpected USB boot identity')


def review_trace(manifest, result, events):
    board, backend = manifest['board'], manifest['backend']
    radio = virtual_ble(board, backend)
    blocked = board == 'wave' and backend == 'emu'
    require(result['hardware'] == 'not run' and result['evidence'] == 'simulator'
            and result['visual'] == 'not evaluated by this program'
            and result['assertion'] == 'deterministic' and manifest['virtualBle'] is radio
            and manifest['testStream'] is (backend == 'stream')
            and manifest['btDisabledInVirtualNvs'] is (blocked or backend == 'release')
            and result['status'] == ('partial' if blocked else 'pass'), 'Incorrect simulator verdict or scope')
    require(events[-1]['category'] == 'end' and not events[-1].get('error')
            and not any(e['category'] in ('panic', 'failure', 'serial-error') for e in events),
            'Unfinished trace or firmware failure')
    expected = set(CROPS) | ({STREAM_LOSS} if backend == 'stream' else set())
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
    review_inbox(by_name, groups, radio)
    review_inputs(events, board, backend == 'stream')
    review_decisions(events, active)
    if radio:
        review_ble(groups)
    if backend == 'stream':
        boot = by_name['boot']['host']
        require(boot['bluetooth'] is False and boot['wifi'] is False, 'USB test image must disable both radios')
        review_stream(events)
    else:
        require(not matches(events, 'rejected'), 'Unexpected rejected operation')
    resets = len(matches(events, 'done', op='reboot'))
    require(resets and len(matches(events, 'chip-reset')) == (0 if backend == 'sim-hci' else resets),
            'Missing or unexpected chip reset')
    boots = matches(events, 'power-on')
    if backend != 'release':
        require(boots and all(e['elf'] == manifest['artifacts']['elf'] for e in boots)
                and manifest['firmware'] == manifest['artifacts']['app'], 'Booted different firmware or symbols')
    ready = matches(events, 'panel-ready')
    require(len(ready) == len(boots) + (0 if backend == 'stream' else resets)
            and all(e['lit'] and e['format'] == 0x55 and
                    (e['madctl'] == 0xa0 if board == 'wave' else e['inverted'] and e['madctl'] in (0, 0x60))
                    for e in ready), 'Missing panel initialization evidence')
