#!/usr/bin/env python3
"""Build, boot and drive SmartReminder on a virtual board."""
import argparse
import http.client
import json
import os
import sys
from urllib.parse import urlsplit

from build import CACHE, PY, ROOT, TARGETS, compile_board, project_for, setup


def remote(args):
    from server import active
    path = active(args.board)
    if not path.exists():
        raise ValueError('No local session for this board. Start lab.py serve first.')
    session = json.loads(path.read_text())
    if not args.session or args.session != session['id']:
        raise ValueError('Use --session RUN_ID from your serve process or set SR_LAB_SESSION')
    address = urlsplit(session['origin'])
    if address.hostname != '127.0.0.1':
        raise ValueError('Expected a loopback session')
    if args.op == 'url':
        print(session['origin'] + '/#' + session['token'])
        return
    conn = http.client.HTTPConnection('127.0.0.1', address.port, timeout=90)
    headers = {'Authorization': 'Bearer ' + session['token'], 'Content-Type': 'application/json'}
    if args.op == 'state':
        conn.request('GET', '/state', headers=headers)
    else:
        body = json.loads(args.data)
        if not isinstance(body, dict):
            raise ValueError('Expected a JSON object')
        body['op'] = args.op
        conn.request('POST', '/action', body=json.dumps(body), headers=headers)
    response = conn.getresponse()
    result = json.loads(response.read())
    if response.status != 200:
        raise RuntimeError(result['error'])
    if 'file' in result.get('result', {}):
        result['screenshot'] = session['directory'] + '/' + result['result']['file']
    print(json.dumps(result, ensure_ascii=False, indent=2))


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='cmd', required=True)
    commands.add_parser('setup', help='install pinned dependencies into .runtime/device-lab')
    for name in ('build', 'serve', 'action', 'test'):
        sub = commands.add_parser(name)
        sub.add_argument('board', choices=TARGETS)
        if name != 'action':
            choices = ('emu', 'hci', 'stock-hci', 'stream') + (('serial',) if name == 'serve' else ())
            sub.add_argument('--backend', default='emu', choices=choices)
        if name == 'serve':
            sub.add_argument('--port', help='dedicated board already running the USB lab image')
        if name in ('serve', 'test'):
            sub.add_argument('--no-build', action='store_true', help='use a previously built image and ELF')
        if name == 'action':
            sub.add_argument('--session', default=os.getenv('SR_LAB_SESSION'), help='run ID from serve')
            sub.add_argument('op')
            sub.add_argument('data', nargs='?', default='{}', help='JSON object')
    args = parser.parse_args()
    if args.cmd == 'setup':
        return setup()
    if not PY.exists():
        parser.error('Run lab.py setup first')
    if sys.prefix != str(PY.parents[1]):
        os.execv(PY, [str(PY), *sys.argv])
    if args.cmd == 'action':
        return remote(args)
    from device import reserve, session
    if args.cmd == 'build':
        with reserve(f'emu:{args.board}'):
            print(compile_board(args.board, project_for(args.board, args.backend), CACHE / f'build-{args.board}.log'))
    else:
        from server import serve
        port = getattr(args, 'port', None)
        if (args.backend == 'serial') != bool(port):
            parser.error('--port is required for serial and invalid for virtual boards')
        with session(args.board, args.no_build, args.backend, port) as lab:
            if args.cmd == 'serve':
                serve(lab)
            else:
                from accept import Acceptance
                Acceptance(lab).run()


if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:
        pass
    except (AssertionError, RuntimeError, ValueError, OSError) as exc:
        print(str(exc), file=sys.stderr)
        sys.exit(1)
