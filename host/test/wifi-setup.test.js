'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { setupMetadata, setupProfile, createSetupProfiles } = require('../wifi');

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'agentreminder-setup-test-'));
process.on('exit', () => fs.rmSync(folder, { recursive: true, force: true }));
execFileSync('/usr/bin/openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', path.join(folder, 'key.pem'),
  '-out', path.join(folder, 'ca.pem'), '-days', '1', '-subj', '/CN=Setup Test CA', '-addext', 'basicConstraints=critical,CA:TRUE'], { stdio: 'ignore' });
const config = { ssid: 'Company24', auth: 'wpa2-enterprise', unixTime: Math.floor(Date.now() / 1000),
  eap: { method: 'peap-mschapv2', username: 'test-account', identity: 'test-account', password: 'test-password',
    caPem: fs.readFileSync(path.join(folder, 'ca.pem'), 'utf8'), serverSha256: 'a'.repeat(64) } };

test('first login waits for accepted server trust, then continues without a certificate file', async () => {
  const snapshots = [
    { ssid: config.ssid, auth: config.auth, phase: 'login-required', eap: { username: 'test-account' } },
    { ...config, phase: 'certificate-pending', trustVerified: false },
    { ...config, trustVerified: true }
  ];
  const service = createSetupProfiles(async () => snapshots.shift());
  const first = await service.prepare('board');
  assert.equal(first.phase, 'login-required');
  assert(first.missing.includes('certificate'));
  const waiting = await service.prepare('board', { ssid: config.ssid, refresh: true });
  assert.equal(waiting.phase, 'certificate-pending');
  assert.equal(waiting.config.eap.caPem, ''); // unconfirmed server chain cannot be reused
  const ready = await service.prepare('board', { ssid: config.ssid, refresh: true });
  assert.equal(ready.phase, 'ready');
  assert.deepEqual(ready.missing, []);
  assert.equal(ready.trustSource, 'mac');
});

test('service reuses complete settings instead of repeatedly asking the OS or user', async () => {
  let reads = 0;
  const service = createSetupProfiles(async () => { reads++; return { ...config, trustVerified: true }; });
  await service.prepare('board');
  const cached = await service.prepare('board', { ssid: config.ssid });
  assert.equal(reads, 1);
  assert.equal(cached.phase, 'ready');
  assert.equal(cached.source, 'service');
  assert.equal(cached.config.eap.password, 'test-password');
  const metadata = setupMetadata(config);
  const stored = JSON.stringify(metadata);
  assert(!stored.includes('test-account'));
  assert(!stored.includes('test-password'));
  assert.equal(metadata.trust.serverSha256, config.eap.serverSha256);
});

test('only missing fields are requested and saved trust remains reusable after restart', () => {
  const native = { ssid: config.ssid, auth: config.auth, phase: 'login-required', eap: { username: 'test-account' } };
  const partial = setupProfile(native, setupMetadata(config));
  assert.equal(partial.phase, 'credentials-required');
  assert.deepEqual(partial.missing, ['password']);
  assert.equal(partial.trustSource, 'service');
});

test('changing target networks cannot reuse another network account or certificate', async () => {
  const service = createSetupProfiles(async ({ ssid }) => ({ ssid, auth: config.auth, phase: 'login-required' }));
  service.remember('board', config);
  const other = await service.prepare('board', { ssid: 'Other24' }, setupMetadata(config));
  assert.equal(other.phase, 'login-required');
  assert.equal(other.config.eap.password, '');
  assert.equal(other.config.eap.caPem, '');
  const wrongTarget = createSetupProfiles(async () => ({ ...config, trustVerified: true }));
  const mismatch = await wrongTarget.prepare('board', { ssid: 'Other24' });
  assert.equal(mismatch.phase, 'network-not-found');
  assert.equal(mismatch.config.ssid, 'Other24');
});

test('open networks are distinguished from an unavailable encrypted-network password', () => {
  assert.deepEqual(setupProfile({ ssid: 'Open24', security: 'open', pass: '', passwordKnown: true }).missing, []);
  assert.deepEqual(setupProfile({ ssid: 'Private24', security: 'personal', pass: '', passwordKnown: false }).missing, ['password']);
});

test('an old empty password cannot turn a secured network into an open network', async () => {
  const ssid = 'Home24';
  const native = { ssid, security: 'personal', pass: '', passwordKnown: false };
  const stored = { ssid, open: true };
  const service = createSetupProfiles(async () => native, async () => { throw new Error('cancelled'); });
  service.remember('board', { ssid, pass: '' });
  for (const options of [{ ssid }, { fresh: true, refresh: true }]) {
    const result = await service.prepare('board', options, stored);
    assert.equal(result.phase, 'credentials-required');
    assert.deepEqual(result.missing, ['password']);
  }
  assert.equal(await service.confirmedOpen(ssid), false);
  assert.equal(setupProfile({ ...native, passwordKnown: true }, stored).phase, 'credentials-required');
  native.security = 'open';
  assert.equal(await service.confirmedOpen(ssid), true);
  assert.equal((await service.prepare('board', { ssid })).phase, 'ready');
});

test('only a USB attempt can prompt for a missing personal password and it must match the network', async () => {
  const ssid = 'Home24';
  let prompts = 0;
  const service = createSetupProfiles(async () => ({ ssid, security: 'personal', passwordKnown: false }),
    async () => ({ ssid: ++prompts === 1 ? 'Other24' : ssid, pass: 'test-password' }));
  assert.equal((await service.prepare('board', { refresh: true })).phase, 'credentials-required');
  assert.equal(prompts, 0);
  assert.equal((await service.prepare('board', { fresh: true })).phase, 'credentials-required');
  const result = await service.prepare('board', { fresh: true });
  assert.equal(result.phase, 'ready');
  assert.equal(result.config.pass, 'test-password');
  assert.equal(prompts, 2);
});

test('permission, network selection and unsupported EAP states have distinct outcomes', () => {
  for (const phase of ['permissions-required', 'choose-network', 'network-not-found', 'unsupported-auth', 'certificate-invalid']) {
    assert.equal(setupProfile({ phase }).phase, phase);
  }
});

test('concurrent prepare calls share one OS read', async () => {
  let finish, reads = 0;
  const service = createSetupProfiles(() => { reads++; return new Promise(resolve => finish = resolve); });
  const one = service.prepare('board', { ssid: config.ssid });
  const two = service.prepare('board', { ssid: config.ssid });
  assert.equal(reads, 1);
  finish({ ...config, trustVerified: true });
  assert.equal((await one).phase, 'ready');
  assert.equal((await two).phase, 'ready');
});

test('automatic discovery follows the current network instead of stored or cached settings', async () => {
  const requested = [];
  const service = createSetupProfiles(async options => {
    requested.push(options.ssid);
    return { ssid: 'NewHome24', security: 'open', passwordKnown: true, pass: '' };
  });
  service.remember('board', config);
  const result = await service.prepare('board', {}, setupMetadata(config));
  assert.equal(requested[0], '');
  assert.equal(result.config.ssid, 'NewHome24');
  assert.equal(result.phase, 'ready');
  assert.equal(result.config.auth, undefined);
  assert.equal(result.config.eap, undefined);
});

test('only an empty Wi-Fi form looks for the current SSID on another band', async () => {
  const reads = [];
  const service = createSetupProfiles(async options => {
    reads.push(options);
    if (options.preferCurrent) return { ssid: 'Home', currentSSID: 'Home', currentChannel: 36, security: 'personal' };
    return options.ssid ? { ssid: options.ssid } : { phase: 'choose-network' };
  });
  const form = await service.prepare('board', {});
  assert.equal(form.config.ssid, 'Home');
  assert.equal(form.phase, 'credentials-required');
  assert.equal((await service.prepare('board', { ssid: 'Guest' })).config.ssid, 'Guest');
  assert.equal((await service.prepare('board', { fresh: true, silent: true })).phase, 'choose-network');
  assert.deepEqual(reads, [{ ssid: '', preferCurrent: true }, { ssid: 'Guest' }, { ssid: '' }]);
});

test('5GHz-only and read timeout results are explicit and cannot be marked ready by cache', async () => {
  for (const phase of ['unsupported-band', 'read-timeout']) {
    const service = createSetupProfiles(async () => ({ ssid: config.ssid, phase, currentSSID: config.ssid, currentChannel: 36 }));
    service.remember('board', config);
    const result = await service.prepare('board', { refresh: true }, setupMetadata(config));
    assert.equal(result.phase, phase);
    assert.equal(result.currentChannel, 36);
  }
});

test('a killed native read reports timeout rather than asking for more permissions', async () => {
  const service = createSetupProfiles(async () => { throw new Error('wifi-read-timeout'); });
  assert.equal((await service.prepare('board', { ssid: 'Home24' })).phase, 'read-timeout');
});

test('a new USB attachment does not reuse a still-running read from the previous attachment', async () => {
  const finishes = [];
  const service = createSetupProfiles(() => new Promise(resolve => finishes.push(resolve)));
  const old = service.prepare('board', { fresh: true, refresh: true });
  const replug = service.prepare('board', { fresh: true, refresh: true });
  assert.equal(finishes.length, 2);
  finishes[0]({ ssid: 'Old24', security: 'open', passwordKnown: true, pass: '' });
  finishes[1]({ ssid: 'New24', security: 'open', passwordKnown: true, pass: '' });
  assert.equal((await old).config.ssid, 'Old24');
  assert.equal((await replug).config.ssid, 'New24');
});

test('interactive Keychain consent is limited to an explicit target and separated from USB polling', async () => {
  const calls = [];
  const service = createSetupProfiles(async options => {
    calls.push(options);
    return { ssid: config.ssid, security: 'personal', passwordKnown: !!options.allowKeychain,
      pass: options.allowKeychain ? 'test-password' : '' };
  });
  const [silent, manual] = await Promise.all([
    service.prepare('board', { ssid: config.ssid }),
    service.prepare('board', { ssid: config.ssid, allowKeychain: true, refresh: true })
  ]);
  assert.equal(silent.phase, 'credentials-required');
  assert.equal(manual.phase, 'ready');
  await service.prepare('board', { allowKeychain: true });
  await service.prepare('board', { fresh: true, refresh: true, silent: true, ssid: config.ssid, allowKeychain: true });
  assert.deepEqual(calls.map(o => !!o.allowKeychain), [false, true, false, false]);
});

test('an unavailable radio or failed helper is not reported as a denied Location permission', async () => {
  assert.equal(setupProfile({ phase: 'wifi-unavailable' }).phase, 'wifi-unavailable');
  const service = createSetupProfiles(async () => { throw new Error('wifi-information-unavailable'); });
  assert.equal((await service.prepare('board')).phase, 'read-failed');
});

test('a lookup started before re-pairing cannot repopulate or replace the new Wi-Fi profile', async () => {
  const finishes = [];
  const service = createSetupProfiles(() => new Promise(resolve => finishes.push(resolve)));
  const ssid = 'Home24';
  const old = service.prepare('board', { ssid });
  service.clear('board');
  const current = service.prepare('board', { ssid });
  assert.equal(finishes.length, 2);
  const profile = { ssid, security: 'personal', passwordKnown: true };
  finishes[1]({ ...profile, pass: 'new-password' });
  await current;
  finishes[0]({ ...profile, pass: 'old-password' });
  await old;
  assert.equal((await service.prepare('board', { ssid })).config.pass, 'new-password');
});

test('current-only consent never supplies cached or newly read credentials after a network change', async () => {
  const saved = { ssid: 'Home', pass: 'fixture-value' };
  for (const change of [{ currentSSID: 'Other' }, { ssid: 'Other' }, { security: 'open' },
    { security: undefined, auth: 'wpa2-enterprise' }]) {
    let reads = 0;
    const service = createSetupProfiles(async options => {
      reads++;
      assert.equal(options.allowKeychain, true);
      assert.equal(options.currentOnly, true);
      return { ...saved, currentSSID: 'Home', passwordKnown: true, security: 'personal', ...change };
    });
    service.remember('board', saved);
    const result = await service.prepare('board', { ssid: 'Home', allowKeychain: true, currentOnly: true });
    assert.equal(reads, 1);
    assert.equal(result.phase, 'choose-network');
    assert.equal(result.config.pass, '');
  }
});

test('current-only interactive lookup cannot join a concurrent manual lookup for another association', async () => {
  const service = createSetupProfiles(async options => ({
    ssid: 'Home', currentSSID: options.currentOnly ? 'Other' : 'Home',
    pass: 'fixture-value', passwordKnown: true, security: 'personal'
  }));
  const manual = { ssid: 'Home', allowKeychain: true, refresh: true };
  const [selected, changed] = await Promise.all([
    service.prepare('board', manual), service.prepare('board', { ...manual, currentOnly: true })
  ]);
  assert.equal(selected.phase, 'ready');
  assert.equal(changed.phase, 'choose-network');
  assert.equal(changed.config.pass, '');
});
