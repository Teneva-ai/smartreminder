'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { EventEmitter, once } = require('node:events');
const { spawn } = require('node:child_process');
const net = require('node:net');
const { setTimeout: delay } = require('node:timers/promises');
const pairing = require('../device-pairing');
const id = 'AABBCCDDEEFF', key = 'ab'.repeat(32), envelope = '01' + 'be'.repeat(76);

test('consent is bound to one verified USB session and survives only matching heartbeats', async () => {
  assert.equal(pairing.pairCode(key, id, '00000000-0000-4000-8000-000000000856'), '000798');
  const response = new EventEmitter(), messages = [];
  const link = { kind: 'usb', info: { id }, verifiedKey: key, hub: { usbPaired: () => true }, send: msg => messages.push(msg) };
  const hello = { multiMac: 1, macState: 'active', hubKeySaved: false };
  const nonce = 'aa'.repeat(16);
  pairing.updateSession(link, hello, nonce);
  const request = { op: 'save', deviceId: id, attachment: link.keySession.token, sealed: envelope };
  for (const args of [{ op: 'erase' }, { op: 'replace' }, { sealed: key }, { sealed: envelope.toUpperCase() },
    { deviceId: '112233445566' }, { attachment: 'expired' }]) {
    assert((await pairing.transfer(link, { ...request, ...args }, response)).error);
  }
  for (const kind of ['ble', 'wifi']) assert((await pairing.transfer({ ...link, kind }, request, response)).error);
  assert.deepEqual(messages, []);
  const operation = pairing.transfer(link, request, response);
  const old = link.keyTransfer;
  old.receive({ id: 'unrelated' });
  pairing.updateSession(link, hello, nonce);
  assert.equal(link.keyTransfer, old);
  assert((await pairing.transfer(link, request, response)).error);
  pairing.updateSession(link, hello, 'bb'.repeat(16));
  assert.equal((await operation).error, 'attachment-changed');
  assert.deepEqual(messages[1], { t: 'hub-key-cancel', id: messages[0].id });
  const second = pairing.transfer(link, { ...request, attachment: link.keySession.token }, response);
  old.receive({ id: messages[0].id, status: 'ok' });
  assert(link.keyTransfer);
  response.emit('close');
  assert.equal((await second).error, 'attachment-changed');
  assert.equal(response.listenerCount('close'), 0);
  assert(!link.keySession && !link.keyTransfer);
  pairing.updateSession(link, hello, 'cc'.repeat(16));
  const third = pairing.transfer(link, { ...request, attachment: link.keySession.token }, response, 5);
  assert.equal((await third).error, 'attachment-changed');
  assert(!link.keySession && !link.keyTransfer);
});

for (const model of ['folotoy-passport', 'waveshare-amoled-2.16'])
test(model + ' keeps two Macs, distinct keys, both networks and a portable Hub key across attachments',
  { timeout: 26000 }, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sr-macs-'));
  const read = name => fs.readFileSync(path.join(root, name), 'utf8');
  const write = (name, data) => fs.writeFileSync(path.join(root, name), data);
  const cfg = site => JSON.parse(read(site + '/config.json'));
  const state = () => JSON.parse(read('board'));
  const daemon = path.resolve(__dirname, '../agentreminder.js');
  let child, base, token;
  async function stop() {
    if (child && child.exitCode === null && !child.signalCode) {
      const exit = once(child, 'exit');
      child.kill();
      await exit;
    }
  }
  t.after(async () => { await stop(); fs.rmSync(root, { recursive: true, force: true }); });
  const post = (url, data, owner = true) => fetch(base + url, { method: 'POST', body: JSON.stringify(data),
    headers: { 'content-type': 'application/json', ...(owner ? { 'X-AgentReminder-Setup': token } : {}) } });
  const get = async (url, owner = false) => (await fetch(base + url,
    { headers: owner ? { 'X-AgentReminder-Setup': token } : {} })).json();
  const device = async () => (await get('/inbox', true)).setupDevices?.[0];
  async function until(check) {
    for (let i = 0; i < 160; ++i) {
      assert.equal(child.exitCode, null, 'fixture daemon unexpectedly stopped');
      const result = await check();
      if (result) return result;
      await delay(30);
    }
    assert.fail('did not reach ' + check.toString());
  }
  async function attach(site) {
    await stop();
    const home = path.join(root, site);
    const server = net.createServer().listen(0, '127.0.0.1');
    await once(server, 'listening');
    const httpPort = server.address().port;
    await new Promise(resolve => server.close(resolve));
    fs.mkdirSync(home, { recursive: true });
    const tokenPath = path.join(home, 'menu-setup.token');
    const previousToken = fs.existsSync(tokenPath) ? fs.readFileSync(tokenPath, 'utf8').trim() : null;
    const pairedDevices = fs.existsSync(path.join(home, 'config.json')) ? cfg(site).pairedDevices :
      site === 'Home' ? [{ id, key, wifiHost: 'agentreminder-aabbccddeeff.local' }] : [];
    // The second Mac can enroll and sync Wi-Fi with Bluetooth disabled.
    write(site + '/config.json', JSON.stringify({ httpPort, pairedDevices, preventIdleSleep: false,
      usb: { enabled: false }, bluetooth: { enabled: site !== 'Office' } }));
    base = 'http://127.0.0.1:' + httpPort;
    child = spawn(process.execPath, ['--require', path.resolve(__dirname, 'fixtures/multi-mac.cjs'), daemon, 'daemon'],
      { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, HOME: home, AGENTREMINDER_HOME: home,
        TEST_SITE: site, AGENTREMINDER_TEST_MODEL: model, AGENTREMINDER_TEST_BOARD: root, AGENTREMINDER_LANG: 'en' } });
    // On a return visit the new PID can be visible before the daemon rotates the setup token.
    token = await until(() => {
      if (!fs.existsSync(path.join(home, 'daemon.pid')) || +read(site + '/daemon.pid') !== child.pid ||
          !fs.existsSync(tokenPath)) return false;
      const current = fs.readFileSync(tokenPath, 'utf8').trim();
      return current !== previousToken && /^[0-9a-f]{64}$/.test(current) && current;
    });
    await until(device);
    if (previousToken) {
      const stale = await fetch(base + '/inbox', { headers: { 'X-AgentReminder-Setup': previousToken } });
      assert.equal((await stale.json()).setupDevices, undefined);
    }
  }
  const ready = async () => {
    await until(async () => (await device())?.keyAttachment);
    return device();
  };
  async function transfer(op, sealed, attachment) {
    const payload = { op, sealed, attachment: attachment || (await ready()).keyAttachment, deviceId: id };
    const response = await post('/hub/key', payload);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return response.json();
  }
  write('codes', '');
  write('board', JSON.stringify({ keys: [key], networks: [] }));
  write('choice', 'allow');
  await attach('Home');
  const first = await ready();
  assert(!first.hubKeySaved && first.macCount === 1);
  await until(() => state().networks.includes('Home'));
  assert.equal((await post('/hub/key', {}, false)).status, 403);
  for (const type of ['hub-key', 'hub-key\0', 'hello', 'hub-key-cancel', 'hub-key-result', 'mac-changed']) {
    assert.equal((await post('/raw', { t: type })).status, 409);
  }
  assert.deepEqual(await transfer('save', envelope), { ok: true });
  assert((await ready()).hubKeySaved);
  assert.equal((await transfer('read', undefined, first.keyAttachment)).error, 'attachment-changed');
  write('choice', 'deny');
  assert.equal((await transfer('erase')).error, 'denied');
  assert.equal(state().envelope, envelope);
  write('choice', 'hold');
  await attach('Office');
  await until(async () => (await device())?.pairCode);
  const confirm = await device();
  assert.equal(confirm.phase, 'confirm');
  assert.equal(confirm.pairCode, read('codes').trim());
  assert(!confirm.keyAttachment && confirm.hubKeySaved === undefined);
  assert(!(await get('/inbox')).setupDevices);
  assert.equal((await get('/status')).devices.length, 0);
  assert.equal((await transfer('read', undefined, first.keyAttachment)).error, 'busy');
  // The CLI can join an automatic prompt. It must present the same code,
  // including leading zeroes, without requesting a second key from the board.
  const office = path.join(root, 'Office');
  const cli = spawn(process.execPath, [daemon, 'pair'], {
    env: { ...process.env, HOME: office, AGENTREMINDER_HOME: office, AGENTREMINDER_LANG: 'en' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const done = once(cli, 'exit');
  let output = '';
  cli.stdout.setEncoding('utf8').on('data', text => { output += text; });
  try {
    await until(() => output.includes('Compare pairing code  ' + confirm.pairCode));
    write('choice', 'allow');
    await until(() => cli.exitCode !== null);
    assert.equal((await done)[0], 0);
  } finally {
    if (cli.exitCode === null && !cli.signalCode) cli.kill();
    await done;
  }
  const second = await ready();
  const secondKey = cfg('Office').pairedDevices[0].key;
  assert.equal(cfg('Office').bluetooth.enabled, false);
  assert(!output.includes('Wait for Bluetooth'));
  assert(second.hubKeySaved && second.macCount === 2 && secondKey !== key);
  assert.deepEqual(state().keys, [key, secondKey]);
  assert.deepEqual(state().networks, ['Home', 'Office']);
  assert.deepEqual(await transfer('read'), { ok: true, sealed: envelope });
  write('choice', 'tamper');
  assert.equal((await transfer('read')).error, 'attachment-changed');
  write('choice', 'allow');
  const replacement = '01' + crypto.randomBytes(76).toString('hex');
  assert.deepEqual(await transfer('replace', replacement), { ok: true });
  assert.equal(state().envelope, replacement);
  const visible = JSON.stringify([await get('/status'), await get('/inbox', true)]);
  assert(!/pairNonce|pairProof|macChallenge|macAuth|keyChallenge|sealed|pairCode/.test(visible));
  for (const sensitive of [key, secondKey, envelope, replacement]) assert(!visible.includes(sensitive));
  await attach('Home');
  assert.equal((await ready()).macCount, 2);
  assert.equal(cfg('Home').pairedDevices[0].key, key);
  assert.deepEqual(await transfer('read'), { ok: true, sealed: replacement });
  const old = (await ready()).keyAttachment;
  write('switch', secondKey);
  await until(async () => (await device())?.standby);
  assert(!(await device()).keyAttachment);
  assert.equal((await get('/status')).devices.length, 0);
  assert.equal((await post('/inbox/test', { deviceId: id })).status, 409);
  assert.equal((await (await post('/pair', { deviceId: id })).json()).error, 'mac-standby');
  assert.equal((await transfer('read', undefined, old)).error, 'attachment-changed');
  write('switch', '');
  assert.notEqual((await ready()).keyAttachment, old);
  assert.deepEqual(await transfer('erase'), { ok: true });
  assert(!(await ready()).hubKeySaved);
  assert.deepEqual(state().keys, [key, secondKey]);
  assert.deepEqual(state().networks, ['Home', 'Office']);
  await stop();
  write('board', JSON.stringify({ ...state(), keys: [key, secondKey, '11'.repeat(32), '22'.repeat(32)] }));
  await attach('Third');
  assert.equal((await device()).macCount, 4);
  assert.equal((await (await post('/pair', { deviceId: id })).json()).error, 'mac-limit');
  assert.equal(read('codes').trim(), confirm.pairCode);
});
