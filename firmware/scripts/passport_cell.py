"""Opt in to the specific Passport cell profile at build time."""
import hashlib
import os
from pathlib import Path

Import('env')

# FoloToy/ai-passport, assets/battery/wanli-500mah-profile2-xil40x-20261020.txt
# Do not infer the cell model from capacity, or carry it into a later build.
source = os.environ.get('PASSPORT_WANLI_500_PROFILE')
header = Path(env.subst('$BUILD_DIR')) / 'generated/passport_cell.inc'
if source:
    data = bytes.fromhex(Path(source).read_text())
    if hashlib.sha256(data).hexdigest() != 'fa7365671093ef449c5bdcfb4adb279e3d275f888109f50b6b2f21e9b96220d5':
        raise ValueError('Unexpected CW2017 cell profile')
    code = 'static constexpr uint8_t passportCell[80] = {' + ','.join(map(str, data)) + '};'
else:
    code = 'static constexpr const uint8_t *passportCell = nullptr;'
header.parent.mkdir(exist_ok=True, parents=True)
if not header.exists() or header.read_text() != code:
    header.write_text(code)
