# Chinese font

`smartreminder_cjk_35.c` is generated from **Noto Sans SC Regular** (SIL OFL 1.1,
see OFL.txt), at 35px / 2bpp. It covers Basic CJK U+4E00–U+9FFF, Latin-1, Japanese kana, arrows,
Chinese/general punctuation and full-width characters. LVGL's Montserrat font
provides fallback UI symbols. Emoji and supplementary-plane Han are not covered.

Source: https://github.com/notofonts/noto-cjk/tree/main/Sans/SubsetOTF/SC

`smartreminder_hint_22.c` uses the same font at 22 px with only the characters
in `单击任务可清除`. To regenerate it, use `--size 22 --symbols '单击任务可清除'`
in place of the size and range below, and use `smartreminder_hint_22` as the
font name and output basename.

`smartreminder_meta_24.c` keeps the card metadata and connection status legible at
24 px. It uses 1 bpp to fit the application partition. The 35 px font supplies
glyphs outside this smaller font's Latin, punctuation, kana and first-level
GB2312 character sets. Regenerate with the same OTF as follows:

```sh
characters=$(python3 -c 'print("".join(bytes((hi, lo)).decode("gb2312", "ignore") for hi in range(0xB0, 0xD8) for lo in range(0xA1, 0xFF)))')
npx --yes lv_font_conv --size 24 --bpp 1 --format lvgl \
  --font NotoSansSC-Regular.otf -r '0x20-0xFF,0x2000-0x206F,0x3000-0x30FF' \
  --symbols "$characters" --no-kerning --lv-font-name smartreminder_meta_24 \
  -o firmware/src/fonts/smartreminder_meta_24.c
```

Regenerate from a downloaded `NotoSansSC-Regular.otf`:

```sh
npx --yes lv_font_conv --size 35 --bpp 2 --format lvgl \
  --font NotoSansSC-Regular.otf \
  -r '0x20-0xFF,0x2000-0x206F,0x2190-0x21FF,0x3000-0x30FF,0x4E00-0x9FFF,0xFF00-0xFFEF' \
  --no-kerning --lv-font-name smartreminder_cjk_35 \
  -o firmware/src/fonts/smartreminder_cjk_35.c
```

The build enables `LV_LVGL_H_INCLUDE_SIMPLE` , `LV_FONT_FMT_TXT_LARGE`, and `LV_USE_FONT_COMPRESSED`.
The startup self-test decodes representative Chinese, ASCII and symbol glyphs
and exposes the result as `font_ok` in the device handshake.

`smartreminder_passport_24.c` covers the same character ranges as the 35 px
font, using 24 px and 1 bpp for the Passport's smaller application partition.
Generate it with the 35 px command above using `--size 24 --bpp 1` and
`smartreminder_passport_24` as the font name and output basename.

PlatformIO runs `scripts/pack_font.py` before compilation. It converts the
checked-in glyphs to byte-aligned rows, compresses independent blocks with
zlib and writes the index under the build directory. Both boards pack their
1 bpp, 24 px font in groups of 32. Waveshare also decodes the original
35 px LVGL RLE data at build time and packs eight 2 bpp glyphs per block,
preserving all four opacity levels and the original character mappings.
The two Waveshare fonts share a ROM inflater and one 2,448-byte row buffer.
The default 35 px body and optional 40 px body use the same source glyphs.
The cache key includes pixel size. Metadata stays at 24 px.
Both fonts share a 204 KiB PSRAM cache of 128 expanded glyphs on the S3.
If allocation fails or a glyph exceeds a slot, the ROM decoder still
renders it normally. Passport does not allocate this cache.

After building, run `python3 firmware/test/passport_font.py` for Passport
and `python3 firmware/test/passport_font.py esp32s3` for Waveshare to check
the 24 px fonts and label widths. Run `sh firmware/test/waveshare_font.sh`
with a host C compiler and zlib to compare the packed rendering callbacks
against LVGL's original decoder for both Waveshare fonts. This test uses
host zlib in place of the S3 ROM inflater and runs with and without PSRAM.

Passport uses its packed 24 px font directly for key labels and the default
body text. The optional 21 px body text and 18 px hints are resampled from
the same data in the glyph callback. Run `sh firmware/test/passport_sizes.sh`
after a Passport build to exercise both settings, hint widths and bitmap bounds.
