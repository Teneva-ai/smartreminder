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
host/help.zh.md host/help.en.md host/linux-service.js host/smartreminder.js host/agentreminder.js host/launchers.js host/mac-helper.js host/desktop-inbox.js host/bluetooth.js host/bluetooth/smartreminder-helper
host/codex-approval-cli host/codex-approval-proxy.js host/codex-hooks.js host/codex-voice.js host/voice-history.js host/voice-desktop.js
host/configure-codex-dock.js host/open-codex.sh host/tools/hardware-check.js
host/tsnet/darwin-arm64.gz host/tsnet/darwin-amd64.gz
host/device-pairing.js host/tailnet.js host/uninstall.js host/wifi.js host/workbuddy.js host/antigravity.js host/event-model.js
host/agent-adapters.js host/command-hooks.js host/antigravity-progress.js host/AntigravityProgress.swift
host/hook-launcher.js host/HookLauncher.swift host/agent-notices.js host/AgentNotices.swift
host/menu-bar/Info.plist host/menu-bar/Help.swift host/menu-bar/DesktopInbox.swift host/menu-bar/Main.swift host/menu-bar/DeviceSetup.swift
host/menu-bar/InboxKeyboard.swift host/menu-bar/InboxImages.swift host/menu-bar/InboxDictation.swift host/menu-bar/DesktopWorkspace.swift host/menu-bar/DesktopSettings.swift host/menu-bar/SmartReminder.icns
host/menu-bar/UpdateCheck.swift host/menu-bar/WiFiSettings.swift host/menu-bar/PortableKey.swift
host/menu-bar/CodexSettings.swift host/menu-bar/CodexLogin.swift host/menu-bar/io.github.popomars.agentreminder.codex-login.plist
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


def check_firmware(versions):
    boards = {
        'waveshare-amoled-2.16': 'waveshare-amoled-2.16',
        'folotoy-passport': 'folotoy-ai-passport',
    }
    if versions.keys() != boards.keys():
        raise SystemExit('Expected versions for both supported boards')
    for board, folder in boards.items():
        prefix = f'firmware/release/{folder}/'
        expected = []
        for name in FILES:
            if not name.startswith(prefix) or not name.endswith('.bin'):
                continue
            data = (ROOT / name).read_bytes()
            if b'tailnetChallenge' in data or b'tailnet-config' in data:
                raise SystemExit(f'Experimental board enrollment must not ship in {name}')
            expected.append(f'{hashlib.sha256(data).hexdigest()}  {Path(name).name}')
            # The firmware reports the NUL-terminated fwVersion string from the image.
            if name.endswith(('firmware.bin', '-app.bin', '-full.bin')):
                if (versions[board] + '\0').encode() not in data:
                    raise SystemExit(f'Firmware version mismatch for {name}')
        if sorted((ROOT / prefix / 'SHA256SUMS').read_text().splitlines()) != sorted(expected):
            raise SystemExit(f'Firmware checksums do not match {board}')


def check_help(version, boards):
    header = (f"# SmartReminder {version} · AI Passport {boards['folotoy-passport']} · "
              f"Waveshare {boards['waveshare-amoled-2.16']}")
    for lang in ('zh', 'en'):
        manual = (ROOT / 'host' / f'help.{lang}.md').read_text(encoding='utf-8')
        title, *topics = re.split(r'^## ', manual, flags=re.M)
        if title.strip() != header or len(topics) != 10:
            raise SystemExit(f'Stale help versions or missing topics in help.{lang}.md')
        for i, topic in enumerate(topics, 1):
            heading, _, body = topic.partition('\n')
            if not heading.startswith(f'{i:02} · ') or not body.strip():
                raise SystemExit(f'Missing or misplaced topic {i:02} in help.{lang}.md')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=ROOT / 'dist')
    parser.add_argument('--update', action='store_true', help='refresh the tracked digest before committing')
    args = parser.parse_args()
    info = plistlib.loads((ROOT / 'host/menu-bar/Info.plist').read_bytes())
    version = info['CFBundleShortVersionString']
    check_firmware(info['AgentReminderFirmwareVersions'])
    check_help(version, info['AgentReminderFirmwareVersions'])
    for component, target in {'service': version, **info['AgentReminderFirmwareVersions']}.items():
        notes = info.get('SmartReminderChanges', {}).get(component, {})
        if notes.get('version') != target or any(
                not isinstance(notes.get(lang), str) or not notes[lang].strip()
                or len(notes[lang]) > 400 or not notes[lang].isprintable() for lang in ('zh', 'en')):
            raise SystemExit(f'Missing or invalid bilingual notes for {component} {target}')
    if not re.fullmatch(r'[0-9]{1,9}(\.[0-9]{1,9}){2}', version) or (
            f"const VERSION = '{version}';" not in (ROOT / 'host/smartreminder.js').read_text().splitlines()):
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
            if name.endswith(('.sh', 'codex-approval-cli', 'smartreminder-helper', 'host/smartreminder.js')):
                entry.mode = 0o755
            archive.addfile(entry, io.BytesIO(data))
    digest = hashlib.sha256(buffer.getvalue()).hexdigest()
    asset = f'AgentReminder-{version}-{digest[:12]}.tar'
    # Old GitHub clients hard-code this filename in their catalog parser.
    record = f'{digest}  {asset}\n'.encode('ascii')
    public = f'SmartReminder-{version}-{digest[:12]}.tar'
    manifest = ROOT / 'release-package.sha256'
    if args.update:
        manifest.write_bytes(record)
    elif not manifest.exists() or manifest.read_bytes() != record:
        raise SystemExit('Stale release-package.sha256. Rebuild with --update before committing.')
    args.output.mkdir(parents=True, exist_ok=True)
    (args.output / asset).write_bytes(buffer.getvalue())
    (args.output / public).write_bytes(buffer.getvalue())
    print(args.output / public)


if __name__ == '__main__':
    main()
