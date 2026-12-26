#!/bin/sh
# Run after pio run -e esp32s3. No device or installed LVGL library needed.
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
lvgl=.pio/libdeps/esp32s3/lvgl
# The desktop has zlib instead of the ESP32-S3 ROM's miniz API.
mkdir -p "$tmp/esp32s3/rom"
cat > "$tmp/esp32s3/rom/miniz.h" <<'EOF'
#include <zlib.h>
typedef int tinfl_decompressor;
#define tinfl_init(d) ((void)(d))
#define tinfl_decompress(d,in,n,start,out,m,flags) uncompress(out,m,in,*(n))
#define TINFL_STATUS_DONE Z_OK
EOF
cat > "$tmp/esp_heap_caps.h" <<'EOF'
#include <stdlib.h>
#define heap_caps_malloc(size,flags) (getenv("NO_PSRAM") ? NULL : malloc(size))
EOF
compile() {
    cc -std=c11 -O1 -DLV_CONF_INCLUDE_SIMPLE -DLV_LVGL_H_INCLUDE_SIMPLE \
        -Iinclude -I"$lvgl" -I"$tmp" -I.pio/build/esp32s3/generated "$@"
}
compile -Dsmartreminder_cjk_35=reference_body -c src/fonts/smartreminder_cjk_35.c -o "$tmp/body.o"
compile -Dsmartreminder_meta_24=reference_meta -c src/fonts/smartreminder_meta_24.c -o "$tmp/meta.o"
compile test/waveshare_font.c src/passport_font.c "$lvgl/src/font/lv_font_fmt_txt.c" \
    "$tmp/body.o" "$tmp/meta.o" -lz -o "$tmp/compare"
"$tmp/compare"
NO_PSRAM=1 "$tmp/compare"
