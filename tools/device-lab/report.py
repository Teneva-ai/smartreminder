"""Offline, script-free evidence index. Each image links to the saved device pixels."""
from collections import Counter
from html import escape
import json


STYLE = """
:root{color:#16212e;background:#f3f5f7;font:15px/1.5 system-ui,sans-serif}
body{margin:36px auto 60px;width:min(1100px,94%)}
a{color:#006950;text-underline-offset:3px}
h1{margin:8px 0 2px;font-size:clamp(29px,4vw,42px);letter-spacing:-.035em;line-height:1.2}
h2{font-size:19px;margin:0 0 6px}p{margin:8px 0}small,code{color:#556474;overflow-wrap:anywhere}
small{font-weight:600;letter-spacing:.03em}
header{border-bottom:2px solid #20384b;padding:0 0 20px}
article,nav{padding:22px clamp(14px,3vw,26px);background:#fff;border:1px solid #dbe2e6;border-radius:15px;margin:20px 0}
nav a,summary,header div{display:flex;align-items:center;justify-content:space-between;gap:10px}
nav a{padding:7px 0;text-decoration:none}nav a:hover{text-decoration:underline}
summary{cursor:pointer;padding:9px 0;font-weight:550}summary span:before{content:'＋ ';color:#66737f}
details[open] summary span:before{content:'− '}
details{border-top:1px solid #e2e7ec}ol{font-size:14px;color:#385068;padding-left:25px}
b{color:#00604d;background:#dff4ed;padding:3px 9px;border-radius:5px;font-size:13px;white-space:nowrap}
.partial,.blocked{background:#fff0cc;color:#854600}.fail{background:#ffebe7;color:#a72b15}
.excluded{background:#eff2f7;color:#4f5e73}.frames{display:flex;gap:14px;overflow-x:auto;padding:10px 0 16px}
figure{margin:0}img{object-fit:contain;width:170px;height:170px;border-radius:6px;background:#121415}
figcaption{font-size:12px;white-space:nowrap;color:#51657c}
"""
TITLES = {'passport': 'AI Passport', 'wave': 'Waveshare AMOLED 2.16'}
MODES = {'sim-hci': 'Ordinary S3 application · virtual stack assist',
         'serial': 'Physical device · isolated USB firmware',
         'serial-ble': 'Physical device · CoreBluetooth with USB display and input',
         'stream-ble': 'USB stream with virtual BLE',
         'hci': 'S3 test build with larger idle stacks', 'stock-hci': 'Stock S3 HCI probe',
         'stream': 'USB test image over a pseudo-terminal', 'release': 'Bundled release · USB'}


def badge(status):
    return f'<b class="{escape(status)}">{escape(status)}</b>'


def gallery(run, shots):
    images = ''.join(f'<a href="{run}/{escape(file)}"><figure>'
                     f'<img loading="lazy" alt="{escape(label)}" src="{run}/{escape(file)}">'
                     f'<figcaption>{escape(label)}</figcaption></figure></a>' for file, label in shots)
    return f'<div class="frames">{images}</div>' if images else ''


def entry(root, row, title):
    run = row.get('run')
    if not run:
        return f'<h2>{title}</h2><p>{escape(row.get("error", "No run"))}</p>'
    folder = root / run
    meta = json.loads((folder / 'manifest.json').read_text())
    result = json.loads((folder / 'result.json').read_text())
    links = ' · '.join(f'<a href="{run}/{name}">{label}</a>' for name, label in
                       [('manifest.json', 'Manifest'), ('events.jsonl', 'Timeline'), ('result.json', 'Results'),
                        ('build.log', 'Build log')] if (folder / name).is_file())
    html = [f'<h2>{title} {badge(row["status"])}</h2>', f'<small>{run}</small>',
            f'<p>Firmware {escape(meta.get("reportedVersion", "unknown"))} · '
            f'Checks passed {row.get("checks", 0)} · Screenshots {row.get("screenshots", 0)} · {links}</p>']
    if meta.get('s3Assist'):
        html.append('<p>ESP-EMU loads two bytes into virtual IRAM for 1536-byte idle stacks. '
                    'The application and ELF files are unchanged. Direct app start skips ROM and bootloader. '
                    'Restart uses the saved virtual flash. Unassisted S3 BLE remains blocked.</p>')
    if 'failedStep' in row:
        html.append(f'<p>First failure · <strong>{escape(row["failedStep"])}</strong></p>')
    if 'error' in row:
        html.append(f'<p>{escape(row["error"])}</p>')
    for message, count in row.get('diagnostics', {}).items():
        html.append(f'<p><b class="blocked">Observed {count}×</b> {escape(message)}</p>')
    if row.get('frames'):
        html.append(f'<p>{row["frames"]} serial refreshes · {row["panelComparisons"]} panel comparisons</p>')
    points = {}
    timeline = folder / 'events.jsonl'
    for line in timeline.read_text().splitlines() if timeline.exists() else ():
        e = json.loads(line)
        if e['category'] == 'pixels':
            points.setdefault(e['label'], e['file'])
    html.append(gallery(run, [(points[k], k) for k in ('home', 'completion', 'approval', 'second', 'offline')
                              if k in points]))
    for item in result.get('scenarios', []):
        status = item['status']
        opened = ' open' if status in ('fail', 'blocked') else ''
        html.append(f'<details{opened}><summary><span>{escape(item["name"])}</span>{badge(status)}</summary>')
        if item.get('reason') or item.get('error'):
            html.append(f'<p>{escape(item.get("reason") or item["error"])}</p>')
        html.append('<ol>' + ''.join(f'<li>{escape(check)}</li>' for check in item.get('checks', [])) + '</ol>')
        shots = [(a['file'], a['file']) for a in item.get('actions', []) if a.get('file')]
        if item.get('screenshot'):
            shots.append((item['screenshot'], 'Failure'))
        html.append(gallery(run, shots))
        html.append('</details>')
    return ''.join(html)


def write_report(report, source):
    totals = Counter()
    menu, articles = [], []
    for i, row in enumerate(report['runs']):
        if row['status'] == 'fail':
            totals['failedProfiles'] += 1
        totals.update(row.get('counts', {}))
        board = row['board']
        profile = MODES.get(row['backend'], 'Stock · USB and BLE' if board == 'passport' else 'Stock · USB')
        if board == 'wave' and row['backend'] == 'stream-ble':
            profile += ' · virtual stack assist'
        title = TITLES[board] + ' / ' + profile
        menu.append(f'<a href="#run-{i}">{title} {badge(row["status"])}</a>')
        articles.append(f'<article id="run-{i}">{entry(source.parent, row, title)}</article>')
    path = source.with_suffix('.html')
    physical = report.get('evidence') == 'physical serial'
    scope = ('Physical USB acceptance' if physical else 'Simulator acceptance')
    detail = ('Physical ESP32 with an isolated host. The captured display writes and sampled inputs do not '
              'verify the glass, touch sensor or physical buttons. BLE and Wi-Fi are off. Sound, voice, '
              'battery and service-driven updates need separate checks.' if physical else
              'Program checks on virtual ESP32 chips with an isolated host. Physical screens, controls, RF, '
              'sound, voice, battery and updates remain unverified.')
    if report.get('evidence') == 'physical BLE and USB':
        scope = 'Physical BLE and USB acceptance'
        detail = ('Physical ESP32 with an isolated host and synthetic requests. CoreBluetooth carries messages. '
                  'USB captures display writes and injects input. The bench controls the radio outage. '
                  'Optical output, physical controls, sound, voice, battery, Wi-Fi, range, live conversations '
                  'and service-driven upgrades need separate checks.')
    if physical or report.get('evidence') == 'physical BLE and USB':
        if report.get('restoration'):
            detail += ' Original application readback, service and required connections verified.'
        else:
            detail += ' This report does not establish restoration. Check the separate trial record.'
    path.write_text(f"""<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>SmartReminder · Device acceptance</title><style>{STYLE}</style>
<header><div><small>SMARTREMINDER / DEVICE LAB</small><a href="{source.name}">Suite JSON</a></div>
<h1>{scope} {badge(report['status'])}</h1>
<p>{escape(report['started'])} · {len(menu)} profiles · {totals['pass']} scenarios passed ·
{totals['blocked']} blocked · {totals['excluded']} excluded · {totals['failedProfiles']} failed profiles</p>
<p>{detail} Automated image checks use reviewed crops.
Record any new visual judgment separately.</p></header>
<nav>{''.join(menu)}</nav>{''.join(articles)}</html>""")
    return path
