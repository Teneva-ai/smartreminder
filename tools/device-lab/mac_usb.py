"""Opt-in handoff for two already-paired boards on a running macOS host."""
from contextlib import contextmanager
from pathlib import Path
import plistlib
import subprocess
import tempfile

from stream import usb_identity


def registry_id(ident):
    tree = plistlib.loads(subprocess.check_output(
        ['/usr/sbin/ioreg', '-a', '-r', '-c', 'IOUSBHostDevice', '-d', '1'], timeout=5))
    serial = bytes.fromhex(ident)[::-1].hex(':')
    entries = [d['IORegistryEntryID'] for d in tree
               if (d.get('idVendor'), d.get('idProduct')) == (0x303a, 0x1001)
               and d.get('USB Serial Number', '').lower() == serial]
    if len(entries) != 1:
        raise RuntimeError('Expected one USB device with the confirmed identity')
    return entries[0]


def owners(port):
    # The dial-in and callout nodes refer to the same physical serial port.
    peer = port.replace('/dev/cu.', '/dev/tty.')
    paths = [port, peer] if peer != port and Path(peer).exists() else [port]
    # On macOS a single lsof invocation returns 1 if *either* path is idle.
    owners = set()
    for path in paths:
        result = subprocess.run(['/usr/sbin/lsof', '-t', path], capture_output=True, text=True, timeout=5)
        if (result.stderr or result.returncode not in (0, 1) or bool(result.stdout) != (result.returncode == 0)):
            raise RuntimeError('Cannot confirm exclusive serial handoff')
        owners.update(map(int, result.stdout.split()))
    return owners


@contextmanager
def helper():
    with tempfile.TemporaryDirectory(prefix='sr-usb-') as folder:
        exe = Path(folder) / 'reconnect'
        subprocess.run(['/usr/bin/xcrun', 'clang', '-Wall', '-Werror', '-Wno-deprecated-declarations',
                        Path(__file__).with_name('reconnect.c'), '-framework', 'IOKit', '-framework',
                        'CoreFoundation', '-o', exe], check=True, timeout=30)

        def reconnect(port, ident, entry):
            if usb_identity(port) != ident or registry_id(ident) != entry:
                raise RuntimeError('USB identity changed before reconnect')
            subprocess.run([exe], input=f"{entry} {bytes.fromhex(ident)[::-1].hex(':')}\n",
                           text=True, check=True, timeout=10)
        yield reconnect
