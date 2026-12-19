// Test-only USB board. Keep the slot table and opaque key across isolated
// daemon processes. Calculate the wire proofs independently of the service.
'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const bluetooth = require('../../bluetooth');
const wifi = require('../../wifi');
const root = process.env.AGENTREMINDER_TEST_BOARD;
const model = process.env.AGENTREMINDER_TEST_MODEL;
const path = name => root + '/' + name;
const read = name => fs.readFileSync(path(name), 'utf8');
const id = 'AABBCCDDEEFF';
const random = () => crypto.randomBytes(16).toString('hex');
const mac = (key, text) => crypto.createHmac('sha256', Buffer.from(key, 'hex')).update(text).digest('hex');
const proof = (key, nonce) => mac(key, 'agentreminder-usb-v1:' + id + ':' + nonce);
const board = JSON.parse(read('board'));
const save = () => fs.writeFileSync(path('board'), JSON.stringify(board));

bluetooth.available = () => true;
bluetooth.startBluetooth = (hub, Link) => {
  let challenge, keyChallenge, active, waiting;
  const reply = msg => queueMicrotask(() => link.feed(JSON.stringify(msg) + '\n'));
  const link = new Link('usb', 'fixture', line => {
    const m = JSON.parse(line);
    if (m.t === 'hello') {
      assert.equal(m.multiMac, 1);
      const hostKey = challenge && m.macChallenge === challenge && board.keys.find(key =>
        mac(key, ['sr-host-v1', id, challenge, m.pairNonce].join(':')) === m.macAuth);
      const state = hostKey ? (board.pinned && board.pinned !== hostKey ? 'standby' : 'active')
        : m.macAuth ? 'unknown' : 'probe';
      active = state === 'active' && hostKey;
      challenge = random();
      if (active) keyChallenge ||= random();
      else keyChallenge = null;
      reply({ t: 'hello', app: 'agentreminder', id, board: model, fw: model === 'folotoy-passport' ? '0.3.58' : '0.3.44',
        ble: 1, wifi: 1, wifiSync: 1, wifiVerify: 1, ble_paired: !!board.keys.length,
        usbPairVersion: 1, pairNonce: m.pairNonce, multiMac: 1, macState: state, macChallenge: challenge,
        macCount: board.keys.length, ...(hostKey ? { pairProof: proof(hostKey, m.pairNonce) } : {}),
        ...(active ? { keyChallenge, hubKeySaved: !!board.envelope } : {}) });
    } else if (m.t === 'ble-pair') {
      assert(!m.reason && m.multiMac === 1 && !active && board.keys.length < 4);
      const hash = mac(m.key, ['sr-pair-v1', id, m.id].join(':'));
      const code = String(parseInt(hash.slice(0, 6), 16) % 1000000).padStart(6, '0');
      fs.appendFileSync(path('codes'), code + '\n');
      waiting = choice => {
        if (choice === 'allow') {
          active = m.key;
          board.keys.push(active);
          save();
          reply({ t: 'decision', id: m.id, decision: 'allow', ble_paired: true, pairProof: proof(active, m.id.replaceAll('-', '')) });
        } else reply({ t: 'decision', id: m.id, decision: 'deny' });
      };
    } else if (m.t === 'wifi') {
      assert(active);
      if (!board.networks.includes(m.ssid)) board.networks.push(m.ssid);
      save();
      reply({ t: 'wifi-result', id: m.id, ok: true });
    } else if (m.t === 'hub-key') {
      assert(active && keyChallenge === m.challenge);
      const context = [id, keyChallenge, m.id, m.op, ''].join(':');
      assert.equal(m.auth, mac(active, 'sr-key-v1:' + context + (m.sealed || '')));
      keyChallenge = undefined;
      const choice = read('choice');
      const status = choice === 'deny' ? 'denied' : 'ok';
      const result = status === 'ok' && m.op === 'read' ? board.envelope : '';
      if (status === 'ok' && m.op !== 'read') {
        assert.equal(!!board.envelope, m.op !== 'save');
        board.envelope = m.sealed;
        save();
      }
      const signature = mac(active, 'sr-key-result-v1:' + context + status + ':' + result);
      reply({ t: 'hub-key-result', id: m.id, status, proof: choice === 'tamper' ? 'f'.repeat(64) : signature, sealed: result });
    }
  }, () => {}, hub);
  hub.add(link);
  setInterval(() => {
    if (waiting) {
      const choice = read('choice');
      if (choice === 'allow' || choice === 'deny') { waiting(choice); waiting = null; }
    }
    if (fs.existsSync(path('switch'))) {
      board.pinned = read('switch');
      fs.unlinkSync(path('switch'));
      save();
      reply({ t: 'mac-changed' });
    }
  }, 25).unref();
  return { tick() {}, states: () => [], status: () => 'disabled' };
};
wifi.startPairedWifi = () => ({ tick() {} });
wifi.createSetupProfiles = () => ({
  clear() {}, remember() {},
  prepare() { return { phase: 'ready', config: { ssid: process.env.TEST_SITE, pass: 'test-password' } }; },
});
