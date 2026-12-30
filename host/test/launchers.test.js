'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { setTimeout: delay } = require('node:timers/promises');
const run = promisify(execFile);
const cwd = path.resolve(__dirname, '../..');

async function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "smartreminder's home-"));
  const state = path.join(home, '.agentreminder');
  const command = path.join(home, '.local/bin/smartreminder');
  const env = { HOME: home, PATH: path.dirname(process.execPath) + ':/usr/bin:/bin:/usr/sbin:/sbin',
    CODEX_HOME: path.join(home, '.codex'), XDG_CONFIG_HOME: path.join(home, '.config') };
  const server = http.createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const httpPort = server.address().port;
  await new Promise(resolve => server.close(resolve));
  const config = path.join(state, 'config.json');
  fs.mkdirSync(state);
  fs.writeFileSync(config, JSON.stringify({ httpPort, preventIdleSleep: false, usb: { enabled: false },
    bluetooth: { enabled: false }, wifi: { enabled: false }, preference: 'retained' }));
  const execute = async (file, ...args) => (await run(file, args, { cwd, env, timeout: 15000 })).stdout;
  const install = (...flags) => execute('/bin/bash', 'install.sh', '--no-menu-bar', '--no-pair', ...flags);
  const cli = (...args) => execute(command, ...args);
  const legacy = (...args) => execute(process.execPath, path.join(state, 'app/host/agentreminder.js'), ...args);
  const request = async (route, body, headers) => {
    const reply = await fetch('http://127.0.0.1:' + httpPort + route, {
      method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body), signal: AbortSignal.timeout(10000),
    });
    return reply.json();
  };
  t.after(async () => {
    if (fs.existsSync(path.join(state, 'daemon.pid'))) await legacy('stop').catch(() => {});
    fs.rmSync(home, { recursive: true, force: true });
  });
  return { command, state, env, config, install, cli, legacy, request };
}

test('the app, hooks and CLI share one startup and a guarded restart keeps the inbox', { timeout: 30000 }, async t => {
  const { command, state, config, install, cli, legacy, request } = await fixture(t);
  await install('--skip-hooks');
  assert(fs.lstatSync(command).isSymbolicLink());
  assert.equal(await cli('--version'), await legacy('version'));
  await assert.rejects(cli('open'), /Install the SmartReminder Mac app/);
  const status = async () => JSON.parse(await cli('status'));
  const marker = path.join(state, 'daemon-start.pid');
  fs.writeFileSync(marker, '0');
  fs.utimesSync(marker, new Date(0), new Date(0));
  await Promise.all([cli('start'), cli('start', '--menu'), legacy('menu-start'), legacy('start')]);
  const { pid, service } = await status();
  assert.equal(service, 'smartreminderd');
  assert(pid > 1);
  assert.equal(pid, Number(fs.readFileSync(path.join(state, 'daemon.pid'))));
  assert(!fs.existsSync(marker));
  const log = await cli('log');
  assert.equal(log.match(/listening on/g)?.length, 1);
  assert.doesNotMatch(log, /EADDRINUSE|listen error/);
  await cli('start');
  assert.equal(JSON.parse(await legacy('status')).pid, pid);

  const headers = { 'x-agentreminder-menu-pid': String(process.pid),
    'x-agentreminder-setup': fs.readFileSync(path.join(state, 'menu-setup.token'), 'utf8').trim() };
  await request('/inbox/test', { lang: 'en' });
  const inbox = await request('/inbox', null, headers);
  const cliCards = JSON.parse(await cli('inbox')).notifications;
  const history = inbox.desktopInbox && (await request('/inbox/history', null, headers)).notifications;
  assert.equal(inbox.notifications.length, 1);
  assert.equal(cliCards[0].id, inbox.notifications[0].id);
  const pending = request('/approval', { timeoutSec: 8, info: { agent: 'codex', title: 'Local fixture' } });
  pending.catch(() => {});
  let approval;
  for (let i = 0; i < 60 && !approval; i++) {
    [approval] = (await request('/status')).pending;
    if (!approval) await delay(50);
  }
  assert(approval);
  await assert.rejects(cli('restart'), /pending requests/);
  assert.equal((await status()).pid, pid);
  assert.equal((await request('/shutdown', { pid, restart: true })).error, 'service-busy');
  await request('/inbox/decision', { id: approval.id, decision: 'skip' }, headers);
  await pending;
  assert.equal((await request('/shutdown', { pid: pid + 1, restart: true })).error, 'service-changed');
  const firmware = path.join(state, 'firmware-update.pid');
  fs.writeFileSync(firmware, String(process.pid));
  await assert.rejects(cli('restart'), /firmware update/);
  fs.unlinkSync(firmware);
  assert.equal((await status()).pid, pid);
  await cli('restart');
  assert.notEqual((await status()).pid, pid);
  assert.deepEqual(JSON.parse(await cli('inbox')).notifications, cliCards);
  headers['x-agentreminder-setup'] = fs.readFileSync(path.join(state, 'menu-setup.token'), 'utf8').trim();
  assert.deepEqual((await request('/inbox', null, headers)).notifications, inbox.notifications);
  if (history) assert.deepEqual((await request('/inbox/history', null, headers)).notifications, history);
  assert(!fs.existsSync(path.join(state, 'inbox-upgrade.json')));
  await cli('stop');
  assert(!fs.existsSync(path.join(state, 'daemon.pid')));
  assert.match(await legacy('status'), /not running/);
  await cli('uninstall');
  assert.equal(fs.lstatSync(command, { throwIfNoEntry: false }), undefined);
  assert.equal(JSON.parse(fs.readFileSync(config)).preference, 'retained');
});

test('an approved legacy hook stays byte-identical while new installations use smartreminder.js', async t => {
  const { install, cli, env } = await fixture(t);
  await install('--agent', 'codex');
  const hooks = path.join(env.CODEX_HOME, 'hooks.json');
  const current = fs.readFileSync(hooks, 'utf8');
  assert.equal(current.match(/\/host\/smartreminder\.js/g)?.length, 2);
  const previous = current.replaceAll('/host/smartreminder.js', '/host/agentreminder.js');
  fs.writeFileSync(hooks, previous);
  await cli('refresh-codex-hooks');
  assert.equal(fs.readFileSync(hooks, 'utf8'), previous);
  await install('--agent', 'codex');
  assert.equal(fs.readFileSync(hooks, 'utf8'), previous);
  await cli('uninstall');
  assert.deepEqual(JSON.parse(fs.readFileSync(hooks)).hooks, {});
});

test('a private command targets its own profile in a clean shell', async t => {
  const { command, state, env, config, install, cli } = await fixture(t);
  await install('--skip-hooks');
  const privateHome = path.join(env.HOME, 'Private preview');
  const privateCommand = path.join(privateHome, 'bin/smartreminder');
  const entry = fs.readlinkSync(command);
  const setup = { ...env, AGENTREMINDER_HOME: privateHome };
  const invoke = (...args) => run(privateCommand, args, { cwd, env });
  await run('/bin/bash', ['install.sh', '--no-menu-bar', '--no-pair', '--agent', 'codex', '--lang', 'zh'], { cwd, env: setup });
  assert.equal(fs.readlinkSync(command), entry);
  assert.match((await invoke('help', '01')).stdout, /安装/);
  assert.match(await cli('help', '01'), /First install/);
  assert.equal(JSON.parse(fs.readFileSync(config)).preference, 'retained');
  const file = path.join(env.CODEX_HOME, 'hooks.json');
  const approved = fs.readFileSync(file, 'utf8');
  assert.match(approved, /Private preview/);
  await cli('uninstall');
  assert.equal(fs.readFileSync(file, 'utf8'), approved);
  await install('--skip-hooks');
  await invoke('uninstall');
  assert.deepEqual(JSON.parse(fs.readFileSync(file)).hooks, {});
  assert.equal(fs.lstatSync(privateCommand, { throwIfNoEntry: false }), undefined);
  assert.equal(fs.readlinkSync(command), entry);
  assert.match(await cli('help', '01'), /First install/);
});

test('a failed install restores only settings that have not changed since setup', async t => {
  const { state } = await fixture(t);
  const { trackInstall, restoreInstall } = require('../launchers');
  const receipt = path.join(state, 'changes');
  const retained = path.join(state, 'changed');
  const fresh = path.join(state, 'new');
  const existing = path.join(state, 'old');
  fs.writeFileSync(existing, 'initial');
  fs.writeFileSync(retained, 'previous');
  const record = trackInstall(receipt, [retained, fresh, existing]);
  for (const file of [retained, fresh, existing]) fs.writeFileSync(file, 'installed');
  record();
  assert.equal(fs.statSync(receipt).mode & 0o077, 0);
  fs.writeFileSync(retained, 'later edit');
  restoreInstall(receipt);
  assert.equal(fs.readFileSync(retained, 'utf8'), 'later edit');
  assert.equal(fs.readFileSync(existing, 'utf8'), 'initial');
  assert(!fs.existsSync(fresh));
});

test('an unrelated command is untouched by install and uninstall', async t => {
  const { command, install, legacy } = await fixture(t);
  fs.mkdirSync(path.dirname(command), { recursive: true });
  fs.writeFileSync(command, 'mine');
  assert.match(await install('--skip-hooks'), /smartreminder\.js' status/);
  assert.equal(fs.readFileSync(command, 'utf8'), 'mine');
  await legacy('uninstall');
  assert.equal(fs.readFileSync(command, 'utf8'), 'mine');
});
