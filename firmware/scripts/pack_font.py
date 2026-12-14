"""Pack the existing 1-bit LVGL font into independently decodable blocks."""
from pathlib import Path
import re
import zlib

BLOCK = 32


def pack(source, output):
    text = source.read_text()
    start = text.index("glyph_bitmap[]")
    bitmap = text[start:text.index("};", start)]
    data = bytes(int(v, 16) for v in re.findall(r"0x([a-fA-F0-9]{1,2})\b", bitmap))
    codes = [int(c, 16) for c in re.findall(r"/\* U\+([0-9A-Fa-f]+) ", bitmap)]
    metrics = [list(map(int, re.findall(r"= (-?\d+)", row)[:6]))
               for row in text.splitlines() if ".bitmap_index =" in row][1:]
    assert len(metrics) == len(codes) and codes == sorted(set(codes)) and codes[-1] <= 65535
    assert ".bitmap_format = 0," in text and ".bpp = 1," in text
    glyphs, offsets, packed = [], [0], bytearray()
    capacity = 0
    for base in range(0, len(codes), BLOCK):
        raw = bytearray()
        for index in range(base, min(base + BLOCK, len(codes))):
            offset, advance, width, height, x, y = metrics[index]
            assert 0 < width <= 32 and 0 < height <= 255
            glyphs.append((codes[index], len(raw), advance, width, height, x, y))
            # Align each row to a byte so repeated strokes compress well.
            size = (width * height + 7) // 8
            bits = int.from_bytes(data[offset:offset + size], 'big') >> (-width * height % 8)
            for row in reversed(range(height)):
                value = (bits >> (row * width)) & ((1 << width) - 1)
                raw.extend((value << (-width % 8)).to_bytes((width + 7) // 8, 'big'))
        capacity = max(capacity, len(raw))
        packed.extend(zlib.compress(raw, 9))
        assert zlib.decompress(packed[offsets[-1]:]) == raw
        offsets.append(len(packed))
    generated = [f'#define GLYPHS_PER_BLOCK {BLOCK}', f'#define MAX_BLOCK_BYTES {capacity}',
                 'static const Glyph glyphs[] = {']
    generated.extend('{' + ','.join(map(str, entry)) + '},' for entry in glyphs)
    generated += ['};', 'static const uint32_t offsets[] = {' + ','.join(map(str, offsets)) + '};',
                  'static const uint8_t compressed[] = {']
    generated.extend(','.join(map(str, packed[i:i+64])) + ',' for i in range(0, len(packed), 64))
    generated.append('};')
    output.parent.mkdir(exist_ok=True, parents=True)
    output.write_text('\n'.join(generated) + '\n')


if __name__ == '__main__':
    import sys
    pack(Path(sys.argv[1]), Path(sys.argv[2]))
elif 'Import' in globals():
    Import('env')
    name = 'passport' if env.subst('$PIOENV') == 'folotoy-passport' else 'meta'
    source = Path(env.subst('$PROJECT_DIR')) / f'src/fonts/agentreminder_{name}_24.c'
    target = Path(env.subst('$BUILD_DIR')) / f'generated/{name}_font.inc'
    script = source.parents[2] / 'scripts/pack_font.py'
    if not target.exists() or target.stat().st_mtime < max(source.stat().st_mtime, script.stat().st_mtime):
        pack(source, target)
    env.Append(CPPPATH=[str(target.parent)])
