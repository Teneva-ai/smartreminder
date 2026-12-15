#!/bin/bash
# Run from a logged-in Mac. Compile the real menu with a fixture entry point.
set -euo pipefail
cd "$(dirname "$0")/../.."
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
sed '/^@main/,$d' host/menu-bar/Main.swift > "$work/Menu.swift"
cat host/test/menu-bar.swift >> "$work/Menu.swift"
xcrun swiftc -parse-as-library -target "$(uname -m)-apple-macos13" \
  "$work/Menu.swift" host/menu-bar/{DeviceSetup,UpdateCheck,WiFiSettings}.swift -o "$work/menu"
"$work/menu" "$work"
