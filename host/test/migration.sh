#!/bin/bash
# macOS integration test. Use full history so the original commits are available without upstream tags. No live GitHub, app launch or USB.
set -euo pipefail
cd "$(dirname "$0")/../.."
future_root=$PWD
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work"/{old,bridge,transition,bin,home}
# AgentReminder v0.5.44
git archive e17afb059b85be96f978f7222eb9fe689abda23b | tar -xf - -C "$work/bridge"
# AgentReminder v0.5.43
git archive fa70b953096bbe69c91820ee0139f8b9387ee31f | tar -xf - -C "$work/old"
root=$work/transition
# AgentReminder v0.5.45
git archive d29d4abcfc8e2a02861e995a9882c9e3c03d2df8 | tar -xf - -C "$root"
original=$(python3 "$root/host/tools/release-package.py" --output "$work/assets")
future=$(python3 host/tools/release-package.py --output "$work/assets")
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
                    "tag_name": "v0.6.2", "draft": false, "prerelease": false, "assets": [asset]])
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
[[ "$*" != *Authorization* ]]
echo "$url" >> "$HOME/downloads"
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
export REPO=Teneva-ai/smartreminder SHA=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb FIXTURE=$future_root ASSET=$future VERSION=0.6.2
result=$("$work/query" "$FIXTURE" 0.5.45)
read -ra args <<< "$result"
update() { bash install.sh "${args[@]}" "${flags[@]}" "$@"; }
echo 'Rejecting untrusted repository, failed download and mismatched catalog'
if update --repository other/repo; then exit 1; fi
if FAIL_DOWNLOAD=1 update; then exit 1; fi
if update --plist-sha256 "$(printf '%064d' 0)"; then exit 1; fi
verify 0.5.45
echo 'Rolling back after failed launch'
if FAIL_OPEN=1 update 2>"$work/error"; then exit 1; fi
grep 'previous app was restored' "$work/error"
verify 0.5.45
echo 'Installing SmartReminder 0.6.2'
update
verify 0.6.2
[[ $(plutil -extract CFBundleDisplayName raw "$bundle/Contents/Info.plist") == SmartReminder ]]
[[ $(plutil -extract CFBundleIdentifier raw "$bundle/Contents/Info.plist") == io.github.popomars.agentreminder.menu ]]
node -e 'require("assert").deepStrictEqual(require(process.argv[1]), [{provider:"github", repository:process.env.REPO, branch:"main"}])' "$resources/UpdateSources.json"
[[ $(plutil -extract CFBundleName raw "$bundle/Contents/Info.plist") == SmartReminder ]]
[[ $(plutil -extract repository raw "$resources/Installation.json") == "$REPO" ]]
[[ $(plutil -extract revision raw "$resources/Installation.json") == "$SHA" ]]
[[ $(cat "$HOME/open.log") == "-n "*" --args --replace-existing" ]]
if update 2>"$work/error"; then exit 1; fi
grep 'Refusing stale update' "$work/error"
verify 0.6.2
echo 'Rejecting downgrade via legacy arguments'
export REPO=popomars/agentreminder SHA=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa FIXTURE=$root ASSET=$original VERSION=0.5.45
if bash "$root/install.sh" --ref "$SHA" "${flags[@]}" 2>"$work/error"; then exit 1; fi
grep 'Refusing stale update' "$work/error"
verify 0.6.2
echo 'Migration passed'
