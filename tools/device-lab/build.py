"""Local, pinned emulator tools and PlatformIO images. No device discovery or upload."""
import hashlib
import json
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys
import tarfile
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
CACHE = ROOT / '.runtime' / 'device-lab'
PY = CACHE / 'venv/bin/python'
EMU = CACHE / 'esp-emu'
TARGETS = {'passport': 'folotoy-passport', 'wave': 'esp32s3'}
BOARDS = {'passport': 'folotoy-passport', 'wave': 'waveshare-amoled-2.16'}
PHYSICAL = ('serial', 'serial-ble')
BLE_STREAM = ('stream-ble', 'serial-ble')
STREAM = ('stream', 'serial', *BLE_STREAM)


def staged_profile(backend):
    return {'serial': 'stream', 'serial-ble': 'stream-ble'}.get(backend, backend)


def assisted(board, backend):
    return board == 'wave' and backend in ('sim-hci', 'stream-ble')


VERSION = '1.7.0'
SOURCE = 'b6a3fa9c29d4c1f4ae53bf5849239dbc34f92b08'
KITS = {
    'aarch64-apple-darwin': '355f45c052ff3422b8a2e1a9100c1823027d1b7701415aff0b7c849eb8b55ee7',
    'x86_64-unknown-linux-gnu': '1f76d0a7857846cbbb5d2f0c2ab56bc1c3109097722e003b859b9c6b544dc95d',
    'aarch64-unknown-linux-gnu': 'e03f0197ac27fb785fa96de2e7f82a508d07c50f2af243aedc1c807411b0c03a',
}
BUS = {
    '__init__.py': 'ae5029c23d6d597393e2cf515344962d9ec32ad3e2153a52d21ce1c900dfe979',
    'wire.py': 'e543d07e61f43196d446264d6398867a2e271cc04c486f124dfc1289e6372e24',
    'device.py': 'fcc050aabbb9585d741c0934c79285184410fc6033edcb921a2e484b67c25a05',
}


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def source_digest():
    """Include local edits, removals and new files that git rev-parse cannot see."""
    paths = subprocess.check_output(
        ['git', 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--',
         'firmware', 'tools/device-lab', 'host'], cwd=ROOT)
    digest = hashlib.sha256()
    for name in sorted(set(paths.split(b'\0')) - {b''}):
        path = ROOT / os.fsdecode(name)
        if path.is_file():
            digest.update(name + b'\0' + hashlib.sha256(path.read_bytes()).digest())
    return digest.hexdigest()


def artifacts(build):
    """Bind the ESP-IDF application descriptor to the ELF used by ESP-EMU."""
    app = (build / 'firmware.bin').read_bytes()
    elf = sha(build / 'firmware.elf')
    if app[176:208].hex() != elf:
        raise ValueError('The firmware application and emulator ELF do not match')
    return dict(app=hashlib.sha256(app).hexdigest(), elf=elf, loader=sha(build / 'bootloader.bin'),
                partitions=sha(build / 'partitions.bin'))


def current_stream(build, sources):
    """Do not silently attribute yesterday's staged USB application to today's checkout."""
    proof = build / 'lab-build.json'
    current = artifacts(build)
    if not proof.is_file() or json.loads(proof.read_text()) != dict(sources=sources, artifacts=current):
        raise ValueError('Stale USB image or missing build record. Rebuild the stream profile.')
    return current


def download(url, target, checksum):
    if target.is_file() and sha(target) == checksum:
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=CACHE) as tmp:
        part = Path(tmp) / 'download'
        subprocess.run(['curl', '-fsSL', '--proto', '=https', '--retry', '3', '--max-time', '180',
                        url, '-o', part], check=True)
        if sha(part) != checksum:
            raise RuntimeError(f'Unexpected SHA-256 for {target.name}')
        part.replace(target)


def setup():
    if not shutil.which('node'):
        raise RuntimeError('Node.js is required for the SmartReminder host')
    cpu = platform.machine().replace('arm64', 'aarch64')
    system = {'Darwin': 'apple-darwin', 'Linux': 'unknown-linux-gnu'}.get(platform.system())
    kit = f'{cpu}-{system}'
    if kit not in KITS:
        raise RuntimeError(f'No pinned ESP-EMU kit for {kit}')
    CACHE.mkdir(parents=True, exist_ok=True)
    name = f'esp-emu-{VERSION}-{kit}'
    archive = CACHE / (name + '.tar.gz')
    download(f'https://github.com/espressif/esp-emulator/releases/download/v{VERSION}/{archive.name}',
             archive, KITS[kit])
    with tarfile.open(archive, 'r:gz') as bundle:
        binary = bundle.extractfile(f'{name}/esp-emu').read()
        if not EMU.exists() or EMU.read_bytes() != binary:
            with tempfile.NamedTemporaryFile(dir=CACHE, delete=False) as f:
                f.write(binary)
            Path(f.name).chmod(0o700)
            Path(f.name).replace(EMU)
    for filename, digest in BUS.items():
        download(f'https://raw.githubusercontent.com/espressif/esp-emulator/{SOURCE}/tools/cosim_tcp/{filename}',
                 CACHE / 'cosim_tcp' / filename, digest)
    if not PY.exists():
        subprocess.run([sys.executable, '-m', 'venv', CACHE / 'venv'], check=True)
    subprocess.run([PY, '-m', 'pip', 'install', '--disable-pip-version-check', '-r', HERE / 'requirements.txt'],
                   check=True)
    subprocess.run([EMU, '--version'], check=True)


def emulator_command(work):
    # The runtime workaround is version-specific. Upgrades must be deliberate.
    config = work / 'emulator.json'
    config.write_text('{"autoupdate":false}')
    command = [EMU, '--config', config]
    version = subprocess.check_output([*command, '--version'], stderr=subprocess.DEVNULL, text=True)
    if version.strip() != 'esp-emu ' + VERSION:
        raise RuntimeError('Unexpected emulator version. Run lab.py setup.')
    return command


def compile_board(board, project, log):
    pio = os.environ.get('PLATFORMIO') or PY.with_name('pio')
    env = os.environ.copy()
    for key in ('PLATFORMIO_BUILD_FLAGS', 'PLATFORMIO_BUILD_DIR', 'PLATFORMIO_SRC_DIR',
                'PLATFORMIO_EXTRA_SCRIPTS', 'PLATFORMIO_DEFAULT_ENVS', 'PASSPORT_WANLI_500_PROFILE'):
        env.pop(key, None)
    with log.open('w') as output:
        result = subprocess.run([pio, 'run', '-e', TARGETS[board]], cwd=project, stdout=output,
                                stderr=subprocess.STDOUT, env=env)
    if result.returncode:
        raise RuntimeError(f'Build failed, see {log}')
    build = project / '.pio/build' / TARGETS[board]
    stream = project.name.endswith('-stream')
    check_profile(build / 'firmware.bin', stream, ble=project.name.endswith('-ble-stream'))
    if stream:
        sources = (project / 'lab-sources').read_text()
        if sources != source_digest():
            raise RuntimeError('Lab inputs changed during staging or build')
        (build / 'lab-build.json').write_text(json.dumps(dict(sources=sources, artifacts=artifacts(build))))
    return build


def check_profile(path, stream, *, ble=False):
    data = path.read_bytes()
    for marker in (b'@SR1 id', b'lab-contact', b'lab-reboot', b'lab-fresh', b'sr-device-lab'):
        if (marker in data) != stream:
            raise ValueError(f'Unexpected USB test profile in {path.name}')
    if (b'lab-cue-suppressed' in data) != stream or (stream and b'PCM bursts written' in data):
        raise ValueError(f'Unexpected speaker profile in {path.name}')
    for marker in (b'lab-radio', b'lab-drop', b'lab-commit', b'SmartReminder Lab', b'ble-rx %s'):
        if (marker in data) != ble or (ble and not stream):
            raise ValueError(f'Unexpected Bluetooth test profile in {path.name}')


def stage_stream(src, *, ble=False):
    """Fail closed if the firmware attachment points move. Edit staged copies only."""
    for file in src.glob('*.cpp'):
        source = file.read_text()
        if '"ar"' in source:
            file.write_text(source.replace('"ar"', '"sr-device-lab"'))

    def insert(file, before, after):
        path = src / file
        code = path.read_text()
        if code.count(before) != 1:
            raise RuntimeError(f'Review the USB test attachment point in {file}: {before}')
        path.write_text(code.replace(before, after))

    # Fresh lab NVS has its own default, which may be louder than the user's.
    # Keep settings and capture intact. Stop before the codec, amp and PCM path,
    # including previews and the first cue after a reset or lost USB session.
    playback = '    if (capture != Capture::idle || selected == SoundLevel::muted) continue;'
    insert('notification_sound.cpp', playback, playback + '''
    Serial.println(R"({"t":"log","msg":"lab-cue-suppressed"})");
    continue;''')
    insert('ui.cpp', 'static BoardDisplay lcd;', '#include "lab_display.h"\nstatic LabDisplay lcd;')
    insert('main.cpp', '#include "usb_presence.h"', '#include "usb_presence.h"\n#include "lab_stream.h"')
    insert('main.cpp', '  ui_init();', '  ui_init();\n  LabStream::begin();')
    insert('main.cpp', '  pump(Serial, usbBuf, CH_USB);', '  LabStream::poll();\n  pump(Serial, usbBuf, CH_USB);')
    if ble:
        # The lab uses a separate local address and service ID. Keep the real
        # GATT server, pairing, encrypted session and inbox paths intact.
        insert('main.cpp', '  uint64_t mac = ESP.getEfuseMac();', '  uint64_t mac = LabStream::radioId();')
        insert('main.cpp', '  if (deserializeJson(m, line)) return;', '''  if (deserializeJson(m, line)) return;
  if (ch == CH_USB) {
    if (!LabStream::accept(m)) return;
    if (m["t"] == "lab-radio") {
      usbActive = false;
      clearPairing();
      releaseUsb();
      LabStream::radioOnly();
      return;
    }
  } else if (ch != CH_BLE || !LabStream::receive(m)) return;''')
        insert('main.cpp', '    disconnected(CH_BLE);\n  });',
               '    disconnected(CH_BLE);\n    LabStream::disconnected();\n  });')
        insert('ble_transport.cpp', '#include "ble_transport.h"', '#include "ble_transport.h"\n#include "lab_stream.h"')
        insert('ble_transport.cpp', 'BLEDevice::init("SmartReminder");', 'BLEDevice::init("SmartReminder Lab");')
        insert('ble_transport.cpp', 'void startAdvertising() {',
               'void startAdvertising() {\n  if (!LabStream::advertising()) return;')
        insert('ble_transport.cpp', '  if (!authenticated) timing.authenticated(millis());',
               '  if (!authenticated) LabStream::negotiated(server->getPeerMTU(connection));\n'
               '  if (!authenticated) timing.authenticated(millis());')
    else:
        insert('main.cpp', '  if (deserializeJson(m, line)) return;',
               '  if (deserializeJson(m, line) || ch != CH_USB || !LabStream::accept(m)) return;')
        insert('ble_transport.cpp', 'bool enabled = true;', 'bool enabled = false;')
        insert('ble_transport.cpp', '  linkClosed = onDisconnect;', '  linkClosed = onDisconnect;\n  if (!enabled) return;')
        insert('ble_transport.cpp', 'bool ble_set_enabled(bool value) {',
               'bool ble_set_enabled(bool value) {\n  return false;')
    insert('wifi_transport.cpp', 'WifiPolicy mode = WifiPolicy::on;', 'WifiPolicy mode = WifiPolicy::off;')
    insert('wifi_transport.cpp', '  receiveMessage = receive; linkClosed = disconnected;',
           '  receiveMessage = receive; linkClosed = disconnected;\n  if (mode == WifiPolicy::off) return;')
    insert('wifi_transport.cpp', 'bool wifi_set_policy(WifiPolicy value) {',
           'bool wifi_set_policy(WifiPolicy value) {\n  return false;')
    for name in ('lab_stream.cpp', 'lab_stream.h', 'lab_display.h'):
        shutil.copyfile(HERE / 'firmware' / name, src / name)


def virtual_ble(board, backend):
    return (backend == 'stream-ble' or (board, backend) == ('passport', 'emu') or
            (board == 'wave' and backend in ('hci', 'sim-hci', 'stock-hci')))


def project_for(board, backend, prepare=True):
    """Keep lab-only builds and flags outside firmware/, including its .pio directory."""
    source = ROOT / 'firmware'
    if backend not in ('emu', 'sim-hci', 'stock-hci', 'hci', 'stream', 'stream-ble'):
        raise ValueError('Unknown virtual board profile')
    if backend in ('hci', 'sim-hci', 'stock-hci') and board != 'wave':
        raise ValueError('The S3 HCI variants are specific to Waveshare')
    if backend in ('emu', 'sim-hci', 'stock-hci'):
        return source
    suffix = '-ble-stream' if backend == 'stream-ble' else '-stream'
    project = CACHE / 'variants' / ('wave-idle' if backend == 'hci' else board + suffix)
    if not prepare:
        return project
    project.mkdir(parents=True, exist_ok=True)
    if backend in STREAM:
        (project / 'lab-sources').write_text(source_digest())
    # Preserve the compiler cache, but never compile a source removed from Git.
    for folder in ('src', 'lib', 'include', 'scripts'):
        target = project / folder
        if target.exists():
            shutil.rmtree(target)
        shutil.copytree(source / folder, target)
    for table in source.glob('partitions*.csv'):
        shutil.copyfile(table, project / table.name)
    if backend == 'hci':
        shutil.copyfile(HERE / 'firmware/s3_idle.cpp', project / 'src/s3_idle.cpp')
        flags = '  -DSR_LAB_S3_IDLE\n  -Wl,--wrap=vApplicationGetIdleTaskMemory\n'
    else:
        stage_stream(project / 'src', ble=backend == 'stream-ble')
        flags = '  -DSR_LAB_STREAM\n'
        if backend == 'stream-ble':
            flags += '  -DSR_LAB_BLE\n'
    deps = Path('.pio/libdeps') / TARGETS[board]
    if (source / deps).is_dir() and not (project / deps).exists():
        shutil.copytree(source / deps, project / deps)
    ini = (source / 'platformio.ini').read_text()
    (project / 'platformio.ini').write_text(ini.replace('build_flags =\n', 'build_flags =\n' + flags))
    return project


PASSPORT_RELEASE = 'AgentReminder-AI-Passport-'


def release(board):
    folder = ROOT / 'firmware/release' / ('folotoy-ai-passport' if board == 'passport' else BOARDS[board])
    expected = {name: digest for digest, name in
                (line.split() for line in (folder / 'SHA256SUMS').read_text().splitlines() if line.strip())}
    names = ([PASSPORT_RELEASE + s for s in ('app.bin', 'full.bin')] if board == 'passport' else
             ['bootloader.bin', 'partitions.bin', 'boot_app0.bin', 'firmware.bin'])
    for name in names:
        if sha(folder / name) != expected.get(name):
            raise ValueError(f'Bundled firmware checksum mismatch for {name}')
    return folder


def app_binary(board, build, backend):
    if backend == 'release' and board == 'passport':
        return build / (PASSPORT_RELEASE + 'app.bin')
    return build / 'firmware.bin'


def image(board, build, dest, backend='emu'):
    """Assemble flash in a temporary directory. Never edit the build or read a board."""
    app = app_binary(board, build, backend)
    layout = {0: build / 'bootloader.bin', 0x8000: build / 'partitions.bin', 0x10000: app}
    if board == 'passport' and backend == 'release':
        original = (build / (PASSPORT_RELEASE + 'full.bin')).read_bytes()
        if original[0x10000:] != app.read_bytes() or original[0x9000:0xf000] != b'\xff' * 0x6000:
            raise ValueError('Unexpected Passport release layout')
        layout = {0: dest / 'prefix.bin', 0x10000: app}
        layout[0].write_bytes(original[:0x9000])
    if board == 'wave':
        layout[0xe000] = ROOT / 'firmware/release/waveshare-amoled-2.16/boot_app0.bin'
    if backend == 'release' or (board == 'wave' and backend == 'emu'):
        # Bundles lack the matching ELF needed by HCI. Virtual S3 BLE startup
        # hits an IDLE0 canary on ESP-EMU 1.7.0 without the test-only stack.
        csv = dest / 'settings.csv'
        csv.write_text('key,type,encoding,value\nar,namespace,,\nbt-enabled,data,u8,0\n')
        layout[0x9000] = dest / 'settings.bin'
        subprocess.run([sys.executable, '-m', 'esp_idf_nvs_partition_gen', 'generate', csv, layout[0x9000],
                        '0x5000' if board == 'wave' else '0x6000'], stdout=subprocess.DEVNULL, check=True)
    flash = dest / 'flash.bin'
    with flash.open('wb') as out:
        for offset, path in sorted(layout.items()):
            if out.tell() > offset:
                raise ValueError('Overlapping firmware partitions')
            out.write(b'\xff' * (offset - out.tell()))
            out.write(path.read_bytes())
    if backend == 'release':
        return flash, None
    elf = dest / 'firmware.elf'
    shutil.copyfile(build / 'firmware.elf', elf)
    return flash, elf


if __name__ == '__main__':
    setup()
