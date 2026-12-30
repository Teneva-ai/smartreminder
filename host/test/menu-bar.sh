#!/bin/bash
# Run from a logged-in Mac. Compile the real menu with a fixture entry point.
set -euo pipefail
cd "$(dirname "$0")/../.."
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
sed '/^@main/,$d' host/menu-bar/Main.swift > "$work/Menu.swift"
cat host/menu-bar/WiFiSettings.swift host/test/wifi-summary.swift > "$work/WiFiSettings.swift"
cat host/test/menu-bar.swift >> "$work/Menu.swift"
xcrun swiftc -parse-as-library -target "$(uname -m)-apple-macos13" \
  "$work/Menu.swift" host/menu-bar/{CodexLogin,CodexSettings,DeviceSetup,UpdateCheck,Help,PortableKey,DesktopInbox,InboxKeyboard,InboxImages,InboxDictation,DesktopWorkspace,DesktopSettings}.swift \
  host/test/desktop-inbox.swift "$work/WiFiSettings.swift" -o "$work/menu"
"$work/menu" "$work" | tee "$work/menu.log"
for language in zh en; do
  grep -Fxq "Menu checks passed $language" "$work/menu.log"
done
node host/test/hub-session.js "$work/menu"
