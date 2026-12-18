"""Build a fresh, reproducible GitHub release directory without publishing."""
from hashlib import sha256
from pathlib import Path
import plistlib
import re
import subprocess
import sys
import tarfile
import zipfile


def check(condition, message):
    if not condition:
        raise SystemExit(message)


def main():
    root = Path(__file__).resolve().parents[2]
    out = Path(sys.argv[1]).resolve()
    out.mkdir(parents=True, exist_ok=True)
    check(not any(out.iterdir()), f"Choose an empty output directory instead of {out}")
    assets = out / "assets"
    tool = root / "host/tools/release-package.py"
    archive = Path(subprocess.check_output([sys.executable, tool, "--output", assets], text=True).strip())
    info = plistlib.loads((root / "host/menu-bar/Info.plist").read_bytes())
    version = info["CFBundleShortVersionString"]
    notes = (root / f"docs/release-{version}.md").read_text()
    check(notes.startswith(f"# SmartReminder {version} ") and "## 简体中文" in notes, "Missing bilingual release notes")
    english, chinese = notes.split("## 简体中文", 1)
    for lang, section in [("en", english), ("zh", chinese)]:
        summary = info["SmartReminderChanges"]["service"][lang]
        check(summary in section.splitlines(), f"Published {lang} notes must include the public update summary for {version}")
    for file, link in [("README.md", "README.zh.md"), ("README.zh.md", "README.md")]:
        text = (root / file).read_text()
        check(f"]({link})" in text and f"release-{version}.md" in text, f"Check links in {file}")
    legacy = assets / archive.name.replace("SmartReminder-", "AgentReminder-", 1)
    check(archive.name.startswith("SmartReminder-") and legacy.read_bytes() == archive.read_bytes(),
          "Legacy update alias differs from the SmartReminder archive")
    with tarfile.open(archive) as package:
        for item in package:
            check(item.isfile() and package.extractfile(item).read() == (root / item.name).read_bytes(), item.name)
        for lang in ("en", "zh"):
            check(package.extractfile(f"host/help.{lang}.md").read().count(b"\n## ") == 10, lang)
    for board, folder, label in [
        ("folotoy-passport", "folotoy-ai-passport", "AI-Passport"),
        ("waveshare-amoled-2.16", "waveshare-amoled-2.16", "Waveshare"),
    ]:
        fw = info["AgentReminderFirmwareVersions"][board]
        check(re.fullmatch(r"\d+\.\d+\.\d+", fw), board)
        directory = root / "firmware/release" / folder
        check(fw in (directory / "README.md").read_text(), f"Stale guide for {board}")
        files = sorted([*directory.glob("*.bin"), directory / "README.md", directory / "SHA256SUMS"])
        target = assets / f"SmartReminder-{label}-{fw}.zip"
        with zipfile.ZipFile(target, "w") as bundle:
            for file in files:
                bundle.writestr(zipfile.ZipInfo(file.name), file.read_bytes(),
                                compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
        with zipfile.ZipFile(target) as bundle:
            for file in files:
                check(bundle.read(file.name) == file.read_bytes(), file.name)
    lines = [f"{sha256(file.read_bytes()).hexdigest()}  {file.name}\n" for file in sorted(assets.iterdir())]
    (assets / "SHA256SUMS").write_text("".join(lines))
    base = f"https://github.com/Teneva-ai/smartreminder/blob/v{version}/"
    (out / "notes.md").write_text(notes.replace("](../", "](" + base))
    (out / "version").write_text(version + "\n")
    print(f"Validated SmartReminder {version} in {out}")


if __name__ == "__main__":
    main()
