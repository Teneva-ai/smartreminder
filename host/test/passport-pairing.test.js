'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, execFile } = require('node:child_process');
const run = require('node:util').promisify(execFile);
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { setTimeout: delay } = require('node:timers/promises');

for (const model of ['folotoy-passport', 'waveshare-amoled-2.16']) {
for (const language of ['en', 'zh'])
test(model + ' ' + language + ' A → B → A: confirm replacement once, verify the new key before Wi-Fi, then reattach silently',
  { timeout: 18000 }, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'passport-swap-'));
  const id = 'AABBCCDDEEFF', key = 'ab'.repeat(32), other = { id: '112233445566', key: 'cd'.repeat(32) };
  const read = name => fs.readFileSync(path.join(root, name), 'utf8');
  const write = (name, value) => fs.writeFileSync(path.join(root, name), value);
  const events = () => read('events').trim().split('\n');
  const cfg = name => JSON.parse(read(name + '/config.json'));
  const computer = async (name, pairedDevices) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const httpPort = server.address().port;
    await new Promise(resolve => server.close(resolve));
    fs.mkdirSync(path.join(root, name));
    write(name + '/config.json', JSON.stringify({ httpPort, pairedDevices, preventIdleSleep: false,
      usb: { enabled: false, pairedDeviceId: pairedDevices[0]?.id },
      bluetooth: { enabled: true, key: pairedDevices[0]?.key } }));
  };
  await computer('A', [other, { id, key, wifiHost: 'agentreminder-aabbccddeeff.local',
    wifiSetup: { ssid: 'Old' }, wifiAddress: '192.0.2.30' }]);
  await computer('B', []);
  write('key', key);
  let child, base, token;
  const stop = async () => {
    if (child?.exitCode === null && !child.signalCode) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
  };
  t.after(async () => { await stop(); fs.rmSync(root, { recursive: true, force: true }); });
  const status = async () => (await fetch(base + '/status')).json();
  const post = (route, body = {}) => fetch(base + route, { method: 'POST', body: JSON.stringify(body),
    headers: { 'content-type': 'application/json', 'X-AgentReminder-Setup': token } });
  async function attach(name, choice, expected) {
    await stop();
    write('events', '');
    write('choice', choice);
    const home = path.join(root, name);
    base = 'http://127.0.0.1:' + cfg(name).httpPort;
    child = spawn(process.execPath, ['--require', path.resolve(__dirname, 'fixtures/passport-usb.cjs'),
      path.resolve(__dirname, '../agentreminder.js'), 'daemon'], { stdio: ['ignore', 'ignore', 'inherit'],
      env: { ...process.env, HOME: home, AGENTREMINDER_HOME: home, AGENTREMINDER_LANG: language, AGENTREMINDER_TEST_MODEL: model, AGENTREMINDER_TEST_BOARD: root } });
    for (let n = 0; n < 120; n++) {
      if (events().includes(expected) && !(await status()).pending.length) break;
      await delay(30);
    }
    assert(events().includes(expected), events().join(','));
    token = read(name + '/menu-setup.token').trim();
  }
  const replace = language === 'en' ? 'Pairing replaces the previous Mac.' : '重新配对会替换原电脑';
  await attach('B', 'allow', 'wifi');
  const menu = async () => (await fetch(base + '/inbox', { headers: { 'X-AgentReminder-Setup': token } })).json();
  assert.equal((await (await fetch(base + '/inbox')).json()).setupDevices, undefined);
  assert.deepEqual((await menu()).setupDevices, [{ id, board: model, fw: '0.3.30', phase: 'paired' }]);
  assert.deepEqual(events(), [replace, 'clear', 'fresh', 'wifi']);
  const keyB = read('key');
  assert.notEqual(keyB, key);
  assert.equal(cfg('B').pairedDevices[0].key, keyB);
  const old = cfg('A');
  await attach('A', 'deny', replace);
  await delay(1150);
  const denied = await status();
  assert.equal((await menu()).setupDevices[0].phase, 'retry');
  assert.equal(denied.usbDevices[0].info.usbPairVerified, false);
  assert.equal(denied.devices.length, 0);
  const config = { ssid: 'Home', pass: 'test-password' };
  for (const [url, args] of [['/wifi/prepare', { deviceId: id }], ['/wifi/configure', { deviceId: id, config }],
    ['/raw', { t: 'wifi', ...config }]]) {
    assert.equal((await (await post(url, args)).json()).error, 'pair-first');
  }
  assert.deepEqual(events(), [replace]);
  assert.deepEqual(cfg('A'), old);
  write('choice', 'bad-proof');
  assert.equal((await (await post('/pair')).json()).error, 'bluetooth-pairing-not-saved');
  assert.deepEqual(cfg('A'), old);
  assert.equal(read('key'), keyB);
  write('choice', 'allow');
  assert.equal((await (await post('/pair', { deviceId: other.id })).json()).error, 'device-disconnected');
  assert.equal((await post('/pair', { deviceId: id })).status, 200);
  assert.deepEqual(events(), [replace, replace, replace, 'clear', 'fresh', 'wifi']);
  const devices = cfg('A').pairedDevices;
  assert.equal(devices.length, 2);
  assert.deepEqual(devices.find(d => d.id === other.id), other);
  const paired = devices.find(d => d.id === id);
  assert.equal(paired.key, read('key'));
  assert(![keyB, key].includes(paired.key));
  assert.equal(paired.wifiAddress, undefined);
  assert.equal(paired.wifiSetup.ssid, 'Test24');
  await attach('A', 'deny', 'wifi');
  const current = await status();
  assert.equal(current.usbDevices[0].info.usbPairVerified, true);
  assert(!/pairNonce|pairProof/.test(JSON.stringify(current)));
  assert.deepEqual(events(), ['Test24', 'wifi']);
  assert.equal(read('key'), paired.key);
  assert.equal(current.usbDevices[0].info.board, model);
  if (model === 'waveshare-amoled-2.16') assert.equal(paired.board, model);
  assert.equal((await post('/inbox/test', { deviceId: other.id })).status, 409);
  assert.deepEqual(await (await post('/inbox/test', { deviceId: id })).json(), { delivered: 1, transport: 'usb' });
  assert.deepEqual(events(), ['Test24', 'wifi', 'notify']);

  const unpair = deviceId => post('/unpair', { deviceId });
  assert.equal((await fetch(base + '/unpair', { method: 'POST', body: JSON.stringify({ deviceId: id }) })).status, 403);
  assert.equal((await unpair('../invalid')).status, 400);
  assert.equal((await unpair('unknown')).status, 409);
  assert.deepEqual((await status()).pairedDeviceIds.sort(), [other.id, id].sort());
  write('A/firmware-update.pid', String(process.pid));
  assert.equal((await unpair(id)).status, 409);
  // An apparently blank USB board may finish its handshake during tool setup.
  assert.deepEqual(await (await post('/firmware/prepare', {})).json(), { error: 'firmware-target-changed' });
  const target = { deviceId: id, board: model, port: 'fixture', expectedFirmware: '0.3.30' };
  for (const changed of [{ deviceId: other.id }, { board: 'other' }, { port: 'other' },
    { expectedFirmware: '0.3.29' }, { expectedFirmware: undefined }]) {
    const response = await post('/firmware/prepare', { ...target, ...changed });
    assert.equal(response.status, 409);
    assert.equal((await response.json()).error, 'firmware-target-changed');
  }
  assert.deepEqual(await (await post('/firmware/prepare', target)).json(),
    { ok: true, deviceId: id, expectedFirmware: '0.3.30' });

  if (model === 'waveshare-amoled-2.16') {
    // Exercise the menu script and daemon together without touching a real port.
    write('A/firmware-update.pid', '');
    fs.symlinkSync('/dev/null', path.join(root, 'fixture'));
    write('mock-esptool', '#!/bin/sh\nif [ "$1" = -c ]; then exit 0; fi\necho "$@" > "$AGENTREMINDER_HOME/flashed"\n');
    fs.chmodSync(path.join(root, 'mock-esptool'), 0o700);
    const flash = version => run('bash', [path.resolve(__dirname, '../../flash.sh'),
      '--menu-update', '--lang', 'en', '--board', model, '--port', path.join(root, 'fixture'),
      '--device-id', id, '--expected-firmware', version], { env: { ...process.env,
        AGENTREMINDER_HOME: path.join(root, 'A'), AGENTREMINDER_FLASH_PYTHON: path.join(root, 'mock-esptool') } });
    await assert.rejects(flash('0.3.29'), /USB target changed/);
    assert(!fs.existsSync(path.join(root, 'A/flashed')));
    await flash(target.expectedFirmware);
    assert.match(read('A/flashed'), /write_flash/);
  }

  write('A/firmware-update.pid', '');
  // Remove the legacy primary while the other board is still paired over USB.
  assert.equal(cfg('A').usb.pairedDeviceId, other.id);
  assert.deepEqual(await (await unpair(other.id)).json(), { deviceId: other.id });
  assert.deepEqual(cfg('A').pairedDevices, [paired]);
  assert.deepEqual((await status()).pairedDeviceIds, [id]);
  assert.equal((await post('/inbox/test', { deviceId: id })).status, 200);
  assert.equal((await unpair(other.id)).status, 409);
  // Last board, with the old single-device mirror. No spontaneous re-enrollment.
  assert.equal(cfg('A').usb.pairedDeviceId, id);
  assert.equal(cfg('A').bluetooth.key, paired.key);
  assert.deepEqual(await (await unpair(id)).json(), { deviceId: id });
  assert.deepEqual(cfg('A').pairedDevices, []);
  assert.equal(cfg('A').usb.pairedDeviceId, undefined);
  assert.equal(cfg('A').bluetooth.key, undefined);
  assert.equal(cfg('A').usb.autoPair, true);
  assert(!read('A/config.json').includes(paired.key));
  assert.equal((await post('/inbox/test', { deviceId: id })).status, 409);
  await delay(1150);
  assert.deepEqual((await menu()).passports, []);
  assert.equal((await menu()).setupDevices[0].phase, 'retry');
  assert.deepEqual((await status()).devices, []);
  assert.equal(read('key'), paired.key);
  await attach('A', 'deny', replace);
  assert.deepEqual((await status()).pairedDeviceIds, []);
  write('choice', 'allow');
  assert.equal((await post('/pair', { deviceId: id })).status, 200);
  assert.notEqual(cfg('A').pairedDevices[0].key, paired.key);
  const transport = language === 'en' ? 'usb' : 'ble';
  const missing = (model === 'folotoy-passport') === (transport === 'ble');
  if (missing) write('missing', '1');
  write('sync', transport);
  write('events', '');
  assert.equal((await post('/inbox/test', { deviceId: id })).status, 200);
  const expected = transport + '-17-' + (missing ? 'check-mac' : 'saved');
  for (let n = 0; n < 60 && !events().includes(expected); ++n) await delay(20);
  const delivery = transport === 'ble' ? 'ble-wifi' : 'wifi';
  assert.deepEqual(events(), ['notify', 'Test24', ...(missing ? [] : [delivery]), expected]);
  if (missing) {
    const notice = (await menu()).wifiSetupNotice;
    assert.equal(notice.deviceId, id);
    assert.equal(notice.requested, true);
    assert.equal(notice.reason, 'credentials-required');
  }
  // A legitimate reconnect can still be a new Mac network. Confirm once
  // on this attachment, even when the password is already available.
  write('changed', '1');
  await attach('A', 'deny', 'Test24');
  const offer = (await menu()).setupDevices[0].wifiOffer;
  assert.match(offer, /^[0-9a-f-]{36}$/);
  assert(!JSON.stringify(await status()).includes(offer));
  assert(!JSON.stringify(await menu()).includes('New24'));
  assert.deepEqual(events(), ['Test24']);
  const offerData = { deviceId: id, config: { ssid: 'New24', pass: 'test-password' }, wifiOffer: offer };
  await attach('A', 'deny', 'Test24');
  const second = (await menu()).setupDevices[0].wifiOffer;
  assert.notEqual(second, offer);
  for (const route of ['/wifi/prepare', '/wifi/configure']) {
    const stale = await post(route, offerData);
    assert.equal(stale.status, 409);
    assert.equal((await stale.json()).error, 'wifi-offer-expired');
  }
  assert.deepEqual(events(), ['Test24']);
  assert.equal(cfg('A').pairedDevices[0].wifiSetup.ssid, 'Test24');
  const approved = { ...offerData, wifiOffer: second };
  assert.equal((await post('/wifi/configure', approved)).status, 200);
  assert.equal((await menu()).setupDevices[0].wifiOffer, undefined);
  assert.equal((await post('/wifi/configure', approved)).status, 409);
  assert.deepEqual(events(), ['Test24', 'wifi']);
  assert.equal(cfg('A').pairedDevices[0].wifiSetup.ssid, 'New24');
  assert(!read('A/config.json').includes('test-password'));
});
}
