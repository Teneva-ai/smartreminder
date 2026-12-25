"""Verify every glyph in the built 24 px font against the checked-in LVGL data."""
from pathlib import Path
import re
import sys
import zlib

root = Path(__file__).resolve().parents[1]
board = sys.argv[1] if len(sys.argv) > 1 else 'folotoy-passport'
font, size = {'folotoy-passport': ('passport', 21703), 'esp32s3': ('meta', 4233)}[board]
source = (root / f"src/fonts/smartreminder_{font}_24.c").read_text()
packed = (root / f".pio/build/{board}/generated/{font}_font.inc").read_text()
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
assert len(codes) == len(descriptors) == len(glyphs) == size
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
print(board, "connection row fits both orientations", widths)
if board == 'esp32s3':
    # fontMeta falls back to Waveshare's 35 px CJK font for full-width punctuation.
    fallback = (root / 'src/fonts/smartreminder_cjk_35.c').read_text()
    assert 'U+FF1A ' in fallback
    advances[ord('：')] = 35
    assert 'U+FF1F ' in fallback
    advances[ord('？')] = 35
# The six digits have their own line. Check both Mac rows against the
# narrower portrait layout, including the empty table and Auto selection.
for label in ("配对这台电脑", "添加电脑？", "切换", "查看", "移除此电脑？", "允许旧版 USB 服务？",
              "保存加密的联机密钥？", "替换设备上的联机密钥？", "允许此电脑登录联机账户？", "删除设备上的联机密钥？"):
    assert all(ord(char) in advances for char in label), label
assert 6 * max(advances[ord(digit)] for digit in '0123456789') <= 178
for row in ("电脑自动 4/4", "移除电脑先配对", "移除电脑4/4"):
    assert sum(advances[ord(char)] for char in row) + 4 <= 240 - 2 * (8 + 5)
for row in ("滚动速度慢", "滚动速度快"):
    assert sum(advances[ord(char)] for char in row) + 14 <= 178
for label in ("音量：大声", "音量：小声", "音量：轻声", "音量：静音"):
    width = sum(advances[ord(char)] for char in label)
    assert width <= 178
    if board == "folotoy-passport":
        assert width <= sum(advances[ord(char)] for char in "提示音：开")
    print(label, width, "px")
