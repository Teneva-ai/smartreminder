"""Verify every glyph in the built Passport font against the checked-in LVGL data."""
from pathlib import Path
import re
import zlib

root = Path(__file__).resolve().parents[1]
source = (root / "src/fonts/agentreminder_passport_24.c").read_text()
packed = (root / ".pio/build/folotoy-passport/generated/passport_font.inc").read_text()
source_bits = source.split("glyph_bitmap[] = {")[1].split("};")[0]
bitmap = bytes(int(x, 16) for x in re.findall(r"0x([a-f0-9]+)", source_bits, re.I))
codes = [int(x, 16) for x in re.findall(r"/\* U\+([0-9A-F]+)", source_bits, re.I)]
descriptors = [tuple(map(int, re.findall(r"= (-?\d+)", line)[:6]))
               for line in source.splitlines() if ".bitmap_index =" in line][1:]


def array(name):
    return map(int, packed.split(name + "[] = {")[1].split("};")[0].strip().rstrip(",").split(","))


blocks = list(array("offsets"))
compressed = bytes(array("compressed"))
glyphs = [tuple(map(int, line[1:-2].split(","))) for line in packed.splitlines() if line.startswith("{")]
count = int(re.search(r"GLYPHS_PER_BLOCK (\d+)", packed).group(1))
assert len(codes) == len(descriptors) == len(glyphs) == 21703
assert blocks[-1] == len(compressed)
for i, (code, offset, advance, width, height, x, y) in enumerate(glyphs):
    if i % count == 0:
        block = i // count
        rows = zlib.decompress(compressed[blocks[block]:blocks[block + 1]])
    assert code == codes[i] and descriptors[i][1:] == (advance, width, height, x, y)
    stride = (width + 7) // 8
    start = descriptors[i][0]
    bits = ''.join(f'{b:08b}' for b in bitmap[start:start + (width * height + 7) // 8])
    for row in range(height):
        pos = offset + row * stride
        decoded = ''.join(f'{b:08b}' for b in rows[pos:pos + stride])
        assert decoded[:width] == bits[row * width:(row + 1) * width], hex(code)
print(len(glyphs), "glyphs verified pixel for pixel")

# Use the same advance rounding as passport_font.c. The portrait key strip
# leaves only 178 px for three fixed labels and two horizontalRow gaps.
advances = {code: (advance + 8) // 16 for code, _, advance, *_ in glyphs}
labels = ["蓝牙", "USB", "Wi-Fi"]
widths = [sum(advances[ord(char)] for char in text) for text in labels]
assert sum(widths) + 2 * 8 <= 240 - 2 * 8 - 38 - 8
assert max(widths) <= (320 - 2 * 8 - 2 * 8) // 3
print("Passport connection row fits in portrait and landscape", widths)
for label in ("音量：大声", "音量：小声", "音量：静音"):
    width = sum(advances[ord(char)] for char in label)
    assert width <= 178
    assert width <= sum(advances[ord(char)] for char in "提示音：开")
    print(label, width, "px")
