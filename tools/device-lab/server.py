"""Loopback-only view. No cross-origin commands, arbitrary files or shell access."""
from contextlib import contextmanager
import hmac
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import secrets

from build import CACHE, HERE
from device import save_json


def active(board):
    return CACHE / f'active-{board}.json'


@contextmanager
def controller(lab):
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
                    and hmac.compare_digest(self.headers.get('Authorization', '').encode(), ('Bearer ' + token).encode()))

        def do_GET(self):
            if self.path == '/favicon.ico' and self.headers.get('Host') == host:
                self.send_response(204)
                self.end_headers()
                return
            files = {'/': ('index.html', 'text/html; charset=utf-8'), '/view.js': ('view.js', 'text/javascript'),
                     '/view.css': ('view.css', 'text/css')}
            if self.path in files and self.headers.get('Host') == host:
                file, mime = files[self.path]
                return self.send((HERE / file).read_bytes(), mime=mime)
            if not self.allowed():
                return self.send({'error': 'Local session token required'}, 403)
            if self.path == '/state':
                return self.send(lab.status())
            if self.path == '/logs':
                with lab.event_lock:
                    events = list(lab.events)
                return self.send({'events': events})
            if self.path == '/screen.png':
                device = lab.device
                if device is None:
                    return self.send({'error': 'Device is restarting'}, 409)
                screen = device.screen
                if not getattr(screen, 'valid', True):
                    return self.send({'error': 'Incomplete stream, request sync'}, 409)
                return self.send(screen.png(), mime='image/png')
            return self.send({'error': 'Unknown resource'}, 404)

        def do_POST(self):
            if not self.allowed() or self.path != '/action':
                return self.send({'error': 'Invalid endpoint or session'}, 403)
            try:
                length = int(self.headers.get('Content-Length', '0'))
                if self.headers.get_content_type() != 'application/json' or not 1 <= length <= 8192:
                    raise ValueError('Expected up to 8192 bytes of JSON')
                data = json.loads(self.rfile.read(length))
                if not isinstance(data, dict) or not isinstance(data.get('op'), str):
                    raise ValueError('Expected an operation')
                view = data.pop('view', None)
                result = lab.action(data.pop('op'), data, view=view)
                return self.send({'result': result, 'state': lab.status()})
            except (KeyError, ValueError, TypeError) as exc:
                return self.send({'error': str(exc)}, 400)
            except Exception as exc:
                return self.send({'error': str(exc) or type(exc).__name__}, 500)

    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server:
        # Finish an in-flight gesture before closing the chip or releasing the bench lock.
        server.daemon_threads = False
        host = f'127.0.0.1:{server.server_port}'
        origin = 'http://' + host
        session = active(lab.board)
        save_json(session, {'id': lab.dest.name, 'origin': origin, 'token': token, 'directory': str(lab.dest)})
        try:
            yield server, origin + '/#' + token
        finally:
            session.unlink(missing_ok=True)


def serve(lab):
    with controller(lab) as (server, url):
        print(f'Session  {lab.dest.name}', flush=True)
        print(f'Open  {url}', flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
