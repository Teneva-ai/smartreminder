"""Run independent profiles. A serial test never substitutes for simulator CI."""
from collections import Counter
from datetime import datetime, timezone
import json
from pathlib import Path
import subprocess
import sys
import tempfile

from PIL import Image

from accept import (Acceptance, NOTIFICATION_CARDS, notification_state, pixel_digest, regions,
                    replay_screens, screen_reference)
from build import (BLE_STREAM, CACHE, HERE, PHYSICAL, ROOT, STREAM, TARGETS, artifacts, assisted,
                   check_profile, current_stream, project_for, sha, source_digest, staged_profile)
from device import run_name, save_json, session, stamp
from evidence import CROPS, diagnostics, review_trace, review_serial_frames
from report import write_report

BOARDS = [('passport', 'emu'), ('wave', 'sim-hci')]
STREAMS = [('passport', 'stream'), ('wave', 'stream')]
RADIOS = [('passport', 'stream-ble'), ('wave', 'stream-ble')]
PROFILES = BOARDS + [('wave', 'emu'), ('wave', 'hci')] + STREAMS + RADIOS + [('passport', 'release'), ('wave', 'release')]
GROUPS = {'all': PROFILES, 'boards': BOARDS, 'streams': STREAMS, 'radios': RADIOS}
# A green subset, including one without BLE, must never satisfy the firmware check.
REQUIRED = set(CROPS)


def review_overlay(manifest, events):
    """Require one declared virtual overlay per assisted start, and none elsewhere."""
    overlay = assisted(manifest['board'], manifest['backend'])
    overlays = [e for e in events if e['category'] == 's3-overlay']
    cycles = [e for e in events if e['category'] == 'power-cycle']
    if not overlay:
        if overlays or cycles or manifest.get('s3Assist'):
            raise AssertionError('Unexpected S3 virtual overlay')
        return
    from s3 import ASSIST
    boots = [e for e in events if e['category'] == 'power-on']
    restarts = sum(e['category'] == 'done' and e['op'] == 'reboot' for e in events)
    if manifest['backend'] == 'stream-ble':
        restarts = sum(e['category'] == 'usb-restart' for e in events)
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
    if len(captures) != sum(e['category'] == 'screen' for e in events):
        raise AssertionError('Repeated screenshot filename')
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
    baseline = regions(result['board'], result['backend'])
    power = None
    scenario = last_file = None
    for p in events:
        if p['category'] == 'scenario':
            scenario, last_file = p['name'], None
        elif p['category'] == 'done':
            last_file = p['result'].get('file')
        elif p['category'] == 'lab-boot':
            power = None
        elif p['category'] == 'wire' and p.get('direction') == 'in' and p.get('t') in ('hello', 'pong'):
            power = p
        if p['category'] != 'pixels':
            continue
        with Image.open(dest / p['file']) as image:
            region, expected = screen_reference(baseline, p['label'], image, power,
                                                result['board'] if result['backend'] in PHYSICAL else None)
            actual = pixel_digest(image, region)
            if p['label'] in NOTIFICATION_CARDS:
                state, match = notification_state(result['board'], scenario, image)
                if not match or p['file'] != last_file:
                    raise AssertionError(f'Expected {state} on the current notification in {scenario}')
        if region != p['region'] or expected != p['expected'] or actual != expected:
            raise AssertionError(f'Cannot reproduce {p["label"]} from {p["file"]}')
    for case in result['scenarios']:
        if case['name'] == 'BLE replay' and case['status'] == 'pass':
            for match, name in replay_screens(result['board'], dest, case['actions']):
                if not match:
                    raise AssertionError(f'Wrong screen during replay. Expected {name}')
    frames = [e for e in events if e['category'] == 'usb-frame']
    matches = sum(e['category'] == 'panel-match' for e in events)
    if result['backend'] in ('stream', 'stream-ble'):
        if not frames or matches < len(captures):
            raise AssertionError('Missing USB/panel comparisons')
    if result['backend'] in PHYSICAL:
        review_serial_frames(dest, events, result['board'])
    manifest = json.loads((dest / 'manifest.json').read_text())
    if manifest['built'] and (not (dest / 'build.log').is_file() or sha(dest / 'build.log') != manifest['buildLog']):
        raise AssertionError('Incomplete build record')
    if manifest.get('error') or any(result[k] != manifest[k] for k in ('board', 'backend')):
        raise AssertionError('Unexpected result or simulator manifest')
    review_overlay(manifest, events)
    review_trace(manifest, result, events)
    return dict(status=result['status'], counts=dict(Counter(s['status'] for s in result['scenarios'])),
                diagnostics=diagnostics(events, manifest['board'], physical=manifest.get('physical', False)),
                checks=sum(len(s.get('checks', [])) for s in result['scenarios']),
                screenshots=len(captures), crops=len(pixels), panelComparisons=matches, frames=len(frames))


def records(dest):
    return {name: sha(dest / name) for name in ('manifest.json', 'result.json', 'events.jsonl')}


def failure_progress(dest):
    """Count saved work without accepting an incomplete or mismatched run."""
    result = json.loads((dest / 'result.json').read_text())
    cases = result.get('scenarios', [])
    step = next((c['name'] for c in cases if c['status'] in ('fail', 'running')),
                result.get('phase', 'post-run checks'))
    return dict(failedStep=step, counts=dict(Counter(c['status'] for c in cases)),
                checks=sum(len(c.get('checks', [])) for c in cases),
                screenshots=sum(1 for p in dest.glob('*.png') if p.is_file()))


def require_current_board(dest, manifest, commit, sources, *, stream=False, radio=False):
    board = manifest['board']
    project = CACHE / 'variants' / f'{board}-stream' if stream else ROOT / 'firmware'
    if radio:
        project = project_for(board, 'stream-ble', prepare=False)
    build = project / '.pio/build' / TARGETS[board]
    current = current_stream(build, sources) if radio else artifacts(build)
    if radio:
        check_profile(build / 'firmware.bin', True, ble=True)
    if (manifest['commit'] != commit or manifest['built'] is not True or not (dest / 'build.log').is_file()
            or manifest['sources'] != sources or manifest['artifacts'] != current
            or manifest['buildLog'] != sha(dest / 'build.log')
            or manifest['firmware'] != current['app'] or manifest['virtualBle'] is stream
            or manifest['btDisabledInVirtualNvs'] or manifest['testStream'] is not (stream or radio)):
        raise ValueError(f'{board} requires a current build for the selected profile')
    if stream:  # review_trace checks exactly which cases must be excluded for a radio-free image.
        return
    result = json.loads((dest / 'result.json').read_text())
    cases = result['scenarios']
    names = {case['name'] for case in cases}
    if REQUIRED - names:
        raise ValueError(f'{board} missing required scenarios: {sorted(REQUIRED - names)}')
    if (result['status'] != 'pass' or result['assertion'] != 'deterministic'
            or len(cases) != len(names) or any(c['status'] != 'pass' or not c.get('checks') for c in cases)):
        raise ValueError(f'{board} requires every scenario to pass with assertions')


def review_return(manifest, receipt):
    """An automatic application trial cannot pass on the bench results alone."""
    if 'trial' not in manifest and receipt is None:
        return
    trial = manifest.get('trial')
    if (not manifest['physical'] or not isinstance(trial, dict) or not isinstance(receipt, dict)
            or trial.get('handoff') not in ('service', 'online-pair') or not trial.get('id')
            or trial['id'] != receipt.get('trialId') or trial['handoff'] != receipt.get('handoff')):
        raise ValueError('Missing or stale trial receipt')
    required = ['testVerified', 'restored', 'paired', 'serviceUnchanged']
    if manifest['backend'] == 'serial-ble' or trial['handoff'] == 'online-pair':
        required.append('bleReturned')
    if trial['handoff'] == 'online-pair':
        required.append('peerVerified')
    if (receipt['board'] != manifest['board']
            or receipt['application'] != manifest['firmware'] or any(receipt.get(k) is not True for k in required)):
        raise ValueError('Missing or inconsistent restoration and reconnection checks')


def finish_trial(path, record):
    report = json.loads(path.read_text())
    if report['status'] != 'pending-restore':
        raise ValueError('Expected a successful bench run awaiting restoration')
    fields = ('trialId', 'board', 'handoff', 'application', 'testVerified', 'restored', 'paired',
              'serviceUnchanged', 'bleReturned', 'peerVerified')
    report.update(status='pass', restoration={k: record.get(k) for k in fields})
    # Leave the on-disk result pending if any evidence or return check fails.
    with tempfile.NamedTemporaryFile('w', dir=path.parent) as f:
        json.dump(report, f)
        f.flush()
        native = record['profile'] == 'stream-ble'
        verify(f.name, require_serial=not native, require_serial_ble=native)
    save_json(path, report)
    print(f'Restoration verified  {write_report(report, path)}', flush=True)
    return 0


def verify(path, *, require_boards=False, require_streams=False, require_radios=False,
           require_serial=False, require_serial_ble=False, only=None):
    """Re-read the original PNGs. Checks integrity relative to a trusted suite, not authorship."""
    source = Path(path)
    try:
        report = json.loads(source.read_text())
        if report.get('status') not in ('pass', 'partial') or not report.get('runs'):
            raise ValueError('Expected a completed suite without failures')
        selection = report.get('selection')
        native = report.get('evidence') == 'physical BLE and USB'
        physical = native or report.get('evidence') == 'physical serial'
        if require_serial and (not physical or native):
            raise ValueError('Expected a physical USB run')
        if require_serial_ble and not native:
            raise ValueError('Expected a physical CoreBluetooth run')
        strict = 'boards' if require_boards else 'streams' if require_streams else 'radios' if require_radios else None
        if only is not None and (only not in TARGETS or not strict or require_serial or require_serial_ble):
            raise ValueError('--only requires a strict simulator suite and a supported board')
        if strict and (selection != (only or strict) or report['status'] != 'pass'
                       or report.get('evidence') != 'simulator' or report.get('hardware') != 'not run'):
            raise ValueError(f'Firmware verification requires a passing test {strict} suite')
        profiles = [(r['board'], r['backend']) for r in report['runs']]
        if only and profiles != [pair for pair in GROUPS[strict] if pair[0] == only]:
            raise ValueError(f'Unexpected profiles for {only} in {strict}')
        if selection in GROUPS and profiles != GROUPS[selection]:
            raise ValueError('Missing or unexpected profiles for this suite')
        if strict or require_serial or require_serial_ble:
            commit = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
            sources = source_digest()
        partial = False
        revisions = set()
        for row in report['runs']:
            name = row['run']
            if Path(name).name != name or not name.endswith(f"-{row['board']}-{row['backend']}"):
                raise ValueError('Invalid run directory')
            dest = source.parent / name
            if records(dest) != row['sha256']:
                raise ValueError(f'Changed evidence in {name}')
            manifest = json.loads((dest / 'manifest.json').read_text())
            review_return(manifest, report.get('restoration'))
            if any(manifest[k] != row[k] for k in ('board', 'backend')):
                raise ValueError(f'Incorrect board or backend for {name}')
            if (manifest['physical'] is not physical or (row['backend'] in PHYSICAL) != physical
                    or (row['backend'] == 'serial-ble') != native
                    or ('notificationBaselines' in manifest
                        and manifest['notificationBaselines'] != sha(HERE / 'notification-states.json'))
                    or ('replayBaselines' in manifest
                        and manifest['replayBaselines'] != sha(HERE / 'replay-screens.json'))
                    or manifest['screenBaselines'] != sha(HERE / 'screens.json')):
                raise ValueError('Board type or screen baselines do not match the tested revision')
            revisions.add((manifest['commit'], manifest['sources']))
            if strict:
                require_current_board(dest, manifest, commit, sources, stream=require_streams, radio=require_radios)
            if require_serial or require_serial_ble:
                board = manifest['board']
                project = project_for(board, staged_profile(row['backend']), prepare=False)
                build = project / '.pio/build' / TARGETS[board]
                check_profile(build / 'firmware.bin', True, ble=native)
                if (manifest.get('silentCues') is not True or manifest['commit'] != commit or manifest['sources'] != sources
                        or manifest['artifacts'] != current_stream(build, sources)):
                    raise ValueError('Serial run does not match the current checkout and USB build')
            for key, value in review(dest).items():
                if value != row[key]:
                    raise ValueError(f'Inconsistent {key} for {name}')
            partial |= row['status'] == 'partial'
        if physical:
            if (selection not in TARGETS or profiles != [(selection, 'serial-ble' if native else 'serial')]
                    or report['hardware'] != ('CoreBluetooth and USB test image' if native else 'USB test image') or partial):
                raise ValueError('Expected one completed physical USB run')
        elif selection not in GROUPS and (len(profiles) != 1 or selection != profiles[0][0]
                                        or profiles[0] not in PROFILES + [('wave', 'stock-hci')]):
            raise ValueError('Invalid individual profile')
        if len(revisions) != 1 or (not physical and (report['hardware'] != 'not run' or report['evidence'] != 'simulator')):
            raise ValueError('Expected one source revision and simulator-only evidence')
        if report['status'] != ('partial' if partial else 'pass'):
            raise ValueError('Inconsistent suite status')
    except (KeyError, TypeError, IndexError) as exc:
        raise ValueError(f'Incomplete evidence: {exc}') from exc
    print(f"Evidence verified for {len(report['runs'])} {report['evidence']} profile(s). Acceptance: {report['status']}")
    return 2 if partial else 0


def run(board, backend, no_build, allow_blocked, output=None, *, port=None, trial=None):
    profiles = GROUPS.get(board, [(board, backend)])
    report = dict(started=stamp(), selection=board, evidence='simulator', hardware='not run', runs=[])
    if backend in PHYSICAL:
        if board not in TARGETS or not port or no_build or allow_blocked:
            raise ValueError('A physical run needs a single named device and port')
        report.update(evidence='physical serial', hardware='USB test image')
        if backend == 'serial-ble':
            report.update(evidence='physical BLE and USB', hardware='CoreBluetooth and USB test image')
    ident = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S.%fZ')
    location = output / 'suite.json' if output else CACHE / 'runs' / f'{ident}-suite.json'
    location.parent.mkdir(parents=True, mode=0o700, exist_ok=output is None)
    for model, mode in profiles:
        row = dict(board=model, backend=mode)
        report['runs'].append(row)
        name = run_name(model, mode)
        dest = location.parent / name
        try:
            bench = dict(port=port, reset_lab=True) if mode in STREAM else {}
            if trial:
                bench['trial'] = trial
            with session(model, no_build, mode, name=name, runs=location.parent, **bench) as lab:
                Acceptance(lab).run()
            row.update(review(dest), sha256=records(dest))
        except Exception as exc:
            row.update(status='fail', error=str(exc) or type(exc).__name__)
            if (dest / 'result.json').exists():
                row.update(failure_progress(dest))
            else:
                row['failedStep'] = 'prepare'
            print(row['error'], file=sys.stderr, flush=True)
        if (dest / 'result.json').exists():
            row['run'] = name
        for message, count in row.get('diagnostics', {}).items():
            print(f'{model} / {mode}  observed {count}× {message}', flush=True)
        print(f"{model} / {mode}  {row['status']}  {row.get('counts', {})}", flush=True)
        save_json(location, report)
    failed = any(r['status'] == 'fail' for r in report['runs'])
    blocked = [r for r in report['runs'] if r['status'] == 'partial']
    report.update(ended=stamp(), status='fail' if failed else 'partial' if blocked else 'pass')
    if trial and report['status'] == 'pass':
        report['status'] = 'pending-restore'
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
