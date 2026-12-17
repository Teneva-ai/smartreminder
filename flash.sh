#!/usr/bin/env bash
set -euo pipefail
umask 077

port=
baud=460800
board=waveshare-amoled-2.16
bootstrap_python=${AGENTREMINDER_BOOTSTRAP_PYTHON:-python3}
check=false
menu_update=false
mode=normal
device_id=
expected_firmware=
lang=${AGENTREMINDER_LANG:-en}
say() { if [[ "$lang" == en ]]; then printf '%s\n' "$2"; else printf '%s\n' "$1"; fi; }
usage() {
  say '用法：bash flash.sh [--board waveshare-amoled-2.16|folotoy-passport] [--port DEVICE] [--baud RATE] [--check] [--lang zh|en]' \
      'Usage: bash flash.sh [--board waveshare-amoled-2.16|folotoy-passport] [--port DEVICE] [--baud RATE] [--check] [--lang zh|en]'
}
while (( $# )); do
  case "$1" in
    --board)
      case "${2:-}" in waveshare-amoled-2.16|folotoy-passport) board=$2;; *) usage >&2; exit 2;; esac
      shift 2;;
    --port) [[ -n ${2:-} ]] || { usage >&2; exit 2; }; port=$2; shift 2;;
    --baud) [[ ${2:-} =~ ^[0-9]+$ ]] || { usage >&2; exit 2; }; baud=$2; shift 2;;
    --lang) case "${2:-}" in zh|en) lang=$2;; *) usage >&2; exit 2;; esac; shift 2;;
    --check) check=true; shift;;
    --legacy-passport) mode=legacy-passport; shift;;
    --menu-update) menu_update=true; shift;;
    --device-id) [[ ${2:-} =~ ^[0-9A-Fa-f]{12}$ ]] || { usage >&2; exit 2; }; device_id=$2; shift 2;;
    --expected-firmware) [[ ${2:-} =~ ^[0-9]{1,9}\.[0-9]{1,9}\.[0-9]{1,9}$ ]] || { usage >&2; exit 2; }; expected_firmware=$2; shift 2;;
    -h|--help) usage; exit 0;;
    *) usage >&2; exit 2;;
  esac
done

if [[ -n "$device_id$expected_firmware" ]] && { ! "$menu_update" || [[ -z "$device_id" || -z "$expected_firmware" ]]; }; then
  usage >&2
  exit 2
fi

if [[ "$mode" == legacy-passport && ( "$board" != folotoy-passport || -z "$device_id" || -n "$port" ) ]]; then
  usage >&2
  exit 2
fi

root="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
case "$board" in
  folotoy-passport)
    image_dir="$root/firmware/release/folotoy-ai-passport"
    chip=esp32c3;;
  waveshare-amoled-2.16)
    image_dir="$root/firmware/release/waveshare-amoled-2.16"
    chip=esp32s3;;
esac
# Both installation paths check bundled images before touching a live app.
# Use system utilities so checking firmware never requires a Python environment.
verify_images() (
  cd "$image_dir" || exit 1
  if [[ "$board" == folotoy-passport ]]; then
    app=AgentReminder-AI-Passport-app.bin
    full=AgentReminder-AI-Passport-full.bin
    expected="$app $full"
  else
    expected="bootloader.bin partitions.bin boot_app0.bin firmware.bin"
  fi
  # Reject duplicate, missing and unexpected names before giving the list to a checksum tool.
  awk -v names="$expected" '
    BEGIN { n=split(names, files); for (i=1; i<=n; i++) need[files[i]]=1 }
    NF != 2 || length($1) != 64 || $1 !~ /^[0-9a-f]+$/ || !($2 in need) { exit 1 }
    # Some checksum utilities skip malformed lines and still return success.
    $0 != ($1 "  " $2) { exit 1 }
    { delete need[$2] }
    END { if (NR != n) exit 1 }
  ' SHA256SUMS || exit 1
  if command -v sha256sum >/dev/null; then
    sha256sum -c SHA256SUMS >/dev/null || exit 1
  else
    shasum -a 256 -c SHA256SUMS >/dev/null || exit 1
  fi
  if [[ "$board" == folotoy-passport ]]; then
    # ESP image magic, little-endian ESP32-C3 chip ID and the app at offset 0x10000.
    [[ $(od -An -tx1 -N1 "$app" | tr -d '[:space:]') == e9 &&
       $(od -An -tx1 -j12 -N2 "$app" | tr -d '[:space:]') == 0500 &&
       $(wc -c < "$full") -le 3211264 ]] || exit 1
    tail -c +65537 "$full" | cmp -s - "$app" || exit 1
  fi
)
if ! verify_images; then
  say '固件不完整或校验失败。请从仓库完整下载后重试。' 'Firmware files are missing or failed verification. Download them again.' >&2
  exit 1
fi
say '固件 SHA-256 校验通过。' 'Firmware SHA-256 verification passed.'
if "$check"; then exit 0; fi

if [[ "$bootstrap_python" = /* && ! -x "$bootstrap_python" ]]; then bootstrap_python=python3; fi
if ! "$bootstrap_python" -c 'import hashlib, venv' 2>/dev/null; then
  say '刷机需要带 venv 的 Python 3。请安装后重试。' 'Install Python 3 with venv before writing device firmware.' >&2
  exit 1
fi

state_dir="${AGENTREMINDER_HOME:-"$HOME/.agentreminder"}"
export AGENTREMINDER_HOME="$state_dir"
env_dir="$state_dir/flash/esptool-4.9.0"
python="${AGENTREMINDER_FLASH_PYTHON:-"$env_dir/bin/python"}"
if [[ ! -x "$python" ]]; then
  if [[ -n ${AGENTREMINDER_FLASH_PYTHON:-} ]]; then
    say "找不到指定的 Python：$python" "Python executable not found: $python" >&2
    exit 1
  fi
  "$bootstrap_python" -m venv "$env_dir"
fi
if ! "$python" -c 'import esptool, serial; assert esptool.__version__ == "4.9.0"' 2>/dev/null; then
  # pip may use a private mirror or a signed wheel URL. Only report hosts to the bell.
  "$bootstrap_python" - "$python" "$lang" <<'PY'
import os, re, subprocess, sys
from urllib.parse import urlsplit

result = subprocess.run([sys.argv[1], '-m', 'pip', '--disable-pip-version-check', 'install', '-v', 'esptool==4.9.0'],
                        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors='replace')
if result.returncode:
    english = sys.argv[2] == 'en'
    def domains(line):
        names = re.findall(r"""host=['"]([a-zA-Z0-9.-]+)['"]""", line)
        for url in re.findall(r'https?://[^\s]+', line):
            try:
                names.append(urlsplit(url).hostname or '')
            except ValueError:
                pass
        return {host for host in names if re.fullmatch(r'[a-zA-Z0-9.-]{1,253}', host)}

    failed, indexes = set(), set()
    for line in result.stdout.splitlines():
        if 'Looking in indexes:' in line:
            indexes.update(domains(line))
        elif re.search(r'retrying|could not fetch|error|timed out|connection|failed', line, re.I):
            failed.update(domains(line))
    if failed:
        hosts = ', '.join(sorted(failed))
        sys.exit(f'Could not download esptool dependencies from {hosts}. Check your network or proxy and retry.'
                 if english else f'刷机工具依赖下载失败（{hosts}）。请检查网络或代理后重试。')
    if re.search(r'retrying|timed out|connection|could not fetch|network is unreachable', result.stdout, re.I):
        hosts = ', '.join(sorted(indexes or domains(os.getenv('PIP_INDEX_URL', '')) or {'pypi.org', 'files.pythonhosted.org'}))
        sys.exit(f'pip did not identify the failed host. Check access to {hosts}.'
                 if english else f'pip 未提供失败的域名，请检查能否访问 {hosts}。')
    sys.exit('Could not install esptool 4.9.0. Check Python and pip.' if english else '无法安装 esptool 4.9.0，请检查 Python 和 pip。')
PY
fi

if [[ -z "$port" ]]; then
  port="$("$python" - "$lang" <<'PY'
import sys
from serial.tools import list_ports

ports = [p.device for p in list_ports.comports() if (p.vid, p.pid) == (0x303a, 0x1001)]
if len(ports) != 1:
    message = ("Connect one Espressif USB Serial/JTAG board or pass --port."
               if sys.argv[1] == 'en' else "请只连接一台 Espressif USB Serial/JTAG 设备，或用 --port 指定串口。")
    sys.exit(message + (" " + ", ".join(ports) if ports else ""))
print(ports[0])
PY
)"
fi
[[ -c "$port" ]] || { say "找不到串口：$port" "Serial port not found: $port" >&2; exit 1; }
host="$root/host/agentreminder.js"
table_dir=
restart_daemon=false
lock="$state_dir/firmware-update.pid"
mkdir -p "$state_dir"
"$bootstrap_python" - "$lock" "$$" "$lang" <<'PY_LOCK'
import fcntl, os, sys

filename, owner, language = sys.argv[1:]
with open(filename, 'a+') as lock:
    fcntl.flock(lock, fcntl.LOCK_EX)
    lock.seek(0)
    current = lock.read().strip()
    if current.isdecimal() and int(current) > 0:
        try:
            os.kill(int(current), 0)
        except ProcessLookupError:
            current = ""
        except PermissionError:
            pass
        if current:
            sys.exit("A firmware update is already in progress." if language == "en" else "已有固件更新正在进行。")
    lock.seek(0)
    lock.truncate()
    lock.write(owner + '\n')
PY_LOCK
cleanup() {
  : > "$lock"
  if [[ -n "$table_dir" ]]; then
    rm -f "$table_dir/partitions.bin"
    rmdir "$table_dir"
  fi
  if "$restart_daemon"; then node "$host" start; fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
if "$menu_update"; then
  node "$host" firmware-prepare "$lang" "$device_id" "$board" "$port" "$expected_firmware" "$mode"
elif [[ -f "$host" ]] && command -v node >/dev/null; then
  if node "$host" stop --if-running; then
    restart_daemon=true
  else
    stop_code=$?
    if [[ "$stop_code" != 3 ]]; then exit "$stop_code"; fi
  fi
fi

esptool=("$python" -m esptool --chip "$chip" --port "$port" --baud "$baud" --before default_reset --after hard_reset)
if [[ "$board" == folotoy-passport ]]; then
  table_dir="$(mktemp -d "${TMPDIR:-/tmp}/agentreminder-partitions.XXXXXXXX")"
  application="$image_dir/AgentReminder-AI-Passport-app.bin"
  say "正在检查 AI Passport 的分区表：$port" "Checking the AI Passport partition table on $port"
  validator="$bootstrap_python"
  if [[ "$mode" == legacy-passport ]]; then
    validator="$python"
  else
    "${esptool[@]}" read_flash 0x8000 0x1000 "$table_dir/partitions.bin" --no-progress
  fi
  "$validator" - "$table_dir/partitions.bin" "$application" "$lang" "$mode" "$port" "$device_id" "$baud" <<'PY_PASSPORT'
from hashlib import md5
from pathlib import Path
from struct import unpack
import sys

table_path, image, lang, mode, port, device_id, baud = sys.argv[1:]
size = Path(image).stat().st_size
english = lang == 'en'

def validate(table):
    partitions = []
    verified = False
    if len(table) == 0x1000:
        for offset in range(0, 0xC00, 32):
            record = table[offset:offset + 32]
            if record[:16] == b'\xeb\xeb' + b'\xff' * 14:
                padding = table[offset + 32:]
                verified = record[16:] == md5(table[:offset]).digest() and padding == b'\xff' * len(padding)
                break
            magic, kind, subtype, start, length, _, flags = unpack('<HBBII16sI', record)
            if (magic != 0x50AA or start < 0x9000 or length == 0 or start + length > 0x800000
                    or start % 0x1000 or length % 0x1000):
                break
            partitions.append((start, start + length, kind, subtype, flags))

    partitions.sort()
    apps = [(start, end, subtype, flags) for start, end, kind, subtype, flags in partitions if kind == 0]
    overlap = any(left[1] > right[0] for left, right in zip(partitions, partitions[1:]))
    if (not verified or overlap or len(apps) != 1 or apps[0][0] != 0x10000
            or apps[0][1] < 0x310000 or apps[0][2:] != (0, 0)
            or size > apps[0][1] - apps[0][0]):
        sys.exit("Unsupported AI Passport partition layout. No firmware was written."
                 if english else "AI Passport 分区布局不兼容，本次没有写入固件。")

if mode == 'legacy-passport':
    import esptool
    # Keep one open serial session from chip identification through write.
    # ESP.getEfuseMac() formats the six base MAC bytes as a little-endian integer.
    esp = esptool.detect_chip(port)
    try:
        if (esp.CHIP_NAME != 'ESP32-C3' or esp.secure_download_mode or esp.IS_STUB
                or bytes(esp.read_mac())[::-1].hex() != device_id.lower()):
            sys.exit("USB chip identity mismatch. Nothing written." if english else "USB 芯片与配对设备不符，未写入固件。")
        esp.flash_spi_attach(0)
        validate(esp.read_flash(0x8000, 0x1000))
        print("Identity verified. Updating the application…" if english else "设备身份已核对，正在更新应用分区…", flush=True)
        esptool.main(['--chip', 'esp32c3', '--port', port, '--baud', baud, '--after', 'hard_reset',
                      'write_flash', '-z', '--flash_mode', 'keep', '--flash_freq', 'keep',
                      '--flash_size', 'keep', '0x10000', image], esp=esp)
    except BaseException:
        esp.hard_reset()
        raise
    finally:
        esp._port.close()
else:
    validate(Path(table_path).read_bytes())
PY_PASSPORT
  if [[ "$mode" != legacy-passport ]]; then
    say "正在写入 AI Passport 的应用分区：$port" "Flashing the AI Passport application partition on $port"
    "${esptool[@]}" write_flash -z --flash_mode keep --flash_freq keep --flash_size keep 0x10000 "$application"
  fi
else
  say "正在为微雪 ESP32-S3-Touch-AMOLED-2.16 刷机：$port" "Flashing Waveshare ESP32-S3-Touch-AMOLED-2.16 on $port"
  "${esptool[@]}" write_flash -z --flash_mode dio --flash_freq 80m --flash_size 16MB \
    0x0000 "$image_dir/bootloader.bin" \
    0x8000 "$image_dir/partitions.bin" \
    0xe000 "$image_dir/boot_app0.bin" \
    0x10000 "$image_dir/firmware.bin"
fi
say '刷机成功。设备重启后即可通过 USB 配对。' 'Flashing complete. Once the board restarts, you can pair it over USB.'
