#!/usr/bin/env bash
# AgentReminder-Update: 1
set -euo pipefail
umask 077

# Release policy. Keep this self-contained for older menus that download
# only install.sh and pass --ref SHA without a repository.
primary_repo=Teneva-ai/smartreminder
primary_branch=main
publisher=$primary_repo
repo=
ref=$primary_branch
expected_version=
plist_hash=
update_digest=
update_chunks=
pinned=false
use_checkout=true
platform=$(uname -s)
pair=true
menu_bar=false
if [[ "$platform" == Darwin ]]; then menu_bar=true; fi
install_hooks=true
refresh_codex_hooks=false
init_tailnet=false
autostart=true
systemd=false
flash=false
check_env=false
board=
flash_port=
flash_baud=
lang=en
language_explicit=false
preference="${AGENTREMINDER_HOME:-"$HOME/.agentreminder"}/app/language"
if [[ -f "$preference" ]]; then
  saved=$(cat "$preference")
  case "$saved" in en|zh) lang=$saved; language_explicit=true;; esac
fi
agents=()
auto_workbuddy=false
auto_antigravity=false
say() { if [[ "$lang" == en ]]; then printf '%s\n' "$2"; else printf '%s\n' "$1"; fi; }
usage() {
  say '用法：bash install.sh [--check-env] [--agent codex|claude|dsh|workbuddy|antigravity] [--ref REF] [--flash [--board waveshare-amoled-2.16|folotoy-passport] [--port DEVICE] [--baud RATE]] [--menu-bar|--no-menu-bar] [--skip-hooks] [--refresh-codex-hooks] [--no-pair] [--init-tailnet] [--no-autostart|--systemd] [--lang zh|en]' \
      'Usage: bash install.sh [--check-env] [--agent codex|claude|dsh|workbuddy|antigravity] [--ref REF] [--flash [--board waveshare-amoled-2.16|folotoy-passport] [--port DEVICE] [--baud RATE]] [--menu-bar|--no-menu-bar] [--skip-hooks] [--refresh-codex-hooks] [--no-pair] [--init-tailnet] [--no-autostart|--systemd] [--lang zh|en]'
}
while (( $# )); do
  case "$1" in
    --agent)
      case "${2:-}" in codex|claude|dsh|workbuddy|antigravity) agents+=("$2");; *) usage >&2; exit 2;; esac
      shift 2;;
    --repository)
      case "${2:-}" in "$primary_repo") repo=$2;; *) usage >&2; exit 2;; esac
      pinned=true; shift 2;;
    --expected-version) expected_version=${2:-}; pinned=true; shift 2;;
    --plist-sha256) plist_hash=${2:-}; pinned=true; shift 2;;
    --update-digest) update_digest=${2:-}; pinned=true; shift 2;;
    --update-chunks) update_chunks=${2:-}; pinned=true; shift 2;;
    --ref)
      if [[ ! ${2:-} =~ ^[A-Za-z0-9._/-]+$ || $2 == *..* || $2 == /* ]]; then usage >&2; exit 2; fi
      ref=$2; use_checkout=false
      shift 2;;
    --check-env) check_env=true; shift;;
    --flash) flash=true; shift;;
    --board)
      case "${2:-}" in waveshare-amoled-2.16|folotoy-passport) board=$2;; *) usage >&2; exit 2;; esac
      shift 2;;
    --port) [[ -n ${2:-} ]] || { usage >&2; exit 2; }; flash_port=$2; shift 2;;
    --baud) [[ ${2:-} =~ ^[0-9]+$ ]] || { usage >&2; exit 2; }; flash_baud=$2; shift 2;;
    --lang) case "${2:-}" in zh|en) lang=$2; language_explicit=true;; *) usage >&2; exit 2;; esac; shift 2;;
    --menu-bar) menu_bar=true; shift;;
    --no-menu-bar) menu_bar=false; shift;;
    --skip-hooks) install_hooks=false; shift;;
    --refresh-codex-hooks) refresh_codex_hooks=true; shift;;
    --no-pair) pair=false; shift;;
    --init-tailnet) init_tailnet=true; shift;;
    --systemd) systemd=true; shift;;
    --no-autostart) autostart=false; shift;;
    -h|--help) usage; exit 0;;
    *) usage >&2; exit 2;;
  esac
done

if "$pinned" && { "$use_checkout" || ! "$menu_bar" || [[ -z $repo || ! $ref =~ ^[a-f0-9]{40}$ ||
    ! $expected_version =~ ^[0-9]{1,9}\.[0-9]{1,9}\.[0-9]{1,9}$ || ! $plist_hash =~ ^[a-f0-9]{64}$ ]]; }; then
  usage >&2; exit 2
fi

repo=${repo:-$publisher}

case "$platform" in Darwin|Linux) ;; *) say '目前安装脚本支持 macOS 和 Linux。' 'The installer supports macOS and Linux.' >&2; exit 1;; esac
# GUI updates and fresh shells may lack the package manager directories.
export PATH="$PATH:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin"
require_tool() {
  command -v "$1" >/dev/null || {
    say "缺少 ${1}，请安装后重试。" "Missing $1. Install it and retry." >&2
    exit 1
  }
}
command -v node >/dev/null && node -e 'process.exit(+process.versions.node.split(".")[0] < 18 ? 1 : 0)' || {
  say '请安装或升级到 Node.js 18 或更新版本，再重新运行安装器。' 'Install or update to Node.js 18 or newer, then rerun the installer.' >&2
  exit 1
}
source_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
install_dir="${AGENTREMINDER_HOME:-"$HOME/.agentreminder"}/app"
download=false
if ! "$use_checkout" || [[ ! -f "$source_dir/host/smartreminder.js" || "$source_dir" == "$install_dir" ]]; then
  download=true
  require_tool curl
  require_tool tar
fi
if "$systemd"; then
  if [[ "$platform" != Linux || "$autostart" != true || "$install_dir" != "$HOME/.agentreminder/app" ]]; then
    say '--systemd 仅支持 Linux 默认安装目录，不能与 --no-autostart 同用。' \
        '--systemd needs the default Linux installation directory and conflicts with --no-autostart.' >&2
    exit 2
  fi
  require_tool systemctl
  systemctl --user show-environment >/dev/null || {
    say '无法连接用户级 systemd。请登录后重试，或去掉 --systemd。' \
        'No systemd user session. Sign in and retry or omit --systemd.' >&2
    exit 1
  }
fi
if "$menu_bar"; then
  if [[ "$platform" != Darwin ]] || (( $(sw_vers -productVersion | cut -d. -f1) < 13 )) ||
     ! xcrun --sdk macosx --show-sdk-path >/dev/null 2>&1 || ! xcrun swiftc --version >/dev/null 2>&1; then
    say '菜单栏应用需要 macOS 13 或更新版本及可用的 Xcode 命令行工具。请运行 xcode-select --install 或更新工具。仅安装后台程序可加 --no-menu-bar。' \
        'The menu bar app requires macOS 13 or later and working Xcode Command Line Tools. Run xcode-select --install or update the tools. For a headless install, add --no-menu-bar.' >&2
    exit 1
  fi
  for tool in plutil ditto open shasum; do require_tool "$tool"; done
fi
if [[ "$platform" == Darwin ]]; then
  case "$(uname -m)" in
    arm64) mesh_arch=arm64 ;;
    x86_64) mesh_arch=amd64 ;;
    *) say '本机架构不支持内置联机组件。' 'Unsupported Mac architecture for embedded networking.' >&2; exit 1 ;;
  esac
  require_tool codesign
fi
mesh_error() {
  say "内置联机组件 smartreminder-mesh ($mesh_arch) 缺失、损坏或无法签名，请重新获取完整安装包。" \
      "The embedded smartreminder-mesh component ($mesh_arch) is missing, damaged or could not be signed. Download the complete installer again." >&2
  exit 1
}
# The same preflight runs for a local checkout and a downloaded package.
# The optional output is always inside the private staging directory.
unpack_mesh() {
  node -e 'const fs = require("node:fs");
    const b = require("node:zlib").gunzipSync(fs.readFileSync(process.argv[1]), { maxOutputLength: 128 << 20 });
    const cpu = process.argv[2] === "arm64" ? 0x0100000c : 0x01000007;
    if (b.length < 32 || b.readUInt32LE(0) !== 0xfeedfacf || b.readUInt32LE(4) !== cpu) process.exit(1);
    if (process.argv[3]) fs.writeFileSync(process.argv[3], b, { mode: 0o700, flag: "wx" })' \
    "$source_dir/host/tsnet/darwin-$mesh_arch.gz" "$mesh_arch" "$@" 2>/dev/null || mesh_error
}
if "$init_tailnet" && ! "$menu_bar"; then
  say '--init-tailnet 需要 macOS 菜单栏应用。' '--init-tailnet requires the macOS menu bar app.' >&2
  exit 2
fi
python=$(command -v python3 || true)
if "$flash"; then
  python=${AGENTREMINDER_BOOTSTRAP_PYTHON:-$python}
  if [[ -z "$python" ]] || ! "$python" -c 'import hashlib, venv' 2>/dev/null; then
    say '刷机需要带 venv 的 Python 3。' 'Flashing requires Python 3 with venv.' >&2
    exit 1
  fi
fi
if ! "$flash" && [[ -n "$board$flash_port$flash_baud" ]]; then
  usage >&2
  exit 2
fi

if "$check_env"; then
  if [[ "$platform" == Darwin ]] && ! "$download"; then
    unpack_mesh
  fi
  say '当前安装模式的环境检查通过。' 'Prerequisites for the selected installation mode passed.'
  if "$menu_bar" && ! "$flash"; then
    say '仅实际刷机时需要 Python 3 和 venv。' 'Writing device firmware also requires Python 3 with venv.'
  fi
  exit 0
fi
if "$install_hooks" && (( ${#agents[@]} == 0 )); then
  if command -v codex >/dev/null || [[ -n ${CODEX_HOME:-} || -d "$HOME/.codex" ||
    -x "/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex" ||
    -x "$HOME/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex" ]]; then agents+=(codex); fi
  if command -v claude >/dev/null || [[ -n ${CLAUDE_CONFIG_DIR:-} || -d "$HOME/.claude" ]]; then agents+=(claude); fi
  if command -v dsh >/dev/null; then agents+=(dsh); fi
  if command -v agy >/dev/null || command -v antigravity >/dev/null ||
    [[ -d "$HOME/.gemini/antigravity" || -d "$HOME/.gemini/antigravity-ide" || -d "$HOME/.gemini/antigravity-cli" ||
       -d /Applications/Antigravity.app || -d "$HOME/Applications/Antigravity.app" ]]; then
    auto_antigravity=true
  fi
  if [[ -d "$HOME/.workbuddy" || -d /Applications/WorkBuddy.app || -d "$HOME/Applications/WorkBuddy.app" ]]; then
    auto_workbuddy=true
  fi
fi

mkdir -p "$install_dir/host/tools" "$install_dir/integrations/dsh"
stage="$(mktemp -d "$install_dir/.install.XXXXXXXX")"
menu_stage=
# Restore the runtime as well as the bundle if activation fails. Keep
# the backup on disk if an I/O error prevents restoration.
replaced=()
cleanup() {
  local status=$? file
  trap - EXIT
  if (( status != 0 )); then
    if [[ -s "$stage/changed-settings" ]]; then
      node -e 'require(process.argv[1]).restoreInstall(process.argv[2])' \
        "$install_dir/host/launchers.js" "$stage/changed-settings" || echo 'Check agent settings after rollback.' >&2
    fi
    if "$systemd" && [[ -f "$stage/service.json" ]]; then
      node "$install_dir/host/linux-service.js" restore "$stage/service.json" || echo 'Check smartreminder.service after rollback.' >&2
    fi
    for file in "${replaced[@]+"${replaced[@]}"}"; do
      if [[ -e "$stage/previous/$file" || -L "$stage/previous/$file" ]]; then
        mv -f "$stage/previous/$file" "$install_dir/$file"
      else
        rm -f "$install_dir/$file"
      fi
    done
  fi
  rm -rf "$stage"
  if [[ -n "$menu_stage" && ! -e "$menu_stage/previous.app" && ! -L "$menu_stage/previous.app" ]]; then
    rm -rf "$menu_stage"
  fi
  exit "$status"
}
trap cleanup EXIT
sha=
files=(uninstall.sh host/uninstall.js host/smartreminder.js host/agentreminder.js host/launchers.js host/mac-helper.js host/bluetooth.js host/codex-approval-proxy.js host/codex-approval-cli host/open-codex.sh host/configure-codex-dock.js
  host/tools/hardware-check.js integrations/dsh/cordis.patch.yml)
add_firmware() {
  local firmware_id=$1
  shift
  local firmware_dir="firmware/release/$firmware_id"
  files+=("$firmware_dir/SHA256SUMS")
  local image
  for image in "$@"; do files+=("$firmware_dir/$image"); done
}
if "$flash" || "$menu_bar"; then
  files+=(flash.sh)
  if "$menu_bar" || [[ "$board" != folotoy-passport ]]; then
    add_firmware waveshare-amoled-2.16 bootloader.bin partitions.bin boot_app0.bin firmware.bin
  fi
  if "$menu_bar" || [[ "$board" == folotoy-passport ]]; then
    add_firmware folotoy-ai-passport AgentReminder-AI-Passport-app.bin AgentReminder-AI-Passport-full.bin
  fi
fi
if [[ "$board" == folotoy-passport ]]; then
  board_args=(--board "$board")
else
  # The default also works with flash.sh from older refs.
  board_args=()
fi
if [[ "$platform" == Darwin ]]; then
  files+=(host/bluetooth/smartreminder-helper)
  mkdir -p "$install_dir/host/bluetooth"
fi
# The old and new menu both pass a full SHA. Only interactive branch/tag
# installs need to spend a REST request resolving a ref.
if "$download"; then
  # The bell may have no shell environment. Let macOS evaluate proxies,
  # bypass rules and PAC for each URL, just as it does for the signed feed.
  # Keep the installer self-contained for previously released menus.
  transport=curl
  if [[ $platform == Darwin && $menu_bar == true && -z ${https_proxy:-}${HTTPS_PROXY:-}${all_proxy:-}${ALL_PROXY:-} ]]; then
    transport=URLSession
    cat > "$stage/Download.swift" <<'SWIFT'
import Foundation

// Stream into private staging only. Report a numeric error, never a signed
// redirect URL, credentials or the underlying proxy diagnostics.
final class Download: NSObject, URLSessionDataDelegate, @unchecked Sendable {
    let output: FileHandle
    let limit: Int
    let allowRedirect: Bool
    var offset = 0
    var received = 0
    init(_ output: FileHandle, _ limit: Int, _ allowRedirect: Bool) {
        self.output = output
        self.limit = limit
        self.allowRedirect = allowRedirect
    }
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        // Only hand a GitHub release redirect back to the shell's allowlist.
        guard allowRedirect, let url = request.url, url.scheme == "https" else { exit(47) }
        print(url.absoluteString)
        exit(0)
    }
    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
                    completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        guard let http = response as? HTTPURLResponse else { exit(22) }
        switch http.statusCode {
        case 200:
            // An edge may ignore Range and return a complete object.
            do { try output.truncate(atOffset: 0) } catch { exit(23) }
        case 206 where offset > 0:
            let prefix = "bytes \(offset)-"
            guard let range = http.value(forHTTPHeaderField: "Content-Range"), range.hasPrefix(prefix),
                  let size = Int(range.split(separator: "/").last ?? ""), size > offset, size <= limit,
                  range == "\(prefix)\(size - 1)/\(size)" else { exit(33) }
            do { try output.seek(toOffset: UInt64(offset)) } catch { exit(23) }
            received = offset
        case 416: exit(33)
        default: exit(22)
        }
        guard response.expectedContentLength <= limit - received else { exit(63) }
        completionHandler(.allow)
    }
    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        guard data.count <= limit - received else { exit(63) }
        do { try output.write(contentsOf: data) } catch { exit(23) }
        received += data.count
    }
    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        if let error = error {
            let code = (error as NSError).code
            try? FileHandle.standardError.write(contentsOf: Data("\(code)\n".utf8))
            exit(56)
        }
        exit(received > 0 ? 0 : 18)
    }
}
let args = CommandLine.arguments
guard args.count == 5, let url = URL(string: args[1]), url.scheme == "https",
      let file = FileHandle(forWritingAtPath: args[2]), let limit = Int(args[3]) else { exit(2) }
let config = URLSessionConfiguration.ephemeral
config.timeoutIntervalForRequest = limit > 512 ? 120 : 30
config.timeoutIntervalForResource = limit > 512 ? 900 : 120
config.httpCookieStorage = nil
let delegate = Download(file, limit, args[4] == "release")
let session = URLSession(configuration: config, delegate: delegate, delegateQueue: nil)
var request = URLRequest(url: url)
if args[4] == "chunk" {
    let offset = try file.seekToEnd()
    guard offset < limit else { exit(33) }
    request.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
    if offset > 0 {
        delegate.offset = Int(offset)
        request.setValue("bytes=\(offset)-", forHTTPHeaderField: "Range")
    }
}
if args[4] == "revision" { request.setValue("application/vnd.github.sha", forHTTPHeaderField: "Accept") }
session.dataTask(with: request).resume()
dispatchMain()
SWIFT
    if ! xcrun swiftc "$stage/Download.swift" -o "$stage/download"; then
      say '无法构建系统下载工具，请检查 Xcode 命令行工具。' \
          'Cannot build the system downloader. Check Xcode Command Line Tools.' >&2
      exit 1
    fi
  fi
  network_error() {
    local code=$2
    if [[ $transport == URLSession && -s "$stage/network-error" ]]; then
      local detail
      detail=$(head -c 12 "$stage/network-error")
      if [[ $detail =~ ^-?[0-9]+$ ]]; then code=$detail; fi
    fi
    say "下载失败（$1，$transport ${code}）。请检查网络或代理后重试。" \
        "Download failed ($1, $transport $code). Check your network or proxy and retry." >&2
  }
  # The caller checks the digest before using the file. Never append a retry.
  transfer() {
    local mode=$1 url=$2 output=$3 limit=$4
    if [[ $mode == chunk ]]; then : >> "$output"; else : > "$output"; fi
    if [[ $transport == URLSession ]]; then
      "$stage/download" "$url" "$output" "$limit" "$mode" 2>"$stage/network-error"
      return
    fi
    local flags=(-q -fsS --proto '=https' --connect-timeout 15 --max-filesize "$limit")
    if [[ $mode != release ]]; then flags+=(-L --proto-redir '=https' --max-redirs 0); fi
    case "$mode" in
      chunk)
        flags+=(-H 'Accept-Encoding: identity')
        if [[ -s $output ]]; then flags+=(--continue-at -); fi;;
      revision) flags+=(-H 'Accept: application/vnd.github.sha');;
      release) flags+=(-w '%{redirect_url}');;
    esac
    if [[ $mode == revision || $mode == checksum ]]; then
      curl "${flags[@]}" --max-time 120 "$url" > "$output" 2>/dev/null
    else
      curl "${flags[@]}" --max-time 900 -o "$output" "$url" 2>/dev/null
    fi
  }
  fetch() {
    local mode=$1 url=$2 output=$3 limit=$4 host attempt status
    host=${url#https://}
    host=${host%%/*}
    for attempt in 1 2 3; do
      if transfer "$mode" "$url" "$output" "$limit" > "$stage/response"; then
        cat "$stage/response"
        return
      else
        status=$?
      fi
      case "$status" in
        5|6|7|18|22|28|35|52|55|56|92) (( attempt == 3 )) && break; sleep "$attempt";;
        *) break;;
      esac
    done
    network_error "$host" "$status"
    return "$status"
  }
  download_package() {
    local url=$1 output=$2 redirect
    # Release assets normally redirect to a signed GitHub CDN URL. Do not
    # follow arbitrary redirects or send any GitHub credentials.
    redirect=$(fetch release "$url" "$output" 67108864) || return 1
    case "$redirect" in
      '') return 0;;
      https://release-assets.githubusercontent.com/*|https://objects.githubusercontent.com/*)
        fetch asset "$redirect" "$output" 67108864;;
      *) say 'github.com 返回了不受支持的下载地址。' 'Unsupported download redirect from github.com.' >&2; return 1;;
    esac
  }
  sha=$ref
  if [[ ! $sha =~ ^[a-f0-9]{40}$ ]]; then
    fetch revision "https://api.github.com/repos/$repo/commits/$ref" "$stage/revision" 512
    sha=$(cat "$stage/revision")
    [[ $sha =~ ^[a-f0-9]{40}$ ]] || exit 1
  fi
  if [[ -n $update_digest || -n $update_chunks ]]; then
    # The menu verifies the signed manifest before invoking this script.
    [[ $update_digest =~ ^[a-f0-9]{64}$ && $update_chunks =~ ^[a-f0-9]{64}(,[a-f0-9]{64}){0,7}$ ]] || exit 2
    version=$expected_version
    digest=$update_digest
    IFS=, read -ra parts <<< "$update_chunks"
    # Private, bounded cache outside the rollback stage. A partial file is
    # never trusted, even when it came from a previous signed update.
    cache="$install_dir/.update-cache"
    node - "$cache" "$digest" "${parts[@]}" <<'NODE'
const fs = require('node:fs');
const [dir, digest, ...parts] = process.argv.slice(2);
try { fs.mkdirSync(dir, {mode:0o700}); }
catch (error) { if (error.code !== 'EEXIST') throw error; }
const owner = fs.lstatSync(dir);
if (!owner.isDirectory() || owner.uid !== process.getuid() || (owner.mode & 0o077)) {
  throw Error('Unsafe update cache');
}
const keep = new Set(parts.map(hash => digest + '-' + hash));
for (const file of fs.readdirSync(dir)) {
  if (!/^[a-f0-9]{64}-[a-f0-9]{64}$/.test(file)) continue;
  const path = dir + '/' + file;
  const stat = fs.lstatSync(path);
  if (!keep.has(file) || !stat.isFile() || stat.nlink !== 1 || stat.uid !== process.getuid() ||
      (stat.mode & 0o077) || stat.size > 8388608) fs.unlinkSync(path);
}
NODE
    append_verified() {
      [[ -s "$1" ]] || return 1
      node -e 'const fs = require("node:fs");
        const [file, hash, target] = process.argv.slice(1);
        const b = fs.readFileSync(file);
        if (!b.length || b.length > 8388608 ||
            require("node:crypto").createHash("sha256").update(b).digest("hex") !== hash) process.exit(1);
        fs.appendFileSync(target, b)' "$1" "$2" "$stage/package.tar"
    }
    get_part() {
      local part=$1 file="$cache/$digest-$1" host attempt status
      if append_verified "$file" "$part"; then return 0; fi
      for host in updates.teneva.ai smartreminder-updates.pages.dev; do
        for attempt in 1 2; do
          status=0
          transfer chunk "https://$host/v1/objects/$part.bin" "$file" 8388608 || status=$?
          if append_verified "$file" "$part"; then return 0; fi
          case "$status" in
            # Bad digest, refused range, or excessive length. Retry cleanly.
            0|33|36|63) : > "$file";;
            23) return 23;;
          esac
          if (( attempt == 1 )); then sleep 1; fi
        done
        if (( status != 0 )); then
          network_error "$host" "$status"
        else
          say "来自 ${host} 的更新分块校验失败。" "Update chunk verification failed for $host." >&2
        fi
      done
      return 1
    }
    : > "$stage/package.tar"
    for part in "${parts[@]}"; do
      if get_part "$part"; then continue; else status=$?; fi
      if (( status == 23 )); then
        say '无法写入更新缓存，请检查磁盘空间和权限。' 'Cannot write the update cache. Check disk space and permissions.' >&2
        exit 23
      fi
      # No version discovery, unsigned checksum or remote URL from GitHub.
      # Use only the exact public tar named by the verified feed.
      asset="SmartReminder-$version-${digest:0:12}.tar"
      say '两个更新域名均失败，正在尝试 github.com 官方发布包。' \
          'Both update hosts failed. Trying the official release on github.com.' >&2
      download_package "https://github.com/$primary_repo/releases/download/v$version/$asset" "$stage/package.tar" || exit 1
      break
    done
  else
    # Authenticate the package against the selected commit, independently
    # of the mutable Release assets. Never take a download URL from metadata.
    fetch checksum "https://raw.githubusercontent.com/$repo/$sha/release-package.sha256" "$stage/checksum" 512
    record=$(cat "$stage/checksum")
    pattern='^([0-9a-f]{64})  (AgentReminder-([0-9]{1,9}\.[0-9]{1,9}\.[0-9]{1,9})-([0-9a-f]{12})\.tar)$'
    if [[ ! $record =~ $pattern ]]; then echo 'Invalid release-package.sha256' >&2; exit 1; fi
    digest=${BASH_REMATCH[1]}
    # The catalog retains the old client spelling. Both assets have the pinned digest.
    asset=${BASH_REMATCH[2]/#AgentReminder-/SmartReminder-}
    version=${BASH_REMATCH[3]}
    prefix=${BASH_REMATCH[4]}
    if [[ ${digest:0:12} != "$prefix" || ( -n "$expected_version" && $version != "$expected_version" ) ]]; then
      echo 'Inconsistent package version or digest.' >&2; exit 1
    fi
    expected_version=$version
    if ! download_package "https://github.com/$repo/releases/download/v$version/$asset" "$stage/package.tar"; then
      say '完整安装包暂不可用，请稍后重试。' 'Release package unavailable. Please try again later.' >&2
      exit 1
    fi
  fi
  actual=$(node -e 'process.stdout.write(require("node:crypto").createHash("sha256")
    .update(require("node:fs").readFileSync(process.argv[1])).digest("hex"))' "$stage/package.tar")
  if [[ $actual != "$digest" ]]; then
    say '安装包 SHA-256 校验失败，请检查下载来源。' 'Release package SHA-256 mismatch. Check the download source.' >&2; exit 1
  fi
  if [[ -n $update_chunks ]]; then
    # Verify the same signed object list for the independent archive too.
    node - "$stage/package.tar" "${parts[@]}" <<'NODE'
const [file, ...parts] = process.argv.slice(2);
const data = require('node:fs').readFileSync(file);
const size = 8388608;
if (Math.ceil(data.length / size) !== parts.length || parts.some((hash, i) =>
    require('node:crypto').createHash('sha256').update(data.subarray(i * size, (i + 1) * size)).digest('hex') !== hash)) {
  throw Error('Signed update chunk list mismatch');
}
NODE
    for part in "${parts[@]}"; do rm -f "$cache/$digest-$part"; done
    rmdir "$cache" 2>/dev/null || true
  fi
  source_dir="$stage/package"
  mkdir "$source_dir"
  # The builder emits regular files only. Reject links, devices and
  # non-relative paths before extracting into a private empty directory.
  tar -tvf "$stage/package.tar" | awk 'substr($0,1,1) != "-" {exit 1}'
  tar -tf "$stage/package.tar" | awk '!/^[A-Za-z0-9_-][A-Za-z0-9._\/-]*$/ || /(^|\/)\.\.(\/|$)/ || seen[$0]++ {exit 1}'
  tar -xf "$stage/package.tar" -C "$source_dir"
  cmp -s "${BASH_SOURCE[0]}" "$source_dir/install.sh" || { echo 'Installer mismatch.' >&2; exit 1; }
  grep -Fxq "const VERSION = '$version';" "$source_dir/host/smartreminder.js" || exit 1
fi
if [[ "$platform" == Linux && -f "$source_dir/host/linux-service.js" ]]; then
  files+=(host/linux-service.js)
  node --check "$source_dir/host/linux-service.js"
elif "$systemd"; then
  say '所选版本不支持 --systemd。' 'This revision does not support --systemd.' >&2
  exit 2
fi
if grep -Fq 'function showHelp(' "$source_dir/host/smartreminder.js"; then
  files+=(host/help.zh.md host/help.en.md)
fi
if [[ "$platform" == Darwin && -f "$source_dir/host/AntigravityProgress.swift" ]]; then
  files+=(host/AntigravityProgress.swift)
  if grep -Fq "require('./agent-notices')" "$source_dir/host/smartreminder.js"; then
    files+=(host/HookLauncher.swift host/AgentNotices.swift)
  fi
fi
for file in "${files[@]}"; do
  mkdir -p "$stage/$(dirname "$file")"
  cp "$source_dir/$file" "$stage/$file"
done
# Fetch runtime modules only when the selected revision uses them.
for module in tailnet workbuddy antigravity antigravity-progress agent-notices hook-launcher agent-adapters command-hooks event-model codex-hooks codex-voice voice-history voice-desktop desktop-inbox wifi device-pairing; do
  if grep -Fq "require('./$module')" "$stage/host/smartreminder.js" ||
     { [[ "$module" == hook-launcher && -f "$stage/host/agent-notices.js" ]] &&
       grep -Fq "require('./$module')" "$stage/host/agent-notices.js"; } ||
     { [[ ( "$module" == voice-history || "$module" == voice-desktop ) && -f "$stage/host/codex-voice.js" ]] &&
       grep -Fq "require('./$module')" "$stage/host/codex-voice.js"; }; then
    file="host/$module.js"
    cp "$source_dir/$file" "$stage/$file"
    node --check "$stage/$file"
    files+=("$file")
  fi
done
if [[ "$platform" == Darwin ]] && grep -Fq 'tailnet.watchAccount(' "$stage/host/smartreminder.js"; then
  codesign --verify --strict "$stage/host/bluetooth/smartreminder-helper"
  mesh="$stage/host/smartreminder-mesh"
  unpack_mesh "$mesh"
  codesign --force --sign - "$mesh" && codesign --verify --strict "$mesh" || mesh_error
  files+=(host/smartreminder-mesh)
  # A daemon from the previous installation can still be active until the
  # signed app completes the handoff. Keep its helper paths valid.
  ln -s smartreminder-mesh "$stage/host/smart-mesh"
  ln -s smartreminder-helper "$stage/host/bluetooth/agentreminder-bluetooth"
  files+=(host/smart-mesh host/bluetooth/agentreminder-bluetooth)
fi
if "$auto_antigravity" && [[ -f "$stage/host/antigravity.js" ]]; then agents+=(antigravity); fi
if "$auto_workbuddy" && [[ -f "$stage/host/workbuddy.js" ]]; then agents+=(workbuddy); fi
if "$install_hooks"; then
  for agent in "${agents[@]+"${agents[@]}"}"; do
    if [[ "$agent" == antigravity && ! -f "$stage/host/antigravity.js" ]]; then
      say '所选版本不支持 Antigravity。' 'The selected revision does not support Antigravity.' >&2
      exit 2
    fi
    if [[ "$agent" == workbuddy && ! -f "$stage/host/workbuddy.js" ]]; then
      say '所选版本不支持 WorkBuddy。' 'The selected revision does not support WorkBuddy.' >&2
      exit 2
    fi
  done
  if (( ${#agents[@]} == 0 )); then
    say '未找到 agent。安装 agent 后可用 --agent 选项配置 hooks。' \
        'No agent detected. After installing one, rerun with the --agent option to configure hooks.' >&2
    if ! "$menu_bar" && [[ "$platform" != Linux ]]; then exit 1; fi
  fi
fi
if "$menu_bar"; then
  mkdir -p "$stage/menu-bar"
  for file in Main.swift Info.plist; do
    cp "$source_dir/host/menu-bar/$file" "$stage/menu-bar/$file"
  done
  if "$init_tailnet" && ! grep -Fq -- '--init-tailnet' "$stage/menu-bar/Main.swift"; then
    say '所选版本不支持 --init-tailnet。' 'The selected revision does not support --init-tailnet.' >&2
    exit 2
  fi
  menu_app=SmartReminder.app
  menu_dir="$(cd "$install_dir" && pwd -P)"
  legacy_menu="$menu_dir/AgentReminder.app"
  if [[ -z ${AGENTREMINDER_HOME:-} ]]; then
    mkdir -p "$HOME/Applications"
    menu_dir="$(cd "$HOME/Applications" && pwd -P)"
  fi
  menu_target="$menu_dir/$menu_app"
  previous_name="$menu_dir/AgentReminder.app"
  menu_path="$menu_target"
  # Validate the existing bundle before migrating its name. Never follow a
  # link at the new destination, or displace a second installed app.
  if [[ -L "$menu_target" ]]; then
    say "已有其他应用程序链接：$menu_target" "Another app link already exists at $menu_target." >&2
    exit 1
  elif [[ ! -e "$menu_target" && ( -e "$previous_name" || -L "$previous_name" ) ]]; then
    menu_path="$previous_name"
  elif [[ -d "$previous_name" && ! -L "$previous_name" && -f "$previous_name/Contents/Resources/Installation.json" ]] &&
       node -e 'if (!require(process.argv[1]).inspect(process.argv[2], process.argv[3])) process.exit(1)' \
         "$stage/host/launchers.js" "$previous_name" "$install_dir/.."; then
    say "同时发现两个应用，请先核对 $menu_target 和 $previous_name。" \
        "Two installations found. Check $menu_target and $previous_name before updating." >&2
    exit 1
  fi
  if [[ -L "$menu_path" ]]; then
    node -e '
      const fs = require("node:fs"), path = require("node:path");
      const [link, expected] = process.argv.slice(1);
      const target = path.resolve(path.dirname(link), fs.readlinkSync(link));
      const canonical = path.join(fs.realpathSync(path.dirname(target)), path.basename(target));
      if (canonical !== expected) process.exit(1);
    ' "$menu_path" "$legacy_menu" 2>/dev/null || {
      say "已有其他应用程序链接：$menu_path" "Another app link already exists at $menu_path." >&2
      exit 1
    }
  elif [[ -e "$menu_path" ]]; then
    if [[ "$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$menu_path/Contents/Info.plist" 2>/dev/null || true)" != io.github.popomars.agentreminder.menu ]] ||
       ! node -e 'const c = require(process.argv[1]); if (c.statePath !== process.argv[2]) process.exit(1)' \
         "$menu_path/Contents/Resources/Installation.json" "$(cd "$install_dir/.." && pwd -P)" 2>/dev/null; then
      say "已有其他应用程序：$menu_path" "Another app already exists at $menu_path." >&2
      exit 1
    fi
  fi
  # Check the same directory entry again after compilation, including dangling links.
  menu_identity() {
    node -e 'const s = require("node:fs").lstatSync(process.argv[1], { throwIfNoEntry: false });
      if (s) console.log(s.dev + ":" + s.ino)' "$menu_path"
  }
  previous_entry=$(menu_identity)
  # Verify the checked catalog and host before compiling or changing live files.
  # Migrate the language from pre-0.6.4 signed bundles without modifying them.
  if ! "$language_explicit" && [[ -f "$menu_path/Contents/Resources/Installation.json" ]]; then
    saved=$(node -p 'require(process.argv[1]).language' "$menu_path/Contents/Resources/Installation.json" 2>/dev/null || true)
    case "$saved" in en|zh) lang=$saved;; esac
  fi
  staged_plist="$stage/menu-bar/Info.plist"
  if "$pinned"; then
    [[ "$(shasum -a 256 "$staged_plist" | cut -d' ' -f1)" == "$plist_hash" ]] || {
      echo 'Update catalog checksum mismatch.' >&2; exit 1
    }
  fi
  previous_version=
  if [[ -n $sha || -f "$menu_path/Contents/Info.plist" ]]; then
    plutil -convert json -o "$stage/catalog.json" "$staged_plist"
    if [[ -f "$menu_path/Contents/Info.plist" ]]; then
      cp "$menu_path/Contents/Info.plist" "$stage/current.plist"
      plutil -convert json -o "$stage/current.json" "$stage/current.plist"
    fi
    node - "$stage" "$expected_version" "$pinned" <<'JS'
const fs = require('node:fs');
const [stage, expected, pinned] = process.argv.slice(2);
const next = require(stage + '/catalog.json');
const version = next.CFBundleShortVersionString;
const host = fs.readFileSync(stage + '/host/smartreminder.js', 'utf8');
if (next.CFBundleIdentifier !== 'io.github.popomars.agentreminder.menu' ||
    !/^\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(version) || (expected && version !== expected) ||
    host.match(/^const VERSION = '([^']+)';$/m)?.[1] !== version) throw Error('Inconsistent release');
if (fs.existsSync(stage + '/current.json')) {
  const current = require(stage + '/current.json');
  const compare = (a, b) => a.localeCompare(b, 'en', { numeric: true });
  const delta = compare(version, current.CFBundleShortVersionString);
  const changes = Object.entries(current.AgentReminderFirmwareVersions || {}).map(([key, value]) =>
    compare(next.AgentReminderFirmwareVersions?.[key] || '0.0.0', value));
  if (delta < 0 || changes.some(n => n < 0) || (pinned === "true" && !delta && !changes.some(n => n > 0))) {
    throw Error('Refusing stale update or downgrade');
  }
}
JS
    # Old menus can only show a version. Offer the verified package's notes
    # before replacing files. New menus already showed these exact notes.
    if [[ -f "$stage/current.json" ]]; then
      previous_version=$(node -p 'require(process.argv[1]).CFBundleShortVersionString' "$stage/current.json")
      next_version=$(node -p 'require(process.argv[1]).CFBundleShortVersionString' "$stage/catalog.json")
      if [[ $previous_version != "$next_version" ]]; then
        changes=$(node - "$stage/catalog.json" "$lang" <<'JS'
const catalog = require(process.argv[2]);
const text = catalog.SmartReminderChanges?.service;
if (text?.version === catalog.CFBundleShortVersionString && typeof text[process.argv[3]] === 'string')
  process.stdout.write(text[process.argv[3]]);
JS
)
        printf 'SmartReminder %s → %s\n%s\n' "$previous_version" "$next_version" "$changes"
        if "$pinned" && [[ -n $changes && ${SMARTREMINDER_REVIEWED_REVISION:-} != "$sha" ]]; then
          later=$(say '稍后' 'Later')
          proceed=$(say '安装更新' 'Install update')
          choice=$(osascript - "SmartReminder $previous_version → $next_version" "$changes" "$later" "$proceed" <<'APPLESCRIPT'
on run argv
  try
    set answer to display dialog (item 2 of argv) with title (item 1 of argv) buttons {item 3 of argv, item 4 of argv} default button 2 cancel button 1
    return button returned of answer
  on error number -128
    return item 3 of argv
  end try
end run
APPLESCRIPT
)
          [[ $choice == "$proceed" ]] || exit 0
        fi
      fi
    fi
  fi
  # An ad hoc signature identifies a single build. Only reuse a developer
  # identity explicitly chosen for this app and verified against its leaf.
  signing_identity=${AGENTREMINDER_SIGN_IDENTITY:-}
  if [[ -z "$signing_identity" && -f "$menu_path/Contents/Resources/Installation.json" ]]; then
    signing_identity=$(node -e 'process.stdout.write(require(process.argv[1]).signingIdentity || "")' \
      "$menu_path/Contents/Resources/Installation.json")
    if [[ -n "$signing_identity" ]]; then
      [[ "$signing_identity" =~ ^[0-9a-fA-F]{40}$ ]] || exit 2
      codesign --verify --strict -R="certificate leaf = H\"$signing_identity\"" "$menu_path"
    fi
  fi
  if [[ -n "$signing_identity" && ! "$signing_identity" =~ ^[0-9a-fA-F]{40}$ ]]; then
    say '请用完整的 40 位代码签名证书指纹指定身份。' 'Specify a full 40-digit code signing certificate fingerprint.' >&2
    exit 2
  fi
  menu_contents="$stage/$menu_app/Contents"
  mkdir -p "$menu_contents/MacOS" "$menu_contents/Resources"
  cp "$stage/menu-bar/Info.plist" "$menu_contents/Info.plist"
  if grep -Fq 'SmartReminder.icns' "$stage/menu-bar/Info.plist"; then
    cp "$source_dir/host/menu-bar/SmartReminder.icns" "$menu_contents/Resources/"
  fi
  if grep -Fq 'AgentReminderLocalizedPrivacy' "$stage/menu-bar/Info.plist"; then
    for privacy_language in en zh-Hans; do
      privacy_file="host/menu-bar/$privacy_language.lproj/InfoPlist.strings"
      mkdir -p "$menu_contents/Resources/$privacy_language.lproj"
      cp "$source_dir/$privacy_file" "$menu_contents/Resources/$privacy_language.lproj/InfoPlist.strings"
    done
  fi
  menu_sources=("$stage/menu-bar/Main.swift")
  if grep -Fq 'DesktopInboxController' "$stage/menu-bar/Main.swift"; then
    cp "$source_dir/host/menu-bar/DesktopInbox.swift" "$stage/menu-bar/DesktopInbox.swift"
    menu_sources+=("$stage/menu-bar/DesktopInbox.swift")
    for part in InboxKeyboard InboxImages InboxDictation DesktopWorkspace DesktopSettings; do
      if [[ -f "$source_dir/host/menu-bar/$part.swift" ]]; then
        cp "$source_dir/host/menu-bar/$part.swift" "$stage/menu-bar/$part.swift"
        menu_sources+=("$stage/menu-bar/$part.swift")
      fi
    done
  fi
  if grep -Fq 'CodexLogin.' "$stage/menu-bar/Main.swift"; then
    login_plist=io.github.popomars.agentreminder.codex-login.plist
    mkdir -p "$menu_contents/Library/LaunchAgents"
    cp "$source_dir/host/menu-bar/$login_plist" "$menu_contents/Library/LaunchAgents/"
    cp "$source_dir/host/menu-bar/CodexLogin.swift" "$stage/menu-bar/CodexLogin.swift"
    menu_sources+=("$stage/menu-bar/CodexLogin.swift")
  fi
  if grep -Fq 'CodexSettingsWindow' "$stage/menu-bar/Main.swift"; then
    cp "$source_dir/host/menu-bar/CodexSettings.swift" "$stage/menu-bar/CodexSettings.swift"
    menu_sources+=("$stage/menu-bar/CodexSettings.swift")
  fi
  if grep -Fq 'PortableKey.' "$stage/menu-bar/Main.swift"; then
    cp "$source_dir/host/menu-bar/PortableKey.swift" "$stage/menu-bar/PortableKey.swift"
    menu_sources+=("$stage/menu-bar/PortableKey.swift")
  fi
  if grep -Fq 'HelpController' "$stage/menu-bar/Main.swift"; then
    cp "$source_dir/host/menu-bar/Help.swift" "$stage/menu-bar/Help.swift"
    menu_sources+=("$stage/menu-bar/Help.swift")
    cp "$stage/host/help.zh.md" "$stage/host/help.en.md" "$menu_contents/Resources/"
  fi
  if grep -Fq 'UpdateCheck' "$stage/menu-bar/Main.swift"; then
    cp "$source_dir/host/menu-bar/UpdateCheck.swift" "$stage/menu-bar/UpdateCheck.swift"
    menu_sources+=("$stage/menu-bar/UpdateCheck.swift")
  fi
  if grep -Fq 'DeviceGuideController' "$stage/menu-bar/Main.swift"; then
    cp "$source_dir/host/menu-bar/DeviceSetup.swift" "$stage/menu-bar/DeviceSetup.swift"
    menu_sources+=("$stage/menu-bar/DeviceSetup.swift")
    for model in waveshare-amoled-2.16 folotoy-ai-passport; do
      cp "$stage/firmware/release/$model/SHA256SUMS" "$menu_contents/Resources/$model.sha256"
    done
  fi
  if grep -Fq 'WifiSettingsController' "$stage/menu-bar/Main.swift"; then
    cp "$source_dir/host/menu-bar/WiFiSettings.swift" "$stage/menu-bar/WiFiSettings.swift"
    menu_sources+=("$stage/menu-bar/WiFiSettings.swift")
  fi
  xcrun swiftc -O -parse-as-library -target "$(uname -m)-apple-macos13" -module-cache-path "$stage/swift-cache" \
    "${menu_sources[@]}" -o "$menu_contents/MacOS/SmartReminder"
  # Registered services and old launch commands can address the previous
  # executable directly. Include its relative link in the signed bundle.
  ln -s SmartReminder "$menu_contents/MacOS/AgentReminder"
  installed_revision="$sha"
  if [[ -z "$installed_revision" && -e "$source_dir/.git" ]] &&
     checkout_changes="$(git -C "$source_dir" status --porcelain 2>/dev/null)" &&
     [[ -z "$checkout_changes" ]]; then
    installed_revision="$(git -C "$source_dir" rev-parse HEAD 2>/dev/null || true)"
  fi
  node - "$(cd "$install_dir" && pwd -P)" "$lang" "$(command -v node)" "$python" "$installed_revision" "$signing_identity" "$repo" "$previous_version" > "$menu_contents/Resources/Installation.json" <<'JS'
const path = require('node:path');
const [installDir, language, node, python, revision, signingIdentity, repository, previousVersion] = process.argv.slice(2);
console.log(JSON.stringify({
  // Shell shims and per-session Node links may disappear before GUI login.
  // Preserve stable package-manager links across upgrades.
  node: ['/opt/homebrew/bin/node', '/usr/local/bin/node'].includes(node)
    && require('node:fs').realpathSync(node) === process.execPath ? node : process.execPath,
  ...(python ? { python: path.resolve(python) } : {}), statePath: path.resolve(installDir, '..'), language,
  ...(previousVersion ? { previousVersion } : {}),
  ...(signingIdentity ? { signingIdentity } : {}),
  ...(/^[a-f0-9]{40}$/.test(revision) ? { revision, repository } : {}),
}));
JS
  codesign --sign "${signing_identity:--}" "$stage/$menu_app"
  if [[ -n "$signing_identity" ]]; then
    codesign --verify --strict -R="certificate leaf = H\"$signing_identity\"" "$stage/$menu_app"
  fi
  codesign --verify --strict "$stage/$menu_app"
fi
node --check "$stage/host/smartreminder.js"
node --check "$stage/host/agentreminder.js"
node --check "$stage/host/launchers.js"
node --check "$stage/host/mac-helper.js"
node --check "$stage/host/uninstall.js"
node --check "$stage/host/bluetooth.js"
node --check "$stage/host/codex-approval-proxy.js"
node --check "$stage/host/configure-codex-dock.js"
node --check "$stage/host/tools/hardware-check.js"
if "$menu_bar"; then
  AGENTREMINDER_LANG="$lang" bash "$stage/flash.sh" --check --board waveshare-amoled-2.16
  AGENTREMINDER_LANG="$lang" bash "$stage/flash.sh" --check --board folotoy-passport
elif "$flash"; then
  AGENTREMINDER_LANG="$lang" bash "$stage/flash.sh" --check ${board_args[@]+"${board_args[@]}"}
fi
# An old menu may still have a checked result while another update compiles.
if [[ -f "$stage/current.plist" ]] && ! cmp -s "$stage/current.plist" "$menu_path/Contents/Info.plist"; then
  echo 'Installed version changed. Check for updates again.' >&2
  exit 1
fi
printf '%s\n' "$lang" > "$stage/language"
files+=(language)
for file in "${files[@]}"; do
  mkdir -p "$install_dir/$(dirname "$file")"
  if [[ -e "$install_dir/$file" || -L "$install_dir/$file" ]]; then
    [[ -f "$install_dir/$file" ]] || exit 1
    mkdir -p "$stage/previous/$(dirname "$file")"
    cp -pP "$install_dir/$file" "$stage/previous/$file"
  fi
  replaced+=("$file")
  mv "$stage/$file" "$install_dir/$file"
done
chmod 700 "$install_dir/host/smartreminder.js" "$install_dir/uninstall.sh" "$install_dir/host/codex-approval-cli" "$install_dir/host/open-codex.sh"
if [[ "$platform" == Darwin ]]; then chmod 700 "$install_dir/host/bluetooth/smartreminder-helper"; fi

host="$install_dir/host/smartreminder.js"
if "$flash"; then
  set -- ${board_args[@]+"${board_args[@]}"}
  if [[ -n "$flash_port" ]]; then set -- "$@" --port "$flash_port"; fi
  if [[ -n "$flash_baud" ]]; then set -- "$@" --baud "$flash_baud"; fi
  AGENTREMINDER_LANG="$lang" bash "$install_dir/flash.sh" "$@"
fi

run_host() {
  if [[ "$lang" == en ]]; then
    local output
    if ! output="$(node "$host" "$@" 2>&1)"; then
      printf 'SmartReminder setup failed (%s).\n%s\n' "$1" "$output" >&2
      return 1
    fi
  else
    node "$host" "$@"
  fi
}

if "$systemd"; then
  node "$install_dir/host/linux-service.js" install "$stage/service.json"
  say '已启用用户服务 smartreminder.service。' 'Enabled smartreminder.service for this user.'
fi

export SMARTREMINDER_INSTALL_RECEIPT="$stage/changed-settings"
supports_codex_hook_status=false
if grep -Fq "case 'codex-hook-status':" "$host"; then supports_codex_hook_status=true; fi
if "$install_hooks"; then
  for agent in ${agents[@]+"${agents[@]}"}; do
    if [[ "$agent" == codex ]] && "$supports_codex_hook_status"; then
      AGENTREMINDER_LANG="$lang" node "$host" install codex
    else
      run_host install "$agent"
    fi
  done
fi
if "$refresh_codex_hooks" && "$supports_codex_hook_status"; then
  AGENTREMINDER_LANG="$lang" node "$host" refresh-codex-hooks
fi
unset SMARTREMINDER_INSTALL_RECEIPT
if "$pair" && ! "$menu_bar"; then
  run_host start --setup-usb
  if [[ "$lang" == en ]]; then echo 'Connect the board by USB. Follow the prompt on its screen to confirm.'; fi
fi

if "$menu_bar"; then
  menu_stage="$(mktemp -d "$menu_dir/.smartreminder-install.XXXXXXXX")"
  /usr/bin/ditto "$stage/$menu_app" "$menu_stage/$menu_app"
  codesign --verify --strict "$menu_stage/$menu_app"
  if [[ $(menu_identity) != "$previous_entry" ||
        ( "$menu_path" != "$menu_target" && ( -e "$menu_target" || -L "$menu_target" ) ) ]]; then
    echo 'Installed app changed. Check for updates again.' >&2
    exit 1
  fi
  if [[ -n "$previous_entry" ]]; then mv "$menu_path" "$menu_stage/previous.app"; fi
  rollback_menu() {
    if [[ -e "$menu_stage/previous.app" || -L "$menu_stage/previous.app" ]]; then
      mv "$menu_stage/previous.app" "$menu_path"
      say '未能启动新应用，已恢复原应用。' 'SmartReminder could not start. The previous app was restored.' >&2
    else
      say '未能启动 SmartReminder。请登录 macOS 桌面后重试。' 'SmartReminder could not start. Sign in to macOS and try again.' >&2
    fi
    exit 1
  }
  if ! mv "$menu_stage/$menu_app" "$menu_target"; then rollback_menu; fi
  if [[ "$menu_path" != "$menu_target" ]]; then
    # Old Dock items and scripts can still use the old path. A clean install
    # gets just one app, and Finder shows one app after migration too.
    if ! ln -s "$menu_app" "$menu_path"; then
      mv "$menu_target" "$menu_stage/failed.app"
      rollback_menu
    fi
    chflags -h hidden "$menu_path" 2>/dev/null || true
  fi
  launch_args=(--replace-existing)
  if "$autostart" && [[ -z ${AGENTREMINDER_HOME:-} ]]; then launch_args+=(--register-login); fi
  if "$pair"; then launch_args+=(--setup-usb); fi
  if "$init_tailnet"; then launch_args+=(--init-tailnet); fi
  if ! open -n "$menu_target" --args "${launch_args[@]}"; then
    if [[ "$menu_path" != "$menu_target" && -L "$menu_path" && $(readlink "$menu_path") == "$menu_app" ]]; then
      unlink "$menu_path"
    fi
    mv "$menu_target" "$menu_stage/failed.app"
    rollback_menu
  fi
  rm -rf "$menu_stage/previous.app"
  say '请从菜单栏的 SmartReminder 图标开始配对或发送测试通知。点「帮助」查看离线操作指南。' 'Open SmartReminder in the menu bar to pair a device or send a test notification. Choose Help for offline instructions.'
  say "应用程序：$menu_target" "Application: $menu_target"
fi

# Do not edit shell profiles or replace another tool with the same name.
cli=$(node - "$host" "$lang" <<'JS'
const path = require('node:path');
const file = path.resolve(process.argv[2]);
const lang = process.argv[3];
const { HOME_DIR, shellQuote } = require(file);
const launchers = require(path.join(path.dirname(file), 'launchers.js'));
try {
  const shortcut = launchers.installShortcut(HOME_DIR);
  console.log(shortcut === process.env.HOME + '/.local/bin/smartreminder' ? '~/.local/bin/smartreminder' : shellQuote(shortcut));
} catch {
  console.error(lang === 'en' ? 'Could not create the smartreminder shortcut. Existing files were left untouched.'
    : '未创建 smartreminder 命令，已有文件会保留。');
  console.log('AGENTREMINDER_HOME=' + shellQuote(HOME_DIR) + ' ' + shellQuote(file));
}
JS
)
say "SmartReminder 已安装到 $install_dir" "SmartReminder is installed in $install_dir"
if "$menu_bar"; then say "打开应用：$cli open" "Open app: $cli open"; fi
say "查看连接状态：$cli status" "Check connection: $cli status"
if ! "$menu_bar" && ! "$pair"; then say "连接设备后配对：$cli pair" "Pair after connecting by USB: $cli pair"; fi
say "卸载主机服务：$cli uninstall" "Uninstall: $cli uninstall"
if "$install_hooks"; then
  for agent in ${agents[@]+"${agents[@]}"}; do
    if [[ "$agent" == dsh ]]; then
      say "dsh 需安装 Claude Code hooks 桥接，并将示例合并到所用 profile：$install_dir/integrations/dsh/cordis.patch.yml" \
          "For dsh, install the Claude Code hooks bridge and merge this example into your profile: $install_dir/integrations/dsh/cordis.patch.yml"
    elif [[ "$agent" == codex ]]; then
      if command -v codex >/dev/null && ! codex --version >/dev/null 2>&1; then
        say '已写入 Codex hooks，但终端中的 codex 无法启动。请确认 codex --version 可运行。' \
            'Codex hooks are installed, but the terminal command could not start. Check that codex --version works.' >&2
      fi
      if ! "$supports_codex_hook_status"; then
        say '在 Codex CLI 重新打开会话，输入 /hooks，审核并信任 SmartReminder 的 PermissionRequest 和 Stop。' \
            'Open a new Codex CLI session. In /hooks, review and trust the SmartReminder PermissionRequest and Stop hooks.'
      fi
    elif [[ "$agent" == claude ]]; then
      say 'Claude Code hooks 已配置。重新打开 Claude Code 会话即可使用。' \
          'Claude Code hooks are installed. Open a new Claude Code session to use them.'
    elif [[ "$agent" == antigravity ]]; then
      say '请重开 Antigravity 加载提醒。命令审批可单独启用。' 'Reopen Antigravity for alerts. Command review is optional.'
    elif [[ "$agent" == workbuddy ]]; then
      say '请重开 WorkBuddy，以加载任务完成通知。命令审批仍在 WorkBuddy 确认。' \
          'Reopen WorkBuddy to load completion notifications. Confirm command approvals in WorkBuddy.'
    fi
  done
fi
