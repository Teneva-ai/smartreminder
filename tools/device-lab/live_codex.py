"""Opt-in, local-only acceptance against real Codex. Never uploads or flashes."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import secrets
import tempfile
import time

from PIL import Image
from accept import Acceptance, notification_state, silent_bench
from build import HERE, TARGETS, current_stream, sha, source_digest
from codex_io import Client, require
from device import reserve, save_json, session

APPROVE = 'item/commandExecution/requestApproval'
QUESTION = 'item/tool/requestUserInput'
COLORS = ['Amber', 'Cobalt', 'Jade']
PROMPT = 'Which color?'
COMMANDS = {'allow': './receipt', 'deny': './decline'}


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def check_image(lab):
    """Both backends use prebuilt firmware. Never accept a stale virtual image."""
    manifest = json.loads((lab.dest / 'manifest.json').read_text())
    sources = source_digest()
    files = current_stream(lab.build, sources)
    require(manifest.get('silentCues') is True and manifest['sources'] == sources and files == manifest['artifacts']
            and files['app'] == manifest['firmware'] == lab.firmware,
            'Running image or lab sources changed. Repeat the firmware checks.')


def sampled_reply(events, kind, ident, transport):
    """A person can press a real control while the lab is still rendering a card."""
    trace = []
    for event in events:
        category = event['category']
        if category in ('action', 'done'):
            trace.append((category, event['op']))
        elif category == 'contact':
            if not event['samples'] or not 0 < event['durationMs'] < 500:
                return False
            trace.append('sample')
        elif category == 'wire' and event['direction'] == 'in' and event['t'] in ('decision', 'read'):
            if event['t'] != kind or event['transport'] != transport:
                return False
            if (event.get('ids') if kind == 'read' else [event.get('id')]) != [ident]:
                return False
            trace.append('reply')
    return trace == [('action', 'tap'), 'sample', 'reply', ('done', 'tap')]


def validate_request(msg, thread, turn, cwd, task):
    p = msg['params']
    require(p['threadId'] == thread and p['turnId'] == turn and p['itemId']
            and type(msg.get('id')) in (str, int), 'Wrong owner or missing native request')
    if task == 'question':
        require(msg['method'] == QUESTION and p.get('isBlocking') is True and not p.get('autoResolutionMs')
                and len(p['questions']) == 1, 'Expected a blocking question without a default')
        q = p['questions'][0]
        require(q['id'] == 'color' and q['question'] == PROMPT and not q.get('isSecret') and not q.get('multiSelect')
                and [o['label'] for o in q['options']] == COLORS, 'Unexpected question or options')
    else:
        require(task in COMMANDS and msg['method'] == APPROVE and p['cwd'] == str(cwd)
                and p['command'] == f'/bin/zsh -c {COMMANDS[task]}'
                and not any(p.get(k) for k in ('additionalPermissions', 'networkApprovalContext',
                                               'proposedNetworkPolicyAmendments'))
                and isinstance(p.get('availableDecisions'), list) and 'accept' in p['availableDecisions']
                and any(x in p['availableDecisions'] for x in ('decline', 'cancel')),
                'Only the exact lab executable and one-time decisions are eligible')


def validate_turn(t, thread, previous, turn, prompt, expected, *, cancelled=False):
    require(t['id'] == thread and not t.get('forkedFromId') and t['status']['type'] == 'idle'
            and [r['id'] for r in t['turns']] == previous + [turn] and turn not in previous,
            'Conversation changed or the original turn did not finish')
    last = t['turns'][-1]
    items = last['items']
    users = [it for it in items if it['type'] == 'userMessage']
    require(len(users) == 1 and [item.get('text') for item in users[0]['content']] == [prompt],
            'Unexpected original conversation input')
    if cancelled:
        require(last['status'] == 'interrupted', 'Expected a cancelled turn in the original conversation')
        return
    require(last['status'] == 'completed' and items[-1]['type'] == 'agentMessage' and items[-1]['text'].strip() == expected,
            'Unexpected original conversation transcript')


class Live(Acceptance):
    def __init__(self, lab, client):
        super().__init__(lab)
        self.client = client
        self.turns, self.ids = [], set()
        self.regions.update(json.loads((HERE / 'codex-screens.json').read_text())[lab.board])
        if 'live agent conversations' in self.result['unchecked']:
            self.result['unchecked'].remove('live agent conversations')
        self.result['unchecked'] += ['global hook registration', 'production daemon HTTP handlers',
                                      'automatic reply on read (no such feature)', 'microphone']
        self.result.update(codex=client.version, model=client.model, threadSha256=digest(client.thread),
                           turns=self.turns)

    def ble(self):
        s = self.lab.state
        self.check(self.lab.device.screen.ble_only and s['links'] == s['connected'] == ['ble']
                   and not s['usbVerified'] and not s['wifi'], 'Authenticated BLE is the only business link')

    def answer(self, key, ident, kind='decision', transport='ble'):
        with self.lab.event_lock:
            anchor = self.lab.events[-1]
        self.key(key)
        with self.lab.event_lock:
            recent = list(self.lab.events)
        start = next((i + 1 for i, e in enumerate(recent) if e is anchor), None)
        self.check(start is not None and sampled_reply(recent[start:], kind, ident, transport),
                   'Exactly one reply followed the sampled short press during this tap')

    def display(self, route, info):
        self.ble()
        lab = self.lab
        with lab.exchange:
            lab.heartbeat()
            before = lab.last_frame
            data = lab.request('codex-card', thread=self.client.thread, route=route, info=info)
            lab.finish_ble_write()
            lab.device.advance(1300 if route == '/notify' else 2100)
            if self.physical and lab.board == 'passport' and route == '/notify':
                lab.until(lambda: lab.last_frame is not before, 'Passport redraw', 3000)
                pause = lab.last_frame['ms'] + 220 - lab.device.ms
                if pause > 0:
                    lab.device.advance(pause)
        self.do('capture', name='codex-card')
        ident = data['id']
        self.case_data['card'] = ident
        kind = 'notify' if route == '/notify' else 'approval'
        self.check(ident not in self.ids and len(self.wire('out', kind, ident, 'ble')) == 1
                   and not self.wire('out', kind, ident), 'Unique Codex card dispatched only over BLE')
        self.ids.add(ident)
        return ident

    def receipt(self, event):
        child = self.client.hook(event)
        try:
            with self.client.card('/notify') as (info, response):
                self.check(info.get('kind') == 'done' and info.get('detail') == event['text'],
                           'Production Stop handler preserved the real completion text')
                response.put(dict(accepted=True))
                ident = self.display('/notify', info)
        finally:
            require(child.wait(6) == 0, 'Stop handler failed')
        self.screen('completion_controls')
        self.screen('ready')
        if self.physical:
            self.check(silent_bench(list(self.lab.events)), 'Real notification reached the silent cue path')
        with Image.open(self.lab.dest / self.file) as image:
            self.check(notification_state(self.lab.board, 'completion', image)[1], 'New notification badge')
        self.check(self.lab.state['inbox'][0]['id'] == ident and self.lab.state['inbox'][0]['unread']
                   and not self.wire('in', 'read', ident, 'ble'), 'Completion unread before opening')
        self.answer(1, ident, 'read')
        self.screen('detail_controls')
        self.check(len(self.wire('in', 'read', ident, 'ble')) == 1 and self.wire('out', 'read', ident, 'ble')
                   and not self.lab.state['inbox'][0]['unread'], 'Device read and Hub acknowledged the same card')
        with self.lab.exchange:
            owner = self.lab.request('codex-read-owner', id=ident)['thread']
        self.check(owner == self.client.thread, 'The read Hub record points back to this thread')
        return ident

    def decide(self, msg, task, turn):
        c = self.client
        validate_request(msg, c.thread, turn, c.cwd, task)
        p = msg['params']
        route = '/interaction' if task == 'question' else '/approval'
        self.case_data.update(nativeId=msg['id'], method=msg['method'], itemSha256=digest(p['itemId']))
        with c.card(route) as (info, response):
            if task == 'question':
                expected = [o['label'] + ('\n' + o['description'] if o.get('description') else '')
                            for o in p['questions'][0]['options']]
                self.check(info['question'] == PROMPT and info['questionOptions'] == expected,
                           'Proxy kept all three actual choices in order')
            else:
                self.check(p['command'] in (info.get('detail'), info.get('reason')),
                           'Approval card matches the sole permitted command')
            ident = self.display(route, info)
            self.pending(ident)
            if task == 'question':
                self.screen('question_controls')
                self.screen('question')
                self.check(self.wire('out', 'approval', ident, 'ble', choices=3), 'Picker sent over BLE')
                self.key(1)
                self.screen('picker_controls')
                self.screen(COLORS[0])
                for i in range(1, self.index + 1):
                    self.key(2)
                    self.screen('picker_controls')
                    self.screen(COLORS[i])
                self.pending(ident)
                self.answer(1, ident)
                outcome = self.decision(ident, 'choice', 'ble', index=self.index)
                self.check(outcome.get('index') == self.index, 'Hub returned the device choice')
            else:
                self.screen('approval_controls')
                self.screen(task)
                self.check(self.command.read_bytes() == self.script and not self.command.is_symlink(),
                           'Unchanged read-only command still waiting for decision')
                self.answer(1 if task == 'allow' else 0, ident)
                outcome = self.decision(ident, task, 'ble')
                self.check(outcome.get('decision') == task, 'Hub returned the device decision')
            self.ble()
            # Only the actual Hub promise can resolve the production proxy request.
            response.put({k: outcome[k] for k in ('decision', 'index') if k in outcome})

    def run_turn(self, task, prompt, expected, *, follow=False):
        c = self.client
        if follow:
            turn = c.follow_up(self.turns[-1], prompt)
        else:
            mode = dict(mode='default', settings=dict(model=c.model, reasoning_effort='low')) if task in COMMANDS else None
            if task == 'question':
                mode = dict(mode='plan', settings=dict(model=c.model, reasoning_effort='low',
                            developer_instructions='You are in an interactive choice test. Discover the '
                            'request_user_input tool via tool_search if necessary. Use it to collect the one '
                            'required answer. Do not delegate or access external resources.'))
            result = c.rpc('turn/start', threadId=c.thread, approvalPolicy='untrusted', approvalsReviewer='user',
                           input=[dict(type='text', text=prompt, text_elements=[])], effort='low',
                           collaborationMode=mode)
            turn = result['turn']['id']
        c.active = turn
        deadline = time.monotonic() + 110
        requested = resolved = started = cancelled = False
        req = command = final = None
        while True:
            msg = c.next(deadline)
            method, p = msg.get('method'), msg.get('params', {})
            if 'id' in msg:
                self.lab.log('native', method=method, request=msg['id'], turn=turn, blocking=p.get('isBlocking'),
                             timeout=p.get('autoResolutionMs'), choices=[
                                 x if isinstance(x, str) else 'structured' for x in p.get('availableDecisions', [])])
                require(started and not requested and task in (*COMMANDS, 'question'), 'Unexpected native request')
                self.decide(msg, task, turn)
                req, requested = msg, True
                # Codex can offer cancel instead of decline. A cancellation must
                # interrupt just this turn, followed by a question in this thread.
                cancelled = task == 'deny' and 'decline' not in p['availableDecisions']
            elif method == 'serverRequest/resolved':
                self.check(requested and not resolved and p['threadId'] == c.thread and p['requestId'] == req['id'],
                           'Codex resolved exactly the original request')
                self.lab.log('native-resolved', request=p['requestId'], turn=turn, threadSha256=digest(p['threadId']))
                resolved = True
            elif method in ('turn/started', 'turn/completed'):
                self.check(p['threadId'] == c.thread and p['turn']['id'] == turn, method + ' belongs to this turn')
                if method == 'turn/completed':
                    c.active = None
                    self.lab.log('native-turn', task=task, turn=turn, threadSha256=digest(p['threadId']),
                                 status=p['turn']['status'], resolved=resolved)
                    status = 'interrupted' if cancelled else 'completed'
                    self.check(started and p['turn']['status'] == status, 'Expected turn status: ' + status)
                    break
                require(not started, 'Duplicate turn')
                started = True
            elif method in ('item/started', 'item/completed'):
                it = p['item']
                require(started and p['threadId'] == c.thread and p['turnId'] == turn,
                        'Item on a different turn')
                if it['type'] == 'commandExecution':
                    require(task in COMMANDS and command is None, 'Unexpected command')
                    if method == 'item/completed':
                        self.lab.log('native-command', turn=turn, itemSha256=digest(it['id']),
                                     status=it['status'], exit=it.get('exitCode'),
                                     outputSha256=digest((it.get('aggregatedOutput') or '').strip()))
                        require(requested and it['id'] == req['params']['itemId'], 'Wrong command item')
                        command = it
                if method == 'item/completed' and it['type'] == 'agentMessage':
                    self.lab.log('native-message', phase=it.get('phase'), questions=bool(it.get('questions')))
                    final = it['text'].strip()
        if task in (*COMMANDS, 'question'):
            self.check(requested and resolved, 'No desktop or timeout fallback')
        if task in COMMANDS:
            self.check(command and command['command'] == req['params']['command'], 'Command completed on same item')
            if task == 'allow':
                self.check(command['status'] == 'completed' and command['exitCode'] == 0
                           and command['aggregatedOutput'].strip() == expected,
                           'Approved process ran and returned the undisclosed receipt')
            else:
                self.check(command['status'] == 'declined' and command.get('exitCode') is None
                           and self.denied_token not in (command.get('aggregatedOutput') or ''),
                           'Rejected command did not execute')
        if not cancelled:
            self.check(final == expected, 'Codex continued with the expected final response')
        event = None if cancelled else c.notice(turn, expected)
        t = c.rpc('thread/read', threadId=c.thread, includeTurns=True)['thread']
        validate_turn(t, c.thread, self.turns, turn, prompt, expected, cancelled=cancelled)
        self.check(t['model'] == c.model, 'Original conversation contains the exact prompt and expected outcome')
        self.lab.log('thread-read', threadSha256=digest(t['id']), turn=t['turns'][-1]['id'],
                     count=len(t['turns']), responseSha256=None if cancelled else digest(final))
        self.turns.append(turn)
        self.case_data.update(turn=turn, statusInCodex=status, responseSha256=None if cancelled else digest(expected))
        return event

    def scenarios(self):
        with self.case('Isolated enrollment'):
            ident = self.do('pair')['id']
            self.answer(1, ident, transport='usb')
            self.check(self.decision(ident, 'allow').get('saved') and self.lab.state['usbVerified'],
                       'Fresh two-way USB enrollment')
            self.do('ble')
            self.ble()

        with self.case('Completion and read'):
            token = 'READY_' + secrets.token_hex(4)
            event = self.run_turn('completion', f'Reply with exactly {token}. No tools.', token)
            ident = self.receipt(event)

        with self.case('Explicit desktop reply after device read'):
            token = 'READ_' + ident.split('-')[0]
            self.run_turn('reply', f'The device read that task. Reply with exactly {token}. No tools.', token,
                          follow=True)

        with self.case('Blocking question'):
            self.index = secrets.choice([1, 2])
            self.case_data['choice'] = COLORS[self.index]
            prompt = ('Use tool_search to find request_user_input if it is deferred. Use that tool exactly once '
                      'with id color, header "Color", question "Which color?", '
                      'options Amber, Cobalt, Jade, in that order, descriptions "First", "Second", "Third". '
                      'Use the blocking (synchronous) version. Wait for my response. Reply only with the selected '
                      'color, unchanged. Do not ask in text, guess, or choose for me.')
            self.run_turn('question', prompt, COLORS[self.index])

        for task, executable in COMMANDS.items():
            with self.case('Command ' + task):
                token = secrets.token_hex(8)
                if task == 'deny':
                    self.denied_token = token
                self.command = self.client.cwd / executable
                self.script = f'#!/bin/sh\necho {token}\n'.encode()
                self.command.write_bytes(self.script)
                self.command.chmod(0o500)
                prompt = (f'Use exec_command exactly once with cmd "{executable}", login false. '
                          'This local read-only test script only prints a random receipt. '
                          'Do not inspect the file. No other tools. If approved, reply with only the printed receipt. '
                          'If denied, reply exactly DENIED and do not retry.')
                self.run_turn(task, prompt, token if task == 'allow' else 'DENIED')

        with self.case('Continue after rejection'):
            self.run_turn('resume', 'What color did I choose earlier? Reply only with that exact label. No tools.',
                          COLORS[self.index])
        self.ble()
        require(self.client.server.cards.empty() and not self.lab.state['pending'], 'Unresolved request')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('board', choices=TARGETS)
    parser.add_argument('--backend', required=True, choices=('stream-ble', 'serial-ble'))
    parser.add_argument('--port')
    parser.add_argument('--reset-lab', action='store_true')
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    physical = args.backend == 'serial-ble'
    if os.getenv('CI') or not (physical == bool(args.port) == args.reset_lab):
        parser.error('Local only. Use --reset-lab and --port exclusively on an authorized serial-ble bench.')
    os.umask(0o077)
    args.output.mkdir(mode=0o700, parents=True)
    with reserve('live-codex'), tempfile.TemporaryDirectory(prefix='sr-codex-', dir='/private/tmp') as tmp:
        client = Client(Path(tmp))
        with client.open(), session(args.board, True, args.backend, args.port, runs=args.output,
                                    name='device', reset_lab=physical) as lab:
            check_image(lab)
            result = Live(lab, client).run()
            check_image(lab)
        if physical:
            trace = (lab.dest / 'events.jsonl').read_text().splitlines()
            require(silent_bench(map(json.loads, trace)), 'Unexpected sound or volume activity')
        result.update(archived=True, baseline=sha(HERE / 'codex-screens.json'),
                      files={p.name: sha(p) for p in sorted(lab.dest.iterdir()) if p.is_file()})
        save_json(args.output / 'live.json', result)
        print('PASS  Original thread verified and archived', flush=True)


if __name__ == '__main__':
    main()
