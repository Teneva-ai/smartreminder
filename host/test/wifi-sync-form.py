"""Exercise real AppKit polling, consent requests and saves using synthetic data."""
from collections import Counter
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import time

requests = Counter()
device = 'AABBCCDDEEFF'
token = 'test-only'


class Service(HTTPServer):
    failure = None

    def handle_error(self, request, address):
        self.failure = sys.exc_info()[1]


class Fixture(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def send_json(self, **data):
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.end_headers()
        self.wfile.write(json.dumps(data).encode())

    def do_GET(self):
        _, kind, mode, action = self.path.split('/')
        assert action == 'status'
        if kind == 'offer' and requests[kind, mode, 'saved']:
            # Keep the controller's post-save refresh in flight past the first
            # test poll. A concurrent refresh returns immediately.
            time.sleep(0.12)
        usb = kind in ('offer', 'usb')
        info = dict(id=device, board='folotoy-passport' if usb else 'waveshare-amoled-2.16',
                    ble=1, wifi=1, wifiSync=1, wifiStatus=dict(enabled=not usb, configured=False))
        if usb:
            info['usbPairVerified'] = True
        link = dict(info=info, kind=kind)
        if kind == 'offer':
            info.update(wifiVerify=int(mode != 'legacy'), wifiStatus={
                'enabled': mode != 'off', 'service': mode == 'connected',
                'configured': True, 'profiles': 1,
            })
            other = dict(kind='usb', info={**info, 'id': '112233445566'})
            attached = [other] if mode == 'detached' else [other, dict(info=info, kind='usb')]
            return self.send_json(devices=[dict(info=info, kind='ble')], usbDevices=attached)
        self.send_json(devices=[link], usbDevices=[link] if usb else [])

    def do_POST(self):
        _, kind, mode, route, action = self.path.split('/')
        assert route == 'wifi' and self.headers['X-AgentReminder-Setup'] == token
        data = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        assert data['deviceId'] == device
        if kind == 'offer':
            assert data.get('wifiOffer') == 'fixture-offer'
            if mode == 'expired':
                return self.send_json(error='wifi-offer-expired')
            if mode == 'choose' and not data.get('ssid'):
                return self.send_json(currentSSID='Other', phase='choose-network',
                                      config={'ssid': ''}, networks=[dict(name='Example', channel=6)])
        if action == 'configure':
            requests[kind, mode, 'saved'] += 1
            assert data['config'] == {'ssid': 'Example', 'pass': 'fixture-value'}
            return self.send_json(ok=True)
        assert action == 'prepare'
        allow = bool(data.get('allowKeychain'))
        if allow:
            requests[kind, mode, 'asked'] += 1
            assert data['currentOnly'] and data['refresh'] and data['ssid'] == 'Example'
        ready = (allow and mode in ('allow', 'changed', 'keychain', 'switched')) or mode in ('skip', 'legacy', 'confirm', 'choose')
        self.send_json(currentSSID='Other' if allow and mode in ('changed', 'switched') else 'Example',
                       networks=[dict(name='Example', channel=6)],
                       config={'ssid': 'Example', 'pass': 'fixture-value' if ready else ''},
                       phase='ready' if ready else 'credentials-required',
                       missing=[] if ready else ['password'])


with tempfile.TemporaryDirectory() as tmp, Service(('127.0.0.1', 0), Fixture) as server:
    path = Path(tmp) / 'test-token'
    path.write_text(token)
    worker = threading.Thread(target=server.serve_forever, daemon=True)
    worker.start()
    try:
        subprocess.run([sys.argv[1], f'http://127.0.0.1:{server.server_port}/', path],
                       timeout=35, check=True)
    finally:
        server.shutdown()
        worker.join()
    if server.failure:
        raise server.failure

for link in ('usb', 'ble'):
    for case in ('allow', 'deny', 'changed', 'reconnect'):
        assert requests[link, case, 'asked'] == (case != 'reconnect'), (link, case, requests)
        assert requests[link, case, 'saved'] == (case == 'allow'), (link, case, requests)
for case in ('skip', 'legacy', 'confirm', 'keychain', 'denied', 'switched', 'detached', 'connected', 'expired', 'off', 'choose'):
    assert requests['offer', case, 'asked'] == (case in ('keychain', 'denied', 'switched')), (case, requests)
    assert requests['offer', case, 'saved'] == (case in ('keychain', 'confirm')), (case, requests)
print('Wi-Fi forms passed USB offers, consent, denial, stale attachments and BLE sync')
