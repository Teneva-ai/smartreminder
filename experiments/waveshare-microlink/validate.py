"""Temporary two-node test in a dedicated validation account. No flashing."""
import argparse
import hashlib
import json
import os
import secrets
import subprocess
import sys
from pathlib import Path
os.umask(0o077)
parser = argparse.ArgumentParser()
parser.add_argument('--account', required=True, type=Path)
parser.add_argument('--device', required=True, help='Full paired Waveshare ID')
args = parser.parse_args()
os.environ['SR_TEST_BOARD'] = args.device
if not os.environ.get('MLROOT'):
    sys.exit('Set MLROOT to an empty private directory')
base = Path(os.environ['MLROOT']).resolve()
if base.stat().st_mode & 0o077 or base.stat().st_uid != os.getuid() or any(base.iterdir()):
    sys.exit('Use an empty private directory for test state')
os.environ['MLROOT'] = str(base)
import check
if check.RECOVERY.exists(): sys.exit('Cleanup pending')
account = args.account
key=json.loads(account.read_text())['key']
if len(key) != 64 or account.stat().st_mode & 0o077:
    sys.exit('Check test credential format and permissions')
accountKey=hashlib.sha256(('teneva-login-v1:'+key).encode()).hexdigest()
device,mac=secrets.token_hex(32),secrets.token_hex(32)
with check.RECOVERY.open('x') as f: json.dump([device,mac],f)
try:
    check.login(accountKey,mac,'Mac')
    check.login(accountKey,device,'S3')
    public=check.api('key?v=131',device,method='GET')['publicKey'].removeprefix('mkey:')
    print('Dedicated validation sessions ready',flush=True)
    subprocess.run(['node',str(Path(__file__).with_name('peer.js'))],input=json.dumps(dict(token=device,mac=mac,noise=public)),text=True,check=True)
finally:
    check.revoke()
