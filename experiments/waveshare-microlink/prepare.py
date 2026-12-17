"""Stage the pinned component outside the repository. Never edit the checkout."""
from pathlib import Path
import shutil, sys, hashlib, tarfile

revision = 'ebfd26ac770422f84492756efc298a11363d0f30'
archive, root = map(Path, sys.argv[1:])
if hashlib.sha256(archive.read_bytes()).hexdigest() != '287d6b4a713b86465915e6b4855ee8dc5cbc421f603d697a507466e286034ae6':
    raise SystemExit('Unexpected MicroLink archive for ' + revision)
with tarfile.open(archive) as tar:
    tar.extractall(root, filter='data')
component = root / ('microlink-' + revision) / 'components' / 'microlink'
cmake = component / 'CMakeLists.txt'
cmake.write_text(cmake.read_text().replace('set(REQUIRES\n', 'set(REQUIRES\n    tcp_transport\n', 1))
src = component / 'src'
shutil.copyfile(Path(__file__).with_name('control.inc'), src / 'control.inc')
f = src / 'ml_coord.c'
s = f.read_text()
def section(start, end, replacement):
    global s
    i = s.index(start)
    s = s[:i] + replacement + '\n\n' + s[s.index(end, i):]

section('static void coord_set_rcv_timeout(', '/* Limits for finishing', '#include "control.inc"')
section('static int do_tcp_connect(', '/* ===', '''static int do_tcp_connect(microlink_t *ml) {
    // Connect when the Noise handshake is ready for the WSS headers.
    coord_set_rcv_timeout(ml, 15000);
    return 0;
}''')
section('    /* Send HTTP/1.1 Upgrade request', '    /* Ensure we have at least', '''    if (sr_open(ml, msg1_b64) != 0) return -1;
    uint8_t *body_buf = NULL;
    int body_buf_len = 0;''')
section('static int poll_map_update(', '    /* Data available', '''static int poll_map_update(microlink_t *ml, ml_noise_state_t *noise) {
    int ready = esp_transport_poll_read(sr_ws, 200);
    if (ready <= 0) return ready;''')
f.write_text(s)
# Keep experimental node identity and route caches out of the board's NVS.
for f in src.rglob('*.c'):
    if 'nvs_open(' in f.read_text():
        f.write_text(f.read_text().replace('nvs_open(', 'sr_no_store('))
        f.write_text('#include "nvs.h"\nstatic inline esp_err_t sr_no_store(const char *n, nvs_open_mode_t mode, nvs_handle_t *h) { return ESP_ERR_NVS_NOT_FOUND; }\n' + f.read_text())
print(component.parent.resolve())
