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
      reply({ t: 'hello', app: 'agentreminder', id, board: process.env.AGENTREMINDER_TEST_MODEL, fw: '0.3.30', wifi: 1, ble: 1, wifiSync: m.wifiSync,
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
      if (fs.existsSync(root + '/sync')) {
        // The last test notification simulates pressing Sync after pairing.
        if (fs.readFileSync(root + '/sync', 'utf8') === 'usb') {
          reply({ t: 'wifi-sync', id: 17 });
        } else {
          // Simulate the already authenticated transport, with USB still connected.
          const ble = new Link('ble', id, line => {
            const msg = JSON.parse(line);
            const respond = data => queueMicrotask(() => ble.feed(JSON.stringify(data) + '\n'));
            if (msg.t === 'hello') {
              respond({ ...msg, app: 'agentreminder', board: process.env.AGENTREMINDER_TEST_MODEL, id, ble: 1, wifi: 1 });
              respond({ t: 'wifi-sync', id: 17 });
            } else if (msg.t === 'wifi') {
              record('ble-wifi');
              respond({ t: 'wifi-result', id: msg.id, ok: true });
            } else if (msg.t === 'wifi-sync-result') record('ble-' + msg.id + '-' + msg.status);
          }, () => {}, hub);
          ble.verifiedKey = fs.readFileSync(root + '/key', 'utf8');
          ble.pairedDeviceId = id;
          hub.add(ble);
        }
      }
    } else if (m.t === 'wifi-sync-result') {
      record('usb-' + m.id + '-' + m.status);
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
    if (fs.existsSync(root + '/changed')) return { phase: 'ready', currentSSID: 'New24',
      config: { ssid: 'New24', pass: 'test-password' } };
    if (fs.existsSync(root + '/missing')) return { phase: 'credentials-required' };
    return { phase: 'ready', config: { ssid: 'Test24', pass: 'test-password' } };
  },
});
