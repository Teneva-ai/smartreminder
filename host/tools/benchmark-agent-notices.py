"""Interleave installed notice hooks against two isolated local services."""
import argparse
from contextlib import ExitStack, closing, contextmanager
import http.client
import json
import math
from pathlib import Path
import resource
import shutil
import socket
import sqlite3
import subprocess
import tempfile
import time
from types import SimpleNamespace


# Count the actual route in the daemon. Never inspect hook payloads or credentials.
METER = """
const net = require('node:net');
const emit = net.Server.prototype.emit;
let http = 0, accepted = 0, declined = 0;
net.Server.prototype.emit = function(name, ...args) {
  if (name === 'request' && args[0].url === '/notify') http++;
  if (name === 'request' && args[0].url === '/inbox') {
    args[1].setHeader('X-Benchmark', [http, accepted, declined].join(','));
    if (args[0].headers['x-benchmark-usage']) {
      const { user, system } = process.cpuUsage();
      args[1].setHeader('X-Benchmark-Usage', [user + system, process.memoryUsage().rss].join(','));
    }
    if (args[0].headers['x-benchmark-memory'] && global.gc) {
      global.gc();
      global.gc();
      args[1].setHeader('X-Benchmark-Memory', JSON.stringify(process.memoryUsage()));
    }
    http = accepted = declined = 0;
  }
  if (name === 'connection' && typeof this.address() === 'string') {
    const socket = args[0], end = socket.end;
    socket.end = function(reply, ...rest) {
      if (reply === 'K') accepted++;
      if (reply === 'L') declined++;
      return end.call(this, reply, ...rest);
    };
  }
  return emit.call(this, name, ...args);
};
"""


def cpu():
    usage = resource.getrusage(resource.RUSAGE_CHILDREN)
    return usage.ru_utime + usage.ru_stime


def native_route(scenario):
    return not scenario.endswith(('.oversize', '.future'))


@contextmanager
def service(root, node, fast, memory=False):
    with tempfile.TemporaryDirectory(prefix='sr-stop-') as work:
        home = Path(work)
        state = home / '.agentreminder'
        state.mkdir(mode=0o700)
        host = root.resolve() / 'host/agentreminder.js'
        env = dict(HOME=work, AGENTREMINDER_HOME=str(state), AGENTREMINDER_LANG='en',
                   AGENTREMINDER_NOTICE_AUDIT='1',
                   PATH='/usr/bin:/bin', TMPDIR=work)
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0))
            port = sock.getsockname()[1]
        (state / 'config.json').write_text(json.dumps({
            'httpPort': port, 'preventIdleSleep': False,
            'usb': {'enabled': False}, 'wifi': {'enabled': False}, 'bluetooth': {'enabled': False}
        }))
        files = {'codex': home / '.codex/hooks.json', 'claude': home / '.claude/settings.json',
                 'dsh': state / 'dsh-hooks.json', 'workbuddy': home / '.workbuddy/settings.json'}
        commands = {}
        for agent, path in files.items():
            subprocess.run([node, host, 'install', agent], env=env, cwd=work,
                           check=True, stdout=subprocess.DEVNULL, timeout=10)
            if fast:
                subprocess.run([node, host, 'install', agent, '--fast-notices'], env=env, cwd=work,
                               check=True, stdout=subprocess.DEVNULL, timeout=130)
            hooks = json.loads(path.read_text())['hooks']
            for event in ('Stop', 'Notification'):
                if event in hooks:
                    commands[agent, event] = hooks[event][0]['hooks'][0]['command']
        with closing(sqlite3.connect(home / '.codex/state_5.sqlite')) as db:
            db.executescript("CREATE TABLE threads(id TEXT PRIMARY KEY, name TEXT, title TEXT, cwd TEXT);"
                             "INSERT INTO threads VALUES('codex','Demo','Generated','/tmp/demo');")
        transcript = home / 'chat.jsonl'
        transcript.write_text(json.dumps({'type': 'custom-title', 'customTitle': 'Demo'}) + '\n')
        meter = home / 'meter.cjs'
        meter.write_text(METER)
        flags = ['--expose-gc'] if memory else []
        daemon = subprocess.Popen([node, *flags, '-r', meter, host, 'daemon'], env=env, cwd=work,
                                  stdout=subprocess.DEVNULL)
        try:
            descriptor = state / 'agent-notices/session.json'
            for _ in range(250):
                if daemon.poll() is not None:
                    raise RuntimeError('Service exited early')
                if (state / 'menu-setup.token').exists() and (not fast or descriptor.exists()):
                    break
                time.sleep(0.02)
            else:
                raise RuntimeError('Service did not become ready')
            if int((state / 'daemon.pid').read_text()) != daemon.pid:
                raise RuntimeError('Service did not start')

            def snapshot():
                with closing(http.client.HTTPConnection('127.0.0.1', port, timeout=2)) as conn:
                    conn.request('GET', '/inbox', headers={'X-Benchmark-Usage': '1'})
                    response = conn.getresponse()
                    response.read()
                    return tuple(map(int, response.getheader('X-Benchmark-Usage').split(',')))

            def invoke(scenario, sample):
                agent, _, variant = scenario.partition('.')
                event = 'Notification' if variant in ('notification', 'future') else 'Stop'
                kind = 'input' if event == 'Notification' else 'done'
                marker = f'{agent}-{sample}'
                payload = dict(session_id=agent, hook_event_name=event, conversation_title='Demo', cwd='/tmp/demo')
                if event == 'Notification':
                    payload.update(notification_type='agent_needs_input', message=marker)
                else:
                    payload.update(last_assistant_message=marker)
                if variant in ('sqlite', 'transcript'):
                    del payload['conversation_title']
                    payload['transcript_path'] = str(transcript)
                if variant == 'sqlite':
                    del payload['cwd']
                if variant == 'future':
                    payload['notification_type'] = 'future_prompt'
                    kind = 'info'
                if variant in ('bounded', 'oversize'):
                    payload['padding'] = 'x' * ((256 if variant == 'bounded' else 640) * 1024)
                data = json.dumps(payload).encode()
                start_cpu = cpu()
                start = time.perf_counter_ns()
                result = subprocess.run(['/bin/sh', '-c', commands[agent, event]], cwd=work, env=env,
                                        input=data, capture_output=True, timeout=10, check=True)
                elapsed = (time.perf_counter_ns() - start) / 1e6
                used = cpu() - start_cpu
                # Check the actual inbox outside the measured interval.
                with closing(http.client.HTTPConnection('127.0.0.1', port, timeout=2)) as conn:
                    conn.request('GET', '/inbox')
                    response = conn.getresponse()
                    route = response.getheader('X-Benchmark')
                    inbox = json.load(response)
                card = inbox['notifications'][0]
                if (result.stdout or result.stderr or inbox['approvals'] or card['agent'] != agent or
                        card['kind'] != kind or
                        card['sessionId'] != agent or card['conversation'] != 'Demo' or
                        card['project'] != 'demo' or card['detail'] != marker):
                    raise RuntimeError(f'Unexpected {scenario} delivery')
                if route != ('0,1,0' if fast and native_route(scenario) else '1,0,0'):
                    raise RuntimeError(f'{scenario}: unexpected HTTP, accepted, declined counts {route}')
                return elapsed, used

            yield SimpleNamespace(invoke=invoke, snapshot=snapshot, port=port, descriptor=descriptor)
        finally:
            daemon.terminate()
            daemon.wait(timeout=5)


def retained_memory(server, use_socket, samples, http_channel):
    """Exercise the daemon directly, outside the command latency benchmark."""
    endpoint = json.loads(server.descriptor.read_text()) if use_socket else None
    readings = []
    count = 0
    for target in sorted({0, samples, *(n for n in (1000, 5000, 20000) if n < samples)}):
        for i in range(count, target):
            agent = ('codex', 'claude', 'dsh', 'workbuddy')[i % 4]
            fields = dict(agent=agent, sessionId=f'test-{i}', project='demo')
            if use_socket:
                frame = dict(**fields, v=1, token=endpoint['token'], event='stop', name='Demo', preview='Done')
                with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as sock:
                    sock.settimeout(3)
                    sock.connect(endpoint['socket'])
                    sock.sendall(json.dumps(frame).encode() + b'\n')
                    if sock.recv(1) != b'K':
                        raise RuntimeError('Missing acknowledgement')
            else:
                info = dict(**fields, kind='done', title='Task complete', conversation='Demo', detail='Done')
                # Keep a single loopback connection for the synthetic burst.
                # Fresh connections at this rate would exhaust the local ports.
                http_channel.request('POST', '/notify', json.dumps(dict(background=True, info=info)))
                response = http_channel.getresponse()
                if response.status != 202 or json.load(response).get('accepted') is not True:
                    raise RuntimeError('HTTP notification rejected')
        with closing(http.client.HTTPConnection('127.0.0.1', server.port, timeout=3)) as conn:
            conn.request('GET', '/inbox', headers={'X-Benchmark-Memory': '1'})
            response = conn.getresponse()
            inbox = json.load(response)
            cards = inbox['notifications']
            expected = {f'test-{i}' for i in range(max(0, target - 100), target)}
            if (inbox['approvals'] or len(cards) != len(expected)
                    or {card['sessionId'] for card in cards} != expected):
                raise RuntimeError('Unexpected inbox retention')
            route = f'0,{target-count},0' if use_socket else f'{target-count},0,0'
            if response.getheader('X-Benchmark') != route:
                raise RuntimeError('Unexpected route counts')
            readings.append(dict(count=target, cards=len(cards), **json.loads(response.getheader('X-Benchmark-Memory'))))
        count = target
    return readings


def compare(args):
    node = shutil.which('node')
    version = subprocess.check_output([node, '-v'], text=True).strip()
    if args.memory:
        readings = {}
        for name, root, fast in [('before_http', args.before, False), ('after_http', args.after, args.fast),
                                 ('after_socket', args.after, True)]:
            if name == 'after_socket' and not args.fast:
                continue
            with service(root, node, fast, memory=True) as server:
                with closing(http.client.HTTPConnection('127.0.0.1', server.port, timeout=3)) as channel:
                    readings[name] = retained_memory(server, name == 'after_socket', args.samples, channel)
        return dict(node=version, samples=args.samples, memory=readings)
    times = {}
    with ExitStack() as stack:
        services = [stack.enter_context(service(args.before, node, False)),
                    stack.enter_context(service(args.after, node, args.fast))]
        scenarios = ['codex', 'claude', 'dsh', 'workbuddy']
        if args.matrix:
            scenarios += ['claude.notification', 'dsh.notification', 'codex.sqlite', 'claude.transcript']
        if args.limits:
            scenarios = ['claude.small', 'claude.bounded', 'claude.oversize', 'dsh.future']
        for agent in scenarios:
            samples = [[], []]
            usage = [0., 0.]
            for sample in range(-args.warmup, args.samples):
                if sample == 0:
                    start = [s.snapshot()[0] for s in services]
                for index in (sample % 2, 1 - sample % 2):
                    elapsed, used = services[index].invoke(agent, sample)
                    if sample >= 0:
                        samples[index].append(elapsed)
                        usage[index] += used
            times[agent] = {
                label: {f'p{p}': round(sorted(values)[math.ceil(len(values) * p / 100) - 1], 3)
                        for p in [50, 95, 99]}
                for label, values in zip(('before', 'after'), samples)
            }
            times[agent]['child_cpu_ms_per_call'] = [round(u * 1000 / args.samples, 3) for u in usage]
            end = [s.snapshot() for s in services]
            # The daemon also answers the verification request for each sample.
            times[agent]['daemon_cpu_with_inbox_ms_per_call'] = [
                round((cpu_us - initial) / 1000 / args.samples, 3)
                for initial, (cpu_us, _) in zip(start, end)]
            times[agent]['daemon_rss_bytes'] = [rss for _, rss in end]
            times[agent]['after_route'] = 'socket' if args.fast and native_route(agent) else 'http'
            times[agent]['after_faster'] = sum(b < a for a, b in zip(*samples))
    return dict(node=version, samples=args.samples, warmup=args.warmup,
                after_route='mixed' if args.limits and args.fast else 'socket' if args.fast else 'http',
                **{'notice_ms' if args.matrix or args.limits else 'stop_ms': times})


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--before', type=Path, required=True)
    parser.add_argument('--after', type=Path, default=Path(__file__).resolve().parents[2])
    parser.add_argument('--samples', type=int, default=500)
    parser.add_argument('--warmup', type=int, default=20)
    parser.add_argument('--fast', action='store_true', help='enable and require the candidate macOS notice launcher')
    cases = parser.add_mutually_exclusive_group()
    cases.add_argument('--matrix', action='store_true', help='include input notifications and title lookup')
    cases.add_argument('--limits', action='store_true', help='compare small, 256 KiB, 640 KiB and unknown events')
    cases.add_argument('--memory', action='store_true', help='sample daemon memory after GC, without launching hooks')
    options = parser.parse_args()
    if options.samples < 1 or options.warmup < 0:
        parser.error('Expected positive samples and nonnegative warmup')
    print(json.dumps(compare(options)))
