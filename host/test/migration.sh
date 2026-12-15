#!/bin/bash
# macOS integration test. Requires the v0.5.43 tag. No live GitHub, app launch or USB.
set -euo pipefail
cd "$(dirname "$0")/../.."
root=$PWD
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work"/{old,future,bin,home}
git archive v0.5.43 | tar -xf - -C "$work/old"
cp -R host integrations firmware/release "$work/future/"
mkdir "$work/future/firmware"
mv "$work/future/release" "$work/future/firmware/"
cp install.sh flash.sh uninstall.sh "$work/future/"
plutil -replace CFBundleName -string SmartReminder "$work/future/host/menu-bar/Info.plist"
plutil -replace CFBundleShortVersionString -string 0.6.0 "$work/future/host/menu-bar/Info.plist"
sed -i '' 's/0\.5\.44/0.6.0/g' "$work/future/host/agentreminder.js"
cat > "$work/Query.swift" <<'SWIFT'
import Foundation
@main struct Query {
    @MainActor static func main() async throws {
        let dir = URL(fileURLWithPath: CommandLine.arguments[1])
        let release = try await UpdateCheck.query(installed: "0.5.44") { repo, path, _ in
            precondition(repo == .smart)
            if path == "git/ref/heads/main" {
                return Data(#"{"ref":"refs/heads/main","object":{"type":"commit","sha":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}}"#.utf8)
            }
            return try Data(contentsOf: dir.appendingPathComponent(String(path.dropFirst(9).prefix { $0 != "?" })))
        }
        try release.installer!.write(to: dir.deletingLastPathComponent().appendingPathComponent("install.sh"))
        print(release.arguments.joined(separator: " "))
    }
}
SWIFT
xcrun swiftc -parse-as-library host/menu-bar/{DeviceSetup,UpdateCheck}.swift "$work/Query.swift" -o "$work/query"
export HOME=$work/home PATH="$work/bin:$PATH" CODEX_HOME=$work/home/.codex CLAUDE_CONFIG_DIR=$work/home/.claude
export AGENTREMINDER_HOME=$HOME/.agentreminder
unset AGENTREMINDER_SIGN_IDENTITY GH_TOKEN GITHUB_TOKEN
app=$AGENTREMINDER_HOME/app
bundle=$app/AgentReminder.app
cat > "$work/bin/open" <<'SH'
#!/bin/bash
echo "$@" > "$HOME/open.log"
exit "${FAIL_OPEN:-0}"
SH
cat > "$work/bin/curl" <<'SH'
#!/bin/bash
set -eu
url=${!#}
base=https://api.github.com/repos/$REPO
if [[ "$url" == "$base/commits/$SHA" ]]; then echo "$SHA"; exit; fi
[[ "$url" == "$base/contents/"*"?ref=$SHA" ]] || exit 22
file=${url#"$base/contents/"}
file=${file%"?ref=$SHA"}
[[ "$file" != "${FAIL_FILE:-}" ]] || exit 22
cat "$FIXTURE/$file"
SH
chmod +x "$work/bin/"*
verify() {
  [[ $(node "$app/host/agentreminder.js" version) == "$1" ]]
  codesign --verify --strict "$bundle"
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
export REPO=popomars/agentreminder SHA=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa FIXTURE=$root
cp "$root/install.sh" install.sh
flags=(--skip-hooks --refresh-codex-hooks --no-pair --no-autostart --lang en)
echo 'Installing bridge using legacy menu arguments'
bash install.sh --ref "$SHA" "${flags[@]}"
verify 0.5.44
resources=$bundle/Contents/Resources
[[ $(plutil -extract repository raw "$resources/Installation.json") == "$REPO" ]]
[[ $(plutil -extract 0.repository raw "$resources/UpdateSources.json") == Teneva-ai/smartreminder ]]
export REPO=Teneva-ai/smartreminder SHA=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb FIXTURE=$work/future
read -ra args <<< "$("$work/query" "$FIXTURE")"
update() { bash install.sh "${args[@]}" "${flags[@]}" "$@"; }
echo 'Rejecting untrusted repository, failed download and mismatched catalog'
if update --repository other/repo; then exit 1; fi
if FAIL_FILE=host/agentreminder.js update; then exit 1; fi
if update --plist-sha256 "$(printf '%064d' 0)"; then exit 1; fi
verify 0.5.44
echo 'Rolling back after failed launch'
if FAIL_OPEN=1 update 2>"$work/error"; then exit 1; fi
grep 'previous app was restored' "$work/error"
verify 0.5.44
echo 'Installing simulated SmartReminder'
update
verify 0.6.0
[[ $(plutil -extract CFBundleName raw "$bundle/Contents/Info.plist") == SmartReminder ]]
[[ $(plutil -extract repository raw "$resources/Installation.json") == "$REPO" ]]
[[ $(plutil -extract revision raw "$resources/Installation.json") == "$SHA" ]]
[[ $(cat "$HOME/open.log") == "-n "*" --args --replace-existing" ]]
if update 2>"$work/error"; then exit 1; fi
grep 'Refusing stale update' "$work/error"
verify 0.6.0
echo 'Rejecting downgrade via legacy arguments'
export REPO=popomars/agentreminder SHA=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa FIXTURE=$root
if bash install.sh --ref "$SHA" "${flags[@]}" 2>"$work/error"; then exit 1; fi
grep 'Refusing stale update' "$work/error"
verify 0.6.0
echo 'Migration passed'
