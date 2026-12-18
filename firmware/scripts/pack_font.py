"""Pack LVGL glyphs into independently decodable, row-aligned zlib blocks."""
from pathlib import Path
import re
import zlib


def decode_lvgl_2bpp(src, width, height):
    # LVGL's prefiltered 2 bpp RLE. A repeated literal starts a unary
    # run, extended with six more bits after eleven consecutive ones.
    bits = ''.join(f'{b:08b}' for b in src)
    pos = 0
    prev = None
    stream = bytearray()
    while len(stream) < width * height:
        pixel = int(bits[pos:pos + 2], 2)
        pos += 2
        stream.append(pixel)
        if pixel == prev:
            n = 0
            while n < 11 and bits[pos] == '1':
                n += 1
                pos += 1
            if n == 11:
                n += int(bits[pos:pos + 6], 2) - 1
                pos += 6
            else:
                pos += 1
            stream.extend([pixel] * n)
            # The next literal ends the run even if it has the same value.
            prev = None
        else:
            prev = pixel
    assert len(stream) == width * height
    for i in range(width, len(stream)):
        stream[i] ^= stream[i - width]
    return stream


def mapped_glyphs(text, codes, body):
    # FORMAT0_FULL maps every slot, including repeated zero offsets. The
    # bitmap comments alone omit those aliases in the final 35 px cmap.
    entries = list(zip(codes, range(len(codes))))
    if not body:
        return entries
    mapping = dict(entries)
    for cmap in re.finditer(r"\.range_start = (\d+), \.range_length = (\d+), \.glyph_id_start = (\d+),\s+"
                            r"\.unicode_list = NULL, \.glyph_id_ofs_list = (\w+), [^\n]*"
                            r"\.type = LV_FONT_FMT_TXT_CMAP_FORMAT0_FULL", text):
        start, count, first = map(int, cmap.group(1, 2, 3))
        table = text.split(cmap[4] + "[] = {")[1].split("};")[0]
        offsets = [int(v.strip(), 0) for v in table.split(",") if v.strip()]
        assert len(offsets) == count
        for i, offset in enumerate(offsets):
            mapping[start + i] = first - 1 + offset
    return sorted(mapping.items())


def pack(source, output):
    text = source.read_text()
    start = text.index("glyph_bitmap[]")
    bitmap = text[start:text.index("};", start)]
    data = bytes(int(v, 16) for v in re.findall(r"0x([a-fA-F0-9]{1,2})\b", bitmap))
    codes = [int(c, 16) for c in re.findall(r"/\* U\+([0-9A-Fa-f]+) ", bitmap)]
    metrics = [list(map(int, re.findall(r"= (-?\d+)", row)[:6]))
               for row in text.splitlines() if ".bitmap_index =" in row][1:]
    assert len(metrics) == len(codes) and codes == sorted(set(codes)) and codes[-1] <= 65535
    body = ".bpp = 2," in text
    if body:
        assert ".bitmap_format = 1," in text
    else:
        assert ".bitmap_format = 0," in text and ".bpp = 1," in text
    # Bound the cost of a cache miss for an isolated CJK character.
    block = 8 if body else 32
    entries = mapped_glyphs(text, codes, body)
    glyphs, offsets, packed = [], [0], bytearray()
    capacity = 0
    for base in range(0, len(entries), block):
        raw = bytearray()
        for code, index in entries[base:base + block]:
            offset, advance, width, height, x, y = metrics[index]
            assert 0 <= width <= 35 and 0 <= height <= 255
            assert -128 <= x <= 127 and -128 <= y <= 127 and 0 <= advance <= 65535
            if source.name == 'agentreminder_passport_24.c':
                if advance >= 512 or width >= 32 or height >= 64 or not (-32 <= x < 32 and -32 <= y < 32):
                    raise ValueError(f"U+{code:04X} exceeds the 8-byte Passport metrics")
            glyphs.append((code, len(raw), advance, width, height, x, y))
            if body:
                end = metrics[index + 1][0] if index + 1 < len(metrics) else len(data)
                pixels = decode_lvgl_2bpp(data[offset:end], width, height)
                for row in range(height):
                    value = 0
                    for pixel in pixels[row * width:(row + 1) * width]:
                        value = (value << 2) | pixel
                    raw.extend((value << (-2 * width % 8)).to_bytes((width + 3) // 4, 'big'))
            else:
                size = (width * height + 7) // 8
                bits = int.from_bytes(data[offset:offset + size], 'big') >> (-width * height % 8)
                for row in reversed(range(height)):
                    value = (bits >> (row * width)) & ((1 << width) - 1)
                    raw.extend((value << (-width % 8)).to_bytes((width + 7) // 8, 'big'))
        capacity = max(capacity, len(raw))
        assert capacity <= 4096
        packed.extend(zlib.compress(raw, 9))
        assert zlib.decompress(packed[offsets[-1]:]) == raw
        offsets.append(len(packed))
    prefix = 'body_' if body else ''
    generated = [f'#define {prefix.upper()}GLYPHS_PER_BLOCK {block}',
                 f'#define {prefix.upper()}MAX_BLOCK_BYTES {capacity}',
                 'static const Glyph ' + prefix + 'glyphs[] = {']
    generated.extend('{' + ','.join(map(str, entry)) + '},' for entry in glyphs)
    generated += ['};', 'static const uint32_t ' + prefix + 'offsets[] = {' + ','.join(map(str, offsets)) + '};',
                  'static const uint8_t ' + prefix + 'compressed[] = {']
    generated.extend(','.join(map(str, packed[i:i+64])) + ',' for i in range(0, len(packed), 64))
    generated.append('};')
    output.parent.mkdir(exist_ok=True, parents=True)
    output.write_text('\n'.join(generated) + '\n')


if __name__ == '__main__':
    import sys
    pack(Path(sys.argv[1]), Path(sys.argv[2]))
elif 'Import' in globals():
    Import('env')
    project = Path(env.subst('$PROJECT_DIR'))
    generated = Path(env.subst('$BUILD_DIR')) / 'generated'
    script = project / 'scripts/pack_font.py'
    fonts = [('passport_24', 'passport')] if env.subst('$PIOENV') == 'folotoy-passport' else [
        ('meta_24', 'meta'), ('cjk_35', 'body')]
    for name, output in fonts:
        source = project / f'src/fonts/agentreminder_{name}.c'
        target = generated / f'{output}_font.inc'
        if not target.exists() or target.stat().st_mtime < max(source.stat().st_mtime, script.stat().st_mtime):
            pack(source, target)
    env.Append(CPPPATH=[str(generated)])
