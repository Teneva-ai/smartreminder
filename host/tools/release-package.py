"""Build the byte-reproducible Release asset from the installer inputs only."""
import argparse
import hashlib
import io
from pathlib import Path
import plistlib
import re
import tarfile

ROOT = Path(__file__).resolve().parents[2]
FILES = """
install.sh flash.sh uninstall.sh integrations/dsh/cordis.patch.yml
host/agentreminder.js host/bluetooth.js host/bluetooth/agentreminder-bluetooth
host/codex-approval-cli host/codex-approval-proxy.js host/codex-hooks.js
host/configure-codex-dock.js host/open-codex.sh host/tools/hardware-check.js
host/tsnet/darwin-arm64.gz host/tsnet/darwin-amd64.gz
host/tailnet.js host/uninstall.js host/wifi.js host/workbuddy.js
host/menu-bar/Info.plist host/menu-bar/Main.swift host/menu-bar/DeviceSetup.swift
host/menu-bar/UpdateCheck.swift host/menu-bar/WiFiSettings.swift
host/menu-bar/en.lproj/InfoPlist.strings host/menu-bar/zh-Hans.lproj/InfoPlist.strings
firmware/release/waveshare-amoled-2.16/SHA256SUMS
firmware/release/waveshare-amoled-2.16/boot_app0.bin
firmware/release/waveshare-amoled-2.16/bootloader.bin
firmware/release/waveshare-amoled-2.16/partitions.bin
firmware/release/waveshare-amoled-2.16/firmware.bin
firmware/release/folotoy-ai-passport/SHA256SUMS
firmware/release/folotoy-ai-passport/AgentReminder-AI-Passport-app.bin
firmware/release/folotoy-ai-passport/AgentReminder-AI-Passport-full.bin
""".split()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=ROOT / 'dist')
    parser.add_argument('--update', action='store_true', help='refresh the tracked digest before committing')
    args = parser.parse_args()
    version = plistlib.loads((ROOT / 'host/menu-bar/Info.plist').read_bytes())['CFBundleShortVersionString']
    if not re.fullmatch(r'[0-9]{1,9}(\.[0-9]{1,9}){2}', version) or (
            f"const VERSION = '{version}';" not in (ROOT / 'host/agentreminder.js').read_text().splitlines()):
        raise SystemExit('Invalid or inconsistent host and menu versions')

    # Plain USTAR avoids timestamps, host-specific extended attributes and
    # compression differences across publishing machines.
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode='w', format=tarfile.USTAR_FORMAT) as archive:
        for name in sorted(FILES):
            path = ROOT / name
            if not path.is_file() or path.resolve() != path:
                raise SystemExit(f'Expected a regular file at {name}')
            data = path.read_bytes()
            entry = tarfile.TarInfo(name)
            entry.size = len(data)
            if name.endswith(('.sh', 'codex-approval-cli', 'agentreminder-bluetooth')):
                entry.mode = 0o755
            archive.addfile(entry, io.BytesIO(data))
    digest = hashlib.sha256(buffer.getvalue()).hexdigest()
    asset = f'AgentReminder-{version}-{digest[:12]}.tar'
    record = f'{digest}  {asset}\n'.encode('ascii')
    manifest = ROOT / 'release-package.sha256'
    if args.update:
        manifest.write_bytes(record)
    elif not manifest.exists() or manifest.read_bytes() != record:
        raise SystemExit('Stale release-package.sha256. Rebuild with --update before committing.')
    args.output.mkdir(parents=True, exist_ok=True)
    (args.output / asset).write_bytes(buffer.getvalue())
    print(args.output / asset)


if __name__ == '__main__':
    main()
