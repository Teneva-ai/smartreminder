#!/usr/bin/env python3
"""Build, boot and drive simulated SmartReminder boards or attach a dedicated USB test image."""
import argparse
import http.client
import json
import os
from pathlib import Path
import sys
from urllib.parse import urlsplit

from build import CACHE, PHYSICAL, PY, TARGETS, compile_board, project_for, setup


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
    if args.op in ('state', 'logs'):
        conn.request('GET', '/' + args.op, headers=headers)
    else:
        body = json.loads(args.data)
        if not isinstance(body, dict):
            raise ValueError('Expected a JSON object')
        body['op'] = args.op
        conn.request('POST', '/action', body=json.dumps(body, ensure_ascii=False).encode(), headers=headers)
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
    commands.add_parser('diagnose-ble', help='build a standalone Arduino BLE control and test for the S3 watchpoint')
    verify = commands.add_parser('verify', help='check a saved suite against its evidence and reviewed pixels')
    verify.add_argument('report', help='path to suite JSON')
    gate = verify.add_mutually_exclusive_group()
    gate.add_argument('--require-boards', action='store_true', help='require both current ordinary images with BLE')
    gate.add_argument('--require-streams', action='store_true', help='require both current USB test images')
    gate.add_argument('--require-serial', action='store_true', help='require a physical run of the current USB build')
    gate.add_argument('--require-serial-ble', action='store_true', help='require physical USB and CoreBluetooth')
    gate.add_argument('--require-radios', action='store_true', help='require both simulated BLE streaming images')
    verify.add_argument('--only', choices=TARGETS, help='strict simulator verification for one affected board')
    for name in ('build', 'serve', 'action', 'test'):
        sub = commands.add_parser(name)
        sub.add_argument('board', choices=list(TARGETS) + (['boards', 'streams', 'radios', 'all'] if name == 'test' else []),
                         help='boards runs both applications with BLE, streams tests USB, all includes controls'
                         if name == 'test' else 'board model')
        if name == 'test':
            sub.add_argument('--output', type=Path, help='new directory for only this suite and its evidence')
            sub.add_argument('--allow-blocked-s3', action='store_true',
                             help='keep the stock S3 BLE block visible but allow exit 0 if all other checks pass')
        if name != 'action':
            choices = ('emu', 'sim-hci', 'hci', 'stock-hci', 'stream', 'stream-ble') + (PHYSICAL if name != 'build' else ())
            if name != 'build':
                choices += ('release',)
            sub.add_argument('--backend', choices=choices)
        if name in ('serve', 'test'):
            sub.add_argument('--port', help='dedicated board already running the USB lab image')
            sub.add_argument('--reset-lab', action='store_true',
                             help='clear ONLY lab settings on a serial test board at startup and exit (required for test)')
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
    if args.cmd == 'diagnose-ble':
        from diagnose import run
        return run()
    if args.cmd == 'verify':
        from suite import verify
        return verify(args.report, require_boards=args.require_boards, require_streams=args.require_streams,
                      require_radios=args.require_radios, require_serial=args.require_serial,
                      require_serial_ble=args.require_serial_ble, only=args.only)
    if args.cmd == 'action':
        return remote(args)
    if args.board in ('boards', 'streams', 'radios', 'all') and args.backend:
        parser.error(f'test {args.board} selects its own profiles')
    args.backend = args.backend or 'emu'
    if args.cmd in ('test', 'serve'):
        if (args.backend in PHYSICAL) != bool(args.port) or (args.reset_lab and not args.port):
            parser.error('--port is required for serial and invalid for virtual boards')
        if args.backend == 'serial-ble' and not args.reset_lab:
            parser.error('A BLE bench requires an isolated --reset-lab session')
        if args.backend in PHYSICAL and (args.no_build or (args.cmd == 'test' and (
                not args.reset_lab or args.allow_blocked_s3))):
            parser.error('Serial test needs --reset-lab. Build flags and simulator overrides are invalid.')
    if args.cmd == 'test':
        from suite import run
        return run(args.board, args.backend, args.no_build, args.allow_blocked_s3, args.output, port=args.port)
    from device import reserve, session
    if args.cmd == 'build':
        with reserve(f'emu:{args.board}'):
            print(compile_board(args.board, project_for(args.board, args.backend), CACHE / f'build-{args.board}.log'))
    else:
        from server import serve
        with session(args.board, args.no_build, args.backend, args.port, reset_lab=args.reset_lab) as lab:
            serve(lab)


if __name__ == '__main__':
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(130)
    except (AssertionError, RuntimeError, ValueError, OSError) as exc:
        print(str(exc), file=sys.stderr)
        sys.exit(1)
