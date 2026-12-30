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


def controls(board, size):
    """Physical coordinates, right and bottom exclusive. Shared with the browser."""
    if board == 'wave':  # WaveInput::hit, before LVGL rotation
        return [(x - 70, 16, x + 70, 102) for x in (90, 240, 390)]
    if size[0] > size[1]:
        return [(x - 40, 8, x + 40, 46) for x in (56, 160, 272)]
    return [(194, y - 45, 232, min(y + 45, 312)) for y in (56, 160, 272)]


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
        for i, (left, top, right, bottom) in enumerate(controls(board, size)):
            if left <= x < right and top <= y < bottom:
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
        self.pending = bytearray()
        self.windows = 0
        self.reset()

    def reset(self):
        self.cmd = self.madctl = self.format = self.spi_mode = None
        self.full_window, self.scan = 0, None
        self.pending.clear()
        self.cols = self.rows = (0, 0)
        self.awake = self.enabled = self.inverted = False
        self.power(False)

    def power(self, lit):
        # Successful RAM writes alone do not make an image visible.
        self.bright = lit
        super().power(lit and self.awake and self.enabled)

    def verify(self, boot=False):
        expected = 0xa0 if self.board == 'wave' else (0x60 if self.size == (320, 240) else 0)
        if not self.awake or not self.enabled or (boot and not self.lit):
            raise RuntimeError(f'Panel off (awake={self.awake}, display_on={self.enabled}, '
                               f'brightness={self.bright})')
        if (self.format != 0x55 or self.madctl != expected or self.inverted != (self.board == 'passport')
                or (self.board == 'wave' and self.spi_mode != 0x80)):
            raise RuntimeError(f'Panel configuration mismatch (COLMOD={self.format}, MADCTL={self.madctl}, '
                               f'expected MADCTL={expected}, inversion={self.inverted}, SPI mode={self.spi_mode})')

    def command(self, cmd):
        # RAMWRC retains the partially received window.
        if cmd != 0x3c:
            self.pending.clear()
        if cmd == 0x01:
            self.reset()
        elif cmd in (0x10, 0x11):
            self.awake = cmd == 0x11
            self.power(self.bright)
        elif cmd in (0x28, 0x29):
            self.enabled = cmd == 0x29
            self.power(self.bright)
        elif cmd in (0x20, 0x21):
            self.inverted = cmd == 0x21
        self.cmd = cmd

    def data(self, data):
        if self.cmd == 0x51 and self.board == 'wave' and data:
            self.power(bool(data[0]))
        if self.cmd == 0x3a and data:
            self.format = data[0]
        if self.cmd == 0xc4 and self.board == 'wave' and data:
            self.spi_mode = data[0]
        if self.cmd == 0x36 and data:
            self.madctl = data[0]
        if self.cmd not in (0x2a, 0x2b, 0x2c, 0x3c, 0x36):
            return
        self.pending.extend(data)
        if self.cmd == 0x36 and self.board == 'passport' and self.pending:
            size = (320, 240) if self.pending[0] & 0x20 else (240, 320)
            if size != self.size:
                self.scan = None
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
                # LVGL's 90-degree software rotation on Waveshare turns
                # full-width rows into full-height columns. Track one
                # contiguous scan, independent of the USB decoder.
                if w == self.size[0]:
                    axis, start, end = 1, y, y + h
                elif h == self.size[1]:
                    axis, start, end = 0, x, x + w
                else:
                    self.scan = None
                    return
                self.scan = (axis, end) if start == 0 or self.scan == (axis, start) else None
                if self.scan == (axis, self.size[axis]):
                    self.full_window, self.scan = self.windows, None
