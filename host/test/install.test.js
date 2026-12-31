'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');
const { once } = require('node:events');
const { promisify } = require('node:util');

const run = promisify(execFile);
const root = path.resolve(__dirname, '../..');

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "agentreminder 'install'-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const state = path.join(home, '.agentreminder');
  const codex = path.join(home, '.codex-custom');
  fs.mkdirSync(state);
  const env = { ...process.env, HOME: home, CODEX_HOME: codex, AGENTREMINDER_HOME: state };
  delete env.AGENTREMINDER_SIGN_IDENTITY;
  return { home, state, codex, env };
}

test('SmartReminder plugin names, hook prompts and CLI help agree', async t => {
  const read = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
  for (const file of ['README.md', 'README.zh.md', 'README.en.md']) {
    assert.match(fs.readFileSync(path.join(root, file), 'utf8'), /^# SmartReminder\n/);
  }
  const market = read('.claude-plugin/marketplace.json');
  for (const item of [market, market.plugins[0], read('.claude-plugin/plugin.json'), read('.codex-plugin/plugin.json')]) {
    assert.equal(item.name, 'smartreminder');
    if (item !== market) assert.match(item.description, /SmartReminder/);
  }
  assert.match(read('hooks/hooks.json').description, /SmartReminder/);
  const permission = read('hooks/codex.json').hooks.PermissionRequest[0].hooks[0];
  assert.match(permission.statusMessage, /SmartReminder/);
  assert.match(permission.command, /host\/smartreminder\.js/);

  const { env } = fixture(t);
  const cli = await run(process.execPath, ['host/agentreminder.js'], { cwd: root, env });
  assert.match(cli.stdout, /^SmartReminder /);
  for (const lang of ['en', 'zh']) {
    const help = await run('bash', ['uninstall.sh', '--lang', lang, '--help'], { cwd: root, env });
    assert.match(help.stdout, /SmartReminder/);
  }
});

async function listen(server) {
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  return server.address().port;
}

function partitionTable(entries) {
  const table = Buffer.alloc(0x1000, 0xff);
  for (const [index, [kind, subtype, start, length]] of entries.entries()) {
    const offset = index * 32;
    table.fill(0, offset, offset + 32);
    table.writeUInt16LE(0x50aa, offset);
    table[offset + 2] = kind;
    table[offset + 3] = subtype;
    table.writeUInt32LE(start, offset + 4);
    table.writeUInt32LE(length, offset + 8);
  }
  const offset = entries.length * 32;
  table.writeUInt16LE(0xebeb, offset);
  createHash('md5').update(table.subarray(0, offset)).digest().copy(table, offset + 16);
  return table;
}

test('idle sleep prevention defaults on and preserves an explicit choice across daemon restarts', { skip: process.platform !== 'darwin', timeout: 10000 }, async t => {
  const { state, env } = fixture(t);
  const reserve = http.createServer();
  const port = await listen(reserve);
  await new Promise(resolve => reserve.close(resolve));
  const configFile = path.join(state, 'config.json');
  const initial = { httpPort: port, usb: { enabled: false }, bluetooth: { enabled: false }, unrelated: 'keep' };
  fs.writeFileSync(configFile, JSON.stringify(initial));
  const host = path.join(root, 'host/agentreminder.js');
  let child;
  t.after(() => child?.kill());
  const request = (route, options) => fetch(`http://127.0.0.1:${port}${route}`,
    { signal: AbortSignal.timeout(1000), ...options });
  const get = async route => (await request(route)).json();
  const started = async active => {
    child = spawn(process.execPath, [host, 'daemon'], { env, stdio: 'ignore' });
    for (let i = 0; i < 60; i++) {
      const inbox = await get('/inbox').catch(() => null);
      if (inbox?.canManageSleepPrevention && inbox.sleepPrevention.active === active) return inbox;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.fail('Daemon did not report the expected idle-sleep state');
  };
  const toggle = (enabled, headers = {}) => request('/sleep-prevention', {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ enabled }),
  });
  const authorized = () => ({ 'x-agentreminder-setup': fs.readFileSync(path.join(state, 'menu-setup.token'), 'utf8').trim() });
  const stop = async () => {
    const stopped = once(child, 'exit');
    child.kill();
    await stopped;
  };

  assert.deepEqual((await started(true)).sleepPrevention, { supported: true, enabled: true, active: true });
  assert.equal((await toggle(false)).status, 403);
  assert.equal((await toggle(false, { ...authorized(), Origin: 'https://example.test' })).status, 403);
  assert.equal((await toggle('true', authorized())).status, 400);
  assert.deepEqual(JSON.parse(fs.readFileSync(configFile, 'utf8')), initial);
  assert.deepEqual(await (await toggle(false, authorized())).json(), { ok: true });
  assert.deepEqual((await get('/status')).sleepPrevention, { supported: true, enabled: false, active: false });
  assert.deepEqual(JSON.parse(fs.readFileSync(configFile, 'utf8')), { ...initial, preventIdleSleep: false });

  await stop();
  assert.deepEqual((await started(false)).sleepPrevention, { supported: true, enabled: false, active: false });
  assert.deepEqual(await (await toggle(true, authorized())).json(), { ok: true });
  assert.deepEqual((await get('/status')).sleepPrevention, { supported: true, enabled: true, active: true });
  assert.deepEqual(JSON.parse(fs.readFileSync(configFile, 'utf8')), { ...initial, preventIdleSleep: true });

  await stop();
  assert.deepEqual((await started(true)).sleepPrevention, { supported: true, enabled: true, active: true });
});

test('legacy Passport migration binds the ROM ID and partition check to the write session', async t => {
  const { home, state, env } = fixture(t);
  const table = path.join(home, 'table');
  const written = path.join(home, 'written');
  const target = { deviceId: '112233445566', board: 'folotoy-passport', port: 'null',
    expectedFirmware: '0.3.21', legacyPassport: true };
  let allow = false;
  const server = http.createServer(async (req, res) => {
    let data = '';
    for await (const chunk of req) data += chunk;
    assert.equal(req.url, '/firmware/prepare');
    assert.deepEqual(JSON.parse(data), target);
    res.end(JSON.stringify(allow ? { ...target, ok: true } : { error: 'firmware-target-changed' }));
  });
  const httpPort = await listen(server);
  t.after(() => server.close());
  fs.writeFileSync(path.join(state, 'config.json'), JSON.stringify({ httpPort }));
  const python = path.join(home, 'python');
  fs.writeFileSync(python, `#!/bin/sh
if [ "$1" = - ] && [ "$#" -eq 2 ]; then echo /dev/null; exit 0; fi
exec python3 "$@"
`, { mode: 0o700 });
  fs.writeFileSync(path.join(home, 'serial.py'), '');
  fs.writeFileSync(path.join(home, 'esptool.py'), `
import os
from pathlib import Path
__version__ = '4.9.0'
class Chip:
    CHIP_NAME = 'ESP32-C3'
    secure_download_mode = IS_STUB = False
    def __init__(self): self._port = self
    def close(self): pass
    def hard_reset(self): pass
    def read_mac(self): return bytes.fromhex(os.environ['CHIP_MAC'])
    def flash_spi_attach(self, pins): assert pins == 0
    def read_flash(self, addr, size):
        assert (addr, size) == (0x8000, 0x1000)
        return Path(os.environ['TABLE']).read_bytes()
chip = Chip()
def detect_chip(port):
    assert port == '/dev/null'
    return chip
def main(args, esp):
    assert esp is chip and 'write_flash' in args
    assert [x for x in args if x.startswith('0x')] == ['0x10000']
    assert args[-1].endswith('Passport-app.bin')
    Path(os.environ['WRITTEN']).touch()
`);
  Object.assign(env, { PYTHONPATH: home, AGENTREMINDER_FLASH_PYTHON: python, TABLE: table,
    WRITTEN: written, CHIP_MAC: '112233445566' });
  const flash = () => run('bash', ['flash.sh', '--menu-update', '--legacy-passport', '--lang', 'en',
    '--board', target.board, '--device-id', target.deviceId, '--expected-firmware', target.expectedFirmware], { cwd: root, env });
  await assert.rejects(flash(), /USB target changed/);
  allow = true;
  await assert.rejects(flash(), /identity mismatch/);
  env.CHIP_MAC = '665544332211';
  fs.writeFileSync(table, partitionTable([[0, 0, 0x10000, 0x200000]]));
  await assert.rejects(flash(), /Unsupported AI Passport partition/);
  assert(!fs.existsSync(written));
  fs.writeFileSync(table, partitionTable([[1, 2, 0x9000, 0x6000], [0, 0, 0x10000, 0x300000]]));
  await flash();
  assert(fs.existsSync(written));
});

test('Passport installer writes only the compatible factory application and uninstalls its files', { timeout: 15000 }, async t => {
  const { home, state, env } = fixture(t);
  const tableFile = path.join(home, 'device-partitions.bin');
  const esptoolLog = path.join(home, 'esptool.log');
  const fakePython = path.join(home, 'fake-python');
  const entries = [[1, 2, 0x9000, 0x6000], [0, 0, 0x10000, 0x300000], [1, 2, 0x356000, 0x4000]];
  const table = partitionTable(entries);
  fs.writeFileSync(tableFile, table);
  fs.writeFileSync(fakePython, `#!/bin/sh
if [ "$1" = -c ]; then exit 0; fi
printf '%s\\n' "$@" >> "$PASSPORT_TEST_LOG"
while [ "$#" -gt 0 ]; do
  case "$1" in
    read_flash) cp "$PASSPORT_TEST_TABLE" "$4"; exit $?;;
    write_flash) printf '%s\\n' "$@" > "$PASSPORT_TEST_WRITE"; exit 0;;
  esac
  shift
done
exit 1
`, { mode: 0o700 });
  Object.assign(env, {
    AGENTREMINDER_FLASH_PYTHON: fakePython,
    PASSPORT_TEST_LOG: esptoolLog,
    PASSPORT_TEST_TABLE: tableFile,
    PASSPORT_TEST_WRITE: path.join(home, 'write.log'),
  });
  const { stdout } = await run('bash', ['install.sh', '--no-menu-bar', '--lang', 'en', '--flash', '--board', 'folotoy-passport',
    '--port', '/dev/null', '--no-pair', '--agent', 'dsh'], { cwd: root, env });
  assert.match(stdout, /Flashing the AI Passport application partition/);
  const app = path.join(state, 'app');
  const bundle = path.join(app, 'firmware/release/folotoy-ai-passport');
  const image = path.join(bundle, 'AgentReminder-AI-Passport-app.bin');
  assert(fs.existsSync(path.join(bundle, 'AgentReminder-AI-Passport-full.bin')));
  assert.deepEqual(fs.readFileSync(env.PASSPORT_TEST_WRITE, 'utf8').trimEnd().split('\n'), [
    'write_flash', '-z', '--flash_mode', 'keep', '--flash_freq', 'keep', '--flash_size', 'keep', '0x10000', image,
  ]);
  assert.match(fs.readFileSync(esptoolLog, 'utf8'), /--chip\nesp32c3\n/);
  assert.match(fs.readFileSync(esptoolLog, 'utf8'), /read_flash\n0x8000\n0x1000\n/);

  const corrupt = Buffer.from(table);
  corrupt[entries.length * 32 + 16] ^= 1;
  for (const invalid of [
    corrupt,
    partitionTable([[1, 2, 0x9000, 0x6000], [0, 0, 0x10000, 0x200000]]),
    partitionTable([...entries, [0, 0x10, 0x360000, 0x100000]]),
    partitionTable([...entries, [1, 2, 0x30f000, 0x3000]]),
  ]) {
    fs.writeFileSync(tableFile, invalid);
    fs.rmSync(env.PASSPORT_TEST_WRITE, { force: true });
    await assert.rejects(run('bash', [path.join(app, 'flash.sh'), '--board', 'folotoy-passport',
      '--port', '/dev/null', '--lang', 'en'], { env }), /Unsupported AI Passport partition layout/);
    assert(!fs.existsSync(env.PASSPORT_TEST_WRITE));
  }

  fs.writeFileSync(path.join(bundle, 'my-notes.txt'), 'keep');
  await run('bash', [path.join(app, 'uninstall.sh')], { env });
  assert.deepEqual(fs.readdirSync(bundle), ['my-notes.txt']);
});

test('installer stages firmware, and its uninstaller removes only managed files and hooks', { timeout: 90000 }, async t => {
  const { home, state, codex, env } = fixture(t);
  const workbuddyFile = path.join(home, '.workbuddy', 'settings.json');
  const gravityFile = path.join(home, '.gemini/config/hooks.json');
  const gravityConfig = { custom: { Stop: [{ type: 'command', command: 'echo keep' }] } };
  fs.mkdirSync(path.dirname(gravityFile), { recursive: true });
  fs.writeFileSync(gravityFile, JSON.stringify(gravityConfig));
  const workbuddyConfig = { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo keep' }] }] }, preference: 'keep' };
  fs.mkdirSync(path.dirname(workbuddyFile));
  fs.writeFileSync(workbuddyFile, JSON.stringify(workbuddyConfig));
  const fakePython = path.join(home, 'fake-python');
  const flashLog = path.join(home, 'flash.log');
  fs.writeFileSync(fakePython, '#!/bin/sh\ncase "$1 $2" in -c\\ *) exit 0;; "-m esptool") printf "%s\\n" "$@" > "$FLASH_LOG";; *) exit 1;; esac\n', { mode: 0o700 });
  env.AGENTREMINDER_FLASH_PYTHON = fakePython;
  env.FLASH_LOG = flashLog;
  const { stdout } = await run('bash', ['install.sh', '--no-menu-bar', '--lang', 'en', '--flash', '--port', '/dev/null',
    '--no-pair', '--agent', 'codex', '--agent', 'claude', '--agent', 'dsh', '--agent', 'workbuddy', '--agent', 'antigravity'], { cwd: root, env });
  assert.match(stdout, /Firmware SHA-256 verification passed/);
  assert.match(stdout, /SmartReminder is installed/);
  const app = path.join(state, 'app');
  assert(fs.existsSync(path.join(app, 'host/codex-voice.js')));
  assert(fs.existsSync(path.join(app, 'host/voice-history.js')));
  assert(fs.existsSync(path.join(app, 'host/voice-desktop.js')));
  assert(fs.existsSync(path.join(app, 'host/desktop-inbox.js')));
  assert(fs.existsSync(path.join(app, 'host/device-pairing.js')));
  for (const name of ['event-model', 'agent-adapters', 'command-hooks', 'agent-notices', 'hook-launcher']) {
    const file = 'host/' + name + '.js';
    assert.deepEqual(fs.readFileSync(path.join(app, file)), fs.readFileSync(path.join(root, file)));
  }
  const firmware = path.join(app, 'firmware/release/waveshare-amoled-2.16/firmware.bin');
  assert(fs.statSync(firmware).size > 1_000_000);
  assert(fs.readFileSync(flashLog, 'utf8').split('\n').includes(firmware));
  assert(!fs.existsSync(path.join(state, 'daemon.pid')));
  const gravityHooks = JSON.parse(fs.readFileSync(gravityFile));
  assert.deepEqual(gravityHooks.custom, gravityConfig.custom);
  assert.equal(gravityHooks.smartreminder.PreToolUse[0].matcher, '*');
  assert.match(gravityHooks.smartreminder.Stop[0].command, /\/host\/smartreminder\.js' hook --agent antigravity --event stop$/);
  assert.equal(gravityHooks.smartreminder.PreToolUse[0].hooks[0].timeout, 330);
  await run(process.execPath, [path.join(app, 'host/agentreminder.js'), 'install', 'antigravity'], { env });
  assert.deepEqual(JSON.parse(fs.readFileSync(gravityFile)), gravityHooks);
  // Upgrading managed hooks must keep a disabled integration and unrelated commands intact.
  gravityHooks.smartreminder.enabled = false;
  fs.writeFileSync(gravityFile, JSON.stringify(gravityHooks).replaceAll('/host/smartreminder.js', '/host/agentreminder.js'));
  await run(process.execPath, [path.join(app, 'host/smartreminder.js'), 'install', 'antigravity'], { env });
  assert.deepEqual(JSON.parse(fs.readFileSync(gravityFile)), gravityHooks);
  const pilot = path.join(state, 'antigravity-progress');
  assert(!fs.existsSync(pilot));
  if (process.platform === 'darwin') {
    const codexBefore = fs.readFileSync(path.join(codex, 'hooks.json'));
    const command = path.join(app, 'host/agentreminder.js');
    await run(process.execPath, [command, 'install', 'antigravity', '--fast-progress'], { env });
    assert(fs.existsSync(path.join(pilot, 'launcher')));
    assert.deepEqual(fs.readFileSync(path.join(codex, 'hooks.json')), codexBefore);
    const updated = JSON.parse(fs.readFileSync(gravityFile));
    assert.deepEqual(updated.custom, gravityConfig.custom);
    assert.deepEqual(updated.smartreminder.Stop, gravityHooks.smartreminder.Stop);
    assert.notDeepEqual(updated.smartreminder.PreToolUse, gravityHooks.smartreminder.PreToolUse);
    for (const agent of ['codex', 'claude', 'dsh', 'workbuddy'])
      await run(process.execPath, [command, 'install', agent, '--fast-notices'], { env });
    assert(fs.existsSync(path.join(state, 'agent-notices/launcher')));
    const fast = JSON.parse(fs.readFileSync(path.join(codex, 'hooks.json')));
    assert.deepEqual(fast.hooks.PermissionRequest, JSON.parse(codexBefore).hooks.PermissionRequest);
    assert.match(fast.hooks.Stop[0].hooks[0].command, /agent-notices/);
    assert.deepEqual(JSON.parse(fs.readFileSync(gravityFile)), updated);
  }
  const workbuddyHooks = JSON.parse(fs.readFileSync(workbuddyFile)).hooks;
  assert.deepEqual(Object.keys(workbuddyHooks), ['Stop']);
  assert.match(workbuddyHooks.Stop[1].hooks[0].command, /--agent workbuddy --event stop$/);

  const hookFile = path.join(codex, 'hooks.json');
  const original = JSON.parse(fs.readFileSync(hookFile));
  const unrelated = { type: 'command', command: 'echo agentreminder.js' };
  assert.equal(original.hooks.PermissionRequest[0].hooks[0].timeout, 330);
  original.foo = 'keep';
  original.hooks.PermissionRequest[0].hooks.push(unrelated);
  fs.writeFileSync(hookFile, JSON.stringify(original));
  fs.writeFileSync(path.join(app, 'mine.txt'), 'keep');

  const reserve = http.createServer();
  const httpPort = await listen(reserve);
  await new Promise(resolve => reserve.close(resolve));
  const config = JSON.stringify({ httpPort, usb: { enabled: false }, bluetooth: { enabled: false } });
  const configPath = path.join(state, 'config.json');
  fs.writeFileSync(configPath, config);
  const daemon = spawn(process.execPath, [path.join(app, 'host/agentreminder.js'), 'daemon'], { env, stdio: 'ignore' });
  t.after(() => daemon.kill());
  const exited = new Promise(resolve => daemon.once('exit', resolve));
  const pidFile = path.join(state, 'daemon.pid');
  for (let i = 0; i < 100 && !fs.existsSync(pidFile); i++) await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(Number(fs.readFileSync(pidFile)), daemon.pid);

  const removal = await run('bash', [path.join(app, 'uninstall.sh'), '--lang', 'en'], { env });
  assert.match(removal.stdout, /Stopped the local SmartReminder daemon/);
  assert.equal(await exited, 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(hookFile)), { hooks: { PermissionRequest: [{ hooks: [unrelated] }] }, foo: 'keep' });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home, '.claude/settings.json'))), { hooks: {} });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(state, 'dsh-hooks.json'))), { hooks: {} });
  assert.deepEqual(JSON.parse(fs.readFileSync(workbuddyFile)), workbuddyConfig);
  assert.deepEqual(JSON.parse(fs.readFileSync(gravityFile)), gravityConfig);
  assert(!fs.existsSync(pilot));
  assert(!fs.existsSync(path.join(state, 'agent-notices')));
  assert.equal(fs.readFileSync(configPath, 'utf8'), config);
  assert(fs.existsSync(path.join(state, 'daemon.log')));
  assert.deepEqual(fs.readdirSync(app), ['mine.txt']);
  await run('bash', ['uninstall.sh'], { cwd: root, env });
});

test('menu replacement hands off the local Wi-Fi daemon even on the same version, only when idle', async t => {
  const { state, env } = fixture(t);
  const host = path.join(root, 'host/agentreminder.js');
  const cli = (...args) => run(process.execPath, [host, ...args], { env });
  const status = { version: (await cli('version')).stdout.trim(), pid: process.pid, pending: [] };
  const notifications = [{ id: 'retained', title: 'Inbox' }];
  let handoffs = 0, stopped = false;
  const server = http.createServer((req, res) => {
    if (req.url === '/shutdown') {
      handoffs++; stopped = true;
      return res.end(JSON.stringify({ ok: true }));
    }
    if (req.url === '/inbox') return res.end(JSON.stringify({ notifications }));
    res.end(JSON.stringify(stopped ? null : status));
    stopped = false;
  });
  t.after(() => server.close());
  const httpPort = await listen(server);
  const id = 'AABBCCDDEEFF';
  fs.writeFileSync(path.join(state, 'config.json'), JSON.stringify({ httpPort,
    pairedDevices: [{ id, key: 'ab'.repeat(32), wifiHost: 'agentreminder-aabbccddeeff.local' }] }));
  fs.writeFileSync(path.join(state, 'daemon.pid'), String(process.pid));
  const replace = () => cli('menu-start', '--replace-existing');
  await cli('menu-start');
  status.pending = [{ id: 'waiting' }];
  await assert.rejects(replace);
  status.pending = [];
  const lock = path.join(state, 'firmware-update.pid');
  fs.writeFileSync(lock, String(process.pid));
  await assert.rejects(replace);
  fs.unlinkSync(lock);
  assert.equal(handoffs, 0);
  await replace();
  assert.equal(handoffs, 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(state, 'inbox-upgrade.json'))), notifications);
});

test('uninstall leaves an SSH-forwarded daemon alone', async t => {
  const { state, env } = fixture(t);
  const seen = [];
  const remote = http.createServer((req, res) => {
    seen.push(req.method);
    res.end(JSON.stringify({ pid: 1234, pending: [] }));
  });
  t.after(() => remote.close());
  const httpPort = await listen(remote);
  fs.writeFileSync(path.join(state, 'config.json'), JSON.stringify({ httpPort }));
  fs.writeFileSync(path.join(state, 'daemon.pid'), '4321');
  await assert.rejects(run(process.execPath, ['host/smartreminder.js', 'restart'], { cwd: root, env }), /forwarded/);
  await run('bash', ['uninstall.sh'], { cwd: root, env });
  assert.deepEqual(seen, ['GET', 'GET']);
});

test('Claude setup enables the elicitation hook only on supported versions', async t => {
  const { home, env } = fixture(t);
  const bin = path.join(home, 'bin');
  fs.mkdirSync(bin);
  const cli = path.join(bin, 'claude');
  env.PATH = bin + path.delimiter + env.PATH;
  const read = () => JSON.parse(fs.readFileSync(path.join(home, '.claude/settings.json'))).hooks;
  const install = () => run(process.execPath, [path.join(root, 'host/agentreminder.js'), 'install', 'claude'], { env });
  fs.writeFileSync(cli, '#!/bin/sh\nprintf "2.1.76 (Claude Code)\\n"\n', { mode: 0o700 });
  await install();
  assert(read().Elicitation);
  fs.writeFileSync(cli, '#!/bin/sh\nprintf "2.0.76 (Claude Code)\\n"\n');
  await install();
  const legacy = read();
  assert(!legacy.Elicitation);
  assert.match(legacy.Notification[0].matcher, /elicitation_dialog/);
  assert.equal(legacy.PreToolUse[0].matcher, 'AskUserQuestion');
});


test('a custom installation uninstall preserves agent hooks from a different installation', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'agentreminder-custom-uninstall-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const customState = path.join(home, 'custom-state');
  const codex = path.join(home, '.codex');
  fs.mkdirSync(codex);
  const configPath = path.join(codex, 'hooks.json');
  const make = state => ({
    type: 'command', command: `'node' '${state}/app/host/agentreminder.js' hook --agent codex --event stop`,
  });
  const existing = make(path.join(home, '.agentreminder'));
  fs.writeFileSync(configPath, JSON.stringify({ hooks: { Stop: [{ hooks: [existing, make(customState)] }] } }));
  const env = { ...process.env, HOME: home, CODEX_HOME: codex, AGENTREMINDER_HOME: customState };
  await run('bash', ['uninstall.sh'], { cwd: root, env });
  assert.deepEqual(JSON.parse(fs.readFileSync(configPath, 'utf8')), { hooks: { Stop: [{ hooks: [existing] }] } });
});


test('installing the runtime without hooks preserves the existing hook files', async t => {
  const { state, codex, env } = fixture(t);
  fs.mkdirSync(codex);
  const configPath = path.join(codex, 'hooks.json');
  const existing = '{"hooks":{"Stop":[{"hooks":[{"type":"command","command":"echo existing"}]}]}}';
  fs.writeFileSync(configPath, existing);
  const { stdout } = await run('bash', ['install.sh', '--no-menu-bar', '--skip-hooks', '--no-pair', '--agent', 'codex', '--lang', 'en'],
    { cwd: root, env });
  assert.doesNotMatch(stdout, /SmartReminder PermissionRequest and Stop|codex --version/);
  assert.equal(fs.readFileSync(configPath, 'utf8'), existing);
  assert(fs.existsSync(path.join(state, 'app', 'host', 'agentreminder.js')));
  assert(!fs.existsSync(path.join(state, 'dsh-hooks.json')));
});

test('installer detects CLI binaries on custom paths and remembers their settings directories and Claude executable', async t => {
  const { home, state, codex, env } = fixture(t);
  const bin = path.join(home, '.local/bin');
  const tools = path.join(home, 'tools with spaces');
  const claude = path.join(home, 'claude custom');
  fs.mkdirSync(bin, { recursive: true });
  fs.mkdirSync(tools);
  env.PATH = tools + ':/usr/bin:/bin';
  env.CLAUDE_CONFIG_DIR = claude;
  fs.symlinkSync(process.execPath, path.join(tools, 'node'));
  fs.writeFileSync(path.join(bin, 'codex'), '#!/bin/sh\nexit 1\n', { mode: 0o700 });
  const claudeExecutable = path.join(tools, 'claude');
  fs.writeFileSync(claudeExecutable, '#!/bin/sh\nprintf "2.1.76 (Claude Code)\\n"\n', { mode: 0o700 });
  const { stdout, stderr } = await run('bash', ['install.sh', '--no-menu-bar', '--no-pair', '--lang', 'en'],
    { cwd: root, env });
  assert.match(stderr, /terminal command could not start/);
  assert.match(stdout, /review and trust the SmartReminder PermissionRequest and Stop hooks/);
  assert.match(stdout, /Open a new Claude Code session/);
  assert(JSON.parse(fs.readFileSync(path.join(codex, 'hooks.json'))).hooks.PermissionRequest);
  assert(JSON.parse(fs.readFileSync(path.join(claude, 'settings.json'))).hooks.Elicitation);
  const config = JSON.parse(fs.readFileSync(path.join(state, 'config.json')));
  assert.deepEqual(config.agentConfigDirs, { codex, claude });
  assert.equal(config.claudeExecutable, claudeExecutable);
  const loginEnv = { ...env, PATH: '/usr/bin:/bin' };
  delete loginEnv.CODEX_HOME;
  delete loginEnv.CLAUDE_CONFIG_DIR;
  const host = path.join(state, 'app/host/agentreminder.js');
  const help = (...args) => run(process.execPath, [host, ...args], { env: loginEnv });
  assert.match((await help('help', '06')).stdout, /no voice is detected/i);
  fs.writeFileSync(path.join(state, 'app/language'), 'zh\n');
  assert.match((await help('help', '06')).stdout, /未听到声音/);
  assert.match((await help('--help', '--lang', 'en', '2')).stdout, /USB pairing/);
  await assert.rejects(help('help', '99', '--lang', 'en'), /Choose a topic/);
  const { stdout: resolved } = await run(process.execPath, ['-e',
    'const { codex, claude } = require(process.argv[1]).hookSettings; console.log(JSON.stringify({ codex, claude }));', host],
    { env: loginEnv });
  assert.deepEqual(JSON.parse(resolved), { codex: path.join(codex, 'hooks.json'), claude: path.join(claude, 'settings.json') });
});

test('installer honors a new custom config directory before the CLI is on PATH', async t => {
  const { state, home, env } = fixture(t);
  const claude = path.join(home, 'new Claude configuration');
  const tools = path.join(home, 'tools');
  fs.mkdirSync(tools);
  fs.symlinkSync(process.execPath, path.join(tools, 'node'));
  env.PATH = tools + ':/usr/bin:/bin';
  env.CLAUDE_CONFIG_DIR = claude;
  await run('bash', ['install.sh', '--no-menu-bar', '--no-pair'], { cwd: root, env });
  assert(JSON.parse(fs.readFileSync(path.join(claude, 'settings.json'))).hooks.Stop);
  assert.equal(JSON.parse(fs.readFileSync(path.join(state, 'config.json'))).agentConfigDirs.claude, claude);
  assert(!fs.existsSync(path.join(home, '.claude')));
});


test('headless install remembers an explicit language and recovers from invalid preferences', async t => {
  const { state, env } = fixture(t);
  const install = (...args) => run('bash', ['install.sh', '--no-menu-bar', '--no-pair', '--skip-hooks', ...args], { cwd: root, env });
  const preference = path.join(state, 'app/language');
  const language = () => fs.readFileSync(preference, 'utf8').trim();
  await install();
  assert.equal(language(), 'en');
  await install('--lang', 'zh');
  await install();
  assert.equal(language(), 'zh');
  await install('--lang', 'en');
  assert.equal(language(), 'en');
  fs.writeFileSync(preference, 'invalid');
  await install();
  assert.equal(language(), 'en');
});

// The initial install and rollback each run a cold, optimized Swift build.
// Budget each build like the downloaded installer, including on slower runners.
const menuInstallTimeout = process.env.GITHUB_ACTIONS ? 180000 : 60000;
test('macOS installs and launches the menu bar app by default',
  { skip: process.platform !== 'darwin', timeout: 2 * menuInstallTimeout }, async t => {
  const { home, state, env } = fixture(t);
  delete env.AGENTREMINDER_HOME;
  const applications = path.join(home, 'Applications');
  fs.mkdirSync(applications);
  const bundle = path.join(applications, 'SmartReminder.app');
  const legacy = path.join(applications, 'AgentReminder.app');
  fs.symlinkSync(path.join(state, 'app', 'AgentReminder.app'), legacy);
  const open = path.join(home, 'open');
  const launched = path.join(home, 'launched');
  fs.writeFileSync(open, '#!/bin/sh\nprintf "%s\\n" "$@" > "$LAUNCH_LOG"\nexit "${OPEN_STATUS:-0}"\n', { mode: 0o700 });
  env.PATH = `${home}:${env.PATH}`;
  env.LAUNCH_LOG = launched;
  const shim = path.join(home, 'node');
  fs.writeFileSync(shim, '#!/bin/sh\nexec "$TEST_NODE" "$@"\n', { mode: 0o700 });
  env.TEST_NODE = process.execPath;

  await run('bash', ['install.sh', '--skip-hooks', '--no-pair'], { cwd: root, env });

  const app = path.join(state, 'app');
  assert(fs.lstatSync(bundle).isDirectory());
  assert.equal(fs.readlinkSync(legacy), 'SmartReminder.app');
  const entry = path.join(bundle, 'Contents/MacOS/SmartReminder');
  assert.equal(fs.realpathSync(path.join(legacy, 'Contents/MacOS/AgentReminder')), fs.realpathSync(entry));
  assert.equal(require('../launchers').inspect(bundle, state)?.executable, entry);
  assert.equal(require('../launchers').inspect(bundle, home), undefined);
  const cli = path.join(home, '.local/bin/smartreminder');
  assert.equal(fs.realpathSync(cli), fs.realpathSync(path.join(app, 'host/smartreminder.js')));
  assert.deepEqual(fs.readFileSync(launched, 'utf8').trimEnd().split('\n'), ['-n', fs.realpathSync(bundle), '--args', '--replace-existing', '--register-login']);
  await run('codesign', ['--verify', '--strict', bundle]);
  assert(fs.existsSync(path.join(app, 'flash.sh')));
  assert(fs.existsSync(path.join(app, 'firmware/release/waveshare-amoled-2.16/firmware.bin')));
  // Capture the exact Launch Services call without opening the test app
  // in the current login session.
  const capture = path.join(home, 'capture-open.js');
  fs.writeFileSync(capture, `const tools = require('node:child_process');
const original = tools.execFileSync;
tools.execFileSync = function(file, args, ...rest) {
  if (file === '/usr/bin/open') return console.log(JSON.stringify(args));
  return original(file, args, ...rest);
};`);
  const opened = await run(process.execPath, ['-r', capture, cli, 'open'], { env });
  assert.deepEqual(JSON.parse(opened.stdout), [bundle]);
  const originalBundle = fs.statSync(bundle).ino;
  const metadata = JSON.parse(fs.readFileSync(path.join(bundle, 'Contents/Resources/Installation.json')));
  assert.equal(metadata.language, 'en');
  assert.equal(metadata.signingIdentity, undefined);
  fs.unlinkSync(shim);
  assert.equal(metadata.node, process.execPath);
  await run(metadata.node, [path.join(app, 'host/agentreminder.js'), 'version']);
  await assert.rejects(run('bash', ['install.sh', '--skip-hooks', '--no-pair', '--lang', 'en'], {
    cwd: root, env: { ...env, AGENTREMINDER_SIGN_IDENTITY: 'ambiguous name' },
  }), /certificate fingerprint/);
  assert.equal(fs.statSync(bundle).ino, originalBundle);
  const settings = path.join(env.CODEX_HOME, 'hooks.json');
  fs.mkdirSync(env.CODEX_HOME, { recursive: true });
  const before = '{"hooks":{"Stop":[{"hooks":[{"type":"command","command":"echo keep"}]}]}}';
  fs.writeFileSync(settings, before);
  fs.writeFileSync(settings + '.bak', 'previous backup');
  await assert.rejects(run('bash', ['install.sh', '--agent', 'codex', '--no-pair', '--no-autostart', '--lang', 'en'], {
    cwd: root, env: { ...env, OPEN_STATUS: '1' },
  }), /previous app was restored/);
  assert.equal(fs.readFileSync(settings, 'utf8'), before);
  assert.equal(fs.readFileSync(settings + '.bak', 'utf8'), 'previous backup');
  assert.equal(fs.statSync(bundle).ino, originalBundle);
  await run('codesign', ['--verify', '--strict', bundle]);
  assert.deepEqual(fs.readFileSync(launched, 'utf8').trimEnd().split('\n'), ['-n', fs.realpathSync(bundle), '--args', '--replace-existing']);
  await run(cli, ['uninstall'], { env });
  for (const removed of [legacy, bundle, cli]) assert(!fs.lstatSync(removed, { throwIfNoEntry: false }));
});

async function packageFixture(t) {
  const fixtureHome = fixture(t);
  const { home, env } = fixtureHome;
  const downloaded = path.join(home, 'install.sh');
  fs.copyFileSync(path.join(root, 'install.sh'), downloaded);
  const revision = '0123456789abcdef0123456789abcdef01234567';
  const opened = path.join(home, 'open.log');
  const requests = path.join(home, 'requests.log');
  const build = () => run('python3', ['host/tools/release-package.py', '--output', home], { cwd: root, env });
  const asset = (await build()).stdout.trim();
  const manifest = path.join(home, 'release-package.sha256');
  fs.copyFileSync(path.join(root, 'release-package.sha256'), manifest);
  const version = path.basename(asset).split('-')[1];
  const repo = 'Teneva-ai/smartreminder';
  const endpoints = [
    'https://raw.githubusercontent.com/' + repo + '/' + revision + '/release-package.sha256',
    'https://github.com/' + repo + '/releases/download/v' + version + '/' + path.basename(asset),
  ];
  Object.assign(env, {
    HTTPS_PROXY: 'http://127.0.0.1:1', PATH: home + ':' + env.PATH, ASSET: asset, MANIFEST: manifest,
    GH_TOKEN: 'must-not-be-sent', GITHUB_TOKEN: 'must-not-be-sent',
    INSTALL_TEST_REV: revision, INSTALL_TEST_REQUESTS: requests, OPEN_LOG: opened,
  });
  fs.writeFileSync(path.join(home, 'open'), '#!/bin/sh\nprintf "%s\\n" "$@" > "$OPEN_LOG"\n', { mode: 0o700 });
  fs.writeFileSync(path.join(home, 'gh'), '#!/bin/sh\ntouch "$HOME/gh-called"\nexit 1\n', { mode: 0o700 });
  fs.writeFileSync(path.join(home, 'curl'), `#!/usr/bin/env node
const assert = require('node:assert/strict');
const fs = require('node:fs');
const url = process.argv.at(-1);
assert.equal(process.argv[2], '-q');
assert(!process.argv.some(arg => /Authorization|must-not-be-sent/.test(arg)));
assert(process.argv.includes('=https'));
fs.appendFileSync(process.env.INSTALL_TEST_REQUESTS, url + '\\n');
if (url === 'https://api.github.com/repos/Teneva-ai/smartreminder/commits/main') {
  process.stdout.write(process.env.INSTALL_TEST_REV);
} else if (url.endsWith('/release-package.sha256')) {
  if (fs.existsSync(process.env.MANIFEST + '.reset')) {
    process.stdout.write('truncated');
    process.exit(35);
  }
  process.stdout.write(fs.readFileSync(process.env.MANIFEST));
} else if (url.endsWith('.tar')) {
  if (process.env.MISSING) process.exit(22);
  if (process.env.REDIRECT) process.stdout.write(process.env.REDIRECT);
  else fs.copyFileSync(process.env.ASSET, process.argv[process.argv.indexOf('-o') + 1]);
} else if (url === 'https://release-assets.githubusercontent.com/fixture') {
  fs.copyFileSync(process.env.ASSET, process.argv[process.argv.indexOf('-o') + 1]);
} else process.exit(22);
`, { mode: 0o700 });

  return { ...fixtureHome, downloaded, revision, opened, requests, asset, manifest, endpoints, build };
}

test('installation preflight checks only the selected mode and leaves no installation', async t => {
  const { home, state, env } = fixture(t);
  env.PATH = home + ':' + env.PATH;
  const check = (...args) => run('/bin/bash', ['install.sh', '--check-env', ...args], { cwd: root, env });
  const block = tool => fs.writeFileSync(path.join(home, tool), '#!/bin/sh\nexit 1\n', { mode: 0o700 });
  for (const name of ['node', 'python3', 'xcrun', 'curl']) block(name);
  await assert.rejects(check('--no-menu-bar'), /Node\.js 18/);
  fs.unlinkSync(path.join(home, 'node'));
  assert.match((await check('--no-menu-bar')).stdout, /Prerequisites/);
  await assert.rejects(check('--no-menu-bar', '--flash', '--lang', 'zh'), /Python 3.*|venv/);
  if (process.platform === 'darwin') {
    await assert.rejects(check('--ref', 'main'), /xcode-select --install/);
    fs.unlinkSync(path.join(home, 'xcrun'));
    assert.match((await check('--lang', 'zh')).stdout, /环境检查通过/);
  }
  assert(!fs.existsSync(path.join(state, 'app')));
});

test('firmware verification works without Python and rejects altered manifests and image layout', async t => {
  const { home, env } = fixture(t);
  const board = 'folotoy-passport';
  const folder = 'firmware/release/folotoy-ai-passport';
  fs.cpSync(path.join(root, folder), path.join(home, folder), { recursive: true });
  fs.copyFileSync(path.join(root, 'flash.sh'), path.join(home, 'flash.sh'));
  env.AGENTREMINDER_BOOTSTRAP_PYTHON = '/usr/bin/false';
  const verify = () => run('bash', ['flash.sh', '--check', '--board', board], { cwd: home, env });
  await verify();
  const manifest = path.join(home, folder, 'SHA256SUMS');
  const lines = fs.readFileSync(manifest, 'utf8').trimEnd().split('\n');
  const skipped = lines[0].replace(/^[a-f0-9]{64}  /, '0'.repeat(64) + ' ') + '\n' + lines[1];
  for (const bad of [lines[0], lines[0] + '\n' + lines[0], lines.join('\n').replace('AgentReminder-', '../'), skipped]) {
    fs.writeFileSync(manifest, bad + '\n');
    await assert.rejects(verify(), /failed verification/);
  }
  const merged = path.join(home, folder, 'AgentReminder-AI-Passport-full.bin');
  fs.appendFileSync(merged, 'partial');
  const hash = createHash('sha256').update(fs.readFileSync(merged)).digest('hex');
  fs.writeFileSync(manifest, lines.join('\n').replace(/^[a-f0-9]{64}(?=  .*full\.bin)/m, hash) + '\n');
  await assert.rejects(verify(), /failed verification/);
});

test('download failures name the actual host without exposing redirect URLs in either language', async t => {
  const { home, state, env, downloaded, revision, manifest } = await packageFixture(t);
  fs.writeFileSync(path.join(home, 'sleep'), '#!/bin/bash\nexit 0\n', { mode: 0o700 });
  fs.writeFileSync(path.join(home, 'curl'), [
    '#!/bin/bash', 'url=${!#}',
    'case "$url" in',
    '  "https://$BROKEN/"*) echo "https://$BROKEN/path?sig=secret" >&2; exit 35;;',
    '  https://api.github.com/*) echo "$INSTALL_TEST_REV";;',
    '  https://raw.githubusercontent.com/*) cat "$MANIFEST";;',
    '  https://github.com/*) echo "https://$BROKEN/path?sig=secret";;',
    '  *) exit 2;;', 'esac', '',
  ].join('\n'), { mode: 0o700 });
  const runFailure = async (domain, args) => {
    await assert.rejects(run('/bin/bash', args, { cwd: home, env: { ...env, BROKEN: domain } }),
      error => error.stderr.includes(domain) && !error.stderr.includes('secret') && !error.stderr.includes('https://'));
  };
  for (const lang of ['zh', 'en']) {
    const readme = fs.readFileSync(path.join(root, lang === 'zh' ? 'README.zh.md' : 'README.md'), 'utf8');
    const bootstrap = readme.split('```bash\n').find(s => s.startsWith('repo=')).split('```')[0];
    for (const host of ['api.github.com', 'raw.githubusercontent.com']) {
      await assert.rejects(run('/bin/bash', ['-c', bootstrap], { cwd: home, env: { ...env, BROKEN: host } }),
        error => error.stderr.includes(host) && !error.stderr.includes('syntax error'));
    }
    for (const host of ['api.github.com', 'raw.githubusercontent.com', 'github.com',
                         'objects.githubusercontent.com', 'release-assets.githubusercontent.com']) {
      await runFailure(host, [downloaded, '--no-menu-bar', '--skip-hooks', '--no-pair', '--lang', lang, '--ref', 'main']);
    }
    if (process.platform === 'darwin') {
      const digest = fs.readFileSync(manifest, 'utf8').split(' ')[0];
      await runFailure('updates.teneva.ai', [downloaded, '--lang', lang, '--ref', revision,
        '--repository', 'Teneva-ai/smartreminder', '--expected-version', '1.0.0', '--plist-sha256', digest,
        '--update-digest', digest, '--update-chunks', digest, '--skip-hooks', '--no-pair']);
    }
  }
  assert(!fs.existsSync(path.join(state, 'app/host/agentreminder.js')));
});

test('flash dependency errors report the package mirror without credentials or query strings', async t => {
  const { home, env } = fixture(t);
  const python = path.join(home, 'fake-pip');
  fs.writeFileSync(python, '#!/bin/bash\necho "ERROR: Could not fetch URL https://name:password@mirror.example.org/simple?sig=secret"\nexit 1\n', { mode: 0o700 });
  for (const lang of ['zh', 'en']) {
    await assert.rejects(run('bash', ['flash.sh', '--lang', lang, '--port', '/dev/null'], {
      cwd: root, env: { ...env, AGENTREMINDER_FLASH_PYTHON: python },
    }), error => error.stderr.includes('mirror.example.org') && !/password|secret|https:/.test(error.stderr));
  }
});

test('Release packages reproduce and fail closed before replacing an installed host', async t => {
  const { home, state, env, downloaded, asset, revision, manifest, requests, endpoints, build } = await packageFixture(t);
  const saved = fs.readFileSync(asset);
  assert.equal(await build().then(result => result.stdout.trim()), asset);
  assert.deepEqual(fs.readFileSync(asset), saved);
  const host = path.join(state, 'app/host/agentreminder.js');
  const install = (overrides = {}, ref = revision) => run('bash', [downloaded, '--ref', ref, '--lang', 'en',
    '--no-menu-bar', '--skip-hooks', '--no-pair'], { cwd: home, env: { ...env, ...overrides } });
  await assert.rejects(run('bash', [downloaded, '--repository', 'popomars/agentreminder',
    '--ref', revision, '--no-menu-bar', '--skip-hooks', '--no-pair'], { cwd: home, env }),
    error => error.code === 2);
  assert(!fs.existsSync(requests));
  await install({}, 'main');
  assert.deepEqual(fs.readFileSync(requests, 'utf8').trim().split('\n'),
    ['https://api.github.com/repos/Teneva-ai/smartreminder/commits/main', ...endpoints]);
  const original = fs.readFileSync(host);
  await install({ REDIRECT: 'https://release-assets.githubusercontent.com/fixture' });
  await assert.rejects(install({ REDIRECT: 'https://release-assets.githubusercontent.com.example.invalid/fixture' }), /package unavailable/);
  await assert.rejects(install({ MISSING: '1' }), /package unavailable/);
  const count = fs.readFileSync(requests, 'utf8').trim().split('\n').length;
  fs.writeFileSync(manifest + '.reset', '');
  await assert.rejects(install(), error => error.code === 35 && /raw\.githubusercontent\.com, curl 35/.test(error.stderr));
  fs.unlinkSync(manifest + '.reset');
  assert.equal(fs.readFileSync(requests, 'utf8').trim().split('\n').length, count + 3);
  assert.deepEqual(fs.readFileSync(host), original);
  fs.appendFileSync(downloaded, '\n# different installer\n');
  await assert.rejects(install(), /Installer mismatch/);
  fs.copyFileSync(path.join(root, 'install.sh'), downloaded);
  saved[512] ^= 1;
  fs.writeFileSync(asset, saved);
  await assert.rejects(install(), /SHA-256 mismatch/);
  fs.writeFileSync(manifest, '0'.repeat(64) + '  https://example.invalid/file.tar\n');
  await assert.rejects(install(), /Invalid release-package/);
  assert.deepEqual(fs.readFileSync(host), original);
  assert(!fs.readFileSync(requests, 'utf8').includes('example.invalid'));
  assert(!fs.existsSync(path.join(home, 'gh-called')));
});

test('package checkout rejects unsupported Tailnet setup and a stale release digest',
  { skip: process.platform !== 'darwin' }, async t => {
  const { home, state, opened, asset, env } = await packageFixture(t);
  const checkout = path.join(home, 'checkout');
  fs.mkdirSync(checkout);
  await run('tar', ['-xf', asset, '-C', checkout]);
  const menu = path.join(checkout, 'host/menu-bar/Main.swift');
  fs.writeFileSync(menu, fs.readFileSync(menu, 'utf8').replaceAll('--init-tailnet', '--old-menu'));
  await assert.rejects(run('bash', ['install.sh', '--lang', 'en', '--init-tailnet'], {
    cwd: checkout, env,
  }), error => error.code === 2 && /does not support --init-tailnet/.test(error.stderr));
  assert(!fs.existsSync(opened));
  assert(!fs.existsSync(path.join(state, 'app', 'host', 'agentreminder.js')));
  for (const file of ['host/tools/release-package.py', 'release-package.sha256']) {
    fs.copyFileSync(path.join(root, file), path.join(checkout, file));
  }
  await assert.rejects(run('python3', ['host/tools/release-package.py'], { cwd: checkout, env }),
    /Stale release-package/);
  const build = () => run('python3', ['host/tools/release-package.py', '--update'], { cwd: checkout, env });
  const guide = path.join(checkout, 'host/help.en.md');
  const manual = fs.readFileSync(guide, 'utf8');
  fs.writeFileSync(guide, manual.replace('SmartReminder 0.6.20', 'SmartReminder 0.6.2'));
  await assert.rejects(build(), /Stale help versions/);
  fs.writeFileSync(guide, manual.replace('## 02 ·', '## 99 ·'));
  await assert.rejects(build(), /misplaced topic/);
  fs.writeFileSync(guide, manual);
  const firmware = path.join(checkout, 'firmware/release/waveshare-amoled-2.16/firmware.bin');
  fs.appendFileSync(firmware, 'corrupt');
  await assert.rejects(build(), /Firmware checksums do not match/);
  fs.writeFileSync(firmware, 'preview only');
  await assert.rejects(build(), /Firmware version mismatch/);
});

test('downloaded macOS installer uses two anonymous downloads for one SHA and launches setup',
  { skip: process.platform !== 'darwin', timeout: menuInstallTimeout }, async t => {
  const { home, state, codex, env, downloaded, revision, opened, requests, endpoints } = await packageFixture(t);
  delete env.GH_TOKEN;
  delete env.GITHUB_TOKEN;
  fs.mkdirSync(codex);
  fs.mkdirSync(path.join(home, '.workbuddy'));
  fs.mkdirSync(path.join(home, '.gemini/antigravity-cli'), { recursive: true });
  await run('bash', [downloaded, '--ref', revision, '--init-tailnet'], { cwd: home, env });
  const bundle = path.join(state, 'app', 'SmartReminder.app');
  assert(!fs.lstatSync(path.join(state, 'app', 'AgentReminder.app'), { throwIfNoEntry: false }));
  assert.deepEqual(fs.readFileSync(opened, 'utf8').trimEnd().split('\n'),
    ['-n', fs.realpathSync(bundle), '--args', '--replace-existing', '--setup-usb', '--init-tailnet']);
  const fetched = fs.readFileSync(requests, 'utf8').trimEnd().split('\n');
  assert.deepEqual(fetched, endpoints);
  assert(!fs.existsSync(path.join(home, 'gh-called')));
  for (const model of ['waveshare-amoled-2.16', 'folotoy-ai-passport']) {
    assert.deepEqual(fs.readFileSync(path.join(bundle, 'Contents/Resources', model + '.sha256')),
      fs.readFileSync(path.join(root, 'firmware/release', model, 'SHA256SUMS')));
  }
  assert.deepEqual(fs.readFileSync(path.join(state, 'app', 'host/wifi.js')),
    fs.readFileSync(path.join(root, 'host/wifi.js')));
  for (const lang of ['en', 'zh']) {
    const file = 'help.' + lang + '.md';
    assert.deepEqual(fs.readFileSync(path.join(bundle, 'Contents/Resources', file)),
      fs.readFileSync(path.join(root, 'host', file)));
  }
  for (const locale of ['en', 'zh-Hans']) {
    const resource = locale + '.lproj/InfoPlist.strings';
    assert.deepEqual(fs.readFileSync(path.join(bundle, 'Contents/Resources', resource)),
      fs.readFileSync(path.join(root, 'host/menu-bar', resource)));
  }
  assert(JSON.parse(fs.readFileSync(path.join(codex, 'hooks.json'), 'utf8')).hooks.Stop);
  assert(JSON.parse(fs.readFileSync(path.join(home, '.workbuddy/settings.json'), 'utf8')).hooks.Stop);
  assert(JSON.parse(fs.readFileSync(path.join(home, '.gemini/config/hooks.json'))).smartreminder.Stop);
  const installation = JSON.parse(fs.readFileSync(path.join(bundle, 'Contents/Resources/Installation.json'), 'utf8'));
  assert(path.isAbsolute(installation.node));
  assert(path.isAbsolute(installation.python));
  assert.equal(installation.revision, revision);
  assert.equal(installation.signingIdentity, undefined);
  await run(path.join(home, '.local/bin/smartreminder'), ['uninstall'], { env });
  assert(!fs.existsSync(bundle));
});

test('Codex CLI and other hook agents can be configured and paused independently from the menu', { timeout: 15000 }, async t => {
  const { home, state, env } = fixture(t);
  const portServer = http.createServer();
  const port = await listen(portServer);
  await new Promise(resolve => portServer.close(resolve));
  const configFile = path.join(state, 'config.json');
  const claudeDir = path.join(home, 'custom Claude config');
  const claudeExecutable = path.join(home, 'private bin/claude');
  fs.mkdirSync(path.dirname(claudeExecutable));
  fs.writeFileSync(claudeExecutable, '#!/bin/sh\nprintf "2.1.76 (Claude Code)\\n"\n', { mode: 0o700 });
  fs.writeFileSync(configFile, JSON.stringify({
    httpPort: port, usb: { enabled: false }, bluetooth: { enabled: false }, unrelated: 'keep',
    agentConfigDirs: { claude: claudeDir }, claudeExecutable,
  }));
  fs.mkdirSync(claudeDir);
  const claudeFile = path.join(claudeDir, 'settings.json');
  const unrelated = { type: 'command', command: 'echo keep-existing-hook' };
  fs.writeFileSync(claudeFile, JSON.stringify({ hooks: { Stop: [{ hooks: [unrelated] }] } }));
  const host = path.join(root, 'host/agentreminder.js');
  const daemonEnv = { ...env, PATH: '/usr/bin:/bin' };
  delete daemonEnv.CLAUDE_CONFIG_DIR;
  const daemon = spawn(process.execPath, [host, 'daemon'], { env: daemonEnv, stdio: 'ignore' });
  t.after(() => daemon.kill());
  const address = `http://127.0.0.1:${port}`;
  const get = route => fetch(address + route).then(response => response.json());
  let inbox;
  for (let i = 0; i < 60; i++) {
    inbox = await get('/inbox').catch(() => null);
    if (inbox?.canManageIntegrations) break;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.deepEqual(inbox.agentIntegrations, { codex: 'unconfigured', claude: 'unconfigured', dsh: 'unconfigured', workbuddy: 'unconfigured', antigravity: 'unconfigured' });
  const token = fs.readFileSync(path.join(state, 'menu-setup.token'), 'utf8').trim();
  const post = (route, body, authenticated = false) => fetch(address + route, {
    method: 'POST', headers: {
      'content-type': 'application/json', ...(authenticated ? { 'x-agentreminder-setup': token } : {}),
    }, body: JSON.stringify(body),
  });
  const toggle = (agent, enabled) => post('/agent-integrations', { agent, enabled }, true);
  assert.equal((await post('/agent-integrations', { agent: 'claude', enabled: true })).status, 403);
  assert.equal((await toggle('unknown', true)).status, 400);
  assert.deepEqual(await (await toggle('antigravity', true)).json(), { status: 'enabled', installedHooks: true });
  assert.deepEqual(await (await toggle('antigravity', true)).json(), { status: 'enabled' });
  assert.deepEqual(await (await toggle('claude', true)).json(), { status: 'enabled', installedHooks: true });
  assert.deepEqual(await (await toggle('dsh', true)).json(), { status: 'enabled', installedHooks: true });
  assert.deepEqual(await (await toggle('workbuddy', false)).json(), { status: 'disabled' });
  assert.deepEqual(await (await toggle('workbuddy', true)).json(), { status: 'enabled', installedHooks: true });
  const hooks = JSON.parse(fs.readFileSync(claudeFile, 'utf8')).hooks;
  assert(hooks.Stop.some(group => group.hooks.some(hook => hook.command === unrelated.command)));
  assert(hooks.Elicitation);
  assert(!fs.existsSync(path.join(home, '.claude')));
  const claudeBytes = fs.readFileSync(claudeFile, 'utf8');
  const dshFile = path.join(state, 'dsh-hooks.json');
  const dshBytes = fs.readFileSync(dshFile, 'utf8');

  assert.deepEqual(await (await toggle('claude', false)).json(), { status: 'disabled' });
  assert.deepEqual((await get('/inbox')).agentIntegrations, { codex: 'unconfigured', claude: 'disabled', dsh: 'enabled', workbuddy: 'enabled', antigravity: 'enabled' });
  async function stop(agent, extraEnv = {}) {
    const processHandle = spawn(process.execPath, [host, 'hook', '--agent', agent, '--event', 'stop'], {
      env: { ...env, AGENTREMINDER_CODEX_DUAL_APPROVAL: '', ...extraEnv },
    });
    const exit = new Promise(resolve => processHandle.once('exit', resolve));
    processHandle.stdin.end(JSON.stringify({ session_id: agent, last_assistant_message: agent }));
    assert.equal(await exit, 0);
  }
  await stop('claude');
  await stop('dsh');
  assert.deepEqual((await get('/inbox')).notifications.map(note => note.detail), ['dsh']);
  assert.deepEqual(await (await post('/approval', { info: { agent: 'claude' } })).json(),
    { decision: null, reason: 'agent-disabled' });

  assert.deepEqual(await (await toggle('dsh', false)).json(), { status: 'disabled' });
  assert.deepEqual(await (await toggle('claude', true)).json(), { status: 'enabled' });
  await stop('claude');
  assert.deepEqual((await get('/inbox')).notifications.map(note => note.detail), ['claude', 'dsh']);
  assert.equal(fs.readFileSync(claudeFile, 'utf8'), claudeBytes);
  assert.equal(fs.readFileSync(dshFile, 'utf8'), dshBytes);
  assert.equal(JSON.parse(fs.readFileSync(configFile, 'utf8')).unrelated, 'keep');
  assert.equal((await get('/status')).pid, daemon.pid);

  const audit = path.join(home, '.workbuddy', 'audit-log', 'spool');
  fs.mkdirSync(audit, { recursive: true });
  const auditFile = path.join(audit, 'audit-spool-1-' + new Date().toISOString().slice(0, 10) + '.jsonl');
  function ask(requestId) {
    fs.appendFileSync(auditFile, JSON.stringify({ eventType: 'command-safety.ask-matched', timestamp: Date.now(),
      sessionId: requestId, requestId, toolCallId: 'tool', commandPreview: 'do not relay arguments' }) + '\n');
  }
  await stop('workbuddy');
  ask('before-disable');
  let notes;
  for (let i = 0; i < 30; i++) {
    notes = (await get('/inbox')).notifications;
    if (notes.some(note => note.kind === 'input')) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert(notes.some(note => note.kind === 'input' && note.detail === 'Confirm in WorkBuddy'));
  assert(notes.some(note => note.kind === 'done' && note.detail === 'workbuddy'));
  assert.deepEqual((await get('/status')).pending, []);
  assert.deepEqual(await (await toggle('workbuddy', false)).json(), { status: 'disabled' });
  assert.deepEqual(await (await toggle('antigravity', false)).json(), { status: 'disabled' });
  await post('/antigravity/event', { host: 'test', sessionId: 'chat', event: 'stop',
    info: { agent: 'antigravity', host: 'test', sessionId: 'chat', kind: 'done' } });
  await stop('workbuddy');
  ask('while-disabled');
  await new Promise(resolve => setTimeout(resolve, 1100));
  assert.deepEqual((await get('/inbox')).notifications, notes);
  assert.deepEqual((await get('/inbox')).agentIntegrations, { codex: 'unconfigured', claude: 'enabled', dsh: 'disabled', workbuddy: 'disabled', antigravity: 'disabled' });

  assert.deepEqual(await (await toggle('codex', true)).json(), { status: 'enabled', installedHooks: true });
  assert.deepEqual(await (await toggle('codex', false)).json(), { status: 'disabled' });
  await stop('codex');
  assert.deepEqual((await get('/inbox')).notifications, notes);
  await stop('codex', { AGENTREMINDER_CODEX_DUAL_APPROVAL: '1' });
  assert((await get('/inbox')).notifications.some(note => note.detail === 'codex'));
  assert.equal((await (await post('/approval', { info: { agent: 'codex' } })).json()).reason, 'no-device');
  assert.deepEqual(await (await toggle('codex', true)).json(), { status: 'enabled' });
});

test('menu firmware flash works without a device handshake and keeps the daemon inbox', { timeout: 15000 }, async t => {
  const { home, state, env } = fixture(t);
  const portServer = http.createServer();
  const port = await listen(portServer);
  await new Promise(resolve => portServer.close(resolve));
  fs.writeFileSync(path.join(state, 'config.json'), JSON.stringify({
    httpPort: port, usb: { enabled: false }, bluetooth: { enabled: false },
  }));
  const flashMarker = path.join(home, 'flash-called');
  const simulator = path.join(home, 'mock-esptool');
  fs.writeFileSync(simulator, `#!/bin/sh
set -e
if [ "$1" = -c ]; then exit 0; fi
if [ "$1" = - ]; then echo /dev/null; exit 0; fi
test -s "$AGENTREMINDER_HOME/firmware-update.pid"
printf "%s\\n" "$@" > "$FLASH_MARKER"
`, { mode: 0o700 });
  env.AGENTREMINDER_FLASH_PYTHON = simulator;
  env.FLASH_MARKER = flashMarker;
  const daemon = spawn(process.execPath, [path.join(root, 'host/agentreminder.js'), 'daemon'], { env, stdio: 'ignore' });
  t.after(() => daemon.kill());
  const fromHost = (route, info) => fetch(`http://127.0.0.1:${port}${route}`, info ? {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(info),
  } : {});
  for (let i = 0; i < 60; i++) {
    if (await fromHost('/status').then(r => r.ok).catch(() => false)) break;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert((await fromHost('/notify', { info: { title: 'Keep this notification' } })).ok);
  // A per-device request must never fall back to an unidentified board.
  await assert.rejects(run('bash', ['flash.sh', '--menu-update', '--board', 'waveshare-amoled-2.16',
    '--lang', 'en', '--device-id', 'AABBCCDDEEFF', '--expected-firmware', '0.3.30'], { cwd: root, env }), /USB target changed/);
  assert(!fs.existsSync(flashMarker));
  await run('bash', ['flash.sh', '--menu-update', '--board', 'waveshare-amoled-2.16'], { cwd: root, env });
  const argumentsByLine = fs.readFileSync(flashMarker, 'utf8').trim().split('\n');
  assert(argumentsByLine.includes('write_flash'));
  assert(argumentsByLine.includes('/dev/null'));
  assert.deepEqual(argumentsByLine.filter(arg => /^0x/.test(arg)), ['0x0000', '0x8000', '0xe000', '0x10000']);
  assert.deepEqual(argumentsByLine.filter(arg => arg.endsWith('.bin')).map(arg => path.basename(arg)),
    ['bootloader.bin', 'partitions.bin', 'boot_app0.bin', 'firmware.bin']);
  assert.equal((await fromHost('/status').then(r => r.json())).pid, daemon.pid);
  assert.equal((await fromHost('/inbox').then(r => r.json())).notifications[0].title, 'Keep this notification');
  assert.equal(fs.readFileSync(path.join(state, 'firmware-update.pid'), 'utf8'), '');
});

test('Codex upgrade preserves unchanged hook definitions and their positions', async t => {
  const { home, codex, state, env } = fixture(t);
  const args = ['install.sh', '--no-menu-bar', '--no-pair', '--lang', 'en'];
  const install = (...extra) => run('bash', [...args, ...extra], { cwd: root, env });
  const file = path.join(codex, 'hooks.json');
  const config = path.join(state, 'config.json');

  await install('--skip-hooks', '--refresh-codex-hooks');
  assert(!fs.existsSync(file));
  assert.match((await install('--agent', 'codex')).stdout, /configured or changed.*Stop.*PermissionRequest/);
  const original = JSON.parse(fs.readFileSync(file));
  const unrelated = { type: 'command', command: 'echo keep' };
  original.hooks.Stop[0].hooks.push(unrelated);
  original.hooks.PermissionRequest.unshift({ matcher: 'Bash', hooks: [unrelated] });
  const originalText = JSON.stringify(original);
  fs.writeFileSync(file, originalText);
  const originalInode = fs.statSync(file).ino;
  const trustFile = path.join(codex, 'config.toml');
  const trustText = '# Local trust state belongs to Codex\n';
  fs.writeFileSync(trustFile, trustText);

  const pathPrefix = path.join(home, 'replacement-bin');
  fs.mkdirSync(pathPrefix);
  fs.symlinkSync(process.execPath, path.join(pathPrefix, 'node'));
  env.PATH = pathPrefix + path.delimiter + env.PATH;
  assert.match((await install('--agent', 'codex')).stdout, /unchanged/);
  assert.equal(fs.readFileSync(file, 'utf8'), originalText);
  assert.equal(fs.statSync(file).ino, originalInode);
  assert(!fs.existsSync(file + '.bak'));

  fs.writeFileSync(config, JSON.stringify({ approvalTimeoutSec: 600 }));
  const { stdout } = await install('--skip-hooks', '--refresh-codex-hooks');
  assert.match(stdout, /changed \(PermissionRequest\).*review and trust/);
  const current = JSON.parse(fs.readFileSync(file));
  assert.deepEqual(current.hooks.Stop, original.hooks.Stop);
  assert.deepEqual(current.hooks.PermissionRequest[0], original.hooks.PermissionRequest[0]);
  assert.equal(current.hooks.PermissionRequest[1].hooks[0].timeout, 630);
  assert.equal(fs.readFileSync(trustFile, 'utf8'), trustText);
});

test('Mac preflight rejects missing and damaged embedded networking before touching the app',
  { skip: process.platform !== 'darwin' }, async t => {
    const { env, home, state } = fixture(t);
    const script = path.join(home, 'install.sh');
    fs.copyFileSync(path.join(root, 'install.sh'), script);
    fs.mkdirSync(path.join(home, 'host/tsnet'), { recursive: true });
    fs.writeFileSync(path.join(home, 'host/smartreminder.js'), '');
    for (const [language, hint, data] of [
      ['en', /embedded smartreminder-mesh/, null],
      ['zh', /内置联机组件 smartreminder-mesh/, 'broken'],
      ['en', /embedded smartreminder-mesh/, require('node:zlib').gzipSync(Buffer.alloc(64))],
    ]) {
      if (data) for (const arch of ['arm64', 'amd64']) fs.writeFileSync(path.join(home, 'host/tsnet/darwin-' + arch + '.gz'), data);
      await assert.rejects(run('/bin/bash', [script, '--no-menu-bar', '--check-env', '--lang', language], { env }),
        error => error.code === 1 && hint.test(error.stderr));
      assert.deepEqual(fs.readdirSync(state), []);
    }
  });

test('macOS system download and explicit proxy selection', { skip: process.platform !== 'darwin', timeout: 90000 }, async t => {
  const { home, env } = fixture(t);
  const script = fs.readFileSync(path.join(root, 'install.sh'), 'utf8');
  const start = script.indexOf('  transport=curl');
  const end = script.indexOf('  sha=$ref', start);
  assert(start > 0 && end > start);
  const fragment = script.slice(start, end).replace('config.httpCookieStorage = nil', `config.httpCookieStorage = nil
final class Fixture: URLProtocol, @unchecked Sendable {
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        let url = request.url!
        let partial = url.path.hasPrefix("/range")
        let status = url.path == "/error" ? 503 : partial ? 206 : 200
        if partial { precondition(request.value(forHTTPHeaderField: "Range") == "bytes=2-") }
        let headers = ["Content-Range": url.path == "/range" ? "bytes 2-6/7" : "bytes 1-5/6"]
        let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: nil, headerFields: headers)!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        let value = request.value(forHTTPHeaderField: "Accept") ?? "bytes"
        client?.urlProtocol(self, didLoad: Data(value.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}
}
config.protocolClasses = [Fixture.self]`);
  const file = path.join(home, 'transfer.sh');
  fs.writeFileSync(file, [
    'set -euo pipefail', 'stage=$HOME', 'platform=Darwin', 'menu_bar=true',
    'say() { echo "$2"; }', 'sleep() { :; }',
    'curl() { exit 99; }', fragment,
    'if [[ $1 == explicit ]]; then [[ $transport == curl ]]; exit; fi',
    '[[ $transport == URLSession ]]',
    'transfer chunk https://fixture.invalid/ok "$stage/part" 8',
    '[[ $(cat "$stage/part") == bytes ]]',
    'printf 12 > "$stage/part"',
    'if transfer chunk https://fixture.invalid/range-wrong "$stage/part" 8; then exit 1; else [[ $? == 33 ]]; fi',
    '[[ $(cat "$stage/part") == 12 ]]',
    'transfer chunk https://fixture.invalid/range "$stage/part" 8',
    '[[ $(cat "$stage/part") == 12bytes ]]',
    'transfer chunk https://fixture.invalid/ok "$stage/part" 8',
    '[[ $(cat "$stage/part") == bytes ]]',
    'transfer revision https://fixture.invalid/ok "$stage/part" 512',
    '[[ $(cat "$stage/part") == application/vnd.github.sha ]]',
    ': > "$stage/part"',
    'if transfer chunk https://fixture.invalid/too-long "$stage/part" 4; then exit 1; else [[ $? == 63 ]]; fi',
    '[[ ! -s "$stage/part" ]]',
    'if transfer chunk http://fixture.invalid/ok "$stage/part" 8; then exit 1; else [[ $? == 2 ]]; fi',
    'fetch checksum "https://fixture.invalid/error?sig=secret" "$stage/part" 512',
  ].join('\n'));
  const variables = ['HTTPS_PROXY', 'https_proxy', 'ALL_PROXY', 'all_proxy'];
  for (const key of variables) delete env[key];
  for (const key of variables) {
    await run('bash', [file, 'explicit'], { env: { ...env, [key]: 'http://127.0.0.1:1' } });
  }
  await assert.rejects(run('bash', [file, 'system'], { env }), error =>
    error.code === 22 && /fixture\.invalid, URLSession 22/.test(error.stderr) && !error.stderr.includes('secret'));
});
