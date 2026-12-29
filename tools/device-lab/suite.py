"""Run independent simulated profiles. A known blocker never hides a new failure."""
from collections import Counter
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import sys

from PIL import Image

from accept import Acceptance
from build import CACHE, HERE, sha
from device import run_name, save_json, session, stamp
from report import write_report

BOARDS = [('passport', 'emu'), ('wave', 'sim-hci')]
PROFILES = BOARDS + [('wave', 'emu'), ('wave', 'hci'), ('passport', 'stream'), ('wave', 'stream'),
                     ('passport', 'release'), ('wave', 'release')]


def review_overlay(manifest, events):
    """Require one declared virtual overlay per assisted start, and none elsewhere."""
    assisted = manifest['backend'] == 'sim-hci'
    overlays = [e for e in events if e['category'] == 's3-overlay']
    cycles = [e for e in events if e['category'] == 'power-cycle']
    if not assisted:
        if overlays or cycles or manifest.get('s3Assist'):
            raise AssertionError('Unexpected S3 virtual overlay')
        return
    from s3 import ASSIST
    boots = [e for e in events if e['category'] == 'power-on']
    restarts = sum(e['category'] == 'done' and e['op'] == 'reboot' for e in events)
    if (manifest['board'] != 'wave' or manifest.get('s3Assist') != ASSIST
            or not manifest['virtualBle'] or manifest['btDisabledInVirtualNvs']
            or not restarts or len(cycles) != restarts or not boots or len(overlays) != len(boots) + restarts
            or any(e['category'] in ('chip-reset', 'panic', 'failure') for e in events)
            or any(not e['outsideNvsUnchanged'] for e in cycles)
            or not any(e['nvsChanged'] for e in cycles)
            or any(e['firmware'] != manifest['firmware'] for e in cycles + overlays)
            or any(e['elf'] != boots[0]['elf'] for e in boots + overlays)
            or any(e.get(k) != v for e in overlays for k, v in ASSIST.items())):
        raise AssertionError('Incomplete or inconsistent S3 virtual boot evidence')


def review(dest):
    """Check that action screenshots and explicit comparison evidence are recoverable."""
    result = json.loads((dest / 'result.json').read_text())
    events = [json.loads(line) for line in (dest / 'events.jsonl').read_text().splitlines()]
    captures = {e['file']: e for e in events if e['category'] == 'screen'}
    for name, event in captures.items():
        if (not event.get('valid') or Path(name).name != name or not name.endswith('.png')
                or sha(dest / name) != event['sha256']):
            raise AssertionError(f'Missing or invalid frame {name}')
    for item in result['scenarios']:
        for action in item.get('actions', []):
            if 'file' in action and action['file'] not in captures:
                raise AssertionError(f'No capture record for {action["file"]}')
    pixels = [e for e in events if e['category'] == 'pixels']
    if not pixels or any(p['actual'] != p['expected'] or p['file'] not in captures for p in pixels):
        raise AssertionError('Missing or mismatched pixel evidence')
    baseline = json.loads((HERE / 'screens.json').read_text())[result['board']]
    for p in pixels:
        region, expected = baseline[p['label']]
        with Image.open(dest / p['file']) as image:
            actual = hashlib.sha256(image.crop(region).convert('RGB').tobytes()).hexdigest()
        if region != p['region'] or expected != p['expected'] or actual != expected:
            raise AssertionError(f'Cannot reproduce {p["label"]} from {p["file"]}')
    frames = [e for e in events if e['category'] == 'usb-frame']
    matches = sum(e['category'] == 'panel-match' for e in events)
    if result['backend'] == 'stream':
        if not frames or matches < len(captures):
            raise AssertionError('Missing USB/panel comparisons')
    manifest = json.loads((dest / 'manifest.json').read_text())
    if manifest.get('error') or any(result[k] != manifest[k] for k in ('board', 'backend')):
        raise AssertionError('Unexpected result or simulator manifest')
    review_overlay(manifest, events)
    return dict(status=result['status'], counts=dict(Counter(s['status'] for s in result['scenarios'])),
                checks=sum(len(s.get('checks', [])) for s in result['scenarios']),
                screenshots=len(captures), crops=len(pixels), panelComparisons=matches, frames=len(frames))


def records(dest):
    return {name: sha(dest / name) for name in ('manifest.json', 'result.json', 'events.jsonl')}


def verify(path):
    """Re-read the original PNGs. Checks integrity relative to a trusted suite, not authorship."""
    source = Path(path)
    try:
        report = json.loads(source.read_text())
        if report.get('status') not in ('pass', 'partial') or not report.get('runs'):
            raise ValueError('Expected a completed simulator suite without failures')
        selected = {'all': PROFILES, 'boards': BOARDS}.get(report.get('selection'))
        if selected and [(r['board'], r['backend']) for r in report['runs']] != selected:
            raise ValueError('Missing or unexpected profiles for this suite')
        partial = False
        for row in report['runs']:
            name = row['run']
            if Path(name).name != name or not name.endswith(f"-{row['board']}-{row['backend']}"):
                raise ValueError('Invalid run directory')
            dest = source.parent / name
            if records(dest) != row['sha256']:
                raise ValueError(f'Changed evidence in {name}')
            manifest = json.loads((dest / 'manifest.json').read_text())
            if any(manifest[k] != row[k] for k in ('board', 'backend')):
                raise ValueError(f'Incorrect board or backend for {name}')
            if manifest['physical'] or manifest['screenBaselines'] != sha(HERE / 'screens.json'):
                raise ValueError('Expected the same simulator screen baselines as the tested revision')
            for key, value in review(dest).items():
                if value != row[key]:
                    raise ValueError(f'Inconsistent {key} for {name}')
            partial |= row['status'] == 'partial'
        if report['status'] != ('partial' if partial else 'pass'):
            raise ValueError('Inconsistent suite status')
    except (KeyError, TypeError, IndexError) as exc:
        raise ValueError(f'Incomplete evidence: {exc}') from exc
    print(f"Evidence verified for {len(report['runs'])} simulator profile(s). Acceptance: {report['status']}")
    return 2 if partial else 0


def run(board, backend, no_build, allow_blocked):
    profiles = {'all': PROFILES, 'boards': BOARDS}.get(board, [(board, backend)])
    report = dict(started=stamp(), selection=board, evidence='simulator', hardware='not run', runs=[])
    ident = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S.%fZ')
    location = CACHE / 'runs' / f'{ident}-suite.json'
    location.parent.mkdir(parents=True, exist_ok=True)
    for model, mode in profiles:
        row = dict(board=model, backend=mode)
        report['runs'].append(row)
        name = run_name(model, mode)
        dest = location.parent / name
        try:
            with session(model, no_build, mode, name=name) as lab:
                Acceptance(lab).run()
            row.update(review(dest), sha256=records(dest))
        except Exception as exc:
            row.update(status='fail', error=str(exc) or type(exc).__name__)
            print(row['error'], file=sys.stderr, flush=True)
        if (dest / 'result.json').exists():
            row['run'] = name
        print(f"{model} / {mode}  {row['status']}  {row.get('counts', {})}", flush=True)
        save_json(location, report)
    failed = any(r['status'] == 'fail' for r in report['runs'])
    blocked = [r for r in report['runs'] if r['status'] == 'partial']
    report.update(ended=stamp(), status='fail' if failed else 'partial' if blocked else 'pass')
    save_json(location, report)
    print(f"Suite  {report['status']}  {location}", flush=True)
    print(f'Open  {write_report(report, location)}', flush=True)
    if failed:
        return 1
    if blocked:
        print('Blocked  Unassisted S3 BLE in ESP-EMU. sim-hci uses virtual IRAM, hci is a separate build.')
        if not allow_blocked or [(r['board'], r['backend']) for r in blocked] != [('wave', 'emu')]:
            return 2
    return 0
