"""Exercise real AppKit polling, consent requests and saves using synthetic data."""
from collections import Counter
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import threading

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
        usb = kind == 'usb'
        info = dict(id=device, board='folotoy-passport' if usb else 'waveshare-amoled-2.16',
                    ble=1, wifi=1, wifiSync=1, wifiStatus=dict(enabled=not usb, configured=False))
        if usb:
            info['usbPairVerified'] = True
        link = dict(info=info, kind=kind)
        self.send_json(devices=[link], usbDevices=[link] if usb else [])

    def do_POST(self):
        _, kind, mode, route, action = self.path.split('/')
        assert route == 'wifi' and self.headers['X-AgentReminder-Setup'] == token
        data = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        assert data['deviceId'] == device
        if action == 'configure':
            requests[kind, mode, 'saved'] += 1
            assert data['config'] == {'ssid': 'Example', 'pass': 'fixture-value'}
            return self.send_json(ok=True)
        assert action == 'prepare'
        allow = bool(data.get('allowKeychain'))
        if allow:
            requests[kind, mode, 'asked'] += 1
            assert data['currentOnly'] and data['refresh'] and data['ssid'] == 'Example'
        ready = allow and mode in ('allow', 'changed')
        self.send_json(currentSSID='Other' if allow and mode == 'changed' else 'Example',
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
print('Wi-Fi sync forms passed over USB and BLE with consent, denial, network change and reconnect')
