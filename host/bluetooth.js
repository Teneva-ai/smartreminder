'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const { spawn } = require('node:child_process');

const helper = path.join(__dirname, 'bluetooth', 'agentreminder-bluetooth');
const nonceSize = 16, tagSize = 16, maxMessage = 16384;

function available() {
  if (process.platform !== 'darwin') return false;
  try { fs.accessSync(helper, fs.constants.X_OK); return true; } catch (_) { return false; }
}

function frame(payload) {
  const header = Buffer.alloc(2);
  header.writeUInt16BE(payload.length);
  return Buffer.concat([header, payload]);
}

function cipherStream(root, direction, hostNonce, deviceNonce, transport = 'ble') {
  const key = crypto.createHmac('sha256', root).update(`agentreminder-${transport}-v1:${direction}:`)
    .update(hostNonce).update(deviceNonce).digest();
  let counter = 0n;
  const nextNonce = () => {
    const nonce = Buffer.alloc(12);
    nonce.writeBigUInt64BE(counter++, 4);
    return nonce;
  };
  return {
    seal(message) {
      const cipher = crypto.createCipheriv('aes-256-gcm', key, nextNonce());
      return Buffer.concat([cipher.update(message), cipher.final(), cipher.getAuthTag()]);
    },
    open(message) {
      const cipher = crypto.createDecipheriv('aes-256-gcm', key, nextNonce());
      cipher.setAuthTag(message.subarray(-tagSize));
      return Buffer.concat([cipher.update(message.subarray(0, -tagSize)), cipher.final()]);
    },
  };
}

class Session {
  constructor(key, write, onChallenge, onMessage, transport = 'ble') {
    this.transport = transport;
    this.key = Buffer.from(key, 'hex');
    this.write = write;
    this.onChallenge = onChallenge;
    this.onMessage = onMessage;
    this.hostNonce = crypto.randomBytes(nonceSize);
    this.input = Buffer.alloc(0);
  }
  start() { this.write(frame(this.hostNonce)); }
  send(line) {
    const message = Buffer.from(line);
    if (message.length > maxMessage) throw new Error('BLE message too large');
    this.write(frame(this.tx.seal(message)));
  }
  feed(chunk) {
    this.input = Buffer.concat([this.input, chunk]);
    while (this.input.length >= 2) {
      const size = this.input.readUInt16BE();
      if (this.rx ? size <= tagSize || size > maxMessage + tagSize : size !== nonceSize) {
        throw new Error('Invalid BLE frame');
      }
      if (this.input.length < size + 2) return;
      const payload = this.input.subarray(2, size + 2);
      this.input = this.input.subarray(size + 2);
      if (this.rx) this.onMessage(this.rx.open(payload));
      else {
        this.tx = cipherStream(this.key, 'c2d', this.hostNonce, payload, this.transport);
        this.rx = cipherStream(this.key, 'd2c', this.hostNonce, payload, this.transport);
        this.onChallenge();
      }
    }
  }
}

function retryDelay(state, wasReady, receivedChallenge = false) {
  if (['bluetooth-permission', 'bluetooth-unavailable'].includes(state)) return 15000;
  // A previously authenticated link can retry on the next hub tick. If that
  // launch fails before authentication, restore the normal failure backoff.
  if (wasReady) return 0;
  // A board pinned to another Mac still advertises the same service. Give
  // its selected central time to connect after we failed authentication.
  if (receivedChallenge) return 12000;
  return state === 'helper-failed' ? 15000 : 1000;
}

function bluetoothDevice(id, key, hub, Link, log) {
  let active, retryAt = 0, state = 'scanning';
  const update = next => { if (state !== next) { state = next; log('bluetooth', id, state); } };
  const tick = () => {
    if (active || Date.now() < retryAt) return;

    const child = spawn(helper, [id], { stdio: ['pipe', 'pipe', 'pipe'] });
    let link, started = false, authTimer, stopped = false;
    const stop = () => {
      if (stopped) return;
      stopped = true;
      clearTimeout(authTimer);
      link?.close();
      child.kill();
    };
    active = { stop };
    const session = new Session(key, bytes => child.stdin.write(bytes), () => {
      link = new Link('ble', id, line => session.send(line), stop, hub);
      link.pairedDeviceId = id;
      link.verifiedKey = key;
      hub.add(link);
    }, line => {
      link.feed(line);
      if (link.ready) { clearTimeout(authTimer); update('connected'); }
    });
    readline.createInterface({ input: child.stderr }).on('line', (line) => {
      if (stopped || !/^[a-z-]{1,40}$/.test(line)) return;
      if (line === 'ready' && !started) {
        started = true;
        update('authenticating');
        authTimer = setTimeout(() => { update('authentication-timeout'); stop(); }, 5500);
        session.start();
      } else update(line);
    });
    child.stdout.on('data', bytes => {
      if (!started || stopped) return;
      try { session.feed(bytes); } catch (_) { update('authentication-failed'); stop(); }
    });
    child.stdin.on('error', stop);
    child.on('error', () => { update('helper-failed'); stop(); });
    child.on('close', (code, signal) => {
      if (!stopped) {
        if (signal) update('helper-failed');
        else if (!code || state === 'connected') update('disconnected');
      }
      stop();
      active = null;
      retryAt = Date.now() + retryDelay(state, link?.ready, !!link);
    });
  };
  return { key, tick, stop: () => active?.stop(), status: () => state };
}

function startBluetooth(hub, Link, log) {
  const enabled = hub.cfg.bluetooth.enabled;
  if (!enabled || !available()) {
    return { tick() {}, status: () => enabled ? 'unavailable' : 'disabled', states: () => [] };
  }
  const devices = new Map();
  const tick = () => {
    const pairings = hub.wirelessPairings();
    for (const [id, device] of devices) {
      if (pairings.get(id)?.key === device.key && pairings.get(id)?.bluetooth !== false) continue;
      device.stop();
      devices.delete(id);
    }
    for (const { id, key } of pairings.values()) {
      if (!key || pairings.get(id).bluetooth === false || !/^[0-9a-f]{12}$/i.test(id)) continue;
      if (!devices.has(id)) devices.set(id, bluetoothDevice(id, key, hub, Link, log));
      devices.get(id).tick();
    }
  };
  const states = () => [...devices].map(([id, device]) => ({ id, state: device.status() }));
  tick();
  setInterval(tick, 1000).unref();
  return {
    tick,
    states,
    status: () => {
      const current = states();
      return current.some(device => device.state === 'connected') ? 'connected' : current[0]?.state || 'unpaired';
    },
  };
}

module.exports = { available, startBluetooth, Session, cipherStream, frame, retryDelay };
