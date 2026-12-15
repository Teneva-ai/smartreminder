// Preloaded only in a test daemon. Keep the simulated board across Mac restarts.
'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const bluetooth = require('../../bluetooth');
const wifi = require('../../wifi');
const root = process.env.AGENTREMINDER_TEST_BOARD;
const id = 'AABBCCDDEEFF';
const record = event => fs.appendFileSync(root + '/events', event + '\n');
function proof(key, nonce) {
  return crypto.createHmac('sha256', Buffer.from(key, 'hex'))
    .update(`agentreminder-usb-v1:${id}:${nonce}`).digest('hex');
}

bluetooth.available = () => true;
bluetooth.startBluetooth = (hub, Link) => {
  const link = new Link('usb', 'fixture', line => {
    const m = JSON.parse(line);
    const reply = data => queueMicrotask(() => link.feed(JSON.stringify(data) + '\n'));
    if (m.t === 'hello') {
      const key = fs.readFileSync(root + '/key', 'utf8');
      reply({ t: 'hello', app: 'agentreminder', id, board: process.env.AGENTREMINDER_TEST_MODEL, fw: '0.3.30', wifi: 1, ble: 1,
        ble_paired: true, usbPairVersion: 1, pairNonce: m.pairNonce, pairProof: proof(key, m.pairNonce) });
    } else if (m.t === 'ble-pair') {
      record(m.reason);
      const decision = fs.readFileSync(root + '/choice', 'utf8');
      if (decision === 'deny') return reply({ t: 'decision', id: m.id, decision });
      if (decision === 'allow') fs.writeFileSync(root + '/key', m.key);
      reply({ t: 'decision', id: m.id, decision: 'allow', ble_paired: true,
        pairProof: decision === 'allow' ? proof(m.key, m.id.replaceAll('-', '')) : '0'.repeat(64) });
    } else if (m.t === 'notify') {
      record('notify');
    } else if (m.t === 'wifi') {
      record('wifi');
      reply({ t: 'wifi-result', id: m.id, ok: true });
    }
  }, () => {}, hub);
  hub.add(link);
  return { tick() {}, states: () => [], status: () => 'disabled' };
};
wifi.startPairedWifi = () => ({ tick() {} });
wifi.createSetupProfiles = () => ({
  clear() { record('clear'); }, remember() {},
  prepare(_id, _options, stored) {
    record(stored.ssid || 'fresh');
    return { phase: 'ready', config: { ssid: 'Test24', pass: 'test-password' } };
  },
});
