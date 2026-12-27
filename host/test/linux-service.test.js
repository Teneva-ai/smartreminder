'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { once } = require('node:events');
const { spawn, execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { setTimeout: delay } = require('node:timers/promises');
const { render } = require('../linux-service');
const exec = promisify(execFile);
const cwd = path.resolve(__dirname, '../..');

test('systemd uses absolute paths, escapes specifiers and rejects injected directives', () => {
  const service = render('/bin/node', '/home/a b%u/$HOME/"test"/host.js');
  assert(service.includes('ExecStart="/bin/node" "/home/a b%%u/$$HOME/\\"test\\"/host.js" daemon\n'));
  assert.match(service, /^UMask=0077$/m);
  assert.match(service, /^Restart=on-failure$/m);
  assert.throws(() => render('/node', 'bad\nExecStart=/wrong'));
});

async function fixture(t, live = false) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sr linux-'));
  const state = path.join(home, '.agentreminder');
  const host = path.join(state, 'app/host/smartreminder.js');
  const log = path.join(home, 'systemctl.log');
  const unit = path.join(home, '.config/systemd/user/smartreminder.service');
  fs.mkdirSync(state);
  let httpPort;
  if (live) {
    const port = net.createServer().listen(0, '127.0.0.1');
    await once(port, 'listening');
    httpPort = port.address().port;
    await new Promise(resolve => port.close(resolve));
  }
  fs.writeFileSync(path.join(state, 'config.json'), JSON.stringify({ httpPort, usb: { enabled: false },
    bluetooth: { enabled: false }, preventIdleSleep: false, retained: 123 }));
  const bin = path.join(home, 'bin');
  fs.mkdirSync(bin);
  const tool = (name, script) => fs.writeFileSync(path.join(bin, name), '#!/bin/sh\n' + script, { mode: 0o700 });
  // Never call the real systemd manager from a fixture home.
  tool('uname', 'echo Linux');
  tool('systemctl', `echo "$*" >> "$HOME/systemctl.log"
case "$*" in
  *MainPID*) cat "$HOME/.agentreminder/daemon.pid";;
  *"enable --now"*)
    if [ -f "$HOME/fail" ]; then exit 1; fi
    if [ -f "$HOME/mock-status" ]; then exit 0; fi
    node "$HOME/.agentreminder/app/host/smartreminder.js" daemon </dev/null >/dev/null 2>&1 & ;;
  *"disable --now"*) node "$HOME/.agentreminder/app/host/smartreminder.js" stop ;;
esac`);
  fs.symlinkSync(process.execPath, path.join(bin, 'node'));
  const env = { HOME: home, PATH: bin + ':/usr/bin:/bin', XDG_CONFIG_HOME: path.join(home, '.config') };
  if (process.platform !== 'linux') {
    const preload = path.join(home, 'platform.cjs');
    fs.writeFileSync(preload, "Object.defineProperty(process, 'platform', { value: 'linux' });");
    env.NODE_OPTIONS = '--require="' + preload + '"';
  }
  const run = (file, ...args) => exec(file, args, { cwd, env, timeout: 15000 });
  const cli = (...args) => run(process.execPath, host, ...args);
  const install = (...args) => run('bash', 'install.sh', '--no-pair', ...args);
  const uninstall = () => run('bash', path.join(state, 'app/uninstall.sh'));
  t.after(async () => {
    if (live && fs.existsSync(host)) await cli('stop').catch(() => {});
    fs.rmSync(home, { recursive: true, force: true });
  });
  return { home, state, host, unit, env, log, install, uninstall, cli };
}

test('offline Linux install preserves language, config and unrelated hooks without systemd', async t => {
  const { home, state, host, log, install, uninstall, cli } = await fixture(t);
  const settings = path.join(home, '.claude/settings.json');
  fs.mkdirSync(path.dirname(settings));
  const other = { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo keep' }] }] } };
  fs.writeFileSync(settings, JSON.stringify(other));
  await install('--no-autostart', '--agent', 'claude', '--lang', 'zh');
  await install('--skip-hooks');
  assert.match((await cli('help', '10')).stdout, /Linux 需要/);
  assert.match((await cli('help', '10', '--lang', 'en')).stdout, /On Linux/);
  assert.equal(JSON.parse(fs.readFileSync(settings)).hooks.Stop.length, 2);
  assert(!fs.existsSync(path.join(state, 'daemon.pid')));
  assert(!fs.existsSync(path.join(state, 'app/host/smartreminder-mesh')));
  assert(!fs.existsSync(path.join(state, 'app/host/bluetooth/smartreminder-helper')));
  await uninstall();
  assert(!fs.existsSync(host));
  assert.deepEqual(JSON.parse(fs.readFileSync(settings)), other);
  assert.equal(JSON.parse(fs.readFileSync(path.join(state, 'config.json'))).retained, 123);
  assert(!fs.existsSync(log));
});

test('headless install runs a real hook, reads the inbox, and preserves state on removal', async t => {
  const { home, state, host, env, log, install, uninstall, cli } = await fixture(t, true);
  await install('--agent', 'claude', '--no-autostart', '--lang', 'zh');
  const daemon = spawn(process.execPath, [host, 'daemon'], { env, stdio: 'ignore' });
  t.after(() => daemon.kill());
  for (let i = 0; i < 80 && !fs.existsSync(path.join(state, 'daemon.pid')); i++) await delay(50);
  assert.equal(JSON.parse((await cli('status')).stdout).pid, daemon.pid);
  const settings = path.join(home, '.claude/settings.json');
  const command = JSON.parse(fs.readFileSync(settings)).hooks.Stop[0].hooks[0].command;
  const hook = spawn('/bin/sh', ['-c', command], { env });
  hook.stdin.end(JSON.stringify({ last_assistant_message: 'Linux 完成', cwd: home }));
  assert.equal((await once(hook, 'exit'))[0], 0);
  const inbox = JSON.parse((await cli('inbox')).stdout);
  assert.equal(inbox.unread, 1);
  assert.equal(inbox.notifications[0].detail, 'Linux 完成');
  assert.deepEqual(inbox.approvals, []);
  await uninstall();
  assert(!fs.existsSync(host));
  assert.equal(JSON.parse(fs.readFileSync(path.join(state, 'config.json'))).retained, 123);
  assert(!JSON.parse(fs.readFileSync(settings)).hooks.Stop);
  assert(!fs.existsSync(log));
});

test('user service starts without agents and removes only its own unit', async t => {
  const { unit, install, uninstall, log, cli } = await fixture(t, true);
  await assert.rejects(install('--systemd', '--no-autostart'), /--no-autostart/);
  await install('--systemd', '--check-env');
  assert(!fs.existsSync(unit));
  await install('--systemd');
  assert.equal(fs.statSync(unit).mode & 0o777, 0o600);
  assert.match(fs.readFileSync(unit, 'utf8'), /smartreminder\.js" daemon/);
  assert(JSON.parse((await cli('status')).stdout).pid > 1);
  await uninstall();
  assert(!fs.existsSync(unit));
  assert.match(fs.readFileSync(log, 'utf8'), /--user disable --now smartreminder.service/);
});

test('user manager verifies the daemon PID and restores a previous unit on rollback', async t => {
  const { home, unit, state, env, install } = await fixture(t);
  await install('--skip-hooks');
  fs.mkdirSync(path.dirname(unit), { recursive: true });
  const previous = render('/previous/node', '/previous/host.js');
  fs.writeFileSync(unit, previous);
  fs.writeFileSync(path.join(home, 'mock-status'), '');
  fs.writeFileSync(path.join(state, 'daemon.pid'), '9876');
  const receipt = path.join(home, 'receipt');
  const service = path.join(state, 'app/host/linux-service.js');
  await exec(process.execPath, ['-e', `
    const [file, HOME_DIR, receipt] = process.argv.slice(1);
    const manager = require(file);
    manager.install({ HOME_DIR, call: async () => ({ pid: 9876 }), localize: s => s }, receipt)
      .then(() => manager.start(HOME_DIR));
  `, service, state, receipt], { env });
  assert.notEqual(fs.readFileSync(unit, 'utf8'), previous);
  await exec(process.execPath, [service, 'restore', receipt], { env });
  assert.equal(fs.readFileSync(unit, 'utf8'), previous);
});

test('failed service activation rolls back and foreign units are never replaced', async t => {
  const { home, host, unit, install, uninstall } = await fixture(t);
  fs.writeFileSync(path.join(home, 'fail'), '');
  await assert.rejects(install('--systemd', '--agent', 'claude'), /enable --now/);
  assert(!fs.existsSync(path.join(home, '.claude/settings.json')));
  assert(!fs.existsSync(unit));
  assert(!fs.existsSync(host));
  fs.writeFileSync(unit, '# independently managed\n');
  await assert.rejects(install('--systemd', '--skip-hooks'), /already exists/);
  await install('--skip-hooks');
  await uninstall();
  assert.equal(fs.readFileSync(unit, 'utf8'), '# independently managed\n');
});
