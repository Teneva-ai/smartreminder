"""Check consecutive full refreshes on a named test board. No flashing, enrollment or reset."""
import argparse
import os

from build import BOARDS, CACHE
from device import save_json, session


def measure(lab, count):
    dev = lab.device
    screen = dev.screen
    times = []
    with lab.actions, lab.exchange:
        identity = screen.cookie
        for index in range(count):
            lab.heartbeat()
            with screen.lock:
                if not identity or not screen.valid or screen.error or identity != screen.cookie:
                    raise RuntimeError('Unhealthy USB stream before full refresh')
                before = screen.strips
            start = dev.ms
            dev.sync()
            lab.check()
            with screen.lock:
                if (not screen.valid or screen.error or identity != screen.cookie
                        or screen.full_strip is None or screen.full_strip <= before):
                    raise RuntimeError('Missing fresh full USB scan on the same boot')
                times.append(dev.ms - start)
                lab.log('usb-probe', index=index + 1, fullStrip=screen.full_strip, durationMs=times[-1])
    return times


if __name__ == '__main__':
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('board', choices=BOARDS)
    parser.add_argument('--port', required=True)
    parser.add_argument('--count', type=int, default=120)
    args = parser.parse_args()
    if not 1 <= args.count <= 1000:
        parser.error('Choose 1 to 1000 full refreshes')
    with session(args.board, True, 'serial', args.port, runs=CACHE / 'drills') as lab:
        durations = measure(lab, args.count)
    save_json(lab.dest / 'refreshes.json', dict(board=args.board, physical=True, durationMs=durations))
    print(f'{args.board} verified {len(durations)} consecutive full USB refreshes, '
          f'{min(durations)}–{max(durations)} ms')
