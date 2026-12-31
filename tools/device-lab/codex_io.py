"""Private stdio client for an installed, authenticated Codex. No device fixtures."""
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import sys
import time


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def receive(folder, raw):
    """Codex's native notify callback. Never persist prompts, credentials or other turns."""
    data = json.loads(raw)
    thread, turn = data['thread-id'], data['turn-id']
    require(data['type'] == 'agent-turn-complete' and re.fullmatch('[a-f0-9-]{36}', turn)
            and re.fullmatch('[a-f0-9-]{36}', thread), 'Unexpected Codex completion')
    output = Path(folder) / turn
    with output.open('x') as f:
        json.dump(dict(thread=thread, turn=turn, cwd=data['cwd'], text=data['last-assistant-message']), f)
    output.rename(output.with_suffix('.json'))


if __name__ == '__main__':
    os.umask(0o077)
    receive(*sys.argv[1:])
    sys.exit(0)


from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, HTTPServer
import queue
import threading

from build import ROOT

PROXY = ROOT / 'host/codex-approval-proxy.js'
HOOK = ROOT / 'host/agentreminder.js'
DESKTOP = ROOT / 'host/voice-desktop.js'


class Relay(BaseHTTPRequestHandler):
    """Only three operations, no network path to a gesture, RPC response or programmer."""
    def setup(self):
        super().setup()
        self.connection.settimeout(4)

    def log_message(self, *args):
        pass

    def reply(self, code, result):
        data = json.dumps(result).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def allowed(self):
        return not self.headers.get('Origin') and self.headers.get('Host') == '127.0.0.1:' + str(self.server.server_port)

    def do_GET(self):
        if self.allowed() and self.path == '/status':
            return self.reply(200, dict(pid=os.getpid(), pending=[]))
        self.reply(403, {})

    def do_POST(self):
        if not self.allowed() or self.path not in ('/notify', '/approval', '/interaction'):
            return self.reply(403, {})
        if self.path == '/interaction' and self.headers.get('X-AgentReminder-Setup') != self.server.token:
            return self.reply(403, {})
        try:
            length = int(self.headers['Content-Length'])
            require(0 < length <= 16384, 'Request size')
            info = json.loads(self.rfile.read(length))['info']
            require(info['sessionId'] == self.server.thread and info['agent'] == 'codex', 'Wrong test thread')
        except (TypeError, KeyError, ValueError, RuntimeError):
            return self.reply(400, {})
        response = queue.Queue()
        self.server.cards.put((self.path, info, response))
        end = time.monotonic() + 80
        while not self.server.stopping.is_set() and time.monotonic() < end:
            try:
                return self.reply(200, response.get(timeout=.25))
            except queue.Empty:
                pass
        self.reply(408, {})


def pipe(process, messages):
    try:
        for line in process.stdout:
            messages.put(json.loads(line))
    finally:
        messages.put(None)


def remaining(deadline):
    timeout = deadline - time.monotonic()
    require(timeout > 0, 'Codex deadline exceeded')
    return timeout


class Client:
    def __init__(self, folder):
        self.cwd = folder / 'DeviceLab'
        self.cwd.mkdir()
        self.home = folder / 'private-proxy'
        self.home.mkdir()
        self.notices = folder / 'notices'
        self.notices.mkdir()
        self.env = {k: os.environ[k] for k in ('PATH', 'LANG', 'HOME', 'TMPDIR', 'USER', 'LOGNAME', 'CODEX_HOME')
                    if k in os.environ}
        cli = shutil.which('codex')
        require(cli and Path(cli).is_absolute(), 'Install and sign in to Codex first')
        self.env.update(AGENTREMINDER_CODEX_REAL_CLI=cli, AGENTREMINDER_HOME=str(self.home),
                        AGENTREMINDER_CODEX_DUAL_APPROVAL='1', AGENTREMINDER_LANG='en')
        self.version = subprocess.check_output([cli, '--version'], env=self.env, text=True, timeout=10).strip()
        self.messages = queue.Queue()
        self.thread = self.active = None
        self.seq = 0

    @contextmanager
    def open(self):
        with HTTPServer(('127.0.0.1', 0), Relay) as server:
            self.server = server
            server.stopping = threading.Event()
            server.cards, server.thread = queue.Queue(), None
            server.token = secrets.token_hex(32)
            (self.home / 'menu-setup.token').write_text(server.token)
            # A lost relay must never cause ensureDaemon() to start a device scanner.
            (self.home / 'firmware-update.pid').write_text(str(os.getpid()))
            config = dict(httpPort=server.server_port, approvalTimeoutSec=90, notify=dict(stop=True),
                          **{name: dict(enabled=False) for name in ('usb', 'bluetooth', 'wifi')})
            (self.home / 'config.json').write_text(json.dumps(config))
            threading.Thread(target=server.serve_forever, daemon=True).start()
            notify = [sys.executable, str(Path(__file__).resolve()), str(self.notices)]
            cmd = ['node', PROXY, 'app-server', '--disable', 'hooks', '--enable', 'default_mode_request_user_input',
                   '-c', 'notify=' + json.dumps(notify), '-c', 'shell_environment_policy.inherit="none"',
                   '-c', 'web_search="disabled"']
            try:
                self.process = subprocess.Popen(cmd, env=self.env, cwd=self.cwd, stdin=subprocess.PIPE,
                                                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
                threading.Thread(target=pipe, args=(self.process, self.messages), daemon=True).start()
                try:
                    self.initialize()
                    yield self
                    self.rpc('thread/archive', threadId=self.thread)
                    self.thread = None
                finally:
                    server.stopping.set()
                    if self.thread:
                        self.cancel()
                    self.process.stdin.close()
                    try:
                        self.process.wait(5)
                    except subprocess.TimeoutExpired:
                        self.process.terminate()
                        self.process.wait(5)
                    self.process.stdout.close()
            finally:
                server.stopping.set()
                server.shutdown()

    def cancel(self):
        """Cancel and archive only the disposable thread created by this process."""
        try:
            if self.active:
                self.send('turn/interrupt', dict(threadId=self.thread, turnId=self.active), 'stop-test')
                deadline = time.monotonic() + 6
                while True:
                    msg = self.next(deadline)
                    if msg.get('method') == 'turn/completed' or msg.get('id') == 'stop-test':
                        break
            self.send('thread/archive', dict(threadId=self.thread), 'archive-test')
            deadline = time.monotonic() + 8
            while self.next(deadline).get('id') != 'archive-test':
                pass
        except (RuntimeError, OSError):
            print('Could not verify archive of the interrupted test conversation.', file=sys.stderr)

    def send(self, method, params, ident=None):
        # The proxy is the only writer of RPC responses. This client can start
        # just one thread, and can neither resume nor fork a conversation.
        require(method in ('initialize', 'initialized', 'thread/start', 'thread/read', 'thread/archive', 'thread/name/set',
                           'turn/start', 'turn/interrupt'), 'Unexpected client method')
        if method == 'thread/start':
            require(not self.thread, 'Second conversation refused')
        if method in ('turn/start', 'turn/interrupt', 'thread/read', 'thread/archive', 'thread/name/set'):
            require(self.thread and params['threadId'] == self.thread, 'Wrong conversation')
        frame = dict(method=method, params=params)
        if ident:
            frame['id'] = ident
        self.process.stdin.write(json.dumps(frame) + '\n')
        self.process.stdin.flush()

    def next(self, deadline):
        try:
            msg = self.messages.get(timeout=remaining(deadline))
        except queue.Empty as exc:
            raise RuntimeError('Codex event timed out') from exc
        require(msg is not None and 'error' not in msg, 'Codex exited or rejected RPC')
        if self.thread and 'threadId' in msg.get('params', {}):
            require(msg['params']['threadId'] == self.thread, 'Another thread emitted an event')
        return msg

    def rpc(self, method, **params):
        self.seq += 1
        ident = f'lab-{self.seq}'
        self.send(method, params, ident)
        end = time.monotonic() + 45
        while True:
            msg = self.next(end)
            if msg.get('id') == ident and 'result' in msg:
                return msg['result']
            require('id' not in msg and msg.get('method') not in ('item/started', 'turn/started', 'turn/completed'),
                    f'Unexpected request or turn while waiting for {method}')

    def initialize(self):
        self.rpc('initialize', clientInfo=dict(name='smartreminder_lab', version='1'),
                 capabilities=dict(experimentalApi=True))
        self.send('initialized', {})
        r = self.rpc('thread/start', cwd=str(self.cwd), approvalPolicy='untrusted', approvalsReviewer='user',
                     sandbox='read-only', ephemeral=False, developerInstructions=(
                         'This is a controlled SmartReminder acceptance test. Follow the exact request. '
                         'No external tools, other commands, private data, file changes or delegation.'))
        self.thread = self.server.thread = r['thread']['id']
        self.model = r['model']
        require(r['approvalPolicy'] == 'untrusted' and r['approvalsReviewer'] == 'user'
                and r['sandbox']['type'] == 'readOnly' and r['thread']['cwd'] == str(self.cwd)
                and not r['thread'].get('forkedFromId'), 'Unexpected test thread configuration')
        self.rpc('thread/name/set', threadId=self.thread, name='SmartReminder Lab')

    def notice(self, turn, expected):
        path = self.notices / (turn + '.json')
        deadline = time.monotonic() + 10
        while not path.exists():
            remaining(deadline)
            time.sleep(.05)
        data = json.loads(path.read_text())
        require(data == dict(thread=self.thread, turn=turn, cwd=str(self.cwd), text=expected),
                'Completion callback did not match the original assistant message')
        return data

    def hook(self, event):
        # Translate only the envelope of a real agent-turn-complete event.
        # Use the checked-out production CLI without registering a global hook.
        body = dict(session_id=event['thread'], turn_id=event['turn'], cwd=event['cwd'],
                    last_assistant_message=event['text'], hook_event_name='Stop')
        child = subprocess.Popen(['node', HOOK, 'hook', '--agent', 'codex', '--event', 'stop'],
                                 stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, cwd=self.cwd, env=self.env)
        child.stdin.write(json.dumps(body).encode())
        child.stdin.close()
        return child

    @contextmanager
    def card(self, route):
        try:
            actual, info, response = self.server.cards.get(timeout=12)
        except queue.Empty as exc:
            raise RuntimeError('Missing SmartReminder request ' + route) from exc
        try:
            require(actual == route and info.get('sessionId') == self.thread, 'Wrong card or owner')
            yield info, response
        except BaseException:
            response.put({'decision': None})
            raise

    def follow_up(self, last, text):
        # This is an explicit lab text reply, never a production auto-reply to read.
        script = """const {submitDesktop} = require(process.argv[1]);
        const msg = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
        submitDesktop({...msg, valid: () => true, accepted: id => console.log(id)})
          .catch(e => {console.error(e.message); process.exitCode = 1;});"""
        payload = dict(threadId=self.thread, model=self.model, lastTurn=last, text=text)
        return subprocess.check_output(['node', '-e', script, DESKTOP], input=json.dumps(payload), env=self.env,
                                       cwd=self.cwd, text=True, timeout=18).strip()
