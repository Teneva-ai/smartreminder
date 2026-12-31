"""Exercise the actual candidate on a Mac without developer credentials or live app launch."""
from hashlib import sha256
import gzip
import json
import os
from pathlib import Path
import plistlib
import re
import shutil
import socket
import struct
import subprocess
import sys
import tarfile
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[2]
BUNDLE = Path("SmartReminder.app/Contents")


def check(ok, message):
    if not ok:
        raise SystemExit(message)


def tool(path, body):
    path.write_text("#!/bin/bash\nset -eu\n" + body + "\n")
    path.chmod(0o700)


def verify_mesh(source):
    module = (ROOT / "host/tsnet/go.mod").read_text()
    sdk = re.search(r"(?m)^\s*tailscale\.com\s+(v\S+)", module).group(1)
    for arch, cpu in [("arm64", 0x0100000C), ("amd64", 0x01000007)]:
        data = gzip.decompress((source / f"host/tsnet/darwin-{arch}.gz").read_bytes())
        check(struct.unpack_from("<II", data) == (0xFEEDFACF, cpu), f"Wrong smartreminder-mesh CPU for {arch}")
        for marker in ["tailscale.com/tsnet", f"dep\ttailscale.com\t{sdk}\t", "build\tCGO_ENABLED=0",
                       "build\tGOOS=darwin", f"build\tGOARCH={arch}"]:
            check(marker.encode() in data, f"Missing smartreminder-mesh build metadata for {arch}: {marker}")
        binary = source.parent / f"smartreminder-mesh-{arch}"
        binary.write_bytes(data)
        libs = subprocess.check_output(["otool", "-L", binary], text=True).splitlines()[1:]
        check(libs and all(line.strip().startswith(("/usr/lib/", "/System/Library/")) for line in libs),
              f"Non-system smartreminder-mesh dependency on {arch}")
        commands = subprocess.check_output(["otool", "-l", binary], text=True)
        version = re.search(r"\bminos (\d+)\.(\d+)", commands)
        check(version and tuple(map(int, version.groups())) <= (13, 0), f"Unsupported macOS minimum on {arch}")
        print(f"tsnet {sdk} verified for {arch}", flush=True)


def verify_assets(candidate, source):
    digest, name = (ROOT / "release-package.sha256").read_text().split()
    assets = candidate / "assets"
    package = assets / name.replace("AgentReminder-", "SmartReminder-", 1)
    check(package.name.startswith("SmartReminder-") and (assets / name).read_bytes() == package.read_bytes(),
          "Legacy archive mismatch")
    check(sha256(package.read_bytes()).hexdigest() == digest, "Candidate differs from tracked digest")
    with tarfile.open(package) as archive:
        seen = set()
        for item in archive:
            relative = Path(item.name)
            check(item.isfile() and not relative.is_absolute() and '..' not in relative.parts
                  and relative not in seen, "Unexpected tar member")
            seen.add(relative)
            data = archive.extractfile(item).read()
            check(data == (ROOT / relative).read_bytes(), f"Checkout differs from archive at {relative}")
            if relative.suffix in {".sh", ".swift", ".js", ".plist", ".json", ".yml"}:
                check(not re.search(rb"/Users/[a-zA-Z0-9_.-]+/|/private/var/folders/|/opt/homebrew/Cellar/", data),
                      f"Machine-specific path in {relative}")
            target = source / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
            target.chmod(item.mode & 0o755)
    verify_mesh(source)
    info = plistlib.loads((source / "host/menu-bar/Info.plist").read_bytes())
    check(info["CFBundleShortVersionString"] == (candidate / "version").read_text().strip(), "Wrong version")
    for board, directory, label in [
        ("folotoy-passport", "folotoy-ai-passport", "AI-Passport"),
        ("waveshare-amoled-2.16", "waveshare-amoled-2.16", "Waveshare")
    ]:
        fw = info["AgentReminderFirmwareVersions"][board]
        with zipfile.ZipFile(assets / f"SmartReminder-{label}-{fw}.zip") as bundle:
            folder = source / "firmware/release" / directory
            for file in folder.iterdir():
                check(bundle.read(file.name) == file.read_bytes(), f"ZIP differs from tar at {file.name}")
    return package, info


def probe_mesh(mesh, home):
    # Deny the CONNECT request on loopback, before any TLS or credentials leave.
    # Keep stdin open while the helper runs. EOF asks it to shut down.
    with socket.socket() as proxy:
        proxy.bind(("127.0.0.1", 0))
        proxy.listen(1)
        proxy.settimeout(10)
        env = {"HOME": str(home), "PATH": "/usr/bin:/bin",
               "HTTPS_PROXY": f"http://127.0.0.1:{proxy.getsockname()[1]}"}
        with subprocess.Popen([mesh], cwd=home, env=env, stdin=subprocess.PIPE,
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE) as child:
            try:
                child.stdin.write(b'{"token":"offline-test"}\n')
                child.stdin.flush()
                conn, _ = proxy.accept()
                with conn:
                    conn.settimeout(5)
                    request = conn.makefile("rb")
                    with request:
                        check(request.readline(1024).startswith(b"CONNECT hub.teneva.ai:443 "),
                              "Unexpected Hub domain")
                        for _ in range(32):
                            line = request.readline(2048)
                            if line in (b"", b"\r\n"):
                                break
                            check(b"offline-test" not in line, "Unexpected proxy credential")
                    conn.sendall(b"HTTP/1.1 503 Unavailable\r\nConnection: close\r\n\r\n")
                check(child.wait(timeout=10) == 1 and not child.stdout.read()
                      and child.stderr.read().strip() == b"hub unavailable",
                      "Missing Hub connection failure diagnostic")
            finally:
                if child.poll() is None:
                    child.kill()


def snapshot(home, env, info, revision, pinned):
    state = home / ".agentreminder"
    app = state / "app"
    bundle = app / BUNDLE
    def run(*args):
        return subprocess.check_output(args, cwd=home, env=env)
    run("codesign", "--verify", "--strict", bundle.parent)
    label = "io.github.popomars.agentreminder.codex-login"
    plist = bundle / "Library/LaunchAgents" / (label + ".plist")
    check(plist.read_bytes() == (ROOT / "host/menu-bar" / plist.name).read_bytes(), "Codex login agent mismatch")
    agent = plistlib.loads(plist.read_bytes())
    check(agent == {"Label": label, "BundleProgram": "Contents/MacOS/SmartReminder",
                    "ProgramArguments": ["SmartReminder", "--prepare-codex-login"],
                    "LimitLoadToSessionType": "Aqua", "RunAtLoad": True}, "Unexpected login agent behavior")
    # Custom installs must exit without opening the bell or changing the GUI session.
    subprocess.run([bundle.parent / agent["BundleProgram"], *agent["ProgramArguments"][1:]],
                   cwd=home, env=env, timeout=5, check=True)
    mesh = app / "host/smartreminder-mesh"
    run("codesign", "--verify", "--strict", mesh)
    # Invalid input exits before enrollment. Exercise the native loader with no developer PATH.
    probe = subprocess.run([mesh], input=b"!", capture_output=True, cwd=home,
                           env={"HOME": str(home), "PATH": "/usr/bin:/bin"}, timeout=10)
    check(probe.returncode == 1 and not probe.stdout and not probe.stderr, "smartreminder-mesh failed startup probe")
    probe_mesh(mesh, home)
    check(plistlib.loads((bundle / "Info.plist").read_bytes()) == info, "Changed installed plist")
    icon = info["CFBundleIconFile"]
    check((bundle / "Resources" / icon).read_bytes() == (ROOT / "host/menu-bar" / icon).read_bytes(),
          "Application icon missing or changed")
    config = json.loads((bundle / "Resources/Installation.json").read_text())
    check(Path(config.pop("statePath")).samefile(state), "Unexpected state directory")
    if pinned:
        check("revision" in config, "Pinned installation lost its revision")
    if "revision" in config:
        check(config.pop("revision") == revision and config.pop("repository") == "Teneva-ai/smartreminder",
              "Unexpected update source")
    expected = {"node", "language", "python"}
    check(config.keys() <= expected and config["language"] == "en", "Unexpected defaults or identity")
    cli = app / "host/smartreminder.js"
    command = home / ".local/bin/smartreminder"
    check(command.is_symlink() and command.samefile(cli), "Missing CLI launcher")
    check(run(command, "--version") == run(config["node"], app / "host/agentreminder.js", "version"), "Legacy CLI mismatch")
    check(info["CFBundleExecutable"] == "SmartReminder", "Wrong Mac app executable")
    check((bundle / "MacOS/AgentReminder").samefile(bundle / "MacOS/SmartReminder"), "Legacy Mac command mismatch")
    check((app / "host/smart-mesh").samefile(mesh), "Legacy mesh path mismatch")
    helper = app / "host/bluetooth/smartreminder-helper"
    run("codesign", "--verify", "--strict", helper)
    check(set(run("lipo", "-archs", helper).split()) == {b"x86_64", b"arm64"}, "Mac helper architectures")
    check((app / "host/bluetooth/agentreminder-bluetooth").samefile(helper), "Legacy Bluetooth path mismatch")
    acknowledgements = subprocess.check_output([helper, "--shared"], cwd=home, env=env, timeout=5,
        input=b'{"op":"power","channel":1,"enabled":true}\n{"op":"power","channel":2,"enabled":false}\n')
    check([json.loads(line)["status"] for line in acknowledgements.splitlines()] == ["awake", "idle"], "Power control")
    check(run(config["node"], cli, "version").decode().strip() == info["CFBundleShortVersionString"], "CLI version")
    for lang in ("en", "zh"):
        name = f"help.{lang}.md"
        for directory in (app / "host", bundle / "Resources"):
            check((directory / name).read_bytes() == (ROOT / "host" / name).read_bytes(), "Help mismatch")
        for topic in (f"{i:02}" for i in range(1, 11)):
            output = run(config["node"], cli, "help", topic, "--lang", lang).decode()
            check(output.startswith(topic + " "), f"CLI help {lang} {topic}")
            if topic == "01":
                terms = (("SmartReminder → Settings…", "⌘,", "Back to Inbox", "Window → Open Pages", "File → Open Inbox",
                          "Hide Inbox", "Ungrouped", "Group by Project", "Group by Date", "Right-click a notification",
                          "Delete Notification…", "Command-click", "Shift-click", "Dictate", "1–7 days", "14 days", "30 days by default", "60 days", "90 days")
                         if lang == "en" else ("SmartReminder → 设置…", "⌘,", "返回收件箱", "窗口 → 打开的页面",
                                               "文件 → 打开收件箱", "隐藏收件箱", "不分组", "按工程分组", "按日期分组",
                                               "右键点通知", "删除通知…", "按住 ⌘ 点选", "按住 ⇧ 点选", "语音输入", "1–7 天", "14 天", "30 天", "60 天", "90 天"))
                terms += ("⌘T", "⇧⌘T", "⇧↑", "⌘A", "⌘C", "⌘4", "⇧Tab", "⌘0", "⌘Return", "Delete", "Esc",
                          "⌘Return in search never sends" if lang == "en" else "在搜索框按 ⌘Return 不会发送")
                check(all(term in output for term in terms), f"Missing desktop inbox instructions in {name}")
            check("主菜单" not in output and "main menu" not in output.lower(), f"Obsolete menu name in {name}")
            if topic == "04":
                terms = (("Settings → Codex", "Check hook trust", "Reconnect", "Launch at login", "Login Items & Extensions")
                         if lang == "en" else ("设置 → Codex", "检查信任状态", "重新连接", "登录时启动", "登录项与扩展"))
                check(all(term in output for term in terms), f"Missing Codex settings in {name}")
                routes = ("Agents → Codex", "Agents → Antigravity") if lang == "en" else ("Agent → Codex", "Agent → Antigravity")
                check(all(term in output for term in (*routes, "smartreminder.js", "agentreminder.js")),
                      f"Missing agent menu paths or hook names in {name}")
                check(all(term in output for term in ("Antigravity", "--fast-progress", "--standard-progress")),
                      f"Missing Antigravity setup or rollback in {name}")
                check(all(term in output for term in ("--fast-notices", "--standard-notices", "codex", "workbuddy", "dsh")),
                      f"Missing notice setup or rollback in {name}")
            if topic == "05":
                terms = ("Scroll speed", "2×", "4×") if lang == "en" else ("滚动速度", "2 倍速", "4 倍速")
                check(all(term in output for term in terms), f"Missing scroll speeds in {name}")
                controls = ("Details", "Write your own reply") if lang == "en" else ("详情", "自行撰写回复")
                check(all(term in output for term in controls), f"Missing question controls in {name}")
            if topic == "06":
                check(("original" if lang == "en" else "原会话") in output, f"Missing voice target in {name}")
                path = "Settings → Codex → Device voice replies" if lang == "en" else "设置 → Codex → 设备语音回复"
                check(path in output, f"Missing voice setting in {name}")
    for board in info["AgentReminderFirmwareVersions"]:
        run("/bin/bash", app / "flash.sh", "--check", "--board", board)
    # Code signatures and compiler output can encode absolute build paths.
    # Verify the signatures, target architecture and resources independently.
    files = {}
    for file in app.rglob("*"):
        if not file.is_file():
            continue
        path = file.relative_to(app)
        if path == BUNDLE / "Resources/Installation.json" or "_CodeSignature" in path.parts:
            continue
        if path in {BUNDLE / "MacOS/SmartReminder", BUNDLE / "MacOS/AgentReminder"}:
            fingerprint = run("lipo", "-archs", file).strip()
        else:
            fingerprint = sha256(file.read_bytes()).digest()
        files[str(path)] = (fingerprint, file.stat().st_mode & 0o111)
    check((home / "launch").read_text().splitlines() == ["-n", str(bundle.parent), "--args", "--replace-existing"],
          "Unexpected activation")
    return config, files


def main(work):
    package, info = verify_assets(Path(sys.argv[1]).resolve(), work / "release")
    revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    tools = work / "bin"
    tools.mkdir()
    (tools / "node").symlink_to(shutil.which("node"))
    tool(tools / "open", 'printf "%s\\n" "$@" > "$HOME/launch"')
    tool(tools / "python3", 'touch "$HOME/python-called"; exit 1')
    tool(tools / "curl", r'''
url=${!#}
case "$url" in
  "https://raw.githubusercontent.com/Teneva-ai/smartreminder/$REF/release-package.sha256")
    if [[ ! -f "$HOME/attempt" ]]; then
      touch "$HOME/attempt"
      printf 'partial'
      exit 35
    fi
    cat "$CHECKSUM";;
  "https://github.com/Teneva-ai/smartreminder/releases/download/v$VERSION/${ASSET##*/}")
    while [[ "$1" != -o ]]; do shift; done
    cp "$ASSET" "$2";;
  *) exit 2;;
esac''')
    remote = work / "download.sh"
    shutil.copyfile(ROOT / "install.sh", remote)
    reference = None
    for name, script, args in [("source", ROOT / "install.sh", []),
                               ("archive", work / "release/install.sh", []),
                               ("download", remote, ["--ref", revision])]:
        home = work / (name + " user")
        home.mkdir()
        env = dict(HOME=str(home), TMPDIR=str(home), LANG="en_US.UTF-8",
                   PATH=str(tools) + ":/usr/bin:/bin:/usr/sbin:/sbin",
                   AGENTREMINDER_HOME=str(home / ".agentreminder"))
        if name == "download":
            env.update(HTTPS_PROXY="http://127.0.0.1:1", ASSET=str(package), REF=revision, VERSION=info["CFBundleShortVersionString"],
                       CHECKSUM=str(ROOT / "release-package.sha256"))
        command = ["/bin/bash", script, *args, "--no-pair", "--no-autostart"]
        # Exercise a fresh user's default install whenever the host has no global agents.
        # Otherwise avoid engaging integrations outside the test home.
        search = env["PATH"] + ":/opt/homebrew/bin:/usr/local/bin"
        if (any(shutil.which(tool, path=search) for tool in ("codex", "claude", "dsh", "agy", "antigravity"))
                or Path("/Applications/Antigravity.app").exists() or Path("/Applications/ChatGPT.app").exists() or Path("/Applications/WorkBuddy.app").exists()):
            command.append("--skip-hooks")
        subprocess.run([*command, "--check-env"], cwd=home, env=env, check=True)
        check(not (home / ".agentreminder").exists(), "Preflight wrote application state")
        result = subprocess.run(command, cwd=home, env=env, stderr=subprocess.PIPE, text=True)
        if result.returncode:
            raise SystemExit(result.stderr)
        if "--skip-hooks" not in command:
            check("No agent detected" in result.stderr, "Expected a clean runner without coding agents")
        check((home / "attempt").exists() == (name == "download"), "Unexpected network path")
        check(not (home / "python-called").exists(), "Menu install required Python")
        actual = snapshot(home, env, info, revision, pinned=name == "download")
        if reference is None:
            reference = actual
        check(reference[0] == actual[0], f"{name} installation settings differ")
        for path in reference[1].keys() | actual[1].keys():
            check(reference[1].get(path) == actual[1].get(path), f"{name} differs at {path}")
        print(name, "installation verified", flush=True)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="install-parity-") as temp:
        main(Path(temp).resolve())
