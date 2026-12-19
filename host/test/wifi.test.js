'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
process.env.AGENTREMINDER_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'agentreminder-wifi-'));
const { Hub, Link } = require('../agentreminder');
const pairing = require('../device-pairing');
const { currentCredentials, validCredentials, provision, startPairedWifi } = require('../wifi');
const { Session, cipherStream, frame } = require('../bluetooth');
const id = 'AABBCCDDEEFF', key = 'ab'.repeat(32);

test('Wi-Fi credentials come from the current interface and Keychain without shell interpolation', async () => {
  const calls = [], ssid = 'test $(private) "network"';
  const credentials = await currentCredentials(async (file, args) => {
    calls.push({ file, args });
    if (args[0] === '-listallhardwareports') return 'Hardware Port: Wi-Fi\nDevice: en3\nEthernet Address: ignored';
    if (args[0] === '-getairportnetwork') { assert.equal(args[1], 'en3'); return `Current Wi-Fi Network: ${ssid}`; }
    return 'test-password';
  }, 'darwin', null);
  assert.deepEqual(credentials, { ssid, pass: 'test-password' });
  assert.deepEqual(calls.at(-1).args, ['find-generic-password', '-D', 'AirPort network password', '-a', ssid, '-w']);
  await assert.rejects(currentCredentials(async () => { throw new Error('should not execute'); }, 'linux', null), /macos-only/);
  await assert.rejects(currentCredentials(async (_file, args) => args[0] === '-listallhardwareports' ?
    'Hardware Port: Wi-Fi\nDevice: en0' : 'Current Wi-Fi Network: <redacted>', 'darwin', null), /network-unavailable/);
  await assert.rejects(currentCredentials(async (_file, args) => {
    if (args[0] === '-listallhardwareports') return 'Hardware Port: Wi-Fi\nDevice: en0';
    if (args[0] === '-getairportnetwork') return 'Current Wi-Fi Network: test';
    throw new Error('secret output must not propagate');
  }, 'darwin', null), error => error.message === 'wifi-password-unavailable');
});

test('credential validation measures UTF-8 bytes and supports open and WPA networks', () => {
  assert(validCredentials({ ssid: '测试网络', pass: 'test-password' }));
  assert(validCredentials({ ssid: 'open', pass: '' }));
  assert(validCredentials({ ssid: 'psk', pass: 'f'.repeat(64) }));
  for (const credentials of [{ ssid: '', pass: '' }, { ssid: '中'.repeat(11), pass: '' },
    { ssid: 'test', pass: 'short' }, { ssid: 'test', pass: 'z'.repeat(64) }, { ssid: 'nul\0', pass: '' }]) {
    assert.equal(validCredentials(credentials), false);
  }
});

function usbHello(pairNonce, secret = key) {
  const pairProof = crypto.createHmac('sha256', Buffer.from(secret, 'hex'))
    .update(`agentreminder-usb-v1:${id}:${pairNonce}`).digest('hex');
  return { t: 'hello', app: 'agentreminder', id, board: 'folotoy-passport', wifi: 1,
    interaction: true, ble_paired: true, usbPairVersion: 1, pairNonce, pairProof };
}

function board(hub, kind = 'usb', identity = id, enrolled = undefined) {
  const sent = [];
  const link = new Link(kind, identity, line => sent.push(JSON.parse(line)), () => {}, hub);
  link.pairedDeviceId = enrolled;
  hub.add(link);
  hub.onMessage(link, kind === 'usb' ? usbHello(sent[0].pairNonce)
    : { t: 'hello', app: 'agentreminder', id: identity, wifi: 1, interaction: true });
  return { link, sent };
}

test('a USB challenge is single-use and a changed Passport key revokes delivery', async t => {
  const hub = new Hub({ pairedDevices: [{ id, key, wifiHost: 'agentreminder-aabbccddeeff.local' }] });
  const { link, sent } = board(hub);
  t.after(() => link.close());
  assert.equal(hub.usbPaired(link), true);
  assert.equal('pairProof' in link.info || 'pairNonce' in link.info, false);
  hub.heartbeat();
  const nonce = sent.at(-2).pairNonce;
  assert.notEqual(nonce, sent[0].pairNonce);
  hub.onMessage(link, usbHello(nonce, 'cd'.repeat(32)));
  hub.onMessage(link, usbHello(sent[0].pairNonce));
  assert.equal(hub.usbPaired(link), false);
  assert.equal(hub.passportStatus()[0].needsPairing, true);
  assert.deepEqual(hub.readyLinks(), []);
  assert.equal((await provision(link, { ssid: 'test', pass: 'test-password' })).error, 'pair-first');
  assert(!sent.some(msg => msg.t === 'wifi'));
});

test('USB firmware follows fresh handshakes on the same port while Bluetooth delivers notifications', t => {
  for (const model of ['waveshare-amoled-2.16', 'folotoy-passport']) {
    const hub = new Hub({ pairedDevices: [{ id, key, board: model, wifiHost: 'agentreminder-aabbccddeeff.local' }] });
    const sent = [];
    const link = new Link('usb', id, line => sent.push(JSON.parse(line)), () => {}, hub);
    const ble = board(hub, 'ble', id, id);
    t.after(() => { link.close(); ble.link.close(); });
    hub.add(link);
    const first = { ...usbHello(sent[0].pairNonce), board: model, fw: '0.3.16' };
    const firmware = () => hub.usbSetupStatus(null, new WeakSet())[0].fw;
    hub.onMessage(link, first);
    assert.equal(firmware(), '0.3.16');
    for (const soundLevel of ['muted', 'quiet', 'soft', 'loud']) {
      hub.heartbeat();
      hub.onMessage(link, { ...usbHello(sent.at(-2).pairNonce), board: model, soundLevel });
      assert.equal(link.info.soundLevel, soundLevel);
      assert.equal(link.info.sound, soundLevel !== 'muted');
    }
    for (const fw of ['0.3.34', 'bad', undefined, '0.3.35']) {
      hub.heartbeat();
      hub.onMessage(link, { ...usbHello(sent.at(-2).pairNonce), board: model, fw });
      hub.onMessage(link, first);
      assert.equal(firmware(), fw === 'bad' ? undefined : fw);
      assert.deepEqual(hub.readyLinks(), [ble.link]);
    }
  }
});

test('a stale Waveshare USB enrollment pauses only that board’s wireless retries until verified', t => {
  const second = '112233445566';
  const hub = new Hub({ pairedDevices: [{ id, key }, { id: second, key }] });
  const sent = [];
  const link = new Link('usb', id, line => sent.push(JSON.parse(line)), () => {}, hub);
  t.after(() => link.close());
  hub.add(link);
  const model = 'waveshare-amoled-2.16';
  hub.onMessage(link, { ...usbHello(sent[0].pairNonce, 'cd'.repeat(32)), board: model });
  assert.deepEqual([...hub.wirelessPairings().keys()], [second]);
  assert.equal(hub.passportStatus()[0].board, model);
  assert.equal(hub.passportStatus()[0].needsPairing, true);
  assert.equal(hub.pairings().get(id).key, key);
  hub.heartbeat();
  hub.onMessage(link, { ...usbHello(sent.at(-2).pairNonce), board: model });
  assert.equal(hub.wirelessPairings().get(id).key, key);
});

test('USB boot retries one rotated board challenge without trusting a stale response', t => {
  for (const model of ['waveshare-amoled-2.16', 'folotoy-passport']) {
    for (const variant of ['rotated', 'replay', 'loop', 'swapped', 'downgrade', 'wrong proof']) {
      const hub = new Hub({ pairedDevices: [{ id, key, board: model, wifiHost: 'agentreminder-aabbccddeeff.local' }] });
      const sent = [];
      const link = new Link('usb', id, line => sent.push(JSON.parse(line)), () => {}, hub);
      t.after(() => link.close());
      hub.add(link);
      const probe = challenge => ({ ...usbHello(sent.at(-1).pairNonce), board: model, pairProof: undefined,
        multiMac: 1, macCount: 1, macState: 'probe', macChallenge: challenge.repeat(16) });
      const first = probe('aa');
      hub.onMessage(link, first);
      const firstProof = sent.at(-1);
      assert.equal(firstProof.macChallenge, first.macChallenge);
      hub.onMessage(link, first); // queued duplicate with the original nonce
      assert.equal(sent.length, 2);
      const second = probe(variant === 'replay' ? 'aa' : 'bb');
      if (variant === 'swapped') second.id = '112233445566';
      if (variant === 'downgrade') delete second.multiMac;
      hub.onMessage(link, second);
      assert(!hub.usbPaired(link) && !link.keySession && !hub.readyLinks().length);
      if (['swapped', 'downgrade', 'replay'].includes(variant)) {
        assert(link.closed && sent.length === 2);
        continue;
      }
      const retry = sent.at(-1);
      assert.equal(retry.macChallenge, second.macChallenge);
      assert.notEqual(retry.pairNonce, firstProof.pairNonce);
      assert.notEqual(retry.macAuth, firstProof.macAuth);
      if (variant === 'loop') {
        hub.onMessage(link, probe('cc'));
        assert(link.closed && sent.length === 3);
        continue;
      }
      const active = { ...probe('cc'), macState: 'active', keyChallenge: 'dd'.repeat(16), hubKeySaved: false };
      hub.onMessage(link, { ...active, ...usbHello(firstProof.pairNonce), board: model });
      assert(!hub.usbPaired(link) && !link.keySession);
      const nonce = variant === 'wrong proof' ? firstProof.pairNonce : retry.pairNonce;
      hub.onMessage(link, { ...active, pairProof: usbHello(nonce).pairProof });
      assert.equal(hub.usbPaired(link), variant === 'rotated');
      assert.equal(Boolean(link.keySession), variant === 'rotated');
    }
  }
});

test('two boards keep independent USB consent and BLE delivery when one switches Macs', async t => {
  const devices = [
    { id, key, board: 'folotoy-passport', wifiHost: 'agentreminder-aabbccddeeff.local' },
    { id: '112233445566', key: 'cd'.repeat(32), board: 'waveshare-amoled-2.16', wifiHost: 'agentreminder-112233445566.local' },
  ];
  const hub = new Hub({ pairedDevices: devices });
  const [passport, wave] = devices.map(device => {
    const sent = [];
    const usb = new Link('usb', device.id, line => sent.push(JSON.parse(line)), () => {}, hub);
    const ble = board(hub, 'ble', device.id, device.id);
    t.after(() => { usb.close(); ble.link.close(); });
    hub.add(usb);
    const reply = state => {
      const { pairNonce } = sent.at(-1);
      const pairProof = crypto.createHmac('sha256', Buffer.from(device.key, 'hex'))
        .update(`agentreminder-usb-v1:${device.id}:${pairNonce}`).digest('hex');
      hub.onMessage(usb, { t: 'hello', app: 'agentreminder', id: device.id, board: device.board,
        wifi: 1, ble_paired: true, usbPairVersion: 1, pairNonce, multiMac: 1, macCount: 2,
        macState: state, macChallenge: crypto.randomBytes(16).toString('hex'),
        ...(state === 'probe' ? {} : { pairProof }),
        ...(state === 'active' ? { keyChallenge: crypto.randomBytes(16).toString('hex'), hubKeySaved: true } : {}) });
    };
    reply('probe');
    reply('active');
    const status = () => hub.usbSetupStatus(null, new WeakSet()).find(d => d.id === device.id);
    return { usb, ble, sent, status, reply };
  });
  assert.deepEqual(hub.readyLinks(), [passport.ble.link, wave.ble.link]);
  const a = passport.status().keyAttachment, b = wave.status().keyAttachment;
  assert(a && b && a !== b);
  const read = attachment => pairing.transfer(passport.usb, { op: 'read', deviceId: id, attachment }, new EventEmitter());
  assert.equal((await read(b)).error, 'attachment-changed');
  assert(!passport.sent.some(m => m.t === 'hub-key'));
  const pending = read(a);
  const request = passport.sent.at(-1);
  assert.equal(request.t, 'hub-key');
  hub.onMessage(wave.usb, { t: 'hub-key-result', id: request.id, status: 'denied' });
  assert(passport.usb.keyTransfer);
  passport.ble.link.close();
  hub.onMessage(passport.usb, { t: 'mac-changed' });
  passport.reply('standby');
  assert.equal((await pending).error, 'attachment-changed');
  assert(passport.status().standby && !passport.status().keyAttachment);
  assert.equal(wave.status().keyAttachment, b);
  assert(!wave.sent.some(m => m.t.startsWith('hub-key')));
  assert.deepEqual(hub.readyLinks(), [wave.ble.link]);
  wave.ble.link.close();
  assert.deepEqual(hub.readyLinks(), [wave.usb]);
});

test('legacy paired flag alone cannot sync Wi-Fi, and an expired approval cannot enroll a board', async t => {
  const hub = new Hub({ pairedDevices: [{ id, key, wifiHost: 'agentreminder-aabbccddeeff.local' }] });
  const link = new Link('usb', id, () => {}, () => {}, hub);
  t.after(() => link.close());
  hub.add(link);
  hub.onMessage(link, { t: 'hello', app: 'agentreminder', id, wifi: 1, ble_paired: true, board: 'folotoy-passport' });
  assert.equal(hub.usbPaired(link), false);
  assert.equal((await provision(link, { ssid: 'Home', pass: 'test-password' })).error, 'pair-first');
  const pending = hub.requestApproval({ agent: 'setup' }, 10, link, 'cd'.repeat(32));
  assert.equal(hub.resolveFromMenu(pending.id, 'allow'), false);
  assert.equal((await pending.promise).reason, 'timeout');
  hub.onMessage(link, { t: 'decision', id: pending.id, decision: 'allow', ble_paired: true });
  assert.equal(hub.usbPaired(link), false);
  assert.equal(hub.pairings().get(id).key, key);
});

test('USB Wi-Fi sync needs a matching acknowledgement and legacy BLE cannot provision', async t => {
  const hub = new Hub({ pairedDevices: [{ id, key }] });
  const usb = board(hub), ble = board(hub, 'ble', id, id);
  t.after(() => { usb.link.close(); ble.link.close(); });
  const pending = provision(usb.link, { ssid: 'test', pass: 'test-password', t: 'ble-pair', id: 'override' }, 1000);
  const message = usb.sent.at(-1);
  assert.equal(message.bluetooth, false);
  assert.equal(message.t, 'wifi');
  assert.notEqual(message.id, 'override');
  hub.onMessage(ble.link, { t: 'wifi-result', id: message.id, ok: true });
  hub.onMessage(usb.link, { t: 'wifi-result', id: 'wrong-id', ok: true });
  assert.equal(typeof usb.link.wifiResult, 'function');
  hub.onMessage(usb.link, { t: 'wifi-result', id: message.id, ok: true });
  assert.deepEqual(await pending, { ok: true });
  assert.equal(ble.sent.some(m => m.pass), false);
  assert.equal((await provision(ble.link, { ssid: 'test', pass: '' })).ok, false);
  assert.equal((await provision(usb.link, { ssid: 'test', pass: '' }, 5)).error, 'wifi-sync-timeout');
  assert.equal(usb.link.wifiResult, undefined);
});

test('authenticated Wi-Fi is preferred and unplug/reconnect keeps approvals reachable; impostors are rejected', async t => {
  const hub = new Hub({ pairedDevices: [{ id, key, wifiHost: `agentreminder-${id.toLowerCase()}.local`, bluetooth: false }] });
  const usb = board(hub);
  const wireless = board(hub, 'wifi', id, id);
  const plain = board(hub, 'wifi');
  const wrong = board(hub, 'wifi', '112233445566', id);
  t.after(() => { for (const b of [usb, wireless, plain, wrong]) b.link.close(); });
  assert(wrong.link.closed);
  assert.deepEqual(hub.readyLinks(), [wireless.link]);
  const request = hub.requestApproval({ title: 'approve via Wi-Fi' }, 1000);
  assert(wireless.sent.some(m => m.id === request.id));
  assert(!usb.sent.some(m => m.id === request.id));
  wireless.link.close();
  assert.deepEqual(hub.readyLinks(), [usb.link]);
  assert(usb.sent.some(m => m.id === request.id && m.t === 'approval'));
  assert(hub.pending.has(request.id));
  const reconnected = board(hub, 'wifi', id, id);
  t.after(() => reconnected.link.close());
  assert(reconnected.sent.some(m => m.id === request.id && m.t === 'approval'));
  usb.link.close();
  hub.onMessage(reconnected.link, { t: 'decision', id: request.id, decision: 'allow' });
  assert.equal((await request.promise).decision, 'allow');
});

test('USB handshake restores presence without restarting setup or duplicating approvals after sleep', async t => {
  const hub = new Hub({ pairedDevices: [{ id, key }] });
  const usb = board(hub);
  t.after(() => usb.link.close());
  const pending = hub.requestApproval({ title: 'Resume' }, 5000);
  const now = Date.now();
  usb.link.lastSeen = now - 60000;
  hub.heartbeat(now);
  assert.equal(usb.link.closed, false);
  assert.equal(usb.sent.at(-2).t, 'hello');
  assert(usb.sent.at(-2).host);
  assert.equal(usb.sent.at(-1).t, 'ping');
  hub.onMessage(usb.link, usbHello(usb.sent.at(-2).pairNonce));
  hub.heartbeat(now + 15000);
  assert.equal(usb.link.closed, false);
  assert.equal(usb.sent.filter(m => m.t === 'approval').length, 1);
  hub.onMessage(usb.link, { t: 'decision', id: pending.id, decision: 'allow' });
  assert.equal((await pending.promise).decision, 'allow');
});

test('an unresponsive USB link is retired after the recovery probe, and a changed identity is rejected', () => {
  const hub = new Hub({ pairedDevices: [{ id, key }] });
  const first = board(hub);
  const now = Date.now();
  first.link.lastSeen = now - 50000;
  hub.heartbeat(now);
  hub.heartbeat(now + 15000);
  assert.equal(first.link.closeReason, 'heartbeat-timeout');
  const second = board(hub);
  hub.onMessage(second.link, { t: 'hello', app: 'agentreminder', id: '112233445566' });
  assert.equal(second.link.closeReason, 'identity-changed');
  assert.deepEqual(hub.connectedLinks(), []);
});

test('Wi-Fi encrypted frames survive TCP fragmentation and are separate from BLE sessions', { timeout: 5000 }, async t => {
  const sockets = new Set();
  const server = net.createServer(socket => {
    sockets.add(socket); socket.on('close', () => sockets.delete(socket));
    let input = Buffer.alloc(0), tx, rx;
    socket.on('data', bytes => {
      input = Buffer.concat([input, bytes]);
      while (input.length >= 2 && input.length >= input.readUInt16BE() + 2) {
        const size = input.readUInt16BE(), payload = input.subarray(2, size + 2); input = input.subarray(size + 2);
        if (!tx) {
          const nonce = crypto.randomBytes(16);
          tx = cipherStream(Buffer.from(key, 'hex'), 'd2c', payload, nonce, 'wifi');
          rx = cipherStream(Buffer.from(key, 'hex'), 'c2d', payload, nonce, 'wifi');
          socket.write(frame(nonce));
        } else {
          assert.equal(rx.open(payload).toString(), 'hello');
          for (const byte of frame(tx.seal(Buffer.from('审批答复')))) socket.write(Buffer.from([byte]));
        }
      }
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const socket = net.connect(server.address().port, '127.0.0.1');
  t.after(() => { socket.destroy(); for (const s of sockets) s.destroy(); server.close(); });
  const result = new Promise((resolve, reject) => {
    const session = new Session(key, bytes => socket.write(bytes), () => session.send('hello'), bytes => resolve(bytes.toString()), 'wifi');
    socket.once('connect', () => session.start());
    socket.on('error', reject);
    socket.on('data', bytes => { try { session.feed(bytes); } catch (error) { reject(error); } });
  });
  assert.equal(await result, '审批答复');
  const hostNonce = Buffer.alloc(16, 1), deviceNonce = Buffer.alloc(16, 2), root = Buffer.from(key, 'hex');
  const wifi = cipherStream(root, 'c2d', hostNonce, deviceNonce, 'wifi');
  const ble = cipherStream(root, 'c2d', hostNonce, deviceNonce);
  assert.throws(() => ble.open(wifi.seal(Buffer.from('secret'))));
});

test('native SSID probe is used on recent macOS and does not expose the password', async () => {
  const calls = [];
  const result = await currentCredentials(async (file, args) => {
    calls.push({ file, args });
    if (file === '/test/AgentReminder') return JSON.stringify({ ssid: 'native network' });
    assert.equal(file, '/usr/bin/security');
    return 'password with spaces ';
  }, 'darwin', '/test/AgentReminder');
  assert.equal(result.pass, 'password with spaces ');
  assert.deepEqual(calls[0], { file: '/test/AgentReminder', args: ['--wifi-ssid'] });
  assert.equal(calls.length, 2);
});


test('paired Wi-Fi manager connects encrypted TCP to the registered board and delivers approvals', { timeout: 5000 }, async t => {
  const sockets = new Set(), received = [];
  const server = net.createServer(socket => {
    sockets.add(socket); socket.on('close', () => sockets.delete(socket));
    let input = Buffer.alloc(0), tx, rx;
    const send = message => socket.write(frame(tx.seal(Buffer.from(JSON.stringify(message) + '\n'))));
    socket.on('data', bytes => {
      input = Buffer.concat([input, bytes]);
      while (input.length >= 2 && input.length >= input.readUInt16BE() + 2) {
        const size = input.readUInt16BE(), payload = input.subarray(2, size + 2); input = input.subarray(size + 2);
        if (!tx) {
          const nonce = crypto.randomBytes(16);
          tx = cipherStream(Buffer.from(key, 'hex'), 'd2c', payload, nonce, 'wifi');
          rx = cipherStream(Buffer.from(key, 'hex'), 'c2d', payload, nonce, 'wifi');
          socket.write(frame(nonce));
        } else {
          const message = JSON.parse(rx.open(payload)); received.push(message);
          if (message.t === 'hello') send({ t: 'hello', app: 'agentreminder', id, interaction: true });
          if (message.t === 'approval') send({ t: 'decision', id: message.id, decision: 'allow' });
        }
      }
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const hub = new Hub({ pairedDevices: [{ id, key, wifiHost: `agentreminder-${id.toLowerCase()}.local`, bluetooth: false }] });
  const manager = startPairedWifi(hub, Link, () => {}, options => {
    assert.equal(options.host, `agentreminder-${id.toLowerCase()}.local`);
    return net.connect({ host: '127.0.0.1', port: server.address().port });
  });
  t.after(() => { manager.stop(); for (const socket of sockets) socket.destroy(); server.close(); });
  for (let n = 0; !hub.readyLinks().length && n < 100; ++n) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(hub.readyLinks()[0]?.kind, 'wifi');
  const active = hub.readyLinks()[0];
  hub.cfg.pairedDevices[0].wifiAddress = active.name;
  manager.tick();
  assert.equal(hub.readyLinks()[0], active, 'learning the IP must not restart a healthy mDNS session');
  assert.equal((await hub.requestApproval({ title: 'encrypted manager test' }, 1000).promise).decision, 'allow');
  assert(received.some(message => message.t === 'approval'));
  assert(received.every(message => !message.key && !message.pass));
  hub.cfg.pairedDevices = [];
  manager.tick();
  assert.equal(hub.readyLinks().length, 0);
});

test('PEAP provisioning requires a CA, a server certificate pin and compatible firmware', async t => {
  const { execFileSync } = require('node:child_process');
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'agentreminder-eap-ca-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  execFileSync('/usr/bin/openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', path.join(folder, 'key.pem'),
    '-out', path.join(folder, 'ca.pem'), '-days', '1', '-subj', '/CN=AgentReminder Test CA', '-addext', 'basicConstraints=critical,CA:TRUE'], { stdio: 'ignore' });
  const credentials = { ssid: 'enterprise test', auth: 'wpa2-enterprise', unixTime: Math.floor(Date.now() / 1000),
    eap: { method: 'peap-mschapv2', identity: 'test-user', username: 'test-user', password: 'test-secret',
      caPem: fs.readFileSync(path.join(folder, 'ca.pem'), 'utf8'), serverSha256: 'a'.repeat(64) } };
  assert.equal(validCredentials(credentials), true);
  for (const patch of [{ caPem: '' }, { caPem: 'not a certificate' }, { serverSha256: '' }, { method: 'tls' }, { username: '' }, { password: '' }, { identity: 'bad\0identity' }]) {
    assert.equal(validCredentials({ ...credentials, eap: { ...credentials.eap, ...patch } }), false);
  }
  assert.equal(validCredentials({ ...credentials, unixTime: 0 }), false);
  const result = await currentCredentials(async (file, args) => {
    assert.equal(file, '/native/probe'); assert.deepEqual(args, ['--wifi-credentials']); return JSON.stringify(credentials);
  }, 'darwin', { path: '/native/probe', enterprise: true });
  assert.deepEqual(result, credentials);
  await assert.rejects(currentCredentials(async () => JSON.stringify({ error: 'wifi-enterprise-credentials-unavailable' }),
    'darwin', { path: '/native/probe', enterprise: true }), /wifi-enterprise-credentials-unavailable/);
  const hub = new Hub({ pairedDevices: [{ id, key }] });
  const usb = board(hub);
  t.after(() => usb.link.close());
  assert.equal((await provision(usb.link, credentials)).error, 'wifi-firmware-update-required');
  usb.link.info.wifiEnterprise = true;
  const task = provision(usb.link, { ...credentials, t: 'approval', id: 'override', extra: 'must not leak' });
  const message = usb.sent.at(-1);
  assert.equal(message.t, 'wifi');
  assert.equal(message.extra, undefined);
  assert.deepEqual(message.eap, credentials.eap);
  hub.onMessage(usb.link, { t: 'wifi-result', id: message.id, ok: true });
  assert.deepEqual(await task, { ok: true });
});

test('battery heartbeats refresh each transport and clear stale power and unavailable readings', t => {
  for (const kind of ['usb', 'ble', 'wifi']) {
    const hub = new Hub({ pairedDevices: [{ id, key }] });
    const { link, sent } = board(hub, kind, id, kind === 'usb' ? undefined : id);
    t.after(() => link.close());
    const sample = (batteryPercent, batteryPower) => hub.onMessage(link, { t: 'pong', batteryPercent, batteryPower });
    sample(11, 'charging');
    assert.equal(link.info.batteryPower, 'charging');
    sample(12);
    assert.equal(link.info.batteryPercent, 12);
    assert.equal(link.info.batteryPower, undefined);
    sample(0, 'unknown');
    assert.equal(link.info.batteryPercent, 0);
    assert.equal(link.info.batteryPower, undefined);
    for (const invalid of [undefined, -1, 101, 1.5, '50']) {
      sample(100, 'usb-host');
      assert.equal(link.info.batteryPower, 'usb-host');
      sample(invalid, 'charging');
      assert.equal(link.info.batteryPercent, undefined);
      assert.equal(link.info.batteryPower, undefined);
    }
    if (kind === 'usb') {
      hub.heartbeat();
      hub.onMessage(link, { ...usbHello(sent.at(-2).pairNonce), batteryPercent: 35 });
      assert.equal(link.info.batteryPercent, 35);
    }
  }
});

test('legacy Passport reports its model without Wi-Fi enrollment over BLE and USB', t => {
  const hub = new Hub({ usb: { pairedDeviceId: id }, bluetooth: { key } });
  const hello = { t: 'hello', app: 'agentreminder', id, board: 'folotoy-passport',
    fw: '0.3.21', ble: 1, ble_paired: true };
  function connect(kind, info = hello) {
    const link = new Link(kind, id, () => {}, () => {}, hub);
    if (kind === 'ble') link.pairedDeviceId = id;
    t.after(() => link.close());
    hub.add(link);
    hub.onMessage(link, info);
    return link;
  }
  const status = () => hub.passportStatus()[0];
  const ble = connect('ble');
  assert.equal(status().board, hello.board);
  const usb = connect('usb');
  assert.equal(status().transport, 'ble');
  assert.equal(status().usb, true);
  assert.equal(status().board, hello.board);
  assert.equal(status().fw, hello.fw);
  assert.equal(status().wifiSupported, false);
  assert.equal(status().usbUpdateSupported, false);
  assert.equal(status().legacyUpgrade, 'ready');
  assert.equal(hub.usbPaired(usb), false);
  for (const change of [{ fw: '0.3.22' }, { fw: '0.3.20' }, { usbPairVersion: 1 },
    { wifi: 1 }, { board: 'waveshare-amoled-2.16' }, { ble_paired: false }]) {
    const old = usb.info;
    usb.info = { ...old, ...change };
    assert.equal(hub.legacyPassportUpgrade(usb), undefined);
    usb.info = old;
  }
  const extra = connect('usb');
  assert.equal(hub.legacyPassportUpgrade(usb), undefined);
  extra.close();
  usb.info.wifiStatus = { configured: 1 };
  assert.equal(status().wifiSaved, false);
  assert.deepEqual(hub.usbSetupStatus(null, new WeakSet()), [{ id, board: hello.board, fw: hello.fw, phase: 'paired' }]);
  assert.equal(hub.pairings().get(id).wifiHost, undefined);
  ble.close();
  assert.equal(status().legacyUpgrade, 'bluetooth');
  assert.equal(status().board, hello.board);
  connect('ble', { ...hello, board: 'waveshare-amoled-2.16' });
  assert.equal(status().board, 'unknown');
  usb.close();
  assert.equal(status().board, 'waveshare-amoled-2.16');
});

test('menu follows the active link only, clears offline samples and lists legacy pairings', t => {
  const hub = new Hub({ pairedDevices: [{ id, key, wifiHost: 'agentreminder-aabbccddeeff.local' }, { id: 'legacy' }] });
  const usb = board(hub), ble = board(hub, 'ble', id, id);
  t.after(() => [usb, ble].forEach(b => b.link.close()));
  ble.link.info.fw = '0.3.32';
  usb.link.info.fw = 'invalid-version';
  hub.onMessage(usb.link, { t: 'pong', batteryPercent: 17, batteryPower: 'charging' });
  hub.onMessage(ble.link, { t: 'pong', batteryPercent: 22, batteryPower: 'charging' });
  const [active, legacy] = hub.passportStatus();
  assert.equal(active.fw, '0.3.32');
  assert.equal(active.batteryPercent, 22);
  assert.equal(active.batteryPower, 'charging');
  assert.equal(active.usb, true);
  assert.equal(legacy.transport, 'offline');
  assert.equal(legacy.board, 'unknown');
  hub.onMessage(ble.link, { t: 'pong', batteryPercent: 0, batteryPower: 'usb-host' });
  assert.equal(hub.passportStatus()[0].batteryPercent, 0);
  assert.equal(hub.passportStatus()[0].batteryPower, 'usb-host');
  hub.onMessage(ble.link, { t: 'pong', batteryPower: 'usb-host' });
  assert.equal(hub.passportStatus()[0].batteryPercent, undefined);
  assert.equal(hub.passportStatus()[0].batteryPower, 'usb-host');
  hub.onMessage(ble.link, { t: 'pong' });
  assert.equal(hub.passportStatus()[0].batteryPower, undefined);
  assert.equal(hub.passportStatus()[0].batteryPercent, undefined);
  ble.link.close();
  assert.equal(hub.passportStatus()[0].fw, undefined);
  assert.equal(hub.passportStatus()[0].batteryPercent, 17);
  usb.link.close();
  assert.equal(hub.passportStatus()[0].batteryPower, undefined);
  assert.equal(hub.passportStatus()[0].batteryPercent, undefined);
});

test('setup shows USB confirmation, retry and pairing without exporting private handshake fields', t => {
  const hub = new Hub({ pairedDevices: [] });
  const { link } = board(hub);
  t.after(() => link.close());
  const prompted = new WeakSet();
  const status = busy => hub.usbSetupStatus(busy, prompted);
  Object.assign(link.info, { fw: '0.3.33', ssid: 'private' });
  assert.deepEqual(status(), [{ id, board: 'folotoy-passport', fw: '0.3.33', phase: 'waiting' }]);
  prompted.add(link);
  assert.equal(status(link)[0].phase, 'confirm');
  assert.equal(status()[0].phase, 'retry');
  hub.cfg.pairedDevices = [{ id, key }];
  link.verifiedKey = key;
  assert.equal(status(link)[0].phase, 'syncing');
  assert.equal(status()[0].phase, 'paired');
  link.wifiOffer = 'test-offer';
  assert.equal(status()[0].wifiOffer, 'test-offer');
  link.info.wifiStatus = { enabled: false };
  assert.equal(status()[0].wifiOffer, undefined);
  link.info.wifiStatus = { enabled: true };
  assert.equal(status()[0].wifiOffer, undefined);
  link.wifiOffer = 'second-offer';
  link.info.wifiStatus = { service: true };
  assert.equal(status()[0].wifiOffer, undefined);
  link.info.wifiStatus = {};
  assert.equal(status()[0].wifiOffer, undefined);
  link.wifiOffer = 'third-offer';
  link.verifiedKey = 'invalid';
  assert.equal(status()[0].wifiOffer, undefined);
  link.close();
  assert.deepEqual(status(), []);
});

test('USB diagnostics update safe Wi-Fi status and IP without retaining credential fields', t => {
  const hub = new Hub({ pairedDevices: [{ id, key }] });
  const usb = board(hub);
  t.after(() => usb.link.close());
  hub.onMessage(usb.link, { t: 'pong', wifiStatus: { connected: true, auth: 'wpa2-enterprise', reason: 0, ip: '192.0.2.12', password: 'must not retain' } });
  assert.deepEqual(usb.link.info.wifiStatus, { connected: true, auth: 'wpa2-enterprise', reason: 0, pinMatched: false, pinRejected: false, tlsFlags: 0 });
  assert.equal(usb.link.info.ip, '192.0.2.12');
  hub.onMessage(usb.link, { t: 'pong', wifiStatus: { connected: false, reason: 23 } });
  assert.equal(usb.link.info.ip, undefined);
});

test('only authenticated Wi-Fi can update the enrolled service address', t => {
  const addresses = [];
  const hub = new Hub({ pairedDevices: [{ id, key }] }, undefined, undefined, (...value) => addresses.push(value));
  const usb = board(hub);
  const plain = board(hub, 'wifi');
  const authenticated = new Link('wifi', '192.0.2.20', () => {}, () => {}, hub);
  authenticated.pairedDeviceId = id;
  hub.add(authenticated);
  hub.onMessage(authenticated, { t: 'hello', app: 'agentreminder', id });
  t.after(() => { usb.link.close(); plain.link.close(); authenticated.close(); });
  assert.deepEqual(addresses, [[id, '192.0.2.20']]);
});

test('Wi-Fi setup endpoint requires owner authentication and a selected paired USB device', { timeout: 10000 }, async t => {
  const { spawn } = require('node:child_process');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'agentreminder-wifi-settings-'));
  const reserve = net.createServer();
  await new Promise(resolve => reserve.listen(0, '127.0.0.1', resolve));
  const port = reserve.address().port;
  await new Promise(resolve => reserve.close(resolve));
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ httpPort: port, preventIdleSleep: false, usb: { enabled: false }, bluetooth: { enabled: false } }));
  const daemon = spawn(process.execPath, [path.resolve(__dirname, '../agentreminder.js'), 'daemon'], { env: { ...process.env, AGENTREMINDER_HOME: home }, stdio: 'ignore' });
  t.after(() => { daemon.kill(); fs.rmSync(home, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${port}`;
  for (let n = 0; n < 100; ++n) { try { if ((await fetch(base + '/status')).ok) break; } catch (_) {} await new Promise(r => setTimeout(r, 30)); }
  const post = (body, token) => fetch(base + '/wifi/configure', { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { 'X-AgentReminder-Setup': token } : {}) }, body: JSON.stringify(body) });
  assert.equal((await post({})).status, 403);
  const token = fs.readFileSync(path.join(home, 'menu-setup.token'), 'utf8').trim();
  assert.equal((await post({}, token)).status, 400);
  const prepare = (body, owner) => fetch(base + '/wifi/prepare', { method: 'POST', headers: { 'content-type': 'application/json', ...(owner ? { 'X-AgentReminder-Setup': owner } : {}) }, body: JSON.stringify(body) });
  assert.equal((await prepare({ deviceId: id })).status, 403);
  assert.equal((await prepare({ deviceId: id, ssid: 'Home24', allowKeychain: true })).status, 403);
  assert.equal((await prepare({}, token)).status, 400);
  assert.equal((await prepare({ deviceId: id }, token)).status, 409);
  const response = await post({ deviceId: id, config: { ssid: 'test', pass: 'test-password' } }, token);
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, 'paired-usb-required');
});

test('a stalled lookup is bounded and late errors from an old socket cannot close its replacement', { timeout: 5000 }, async t => {
  const { EventEmitter } = require('node:events');
  class StalledSocket extends EventEmitter {
    setNoDelay() {}
    destroy() { this.destroyed = true; } // No close until the replacement is ready.
  }
  const stalled = new StalledSocket(), sockets = new Set();
  const server = net.createServer(socket => {
    sockets.add(socket); socket.on('close', () => sockets.delete(socket));
    let input = Buffer.alloc(0), tx, rx;
    socket.on('data', bytes => {
      input = Buffer.concat([input, bytes]);
      while (input.length >= 2 && input.length >= input.readUInt16BE() + 2) {
        const size = input.readUInt16BE(), payload = input.subarray(2, size + 2); input = input.subarray(size + 2);
        if (!tx) {
          const nonce = crypto.randomBytes(16);
          tx = cipherStream(Buffer.from(key, 'hex'), 'd2c', payload, nonce, 'wifi');
          rx = cipherStream(Buffer.from(key, 'hex'), 'c2d', payload, nonce, 'wifi');
          socket.write(frame(nonce));
        } else {
          const message = JSON.parse(rx.open(payload));
          if (message.t === 'hello') socket.write(frame(tx.seal(Buffer.from(JSON.stringify({ t: 'hello', app: 'agentreminder', id }) + '\n'))));
        }
      }
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const hub = new Hub({ pairedDevices: [{ id, key, wifiHost: `agentreminder-${id.toLowerCase()}.local`, wifiAddress: '192.0.2.30' }] });
  let attempts = 0;
  const manager = startPairedWifi(hub, Link, () => {}, () => ++attempts === 1 ? stalled :
    net.connect({ host: '127.0.0.1', port: server.address().port }), { connectTimeoutMs: 40, retryDelayMs: 10 });
  t.after(() => { manager.stop(); for (const socket of sockets) socket.destroy(); server.close(); });
  for (let n = 0; !hub.readyLinks().length && n < 100; ++n) await new Promise(resolve => setTimeout(resolve, 10));
  assert(stalled.destroyed);
  assert(attempts >= 2);
  assert.equal(hub.readyLinks()[0]?.kind, 'wifi');
  stalled.emit('error', Object.assign(new Error('late lookup result'), { code: 'ENOTFOUND' }));
  stalled.emit('close');
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(attempts, 2);
  assert.equal(hub.readyLinks()[0]?.kind, 'wifi');
});

test('a Wi-Fi-only Passport upgrade preserves enrollment and enables LE even without new credentials', () => {
  const { passportPairing } = require('../agentreminder');
  const old = { id, key, bluetooth: false, wifiHost: 'agentreminder-aabbccddeeff.local',
    wifiSetup: { ssid: 'Saved', auth: 'personal' } };
  const dual = passportPairing(old, { ble: 1 });
  assert.deepEqual(dual, { ...old, bluetooth: true });
  assert.deepEqual(passportPairing(dual, { ble: 0 }), old);
});

test('Passport switches LE → Wi-Fi → USB without duplicate cards or approving on an inactive transport', async t => {
  const hub = new Hub({ pairedDevices: [{ id, key, wifiHost: 'agentreminder-aabbccddeeff.local' }] });
  const usb = board(hub), wifi = board(hub, 'wifi', id, id), ble = board(hub, 'ble', id, id);
  t.after(() => [usb, wifi, ble].forEach(b => b.link.close()));
  assert.deepEqual(hub.readyLinks(), [ble.link]);
  assert.deepEqual(hub.passportStatus([{ id, state: 'connected' }]), [
    { id, transport: 'ble', usb: true, bluetooth: true, bluetoothState: 'connected', wifiSaved: false }]);
  const pending = hub.requestApproval({ title: 'Switch radios' }, 3000);
  const deliveries = () => [ble, wifi, usb].map(b => b.sent.filter(m => m.id === pending.id && m.t === 'approval').length);
  assert.deepEqual(deliveries(), [1, 0, 0]);
  const decision = { t: 'decision', id: pending.id, decision: 'allow' };
  hub.onMessage(wifi.link, decision);
  assert(hub.pending.has(pending.id));
  ble.link.close();
  assert.deepEqual(deliveries(), [1, 1, 0]);
  assert.equal(hub.passportStatus()[0].transport, 'wifi');
  wifi.link.close();
  assert.deepEqual(deliveries(), [1, 1, 1]);
  assert.equal(hub.passportStatus()[0].transport, 'usb');
  hub.onMessage(usb.link, decision);
  assert.equal((await pending.promise).decision, 'allow');
});

test('a sleeping backup is not dialed until LE disconnects and saving it leaves LE enabled', async t => {
  const hub = new Hub({ pairedDevices: [{ id, key, wifiHost: 'agentreminder-aabbccddeeff.local' }] });
  const usb = board(hub), ble = board(hub, 'ble', id, id);
  usb.link.info.ble = 1;
  const sockets = [];
  const manager = startPairedWifi(hub, Link, () => {}, () => {
    const socket = new net.Socket();
    sockets.push(socket);
    return socket;
  });
  t.after(() => { manager.stop(); for (const link of hub.connectedLinks()) link.close(); });
  assert.equal(sockets.length, 0);
  const save = provision(usb.link, { ssid: 'Backup', pass: 'test-password' });
  const command = usb.sent.at(-1);
  assert.equal(command.bluetooth, true);
  hub.onMessage(usb.link, { t: 'wifi-result', id: command.id, ok: true });
  assert((await save).ok);
  ble.link.close(); manager.tick();
  assert.equal(sockets.length, 1);
  board(hub, 'ble', id, id); manager.tick();
  assert(sockets[0].destroyed);
  assert.equal(hub.readyLinks()[0].kind, 'ble');
});

test('board sync requires negotiated authenticated USB or BLE and returns only on the requesting link', async t => {
  const other = { id: '112233445566', key: 'cd'.repeat(32) };
  const hub = new Hub({ pairedDevices: [{ id, key }, other] });
  const usb = board(hub), ble = board(hub, 'ble', id, id), lan = board(hub, 'wifi', id, id);
  const second = board(hub, 'ble', other.id, other.id);
  const links = [usb, ble, lan, second];
  t.after(() => links.forEach(b => b.link.close()));
  assert.equal(usb.sent[0].wifiSync, 1);
  assert.equal(ble.sent[0].wifiSync, 1);
  assert.equal(lan.sent[0].wifiSync, undefined);
  const requests = [];
  hub.onWifiSync = (link, n) => requests.push([link.kind, n]);
  const request = (b, n) => hub.onMessage(b.link, { t: 'wifi-sync', id: n });
  request(usb, 1); // old firmware
  for (const b of links) b.link.info.wifiSync = 1;
  request(usb, 2);
  request(ble, 3); // no session key
  ble.link.verifiedKey = other.key;
  request(ble, 4); // stale session
  ble.link.verifiedKey = key;
  second.link.verifiedKey = other.key;
  request(ble, -1);
  request(ble, 0xffffffff);
  request(lan, 5);
  assert.deepEqual(requests, [['usb', 2], ['ble', 0xffffffff]]);
  const config = { ssid: 'Local', pass: 'test-password' };
  const pending = provision(ble.link, config, 1000);
  const wire = ble.sent.at(-1);
  assert.equal(wire.t, 'wifi');
  assert.equal(wire.pass, config.pass);
  for (const b of [usb, lan, second]) {
    assert(!b.sent.some(msg => msg.pass));
    hub.onMessage(b.link, { t: 'wifi-result', id: wire.id, ok: true });
  }
  assert.equal(typeof ble.link.wifiResult, 'function');
  hub.onMessage(ble.link, { t: 'wifi-result', id: wire.id, ok: true });
  assert.deepEqual(await pending, { ok: true });
  hub.onMessage(ble.link, { t: 'pong', wifiStatus: { configured: true, enabled: false } });
  assert.equal(ble.link.info.wifiStatus.enabled, false);
  ble.link.close();
  lan.link.close();
  hub.onMessage(usb.link, { t: 'pong', bluetooth_enabled: false });
  assert.equal(hub.passportStatus([]).find(b => b.id === id).bluetoothState, 'board-off');
  hub.onMessage(usb.link, { t: 'pong', bluetooth_enabled: true });
  assert.equal(hub.passportStatus([{ id, state: 'scanning' }]).find(b => b.id === id).bluetoothState, 'scanning');
  hub.revokeDevice(id, { pairedDevices: [other] }, new WeakSet());
  request(usb, 6);
  request(ble, 7);
  assert.equal(requests.length, 2);
});

test('independent Wi-Fi remains available with BLE and stops only on explicit Off', t => {
  const hub = new Hub({ pairedDevices: [{ id, key, wifiHost: 'agentreminder-aabbccddeeff.local' }] });
  const ble = board(hub, 'ble', id, id);
  ble.link.info.wifiSync = 1;
  const sockets = [];
  const manager = startPairedWifi(hub, Link, () => {}, () => {
    const socket = new net.Socket();
    sockets.push(socket);
    return socket;
  });
  t.after(() => { manager.stop(); ble.link.close(); });
  assert.equal(sockets.length, 1);
  assert.equal(hub.readyLinks()[0], ble.link);
  hub.onMessage(ble.link, { t: 'pong', wifiStatus: { enabled: false } });
  manager.tick();
  assert(sockets[0].destroyed);
  assert.equal(hub.readyLinks()[0], ble.link);
  hub.onMessage(ble.link, { t: 'pong', wifiStatus: { enabled: true } });
  manager.tick();
  assert.equal(sockets.length, 2);
  ble.link.close();
  manager.tick();
  assert.equal(sockets[1].destroyed, false);
});

test('network verification is negotiated per link and only a matching success marks it saved', async t => {
  const hub = new Hub({ pairedDevices: [{ id, key }] });
  const usb = board(hub), ble = board(hub, 'ble', id, id);
  t.after(() => { usb.link.close(); ble.link.close(); });
  ble.link.verifiedKey = key;
  for (const { link, sent } of [usb, ble]) {
    Object.assign(link.info, { wifiSync: 1, wifiVerify: 1, ble: 1, wifiStatus: { configured: false } });
    // A lost reply leaves the outcome unknown. Never retransmit credentials
    // automatically or let a late success complete a subsequent manual retry.
    const count = sent.length;
    const timeout = await provision(link, { ssid: 'missing', pass: 'test-only' }, 5);
    assert.deepEqual(timeout, { ok: false, error: 'wifi-sync-timeout' });
    assert.equal(sent.length, count + 1);
    const previous = sent.at(-1).id;
    assert.equal(link.wifiResult, undefined);
    for (const error of ['wifi-verify-failed', 'wifi-deferred', 'wifi-sync-in-progress', 'private detail', null]) {
      const pending = provision(link, { ssid: 'fixture', pass: 'test-only' });
      const command = sent.at(-1);
      assert.equal(command.verify, 1);
      assert.notEqual(command.id, previous);
      hub.onMessage(link, { t: 'wifi-result', id: previous, ok: true });
      assert.equal(link.info.wifiStatus.configured, false);
      hub.onMessage(link, { t: 'wifi-result', id: command.id, ok: !error, error });
      assert.deepEqual(await pending, error
        ? { ok: false, error: error === 'private detail' ? 'wifi-save-failed' : error }
        : { ok: true });
      assert.equal(link.info.wifiStatus.configured, !error);
    }
  }
});

test('roaming follows a paired BLE IP and only counts a live authenticated service even when BLE wins', t => {
  const device = { id, key, wifiHost: 'agentreminder-aabbccddeeff.local', wifiAddress: '192.0.2.1' };
  const hub = new Hub({ pairedDevices: [device] });
  const ble = board(hub, 'ble', id, id);
  Object.assign(ble.link.info, { wifiSync: 1, wifiVerify: 1 });
  const pong = ip => hub.onMessage(ble.link, { t: 'pong', wifiStatus: { connected: true, enabled: true,
    configured: true, profiles: 3, checking: false, service: true, ip, ssid: 'redact', pass: 'redact' } });
  pong('192.0.2.2');
  const dialed = [];
  const manager = startPairedWifi(hub, Link, () => {}, ({ host }) => { dialed.push(host); return new net.Socket(); });
  t.after(() => { manager.stop(); ble.link.close(); });
  assert.deepEqual(dialed, ['192.0.2.1']);
  ble.link.verifiedKey = key;
  manager.tick();
  pong('192.0.2.3');
  manager.tick();
  assert.deepEqual(dialed, ['192.0.2.1', '192.0.2.2', '192.0.2.3']);
  assert.equal(device.wifiAddress, '192.0.2.1');
  assert(!JSON.stringify(ble.link.info.wifiStatus).includes('redact'));
  const status = () => hub.passportStatus()[0];
  assert.equal(status().wifiProfiles, 3);
  assert.equal(status().wifiConnected, true);
  assert.equal(status().wifiService, false);
  const lan = board(hub, 'wifi', id, id);
  assert.equal(status().transport, 'ble');
  assert.equal(status().wifiService, true);
  lan.link.lastSeen -= 45000;
  assert.equal(status().wifiService, false);
  lan.link.close();
  assert.equal(status().wifiService, false);
  hub.onMessage(ble.link, { t: 'pong', wifiStatus: { profiles: 99, service: true } });
  assert.equal(status().wifiProfiles, undefined);
});
