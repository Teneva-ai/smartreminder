#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
for arch in arm64 amd64; do
  GOOS=darwin GOARCH="$arch" CGO_ENABLED=0 go build -mod=readonly -buildvcs=false -trimpath -ldflags="-s -w" -o "$work/smartreminder-mesh" .
  gzip -n -c "$work/smartreminder-mesh" > "$work/$arch.gz"
  mv "$work/$arch.gz" "darwin-$arch.gz"
done
