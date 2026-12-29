"""Loopback-only view. No cross-origin commands, arbitrary files or shell access."""
import hmac
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import secrets

from build import CACHE, HERE
from device import save_json


def active(board):
    return CACHE / f'active-{board}.json'


def serve(lab):
    token = secrets.token_urlsafe(32)

    class Handler(BaseHTTPRequestHandler):
        timeout = 10

        def log_message(self, *args):
            pass

        def send(self, value, status=200, mime='application/json'):
            data = value if isinstance(value, bytes) else json.dumps(value).encode()
            self.send_response(status)
            self.send_header('Content-Type', mime)
            self.send_header('Content-Length', str(len(data)))
            self.send_header('Cache-Control', 'no-store')
            self.send_header('X-Content-Type-Options', 'nosniff')
            self.send_header('Referrer-Policy', 'no-referrer')
            self.send_header('Content-Security-Policy', "default-src 'self'; img-src 'self' blob:; "
                             "frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
            self.end_headers()
            try:
                self.wfile.write(data)
            except (BrokenPipeError, ConnectionResetError):
                pass

        def allowed(self):
            return (self.headers.get('Host') == host and self.headers.get('Origin', origin) == origin
                    and hmac.compare_digest(self.headers.get('Authorization', ''), 'Bearer ' + token))

        def do_GET(self):
            files = {'/': ('index.html', 'text/html; charset=utf-8'), '/view.js': ('view.js', 'text/javascript'),
                     '/view.css': ('view.css', 'text/css')}
            if self.path in files and self.headers.get('Host') == host:
                file, mime = files[self.path]
                return self.send((HERE / file).read_bytes(), mime=mime)
            if not self.allowed():
                return self.send({'error': 'Local session token required'}, 403)
            if self.path == '/state':
                return self.send(lab.status())
            if self.path == '/screen.png':
                screen = lab.device.screen
                if not getattr(screen, 'valid', True):
                    return self.send({'error': 'Incomplete stream, request sync'}, 409)
                return self.send(screen.png(), mime='image/png')
            return self.send({'error': 'Unknown resource'}, 404)

        def do_POST(self):
            if not self.allowed() or self.path != '/action':
                return self.send({'error': 'Invalid endpoint or session'}, 403)
            try:
                length = int(self.headers.get('Content-Length', '0'))
                if self.headers.get('Content-Type') != 'application/json' or not 1 <= length <= 1024:
                    raise ValueError('Expected up to 1024 bytes of JSON')
                data = json.loads(self.rfile.read(length))
                if not isinstance(data, dict) or not isinstance(data.get('op'), str):
                    raise ValueError('Expected an operation')
                result = lab.action(data.pop('op'), data)
                return self.send({'result': result, 'state': lab.status()})
            except (KeyError, ValueError, TypeError) as exc:
                return self.send({'error': str(exc)}, 400)
            except Exception as exc:
                return self.send({'error': str(exc) or type(exc).__name__}, 500)

    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server:
        host = f'127.0.0.1:{server.server_port}'
        origin = 'http://' + host
        session = active(lab.board)
        save_json(session, {'id': lab.dest.name, 'origin': origin, 'token': token, 'directory': str(lab.dest)})
        os.chmod(session, 0o600)
        print(f'Session  {lab.dest.name}', flush=True)
        print(f'Open  {origin}/#{token}', flush=True)
        try:
            server.serve_forever()
        finally:
            session.unlink(missing_ok=True)
