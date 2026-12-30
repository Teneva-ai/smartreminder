#!/bin/bash
# macOS integration test. Use full history so the original commits are available without upstream tags. No live GitHub, app launch or USB.
set -euo pipefail
cd "$(dirname "$0")/../.."
future_root=$PWD
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work"/{old,bridge,transition,bin,home,0.6.1,0.6.2,0.6.3,0.6.10}
# bsdtar can stop at the end marker before Git finishes writing padding.
# Avoid a spurious SIGPIPE under pipefail and still check both commands.
extract_revision() {
  git archive --output="$work/revision.tar" "$1"
  tar -xf "$work/revision.tar" -C "$2"
}
extract_revision 2e5c2d25657f5a7e29b3d9ae4ed681676a87996f "$work/0.6.10"
extract_revision 1c9e3037aa976c64ae7c19b8a8ca27e327fed0c1 "$work/0.6.1"
extract_revision 20a14e60d5eda0faa106ad9910dd34e75509f2d1 "$work/0.6.2"
extract_revision 9521fc294f9e3f3c821a8ae30e1a4282489c653a "$work/0.6.3"
# AgentReminder v0.5.44
extract_revision e17afb059b85be96f978f7222eb9fe689abda23b "$work/bridge"
# AgentReminder v0.5.43
extract_revision fa70b953096bbe69c91820ee0139f8b9387ee31f "$work/old"
root=$work/transition
# AgentReminder v0.5.45
extract_revision d29d4abcfc8e2a02861e995a9882c9e3c03d2df8 "$root"
original=$(python3 "$root/host/tools/release-package.py" --output "$work/assets")
future=$(python3 host/tools/release-package.py --output "$work/assets")
node host/tools/update-site.mjs --test-site "$work/site" "$future"
for file in "$work/0.6.1"/firmware/release/*/*.bin; do
  cmp "$file" "$work/site/v1/releases/1c9e3037aa976c64ae7c19b8a8ca27e327fed0c1/${file#"$work/0.6.1/"}"
done
for file in firmware/release/*/*.bin; do
  hash=$(shasum -a 256 "$file" | cut -d' ' -f1)
  cmp "$file" "$work/site/v1/objects/$hash.bin"
done
xcrun swiftc -parse-as-library host/menu-bar/{DeviceSetup,UpdateCheck}.swift host/test/update-site.swift -o "$work/site-query"
xcrun swiftc -parse-as-library "$work/0.6.3/host/menu-bar/"{DeviceSetup,UpdateCheck}.swift host/test/update-site.swift -o "$work/site-063"
xcrun swiftc -parse-as-library "$work/0.6.10/host/menu-bar/"{DeviceSetup,UpdateCheck}.swift host/test/update-site.swift -o "$work/site-0610"
cat > "$work/Query.swift" <<'SWIFT'
import Foundation
@main struct Query {
    @MainActor static func main() async throws {
        let dir = URL(fileURLWithPath: CommandLine.arguments[1])
        let release = try await UpdateCheck.query(installed: CommandLine.arguments[2]) { repo, path, _ in
            if repo == .smart && CommandLine.arguments[2] == "0.5.44" { throw URLError(.fileDoesNotExist) }
            if path == "git/ref/heads/main" {
                return Data(#"{"ref":"refs/heads/main","object":{"type":"commit","sha":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}}"#.utf8)
            }
            if path.hasPrefix("releases/tags/") {
                let fields = try String(contentsOf: dir.appendingPathComponent("release-package.sha256"),
                                        encoding: .utf8).split(whereSeparator: { $0.isWhitespace })
                let asset = ["name": String(fields[1]), "state": "uploaded", "digest": "sha256:" + fields[0]]
                return try JSONSerialization.data(withJSONObject: [
                    "tag_name": "v0.6.19", "draft": false, "prerelease": false, "assets": [asset]])
            }
            let file = path.hasPrefix("raw/") ? String(path.dropFirst(45)) : String(path.dropFirst(9).prefix { $0 != "?" })
            return try Data(contentsOf: dir.appendingPathComponent(file))
        }
        try release.installer!.write(to: URL(fileURLWithPath: "install.sh"))
        print(release.arguments.joined(separator: " "))
    }
}
SWIFT
xcrun swiftc -parse-as-library "$root/host/menu-bar/"{DeviceSetup,UpdateCheck}.swift "$work/Query.swift" -o "$work/query"
xcrun swiftc -parse-as-library "$work/bridge/host/menu-bar/"{DeviceSetup,UpdateCheck}.swift "$work/Query.swift" -o "$work/bridge-query"
for old_version in 0.6.1 0.6.2; do
  xcrun swiftc -parse-as-library "$work/$old_version/host/menu-bar/"{DeviceSetup,UpdateCheck}.swift "$work/Query.swift" -o "$work/query-$old_version"
done
export HOME=$work/home PATH="$work/bin:$PATH" CODEX_HOME=$work/home/.codex CLAUDE_CONFIG_DIR=$work/home/.claude
# Select the explicit-proxy curl fixture. Never contact the live update server.
export HTTPS_PROXY=http://127.0.0.1:1
export AGENTREMINDER_HOME=$HOME/.agentreminder
unset AGENTREMINDER_SIGN_IDENTITY GH_TOKEN GITHUB_TOKEN
app=$AGENTREMINDER_HOME/app
bundle=$app/AgentReminder.app
cat > "$work/bin/open" <<'SH'
#!/bin/bash
echo "$@" > "$HOME/open.log"
exit "${FAIL_OPEN:-0}"
SH
EXPECTED_SUMMARY=$(plutil -extract SmartReminderChanges.service.en raw host/menu-bar/Info.plist)
export EXPECTED_SUMMARY
[[ $EXPECTED_SUMMARY == *'Mac inbox'* && $EXPECTED_SUMMARY == *'30 days'* && $EXPECTED_SUMMARY == *'Codex'* &&
   $EXPECTED_SUMMARY == *'Antigravity'* && $EXPECTED_SUMMARY != *'USB'* ]]
cat > "$work/bin/osascript" <<'SH'
#!/bin/bash
set -eu
dialog=$(cat)
[[ "$dialog" == *"default button 2 cancel button 1"* && "$dialog" == *"on error number -128"* ]] || exit 4
[[ $2 == "SmartReminder ${PREVIOUS:-0.5.45} → 0.6.19" && $3 == "$EXPECTED_SUMMARY" && $4 == Later && $5 == 'Install update' ]] || exit 3
echo "$2" >> "$HOME/changes.log"
if [[ ${DEFER_UPDATE:-} == 1 ]]; then echo "$4"; else echo "$5"; fi
SH
cat > "$work/bin/curl" <<'SH'
#!/bin/bash
set -eu
url=${!#}
[[ "$*" != *Authorization* ]]
echo "$url" >> "$HOME/downloads"
if [[ "$url" == https://updates.teneva.ai/v1/objects/*.bin ]]; then
  while [[ "$1" != -o ]]; do shift; done
  if [[ -n ${BAD_PART:-} || ! -e "$HOME/partial" ]]; then
    touch "$HOME/partial"
    printf 'partial' > "$2"
  else
    cp "$HOME/../site/v1/objects/${url##*/}" "$2"
  fi
  exit
fi
if [[ "$url" == "https://raw.githubusercontent.com/$REPO/$SHA/release-package.sha256" ]]; then
  cat "$FIXTURE/release-package.sha256"
  exit
fi
[[ "$url" == "https://github.com/$REPO/releases/download/v$VERSION/${ASSET##*/}" ]] || exit 22
[[ -z ${FAIL_DOWNLOAD:-} ]] || exit 22
while [[ "$1" != -o ]]; do shift; done
cp "$ASSET" "$2"
SH
chmod +x "$work/bin/"*
verify() {
  [[ $(node "$app/host/agentreminder.js" version) == "$1" ]]
  codesign --verify --strict "$bundle"
  if [[ $1 == 0.6.19 ]]; then
    [[ -d "$app/SmartReminder.app" && ! -L "$app/SmartReminder.app" ]]
    [[ -L "$bundle" && "$(readlink "$bundle")" == SmartReminder.app ]]
    [[ "$bundle/Contents/MacOS/AgentReminder" -ef "$app/SmartReminder.app/Contents/MacOS/SmartReminder" ]]
    [[ $("$app/host/smartreminder.js" --version) == "$1" ]]
    [[ $(cat "$HOME/open.log") == "-n "*"SmartReminder.app --args --replace-existing"* ]]
    for lang in en zh; do
      cmp "$future_root/host/help.$lang.md" "$bundle/Contents/Resources/help.$lang.md"
      cmp "$future_root/host/help.$lang.md" "$app/host/help.$lang.md"
    done
    [[ $(cat "$app/language") == "${expected_language:-en}" ]]
  fi
  shasum -a 256 -c "$work/state.sha" >/dev/null
}
echo 'Installing v0.5.43'
bash "$work/old/install.sh" --no-pair --no-autostart --agent codex --agent claude --agent workbuddy --agent dsh
echo '# Codex trust fixture' > "$CODEX_HOME/config.toml"
cat > "$AGENTREMINDER_HOME/config.json" <<'JSON'
{"preventIdleSleep":false,"pairedDevices":[{"id":"001122334455","key":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","wifiSetup":{"ssid":"lab"}}],"bluetooth":{"enabled":true},"wifi":{"enabled":true},"tailnet":{"key":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","listen":"100.64.0.1","peers":["100.64.0.2"]}}
JSON
shasum -a 256 "$AGENTREMINDER_HOME/"{config.json,dsh-hooks.json} "$CODEX_HOME/"{hooks.json,config.toml} "$CLAUDE_CONFIG_DIR/settings.json" "$HOME/.workbuddy/settings.json" > "$work/state.sha"
verify 0.5.43
cd "$work"
export REPO=popomars/agentreminder SHA=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa FIXTURE=$root ASSET=$original VERSION=0.5.45
cp "$root/install.sh" install.sh
flags=(--skip-hooks --refresh-codex-hooks --no-pair --no-autostart --lang en)
echo 'Installing the Release package using legacy menu arguments'
bash install.sh --ref "$SHA" "${flags[@]}"
verify 0.5.45
[[ $(wc -l < "$HOME/downloads") -eq 2 ]]
echo 'Installing v0.5.44 in a fresh app directory with the same preferences'
mv "$app" "$work/legacy-result"
bash "$work/bridge/install.sh" "${flags[@]}"
verify 0.5.44
export SHA=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
bridge_result=$("$work/bridge-query" "$root" 0.5.44)
read -ra bridge_args <<< "$bridge_result"
bash install.sh "${bridge_args[@]}" "${flags[@]}"
verify 0.5.45
[[ $(wc -l < "$HOME/downloads") -eq 4 ]]
resources=$bundle/Contents/Resources
[[ $(plutil -extract repository raw "$resources/Installation.json") == "$REPO" ]]
[[ $(plutil -extract 0.repository raw "$resources/UpdateSources.json") == Teneva-ai/smartreminder ]]
export REPO=Teneva-ai/smartreminder SHA=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb FIXTURE=$future_root ASSET=$future VERSION=0.6.19
result=$("$work/query" "$FIXTURE" 0.5.45)
read -ra args <<< "$result"
update() { bash install.sh "${args[@]}" "${flags[@]}" "$@"; }
echo 'Rejecting untrusted repository, failed download and mismatched catalog'
if update --repository other/repo; then exit 1; fi
if FAIL_DOWNLOAD=1 update; then exit 1; fi
if update --plist-sha256 "$(printf '%064d' 0)"; then exit 1; fi
verify 0.5.45
echo 'Legacy menu can decline changes without installing'
DEFER_UPDATE=1 update
verify 0.5.45
[[ $(wc -l < "$HOME/changes.log") -eq 1 ]]
echo 'Rolling back after failed launch'
if FAIL_OPEN=1 update 2>"$work/error"; then exit 1; fi
grep 'previous app was restored' "$work/error"
[[ -d "$bundle" && ! -L "$bundle" && ! -e "$app/SmartReminder.app" && ! -e "$app/host/smartreminder.js" ]]
verify 0.5.45
echo 'Installing through Pages after a corrupt chunk'
site_result=$("$work/site-query" "$work/site" "$future_root")
read -ra site_args <<< "$site_result"
# The signed menu must supply the same pinned revision, version and catalog as the old menu.
[[ "${site_args[*]:0:${#args[@]}}" == "${args[*]}" ]]
pages=("${site_args[@]:${#args[@]}}")
[[ ${pages[0]} == --update-digest && ${pages[2]} == --update-chunks ]]
IFS=, read -ra parts <<< "${pages[3]}"
if BAD_PART=1 FAIL_DOWNLOAD=1 update "${pages[@]}"; then exit 1; fi
grep -q '^https://smartreminder-updates.pages.dev/v1/objects/' "$HOME/downloads"
grep -q '^https://github.com/Teneva-ai/smartreminder/releases/download/' "$HOME/downloads"
verify 0.5.45
: > "$HOME/downloads"
mv "$HOME/partial" "$HOME/first-failure"
SMARTREMINDER_REVIEWED_REVISION=$SHA update "${pages[@]}"
[[ $(wc -l < "$HOME/changes.log") -eq 2 ]]
[[ $(wc -l < "$HOME/downloads") -eq $((${#parts[@]} + 1)) ]]
if grep -v '^https://updates.teneva.ai/v1/objects/' "$HOME/downloads"; then exit 1; fi
verify 0.6.19
[[ $(plutil -extract previousVersion raw "$resources/Installation.json") == 0.5.45 ]]
[[ $(plutil -extract CFBundleDisplayName raw "$bundle/Contents/Info.plist") == SmartReminder ]]
[[ $(plutil -extract CFBundleIdentifier raw "$bundle/Contents/Info.plist") == io.github.popomars.agentreminder.menu ]]
[[ ! -e "$resources/UpdateSources.json" ]]
[[ $(plutil -extract CFBundleName raw "$bundle/Contents/Info.plist") == SmartReminder ]]
[[ $(plutil -extract repository raw "$resources/Installation.json") == "$REPO" ]]
[[ $(plutil -extract revision raw "$resources/Installation.json") == "$SHA" ]]
[[ $(cat "$HOME/open.log") == "-n "*" --args --replace-existing" ]]
if update 2>"$work/error"; then exit 1; fi
grep 'Refusing stale update' "$work/error"
verify 0.6.19
echo 'Rejecting downgrade via legacy arguments'
export REPO=popomars/agentreminder SHA=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa FIXTURE=$root ASSET=$original VERSION=0.5.45
# The original installer checks the old app path before comparing versions.
# The new alias must stop it there, without changing any installed file.
shasum -a 256 "$app/host/"{smartreminder,agentreminder}.js "$app/SmartReminder.app/Contents/MacOS/SmartReminder" > "$work/installed.sha"
if bash "$root/install.sh" --ref "$SHA" "${flags[@]}" 2>"$work/error"; then exit 1; fi
grep -F "Another app link already exists at $(cd "$app" && pwd -P)/AgentReminder.app." "$work/error"
shasum -a 256 -c "$work/installed.sha" >/dev/null
verify 0.6.19
echo 'Checking original 0.6.1 and 0.6.2 menus and installing over 0.6.2'
export REPO=Teneva-ai/smartreminder SHA=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb FIXTURE=$future_root ASSET=$future VERSION=0.6.19
for old_version in 0.6.1 0.6.2; do
  result=$("$work/query-$old_version" "$FIXTURE" "$old_version")
  [[ $result == *"--expected-version $VERSION"* ]]
done
read -ra args <<< "$result"
mv "$app" "$work/pages-result"
bash "$work/0.6.2/install.sh" "${flags[@]}"
verify 0.6.2
PREVIOUS=0.6.2 update
verify 0.6.19
[[ $(plutil -extract previousVersion raw "$resources/Installation.json") == 0.6.2 ]]
[[ $(tail -1 "$HOME/changes.log") == 'SmartReminder 0.6.2 → 0.6.19' ]]
echo 'Checking the original 0.6.3 signed updater and Chinese language migration'
mv "$app" "$work/github-result"
bash "$work/0.6.3/install.sh" "${flags[@]}" --lang zh
verify 0.6.3
[[ $(plutil -extract language raw "$resources/Installation.json") == zh ]]
result=$("$work/site-063" "$work/site" "$future_root" 0.6.3)
read -ra args <<< "$result"
SMARTREMINDER_REVIEWED_REVISION=$SHA bash install.sh "${args[@]}" --skip-hooks --no-pair --no-autostart
expected_language=zh verify 0.6.19
[[ $(plutil -extract language raw "$resources/Installation.json") == zh ]]
[[ $(plutil -extract previousVersion raw "$resources/Installation.json") == 0.6.3 ]]
echo 'Checking the released 0.6.10 signed updater with one existing pairing'
mv "$app" "$work/063-result"
bash "$work/0.6.10/install.sh" "${flags[@]}"
verify 0.6.10
result=$("$work/site-0610" "$work/site" "$future_root" 0.6.10)
read -ra args <<< "$result"
SMARTREMINDER_REVIEWED_REVISION=$SHA bash install.sh "${args[@]}" --skip-hooks --no-pair --no-autostart
verify 0.6.19
[[ $(plutil -extract previousVersion raw "$resources/Installation.json") == 0.6.10 ]]
cmp "$future_root/host/device-pairing.js" "$app/host/device-pairing.js"
node "$app/host/agentreminder.js" help 02 --lang en | grep -q 'six digits'
node "$app/host/agentreminder.js" help 09 --lang zh | grep -q '独立口令'
echo 'Migration passed'
