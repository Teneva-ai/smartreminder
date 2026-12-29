"""One display and input contract for decoded SPI or test-only serial strips."""
from array import array
from dataclasses import dataclass
from io import BytesIO
import struct
import threading

from PIL import Image


@dataclass(frozen=True)
class Gesture:
    x: int
    y: int
    end_x: int
    end_y: int
    ms: int
    key: int | None = None

    def point(self, elapsed):
        return (self.x + (self.end_x - self.x) * elapsed // self.ms,
                self.y + (self.end_y - self.y) * elapsed // self.ms)


def gesture(board, size, op, data):
    width, height = size
    if op == 'key':
        key = data.get('index')
        ms = data.get('ms', 180)
        if type(key) is not int or not 0 <= key < 3 or type(ms) is not int or not 100 <= ms <= 3000:
            raise ValueError('Expected key index 0, 1 or 2 and duration 100–3000 ms')
        return Gesture(0, 0, 0, 0, ms, key)
    x, y = data.get('x'), data.get('y')
    drag = op == 'swipe'
    x2, y2 = (data.get('x2'), data.get('y2')) if drag else (x, y)
    ms = data.get('ms', {'tap': 180, 'hold': 750, 'swipe': 450}[op])
    low, high = {'tap': (100, 400), 'hold': (600, 3000), 'swipe': (150, 3000)}[op]
    if (any(type(n) is not int for n in (x, y, x2, y2, ms)) or not low <= ms <= high or
            not (0 <= x < width and 0 <= x2 < width and 0 <= y < height and 0 <= y2 < height)):
        raise ValueError('Coordinates or duration out of range')
    key = None
    if board == 'passport':
        if drag:
            raise ValueError('Passport has three physical keys and no touch sensor')
        # The hit area is the visible cue. Never approve by clicking unrelated content.
        landscape = width > height
        pos, depth, span = (x, y, 80) if landscape else (y, width - 1 - x, 90)
        for i, center in enumerate((56, 160, 272)):
            if 8 <= depth < 46 and center - span // 2 <= pos < center + span // 2:
                key = i
        if key is None:
            raise ValueError('Click one of the three Passport key labels')
    return Gesture(x, y, x2, y2, ms, key)


class Screen:
    """Internally use the panel's big-endian RGB565, one window at a time."""
    def __init__(self, board):
        self.lock = threading.RLock()
        self.version = 0
        self.lit = True
        self.resize((480, 480) if board == 'wave' else (240, 320))

    def resize(self, size):
        with self.lock:
            w, h = self.size = size
            self.pixels = bytearray(2 * w * h)
            self.version += 1

    def region(self, x, y, width, height, data):
        with self.lock:
            w, h = self.size
            if (not (0 <= x < x + width <= w and 0 <= y < y + height <= h) or
                    len(data) != 2 * width * height):
                raise ValueError('Invalid screen region')
            for row in range(height):
                start = 2 * ((y + row) * w + x)
                self.pixels[start:start + 2 * width] = data[row * 2 * width:(row + 1) * 2 * width]
            self.version += 1

    def power(self, lit):
        with self.lock:
            if self.lit != lit:
                self.lit = lit
                self.version += 1

    def png(self):
        with self.lock:
            rgb = array('H', self.pixels if self.lit else bytes(len(self.pixels)))
            size = self.size
        rgb.byteswap()
        image = Image.frombytes('RGB', size, rgb.tobytes(), 'raw', 'BGR;16')
        data = BytesIO()
        image.save(data, format='PNG', compress_level=2)
        return data.getvalue()


class Panel(Screen):
    """The subset of ST7789P3 and CO5300 used by BoardDisplay::draw."""
    def __init__(self, board):
        super().__init__(board)
        self.board = board
        self.cmd = None
        self.pending = bytearray()
        self.cols = self.rows = (0, 0)
        self.windows = 0

    def command(self, cmd):
        # RAMWRC retains the partially received window.
        if cmd != 0x3c:
            self.pending.clear()
        self.cmd = cmd

    def data(self, data):
        if self.cmd == 0x51 and self.board == 'wave' and data:
            self.power(bool(data[0]))
        if self.cmd not in (0x2a, 0x2b, 0x2c, 0x3c, 0x36):
            return
        self.pending.extend(data)
        if self.cmd == 0x36 and self.board == 'passport' and self.pending:
            size = (320, 240) if self.pending[0] & 0x20 else (240, 320)
            if size != self.size:
                self.resize(size)
        elif self.cmd in (0x2a, 0x2b) and len(self.pending) == 4:
            bounds = struct.unpack('>HH', self.pending)
            if self.cmd == 0x2a:
                self.cols = bounds
            else:
                self.rows = bounds
        elif self.cmd in (0x2c, 0x3c):
            x, right = self.cols
            y, bottom = self.rows
            w, h = right - x + 1, bottom - y + 1
            if len(self.pending) >= w * h * 2:
                self.region(x, y, w, h, self.pending)
                self.pending.clear()
                self.windows += 1
