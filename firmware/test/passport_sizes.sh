#!/bin/sh
# Run after building the folotoy-passport target.
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/esp32c3/rom"
cat > "$tmp/esp32c3/rom/miniz.h" <<'HEADER'
#include <zlib.h>
typedef int tinfl_decompressor;
#define tinfl_init(d) ((void)(d))
#define tinfl_decompress(d,in,n,start,out,m,flags) uncompress(out,m,in,*(n))
#define TINFL_STATUS_DONE Z_OK
HEADER
cc -std=c11 -O1 -DAGENTREMINDER_PASSPORT -DLV_CONF_INCLUDE_SIMPLE -Iinclude \
    -I.pio/libdeps/folotoy-passport/lvgl -I"$tmp" -I.pio/build/folotoy-passport/generated \
    test/passport_sizes.c -lz -o "$tmp/check"
"$tmp/check"
