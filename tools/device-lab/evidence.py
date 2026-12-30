"""Offline cross-checks for completed runs, independent of their summary counters."""

from accept import BLE_SCENARIOS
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
    'BLE-only restart and approval': 'approval approval_controls',
    'pending approval after BLE reconnect': 'approval approval_controls',
    'reboot and restore': '',
    'sleep, wake and settings': '',
    'clean start': 'home',
    'layout change and restart': 'layout_changed rotated_home',
    'two original callers in the rotated layout': 'rotated_first rotated_staging rotated_second rotated_amber',
}
STREAM_LOSS = 'USB stream loss and resync'


def require(ok, message):
    if not ok:
        raise AssertionError(message)


def matches(events, category, **fields):
    return [e for e in events if e['category'] == category and all(e.get(k) == v for k, v in fields.items())]


def review_case(case, events):
    name, actions = case['name'], case['actions']
    checks = [e['name'] for e in matches(events, 'check')]
    require(checks and all(checks) and checks == case['checks'], f'Incomplete assertions in {name}')
    starts = [(e['op'], e['data']) for e in matches(events, 'action')]
    require(starts and starts == [(a['op'], a['data']) for a in actions], f'Missing operations in {name}')
    ends = [e for e in events if e['category'] in ('done', 'rejected')]
    require(len(actions) == len(ends), f'Unfinished action in {name}')
    for action, end in zip(actions, ends):
        op = action['op']
        if end['category'] == 'rejected':
            require(name == STREAM_LOSS and op == end['op'] and action['rejected'] == end['error'],
                    f'Unexpected rejected action in {name}')
            continue
        require(end['op'] == op and action == {'op': op, 'data': action['data'], **end['result']},
                f'Inconsistent result for {op} in {name}')
        # Pairing screens contain a transient code, so the lab does not capture them.
        if op != 'pair':
            require(len(matches(events, 'screen', file=action.get('file'))) == 1, f'No screen for {op} in {name}')
        if op == 'approval':
            require(matches(events, 'pixels', label='approval_controls', file=action['file']),
                    f'Unchecked approval controls in {name}')
    labels = {e['label'] for e in matches(events, 'pixels') if any(a.get('file') == e['file'] for a in actions)}
    required = {'home'} if name == STREAM_LOSS else set(CROPS[name].split())
    require(required <= labels, f'Missing crops in {name} {sorted(required - labels)}')
    for event in matches(events, 'outcome'):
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
        require(events.index(reply) < events.index(ack) < events.index(result)
                and reply['transport'] == ack['transport'] and result['kind'] == req['op']
                and ack['decision'] == ('answered' if decision == 'choice' else decision),
                'Mismatched device decision and acknowledgement')
        if req['op'] == 'question':
            require(decision == 'choice' and result['session'] == req['session'] and result['answer']
                    and reply['index'] == result['index'], 'Question returned to the wrong caller or choice')
        else:
            require(decision in ('allow', 'deny', 'skip') and
                    result['decision'] == (None if decision == 'skip' else decision), 'Wrong host resolution')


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
    require(note['result']['delivered'] == 0 and matches(restart, 'action', op='reboot', data={'link': 'ble'}),
            'Missing offline dispatch or BLE-only restart')
    for group, unread in [(replay, True), (restart, False)]:
        history = matches(group, 'wire', direction='out', transport='ble', t='notify', id=ident)
        require(len(history) == 1 and history[0]['history'] and history[0]['unread'] is unread,
                'Missing or duplicate BLE history, or wrong read state')
    require(any(ident in e['ids'] for e in matches(replay, 'wire', direction='in', transport='ble', t='read')),
            'No BLE read receipt for replay')
    sent = matches(pending, 'wire', direction='out', transport='ble', t='approval')
    subscription, = matches(pending, 'gatt', state='subscribed')
    require(len(sent) == 2 and sent[0]['id'] == sent[1]['id']
            and pending.index(sent[0]) < pending.index(subscription) < pending.index(sent[1]),
            'Missing original approval on BLE reconnect')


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


def review_trace(manifest, result, events):
    board, backend = manifest['board'], manifest['backend']
    radio = virtual_ble(board, backend)
    blocked = board == 'wave' and backend == 'emu'
    require(result['hardware'] == 'not run' and result['evidence'] == 'simulator'
            and result['assertion'] == 'deterministic' and manifest['virtualBle'] is radio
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
    review_decisions(events, active)
    if radio:
        review_ble(groups)
    if backend == 'stream':
        review_stream(events)
    else:
        require(not matches(events, 'rejected'), 'Unexpected rejected operation')
    by_name = {s['name']: s for s in active}
    note, = matches(groups['completion'], 'done', op='notify')
    ident = note['result']['id']
    for name, unread in [('completion', True), ('read receipt', False)]:
        host = by_name[name]['host']
        require(host['board'] == BOARDS[board] and any(n['id'] == ident and n['unread'] is unread for n in host['inbox']),
                f'Incorrect host inbox in {name}')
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
