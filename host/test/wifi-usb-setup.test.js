'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createUsbSetup, createSetupProfiles, setupMetadata } = require('../wifi');
const device = { id: 'AABBCCDDEEFF', key: 'a'.repeat(64) };
const config = { ssid: 'Home24', pass: 'test-password' };
const link = () => ({ kind: 'usb', ready: true, closed: false, info: { wifi: 1 } });

test('fresh same-network discovery keeps authenticated Wi-Fi up without prompting or resetting the radio', async () => {
  let connected = true, ssid = config.ssid, reads = 0, prompts = 0;
  const writes = [], paired = { ...device, wifiSetup: setupMetadata(config) };
  const profiles = createSetupProfiles(async () => {
    reads++;
    return { ssid, currentSSID: ssid, security: 'personal', passwordKnown: false };
  }, async () => { prompts++; return { ...config, ssid }; });
  const setup = createUsbSetup({ prepare: profiles.prepare, connected: id => connected && id === device.id,
    send: async (_usb, value) => { writes.push(value.ssid); return { ok: true }; },
    saved: () => {}, needsInput: () => assert.fail('unexpected prompt') });
  const usb = link();
  assert.deepEqual(await setup.sync(usb, paired), { ok: true, unchanged: true });
  assert.equal(prompts, 0);
  assert.deepEqual(writes, []);
  await setup.sync(usb, paired, 'retry'); // manual retry
  connected = false;
  await setup.sync(link(), paired);
  connected = true; ssid = 'Other24';
  await setup.sync(link(), paired);
  assert.equal(reads, 4);
  assert.deepEqual(writes, ['Home24', 'Home24', 'Other24']);
});

test('each USB reattachment performs fresh discovery and sync without another pairing', async () => {
  const calls = [], notices = [];
  let ssid = 'Home24';
  const setup = createUsbSetup({
    prepare: async (id, options) => { assert.equal(id, device.id); assert.equal(options.refresh, true); calls.push('read'); return { phase: 'ready', config: { ...config, ssid } }; },
    send: async (_link, value) => { calls.push(value.ssid); return { ok: true }; },
    saved: (_id, value) => calls.push('saved:' + value.ssid), needsInput: (...args) => notices.push(args),
  });
  const first = link();
  await Promise.all([setup.sync(first, device), setup.sync(first, device)]);
  assert.deepEqual(calls, ['read', 'Home24', 'saved:Home24']);
  first.closed = true; ssid = 'Other24';
  await setup.sync(link(), device);
  assert.deepEqual(calls.slice(3), ['read', 'Other24', 'saved:Other24']);
  assert.deepEqual(notices, []);
});

test('5GHz or incomplete credentials opens one choice prompt per attachment and never sends a partial config', async () => {
  for (const phase of ['unsupported-band', 'choose-network', 'credentials-required', 'certificate-pending', 'read-timeout']) {
    const notices = [];
    const setup = createUsbSetup({ prepare: async () => ({ phase, config }),
      send: async () => assert.fail('must not send'), saved: () => assert.fail('must not save'), needsInput: (...args) => notices.push(args) });
    const usb = link();
    await setup.sync(usb, device); await setup.sync(usb, device);
    assert.deepEqual(notices, [[device.id, phase]]);
    await setup.sync(link(), device);
    assert.equal(notices.length, 2);
  }
});

test('unplugging or replacing pairing while reading prevents a stale configuration from being sent', async () => {
  for (const invalidate of ['unplug', 'pairing']) {
    let finish, valid = true;
    const usb = link();
    const setup = createUsbSetup({ prepare: () => new Promise(resolve => { finish = resolve; }), current: () => valid,
      send: async () => assert.fail('stale send'), saved: () => assert.fail('stale save'), needsInput: () => assert.fail('stale prompt') });
    const task = setup.sync(usb, device);
    if (invalidate === 'unplug') usb.closed = true; else valid = false;
    finish({ phase: 'ready', config });
    assert.equal((await task).error, 'device-disconnected');
  }
});

test('automatic sync never runs on wireless or unpaired devices', async () => {
  const setup = createUsbSetup({ prepare: () => assert.fail('must not read'), saved: () => {}, needsInput: () => {} });
  assert.equal((await setup.sync({ ...link(), kind: 'wifi' }, device)).error, 'paired-usb-required');
  assert.equal((await setup.sync(link(), { id: device.id })).error, 'paired-usb-required');
});

test('manual pairing retries a finished attempt but does not duplicate an active sync', async () => {
  let reads = 0, finish;
  const setup = createUsbSetup({ prepare: () => { reads++; return new Promise(resolve => { finish = resolve; }); },
    send: async () => ({ ok: true }), saved: () => {}, needsInput: () => {} });
  const usb = link();
  const first = setup.sync(usb, device);
  const active = setup.sync(usb, device, 'retry');
  assert.equal(reads, 1);
  finish({ phase: 'ready', config });
  await Promise.all([first, active]);
  const retry = setup.sync(usb, device, 'retry');
  assert.equal(reads, 2);
  finish({ phase: 'ready', config }); await retry;
});

test('automatic LE enrollment with a missing Wi-Fi password never opens an interactive Keychain prompt', async () => {
  let prompts = 0;
  const profiles = createSetupProfiles(async () => ({ ssid: 'Home24', security: 'personal', passwordKnown: false }),
    async () => { ++prompts; return config; });
  const setup = createUsbSetup({ prepare: profiles.prepare, needsInput: () => {}, saved: () => {} });
  const usb = link();
  usb.info.ble = 1;
  assert.equal((await setup.sync(usb, device)).error, 'credentials-required');
  assert.equal(prompts, 0);
});

test('manual Passport pairing rechecks a missing backup without a second Keychain dialog or a radio reset', async () => {
  const usb = link(), writes = [], notices = [];
  usb.info.ble = 1;
  let ready = false, prompts = 0, reads = 0;
  const profiles = createSetupProfiles(async () => {
    reads++;
    return { ssid: config.ssid, currentSSID: config.ssid, security: 'personal',
      passwordKnown: ready, pass: ready ? config.pass : '' };
  }, async () => { prompts++; return config; });
  const setup = createUsbSetup({ prepare: profiles.prepare, connected: () => writes.length > 0,
    needsInput: (_id, reason) => notices.push(reason), saved: () => {},
    send: async (_usb, value) => { writes.push(value.ssid); return { ok: true }; } });
  assert.equal((await setup.sync(usb, device)).error, 'credentials-required');
  await setup.sync(usb, device);
  assert.equal((await setup.sync(usb, device, 'retry')).error, 'credentials-required');
  assert.deepEqual(notices, ['credentials-required', 'credentials-required']);
  assert.equal(prompts, 0);
  ready = true;
  assert.equal((await setup.sync(usb, device, 'retry')).ok, true);
  const paired = { ...device, wifiSetup: setupMetadata(config) };
  assert.equal((await setup.sync(usb, paired, 'retry')).unchanged, true);
  assert.deepEqual(writes, [config.ssid]);
  assert.equal(reads, 4);
});

test('explicit sync refreshes a saved network even with active BLE and never prompts in the background', async () => {
  const paired = { ...device, wifiSetup: setupMetadata(config) };
  const writes = [];
  const setup = createUsbSetup({
    prepare: async (id, options) => {
      assert.equal(options.silent, true);
      return options.alreadyConnected() ? { phase: 'already-connected' } : { phase: 'ready', config };
    },
    connected: () => true, saved() {}, needsInput: () => assert.fail(),
    send: async link => { writes.push(link.kind); return { ok: true }; }
  });
  const ble = { ...link(), kind: 'ble', pairedDeviceId: device.id, verifiedKey: device.key,
    info: { id: device.id, ble: 1, wifi: 1, wifiSync: 1 } };
  for (const rejected of [{ ...ble, verifiedKey: undefined }, { ...ble, verifiedKey: 'b'.repeat(64) },
    { ...ble, info: { ...ble.info, wifiSync: undefined } }, { ...ble, kind: 'wifi' }]) {
    assert.equal((await setup.sync(rejected, paired, 'board')).ok, false);
  }
  const usb = link();
  usb.info.ble = 1;
  assert.equal((await setup.sync(usb, paired)).unchanged, true);
  for (const target of [usb, ble]) assert.equal((await setup.sync(target, paired, 'board')).ok, true);
  assert.deepEqual(writes, ['usb', 'ble']);
});

test('pairing and board requests use a verified dual-band match without opening a background Keychain prompt', async () => {
  const sent = [], notices = [];
  let prompts = 0, available = true;
  const profiles = createSetupProfiles(async options => {
    assert.equal(options.allowKeychain, undefined);
    if (!options.preferCurrent) return { phase: 'choose-network' };
    return { ...config, currentSSID: config.ssid, currentChannel: 36,
      security: 'personal', passwordKnown: available };
  }, async () => { prompts++; return config; });
  const setup = createUsbSetup({ prepare: profiles.prepare,
    send: async (target, credentials) => {
      assert.deepEqual(credentials, config); sent.push(target.kind); return { ok: true };
    }, saved() {}, needsInput: (_, reason) => notices.push(reason) });
  const usb = link();
  usb.info.ble = 1;
  const ble = { ...link(), kind: 'ble', pairedDeviceId: device.id, verifiedKey: device.key,
    info: { id: device.id, ble: 1, wifi: 1, wifiSync: 1 } };
  assert.equal((await setup.sync(usb, device)).error, 'choose-network');
  assert.equal((await setup.sync(usb, device, 'pair')).ok, true);
  profiles.clear(device.id);
  assert.equal((await setup.sync(usb, device, 'board')).ok, true);
  assert.equal((await setup.sync(ble, device, 'board')).ok, true);
  profiles.clear(device.id);
  available = false;
  assert.equal((await setup.sync(ble, device, 'board')).error, 'credentials-required');
  assert.deepEqual(sent, ['usb', 'usb', 'ble']);
  assert.deepEqual(notices, ['choose-network', 'credentials-required']);
  assert.equal(prompts, 0);
});

test('pairing only records verified profiles, skips background interference and respects Wi-Fi Off', async () => {
  let outcome, saves = 0, prompts = 0, reads = 0;
  const setup = createUsbSetup({
    prepare: async () => { reads++; return { phase: 'ready', config }; },
    send: async () => outcome, saved: () => saves++, needsInput: () => prompts++
  });
  for (const wifiStatus of [{ checking: true }, { enabled: false }, { service: true }]) {
    const usb = link();
    Object.assign(usb.info, { wifiVerify: 1, wifiStatus });
    assert.equal((await setup.sync(usb, device)).unchanged, true);
  }
  assert.equal(reads, 0);
  const usb = link();
  usb.info.wifiVerify = 1;
  for (const error of ['wifi-deferred', 'wifi-sync-in-progress', 'wifi-verify-failed']) {
    outcome = { ok: false, error };
    assert.equal((await setup.sync(usb, device, 'pair')).error, error);
    assert.equal(saves, 0);
  }
  assert.equal(prompts, 1);
  outcome = { ok: true };
  assert.equal((await setup.sync(usb, device, 'board')).ok, true);
  assert.equal(saves, 1);
});

test('new Mac network prompts once per verified attachment without copying credentials', async () => {
  const paired = { ...device, wifiSetup: { ssid: 'Old' } };
  let scans = 0, connected = false;
  const setup = createUsbSetup({
    prepare: async (_id, options) => {
      scans++;
      assert(options.silent && options.preferCurrent);
      return { phase: 'ready', currentSSID: config.ssid, config };
    },
    connected: () => connected, saved: () => assert.fail(), needsInput: () => assert.fail(),
    send: async () => assert.fail('a different network needs a user action')
  });
  const attach = () => ({ ...link(), info: { wifi: 1, wifiSync: 1, usbPairVerified: true, ble: 1 } });
  const usb = attach();
  await Promise.all([setup.sync(usb, paired), setup.sync(usb, paired)]);
  const offer = usb.wifiOffer;
  assert.match(offer, /^[0-9a-f-]{36}$/);
  await setup.sync(usb, paired);
  assert.equal(usb.wifiOffer, offer);
  assert.equal(scans, 1);
  const next = attach();
  await setup.sync(next, paired);
  assert.notEqual(next.wifiOffer, offer);
  const protectedBoard = attach();
  connected = true;
  await setup.sync(protectedBoard, paired);
  assert.equal(protectedBoard.wifiOffer, undefined);
  assert.equal(scans, 2);
  connected = false;
  for (const wifiStatus of [{ enabled: false }, { service: true }, { checking: true }]) {
    const other = attach();
    other.info.wifiStatus = wifiStatus;
    await setup.sync(other, paired);
    assert.equal(other.wifiOffer, undefined);
  }
  assert.equal(scans, 2);
});

test('USB network change can offer manual selection, never prompts for a stale or disabled device', async () => {
  for (const transition of ['ok', 'unplugged', 'off', 'linked', 'key-changed']) {
    const usb = { ...link(), info: { wifi: 1, wifiSync: 1, usbPairVerified: true, ble: 1 } };
    const setup = createUsbSetup({ prepare: async () => {
      if (transition === 'unplugged') usb.closed = true;
      if (transition === 'off') usb.info.wifiStatus = { enabled: false };
      if (transition === 'linked') usb.info.wifiStatus = { service: true };
      if (transition === 'key-changed') usb.info.usbPairVerified = false;
      return { currentSSID: 'Current5', phase: 'unsupported-band' };
    }, send: () => assert.fail(), saved: () => assert.fail(), needsInput: () => assert.fail() });
    await setup.sync(usb, device);
    assert.equal(!!usb.wifiOffer, transition === 'ok', transition);
  }
});
