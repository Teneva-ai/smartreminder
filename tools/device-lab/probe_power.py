"""Test the physical screen checks with synthetic sensors in ESP-EMU. No USB hardware."""
import argparse
import os
from pathlib import Path
from unittest.mock import patch

from PIL import Image

from accept import pixel_digest, regions, screen_reference
from build import CACHE, current_stream, source_digest
from device import run_name, save_json, session
from emulator import Bus, wire
from probe_usb import measure
from screen import controls


class GaugeBus(Bus):
    """The real firmware reads I2C. Supply only the CW2017 registers it samples."""
    percent = register = offset = 0

    def claims(self):
        claims = super().claims()
        if not self.wave:
            claims.append(wire.i2c_claim(0x63, 10, 7))
        return claims

    def i2c(self, req):
        if req.addr != 0x63:
            return super().i2c(req)
        if req.write:
            if len(req.write) != 1:
                raise AssertionError('Unexpected write to the virtual battery gauge')
            self.register, self.offset = req.write[0], 0
        # Active, profile already present, 3.875 V, integer SOC.
        value = {8: b'\0', 11: b'\x80', 2: b'\x30\x70', 4: bytes([self.percent, 0])}[self.register]
        start = self.offset
        self.offset += req.read_len
        return True, value[start:self.offset].ljust(req.read_len, b'\0')


def check(lab, percent, mode, label):
    table = regions(lab.board, 'serial')
    if lab.state.get('batteryPercent') != percent or lab.state.get('batteryPower') != mode:
        raise AssertionError('Firmware did not report the simulated sensor reading')
    file = lab.snapshot(f'{label}-{mode or "battery"}-{percent}')
    with Image.open(lab.dest / file) as png:
        def compare(sample):
            boxes, expected = screen_reference(table, label, png, sample, lab.board)
            if pixel_digest(png, boxes) != expected:
                raise AssertionError(f'Changed pixels beyond the power indicator in {file}')
        compare(lab.state)
        # A plausible but wrong reading must fail even inside the same icon band.
        try:
            compare(dict(lab.state, batteryPercent=(percent + 1) % 101))
        except AssertionError:
            pass
        else:
            raise AssertionError('Accepted the wrong percentage')
    lab.log('virtual-gauge', file=file, percent=percent, mode=mode, rejectedWrongReading=True)


def run(board, dest, full):
    with patch('emulator.Bus', GaugeBus), session(board, True, 'stream', runs=dest, reset_lab=True) as lab:
        current_stream(lab.build, source_digest())
        measure(lab, 3)  # Same complete-scan requirement as the optional physical stress test.
        chip = lab.device.transport.chip
        if any(os.getpgid(p.pid) == os.getpgrp() for p in (chip.child, lab.host)):
            raise AssertionError('Terminal interrupt could kill a child before USB cleanup')
        bus = chip.bus
        count = 0
        for percent in range(101) if full else (0, 67, 100):
            for mode in (None, 'charging') if bus.wave else ('usb-host',):
                if bus.wave:
                    bus.pmic.update({0: 8, 1: 32 if mode else 0, 0xa4: percent})
                else:
                    bus.percent = percent
                lab.action('fresh', {})
                check(lab, percent, mode, 'home')
                count += 1
                if not bus.wave and percent in (0, 67, 100):
                    view = None
                    if percent == 67:
                        view = lab.view_id(lab.device)
                        frame = lab.device.screen.frames
                        lab.action('step', {'ms': 900})
                        if lab.device.screen.frames <= frame:
                            raise AssertionError('Expected a moving unpaired title')
                    for index in (1, 2, 2, 1, 0):
                        l, t, r, b = controls(board, lab.device.screen.size)[index]
                        lab.action('tap', dict(x=(l + r) // 2, y=(t + b) // 2), view=view)
                        if view is not None and lab.view_id(lab.device) == view:
                            raise AssertionError('Entering Settings retained the previous input view')
                        view = None
                    check(lab, percent, mode, 'rotated_home')
                    count += 1
    print(f'{board} passed {count} simulated gauge checks and rejected {count} incorrect readings', flush=True)
    return dict(board=board, run=lab.dest.name, checked=count, rejected=count)


if __name__ == '__main__':
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--all-levels', action='store_true')
    parser.add_argument('--board', choices=('both', 'passport', 'wave'), default='both')
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    output = args.output or CACHE / 'drills' / run_name('power', 'stream')
    output.mkdir(mode=0o700, parents=True)
    print('Simulated gauges only', output, flush=True)
    boards = ('passport', 'wave') if args.board == 'both' else (args.board,)
    runs = [run(board, output, args.all_levels) for board in boards]
    save_json(output / 'simulation.json', dict(evidence='simulator', hardware='not run', runs=runs))
