"""Single-use membership and nonce echo. Test account only. No card or approval APIs."""
import argparse
import contextlib
import hashlib
import http.server
import json
import os
from pathlib import Path
import re
import secrets
import socketserver
import sys
import subprocess
import tempfile
import threading
import time
import urllib.error
import urllib.request

HOST = 'https://hub.teneva.ai'
BASE = Path(os.environ['MLROOT']).resolve()
RECOVERY = BASE / 'pending.json'

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None

def api(path, token, body=None, method='POST'):
    for i in range(3):
        try:
            return call(path, token, body, method)
        except urllib.error.HTTPError:
            raise
        except OSError:
            if i == 2 or path not in ('login','key?v=131'):
                raise
            time.sleep(2+i)

def call(path, token, body, method):
    req = urllib.request.Request(HOST + '/v1/' + path, method=method,
        headers={'User-Agent':'SmartReminder-MicroLink-Lab/0.1','Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'},
        data=json.dumps(body).encode() if body else None)
    with urllib.request.build_opener(NoRedirect).open(req, timeout=15) as res:
        if res.status != 200:
            raise RuntimeError('Unexpected enrollment status ' + str(res.status))
        return json.loads(res.read(8192))

def revoke():
    if not RECOVERY.exists():
        return
    for token in json.loads(RECOVERY.read_text()):
        for attempt in range(4):
            try:
                if api('session', token, method='DELETE').get('ok'):
                    break
            except urllib.error.HTTPError as exc:
                if exc.code == 401:
                    break
            except OSError:
                pass
            time.sleep(2**attempt)
        else:
            raise RuntimeError('Revoke failed. Run check.py --cleanup')
        print('Session revoked or absent',flush=True)
    RECOVERY.unlink()

def login(account, device, label):
    response = api('login',account,{'name':'SR Lab '+label,'deviceToken':device})
    if not response.get('deviceId'):
        raise RuntimeError('Test enrollment unavailable')

def watch(p, state):
    for line in p.stdout:
        snap = json.loads(line)
        if snap.get('peers') and not state.get('peers'):
            print('Mac sees peer',flush=True)
        state.update(snap)
        if snap.get('listen'):
            state['ready'].set()

class Endpoint(socketserver.UnixStreamServer):
    def get_request(self):
        sock, addr = super().get_request()
        sock.settimeout(5)
        return sock, addr

class Echo(http.server.BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass
    def do_POST(self):
        if self.path!='/v1/peer' or self.headers.get('Content-Length')!='32':
            return self.send_error(400)
        if not secrets.compare_digest(self.rfile.read(32), self.server.challenge):
            return self.send_error(403)
        self.server.sender = self.headers.get('X-Teneva-From')
        self.send_response(200)
        self.send_header('Content-Length','32')
        self.end_headers()
        self.wfile.write(self.server.challenge)

def sim(stack, tmp):
    env=os.environ.copy()
    libs=list((BASE/'libs').glob('*/*/lib'))+[Path('/opt/homebrew/opt')/n/'lib' for n in ('pcre2','gettext')]
    env['DYLD_LIBRARY_PATH']=':'.join(map(str,libs))
    image=tmp/'flash.bin'
    out=BASE/'build-qemu'
    args=json.loads((out/'flasher_args.json').read_text())
    with image.open('wb') as f:
        f.write(b'\xff'*(4*1024*1024))
        for offset,name in args['flash_files'].items():
            f.seek(int(offset,0))
            f.write((out/name).read_bytes())
    qemu = os.environ.get('QEMU_XTENSA', str(BASE/'qemu/bin/qemu-system-xtensa'))
    p=subprocess.Popen([qemu,'-nographic','-machine','esp32s3',
        '-m','8M','-monitor','none','-serial','stdio','-drive','file='+str(image)+',if=mtd,format=raw',
        '-nic','user,model=open_eth,ipv6=off','-no-reboot'],env=env,stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
    stack.callback(stop,p)
    return p

def stop(p):
    if p.poll() is None:
        p.terminate()
        try:
            p.wait(5)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()

class SerialProbe:
    """For the temporary service update only. Never reset or flash the device."""
    def __init__(self, stack, port):
        import serial
        stream = serial.Serial(baudrate=115200, timeout=.5, write_timeout=3)
        stream.port = port
        stream.dtr = stream.rts = False
        stream.open()
        stack.callback(stream.close)
        self.stdin = stream
        self.stdout = self.lines(stream)

    @staticmethod
    def lines(stream):
        while stream.is_open:
            try:
                line = stream.read_until(size=256)
            except (OSError, TypeError):
                break
            if line:
                yield line

def main(args):
    if BASE.stat().st_mode & 0o077 or BASE.stat().st_uid != os.getuid():
        raise RuntimeError('Use a private lab directory with mode 0700')
    if args.cleanup:
        return revoke()
    if not args.boot:
        if not args.account or not args.mesh:
            raise RuntimeError('Specify the disposable account file and smart-mesh path')
        if args.account.stat().st_mode & 0o077:
            raise RuntimeError('Test account must be private')
    if RECOVERY.exists():
        raise RuntimeError('Run --cleanup first')
    import queue
    with tempfile.TemporaryDirectory(dir=BASE) as tmpdir, contextlib.ExitStack() as stack:
        tmp=Path(tmpdir)
        board=SerialProbe(stack,args.port) if args.port else sim(stack,tmp)
        lines=queue.Queue()
        def read():
            for line in board.stdout:
                lines.put(line.decode(errors='replace').strip())
            lines.put('EOF')
        threading.Thread(target=read,daemon=True).start()
        sent=False
        peer=None
        limit=time.monotonic()+60
        while time.monotonic()<limit:
            try:
                text=lines.get(timeout=1)
            except queue.Empty:
                continue
            if text=='EOF':
                raise RuntimeError('Probe stopped')
            matched = re.search(r'SR ([A-Z_]+)(?: ([0-9.]+))?$',text)
            if not matched:
                if re.search(r'Guru Meditation|panic|assert failed|abort\(',text):
                    raise RuntimeError('Firmware panic')
                if any(x in text for x in ('Stack canary','stack overflow','panic','Brownout','CORRUPT HEAP','abort()')):
                    raise RuntimeError('Firmware exception')
                if not args.port and re.search(r'^E \(\d+\)',text):
                    print('Error component:',text.split(':')[0][:42],flush=True)
                continue
            stage,value=matched.groups()
            print('Probe',stage, value if stage in ("STATE", "WIFI_REASON") else '',flush=True)
            if stage=='READY' and not sent:
                if args.boot:
                    return
                key=json.loads(args.account.read_text())['key']
                if not re.fullmatch('[0-9a-f]{64}',key):
                    raise RuntimeError('Invalid validation account format')
                account=hashlib.sha256(('teneva-login-v1:'+key).encode()).hexdigest()
                mac,device=secrets.token_hex(32),secrets.token_hex(32)
                with RECOVERY.open('x') as f:
                    json.dump([device,mac],f)
                stack.callback(revoke)
                login(account,mac,'Mac')
                login(account,device,'S3')
                print('Test devices enrolled',flush=True)
                ss=stack.enter_context(Endpoint(str(tmp/'in'), Echo))
                ss.challenge=secrets.token_hex(16).encode()
                ss.sender=None
                threading.Thread(target=ss.serve_forever,daemon=True).start()
                stack.callback(ss.shutdown)
                for attempt in range(2):
                    helper=subprocess.Popen([args.mesh],stdin=subprocess.PIPE,stdout=subprocess.PIPE,
                                            stderr=subprocess.DEVNULL)
                    stack.callback(stop,helper)
                    helper.stdin.write(json.dumps({'Token':mac,'Directory':str(tmp)}).encode()+b'\n')
                    helper.stdin.flush()
                    state={'ready':threading.Event()}
                    threading.Thread(target=watch,args=(helper,state),daemon=True).start()
                    deadline=time.monotonic()+80
                    while helper.poll() is None and time.monotonic()<deadline:
                        if state['ready'].wait(.5):
                            break
                    if state['ready'].is_set():
                        break
                    stop(helper)
                    if attempt == 0:
                        print('Retrying Mac tsnet after enrollment cooldown',flush=True)
                        time.sleep(16)
                else:
                    raise RuntimeError('tsnet peer did not start')
                print('Mac tsnet online',flush=True)
                public=api('key?v=131',device,method='GET')['publicKey'].removeprefix('mkey:')
                grant=api('network',device)
                conf=dict(token=device,grant=grant['authKey'],name=grant['hostname'],key=public,
                          peer=state['listen'],nonce=ss.challenge.decode(),time=int(time.time()))
                data=json.dumps(conf,separators=(',',':')).encode()+b'\n'
                if len(data) >= 950:
                    raise RuntimeError('Probe input too long')
                sent=True
                for i in range(0,len(data),16):
                    board.stdin.write(data[i:i+16])
                    board.stdin.flush()
                    time.sleep(.055 if args.port else .025)
                limit=time.monotonic()+125
            if stage=='JOINED':
                peer=value
            if stage=='ROUNDTRIP' and peer and peer==ss.sender:
                for _ in range(12):
                    if peer in state['peers']:
                        print('PASS: same-user tsnet discovery and TCP nonce echo',flush=True)
                        return
                    time.sleep(1)
                raise RuntimeError('Peer was not in the Mac netmap')
            if stage.endswith('ERROR') or stage in ('NO_NETWORK','TIMEOUT'):
                raise RuntimeError('Probe failed: '+stage)
        raise RuntimeError('Probe timed out')

if __name__=='__main__':
    os.umask(0o077)
    parser=argparse.ArgumentParser()
    parser.add_argument('--cleanup',action='store_true')
    parser.add_argument('--boot',action='store_true')
    parser.add_argument('--port',help='Serial transport only, no writes to flash')
    parser.add_argument('--account',type=Path)
    parser.add_argument('--mesh',type=Path)
    try:
        main(parser.parse_args())
    except (OSError, ValueError, RuntimeError) as exc:
        # Suppress response bodies, device paths and driver diagnostics.
        message = str(exc) if isinstance(exc, RuntimeError) else type(exc).__name__
        if isinstance(exc, urllib.error.HTTPError):
            message += ' ' + str(exc.code)
        sys.exit('Failed: ' + message)
