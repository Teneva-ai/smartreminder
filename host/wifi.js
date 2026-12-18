'use strict';

const { execFile } = require('node:child_process');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Session } = require('./bluetooth');

const run = (file, args, interactive = false) => new Promise((resolve, reject) => {
  execFile(file, args, { encoding: 'utf8', timeout: interactive ? 120000 : 30000, killSignal: 'SIGKILL', maxBuffer: 65536 }, (error, stdout) => {
    if (error) reject(new Error(error.killed || error.signal === 'SIGKILL' ? 'wifi-read-timeout' : 'wifi-information-unavailable'));
    else resolve(stdout.replace(/\r?\n$/, ''));
  });
});

function boundedText(value, minimum, maximum) {
  return typeof value === 'string' && !value.includes('\0') && Buffer.byteLength(value) >= minimum && Buffer.byteLength(value) <= maximum;
}

function validCredentials(value) {
  if (!value || !boundedText(value.ssid, 1, 32) || (value.country !== undefined && !/^[A-Z]{2}$/.test(value.country))) return false;
  if (value.auth === 'wpa2-enterprise') {
    const eap = value.eap;
    if (!eap || eap.method !== 'peap-mschapv2' || !boundedText(eap.identity, 1, 127) ||
        !boundedText(eap.username, 1, 127) || !boundedText(eap.password, 1, 512) ||
        !boundedText(eap.caPem, 1, 4096) || !/^[a-f0-9]{64}$/.test(eap.serverSha256 || '') ||
        !Number.isSafeInteger(value.unixTime) || value.unixTime < 1704067200 || value.unixTime > 4102444800) return false;
    try { return new crypto.X509Certificate(eap.caPem).ca; } catch (_) { return false; }
  }
  return (!value.auth || value.auth === 'personal') && boundedText(value.pass, 0, 64) &&
    (value.pass === '' || (Buffer.byteLength(value.pass) >= 8 && Buffer.byteLength(value.pass) <= 63) || /^[a-f0-9]{64}$/i.test(value.pass));
}

function wireCredentials(value) {
  const region = value.country ? { country: value.country } : {};
  if (value.auth !== 'wpa2-enterprise') return { ssid: value.ssid, pass: value.pass, ...region };
  const { method, identity, username, password, caPem, serverSha256 } = value.eap;
  return { ssid: value.ssid, auth: value.auth, unixTime: value.unixTime, ...region,
    eap: { method, identity, username, password, caPem, serverSha256 } };
}

// Never include command output/errors in logs: security returns the password on stdout.
function networkProbe() {
  const state = process.env.AGENTREMINDER_HOME || path.join(os.homedir(), '.agentreminder');
  for (const app of [path.join(state, 'app', 'AgentReminder.app'), path.join(os.homedir(), 'Applications', 'AgentReminder.app')]) {
    try {
      if (fs.readFileSync(path.join(app, 'Contents', 'Info.plist'), 'utf8').includes('AgentReminderSupportsWifi')) {
        const executable = path.join(app, 'Contents', 'MacOS', 'AgentReminder');
        return fs.readFileSync(path.join(app, 'Contents', 'Info.plist'), 'utf8').includes('AgentReminderSupportsEnterpriseWifi')
          ? { path: executable, enterprise: true } : executable;
      }
    } catch (_) { /* CLI-only installation */ }
  }
}

async function currentCredentials(execute = run, platform = process.platform, probe = networkProbe(), options = {}) {
  if (platform !== 'darwin') throw new Error('wifi-auto-sync-macos-only');
  let ssid;
  if (probe) {
    if (probe.enterprise) {
      if (options.ssid !== undefined && !boundedText(options.ssid, 1, 32)) throw new Error('invalid-wifi-ssid');
      const args = ['--wifi-credentials', ...(options.ssid ? ['--wifi-target', options.ssid] : [])];
      const result = JSON.parse(await execute(probe.path, args, true));
      if (result.error) throw new Error(/^wifi-[a-z-]{1,80}$/.test(result.error) ? result.error : 'wifi-information-unavailable');
      if (!validCredentials(result)) throw new Error('invalid-wifi-credentials');
      return wireCredentials(result);
    }
    try { ssid = JSON.parse(await execute(probe, ['--wifi-ssid'])).ssid; }
    catch (_) { /* Try the CLI path on older systems. */ }
  }
  if (!ssid) {
    const ports = await execute('/usr/sbin/networksetup', ['-listallhardwareports']);
    const interfaces = [...ports.matchAll(/Hardware Port: (?:Wi-Fi|AirPort)\r?\nDevice: (\w+)/g)].map(match => match[1]);
    for (const iface of interfaces) {
      const network = await execute('/usr/sbin/networksetup', ['-getairportnetwork', iface]);
      const name = network.match(/(?:Current Wi-Fi Network|Current AirPort Network): (.+)/)?.[1];
      if (name && !/redacted|<hidden>/i.test(name)) { ssid = name; break; }
    }
  }
  if (typeof ssid !== 'string' || !ssid || Buffer.byteLength(ssid) > 32 || ssid.includes('\0')) throw new Error('wifi-network-unavailable');
  let pass;
  try { pass = await execute('/usr/bin/security', ['find-generic-password', '-D', 'AirPort network password', '-a', ssid, '-w']); }
  catch (_) { throw new Error('wifi-password-unavailable'); }
  const credentials = { ssid, pass };
  if (!validCredentials(credentials)) throw new Error('wifi-information-unavailable');
  return credentials;
}

function verifiedBle(link) {
  return link.kind === 'ble' && link.ready && !link.closed && link.info?.wifiSync === 1 &&
    !!link.verifiedKey && !!link.pairedDeviceId && link.info.id === link.pairedDeviceId;
}

function pairedBle(link, device) {
  return verifiedBle(link) && link.pairedDeviceId === device?.id && link.verifiedKey === device.key;
}

function provision(link, credentials, timeout) {
  const verify = link.info?.wifiVerify === 1;
  // Older boards answer as soon as NVS is written. A verifying board needs
  // up to 20 s for association, DHCP and a stable address, plus transport.
  timeout ??= verify ? 26000 : 12000;
  if (link.info?.usbPairVerified === false) return Promise.resolve({ ok: false, error: 'pair-first' });
  if (!validCredentials(credentials)) return Promise.resolve({ ok: false, error: 'invalid-wifi-credentials' });
  if ((link.kind !== 'usb' && !verifiedBle(link)) || link.closed || !link.ready || link.info.wifi !== 1) {
    return Promise.resolve({ ok: false, error: 'wifi-requires-compatible-usb' });
  }
  if (credentials.auth === 'wpa2-enterprise' && link.info.wifiEnterprise !== true) return Promise.resolve({ ok: false, error: 'wifi-firmware-update-required' });
  if (link.wifiResult) return Promise.resolve({ ok: false, error: 'wifi-sync-in-progress' });
  return new Promise(resolve => {
    const id = crypto.randomUUID();
    const timer = setTimeout(() => finish({ ok: false, error: 'wifi-sync-timeout' }), timeout);
    const finish = result => {
      clearTimeout(timer);
      delete link.wifiResult;
      resolve(result);
    };
    link.wifiResult = result => {
      if (result.id !== id) return;
      if (result.ok === true && link.info.ble === 1) link.info.wifiStatus = { ...link.info.wifiStatus, configured: true };
      const error = verify && ['wifi-verify-failed', 'wifi-deferred', 'wifi-sync-in-progress'].includes(result.error)
        ? result.error : 'wifi-save-failed';
      finish(result.ok === true ? { ok: true } : { ok: false, error });
    };
    link.send({ t: 'wifi', id, ...(verify ? { verify: 1 } : {}), ...wireCredentials(credentials), bluetooth: link.info.ble === 1 });
  });
}

function startPairedWifi(hub, Link, log, connectSocket = options => net.connect(options), options = {}) {
  const connections = new Map();
  function tick() {
    const paired = hub.wirelessPairings();
    // Older firmware puts Wi-Fi to sleep on BLE authentication. New
    // firmware reports the independent switch over either paired link.
    // readyLinks still selects a single delivery path for each board.
    const sleeping = new Set();
    for (const link of hub.connectedLinks()) {
      const { id, wifiStatus, wifiSync } = link.info || {};
      if (link.kind === 'ble' && link.pairedDeviceId === id) {
        if (wifiSync !== 1 || wifiStatus?.enabled === false) sleeping.add(id);
      } else if (link.kind === 'usb' && link.info?.usbPairVerified && wifiStatus?.enabled === false) {
        sleeping.add(id);
      }
    }
    const preferred = device => {
      // A paired board can change LANs while Bluetooth remains the preferred
      // delivery path. Treat a fresh address as a dial hint only. Saving it
      // still requires an authenticated Wi-Fi hello from the same board.
      const live = hub.connectedLinks().filter(link => link.info.id === device.id &&
        (hub.usbPaired(link, device) || pairedBle(link, device)) &&
        link.info.wifiStatus?.connected !== false && net.isIPv4(link.info.ip || '') &&
        !/^(?:0|127|169\.254)\./.test(link.info.ip) && parseInt(link.info.ip, 10) < 224)
        .sort((a, b) => b.lastSeen - a.lastSeen)[0];
      return live?.info.ip || device.wifiAddress || connections.get(device.id)?.target || device.wifiHost;
    };
    for (const [id, active] of connections) {
      const device = paired.get(id);
      // The first authenticated hello can save an IP while this socket was
      // opened via mDNS. Use the new address only when reconnecting.
      if (!sleeping.has(id) && device?.wifiHost && device.key === active.key &&
          (active.connected() || preferred(device) === active.target)) continue;
      active.stop();
      connections.delete(id);
    }
    for (const device of paired.values()) {
      if (!device.key || !device.wifiHost || sleeping.has(device.id) || connections.has(device.id)) continue;
      let socket, currentLink, timer, deadline, stopped = false;
      const target = preferred(device);
      const endpoints = [...new Set([target, device.wifiHost])];
      let attempt = 0, failures = 0;
      const active = { target, host: target, key: device.key,
        connected: () => currentLink?.ready && !currentLink.closed, stop() {
        stopped = true; clearTimeout(timer); clearTimeout(deadline); currentLink?.close(); socket?.destroy();
      } };
      connections.set(device.id, active);
      const connect = () => {
        if (stopped) return;
        let session, link, authenticated = false, finished = false;
        const sock = socket = connectSocket({ host: active.host, port: 47322, family: 4 });
        sock.setNoDelay(true);
        // A late close from an expired lookup must not clear the next attempt's
        // deadline. Schedule the retry even if destroy never emits close.
        const close = reason => {
          if (finished) return;
          finished = true;
          clearTimeout(deadline);
          sock.destroy();
          link?.close(reason);
          if (currentLink === link) currentLink = undefined;
          if (!stopped) {
            if (authenticated) {
              failures = 0;
              log('wifi disconnected', device.id, reason);
            } else if (++failures <= 2 || failures % 12 === 0) {
              log('wifi retry', device.id, net.isIPv4(active.host) ? 'ip' : 'hostname', reason, failures);
            }
            attempt = authenticated ? 0 : (attempt + 1) % endpoints.length;
            active.host = endpoints[attempt];
            timer = setTimeout(connect, options.retryDelayMs ?? 5000).unref();
          }
        };
        deadline = setTimeout(() => close('connection-timeout'), options.connectTimeoutMs ?? 6000).unref();
        sock.on('error', error => close(error.code || 'socket-error'));
        sock.once('close', () => close('peer-closed'));
        sock.once('connect', () => {
          if (finished || stopped) return;
          session = new Session(device.key, bytes => sock.write(bytes), () => {
            link = currentLink = new Link('wifi', net.isIPv4(sock.remoteAddress || '') ? sock.remoteAddress : active.host,
              line => session.send(line), () => close(link.closeReason || 'link-closed'), hub);
            link.pairedDeviceId = device.id;
            hub.add(link);
          }, bytes => {
            link?.feed(bytes);
            if (link?.ready && !authenticated) {
              authenticated = true; clearTimeout(deadline);
              // Application heartbeats run every 15s. A short kernel keepalive
              // can be dropped by enterprise APs and time out a healthy session.
              sock.setKeepAlive(true, 30000);
            }
          }, 'wifi');
          session.start();
        });
        sock.on('data', bytes => {
          if (finished || stopped || sock.destroyed) return;
          try { session.feed(bytes); } catch (_) { log('wifi authentication failed', device.id); close('invalid-frame'); }
        });
      };
      connect();
    }
  }
  tick();
  const interval = setInterval(tick, 3000).unref();
  return { tick, stop() { clearInterval(interval); for (const active of connections.values()) active.stop(); connections.clear(); } };
}

module.exports = { pairedBle, currentCredentials, validCredentials, provision, startPairedWifi };

function setupMetadata(config) {
  if (!validCredentials(config)) return null;
  return { ssid: config.ssid, auth: config.auth === 'wpa2-enterprise' ? config.auth : 'personal',
    ...(config.country ? { country: config.country } : {}),
    ...(config.auth === 'wpa2-enterprise' ? { trust: { method: config.eap.method, caPem: config.eap.caPem, serverSha256: config.eap.serverSha256 } }
      : { open: config.pass === '' }) };
}

function validTrust(value) {
  if (!value || value.method !== 'peap-mschapv2' || !boundedText(value.caPem, 1, 4096) || !/^[a-f0-9]{64}$/.test(value.serverSha256 || '')) return false;
  try { return new crypto.X509Certificate(value.caPem).ca; } catch (_) { return false; }
}

function setupProfile(native = {}, stored = {}, cached = {}) {
  const ssid = boundedText(native.ssid, 1, 32) ? native.ssid : boundedText(stored.ssid, 1, 32) ? stored.ssid : '';
  const known = cached.ssid === ssid ? cached : {};
  const previous = stored.ssid === ssid ? stored : {};
  const auth = native.auth || (native.security ? 'personal' : known.auth || previous.auth || 'personal');
  const config = { ssid, ...(native.country || previous.country ? { country: native.country || previous.country } : {}) };
  const missing = [];
  if (!ssid) missing.push('network');
  let trustSource;
  if (auth === 'wpa2-enterprise') {
    const trust = native.trustVerified === true && validTrust(native.eap) ? native.eap :
      validTrust(known.eap) ? known.eap : validTrust(previous.trust) ? previous.trust : {};
    trustSource = trust === native.eap ? 'mac' : trust === known.eap || trust === previous.trust ? 'service' : 'pending';
    const account = native.eap || {};
    const username = boundedText(account.username, 1, 127) ? account.username : known.eap?.username || '';
    const password = boundedText(account.password, 1, 512) ? account.password : known.eap?.password || '';
    config.auth = auth; config.unixTime = Math.floor(Date.now() / 1000);
    config.eap = { method: 'peap-mschapv2', username, password,
      identity: account.identity || known.eap?.identity || username, caPem: trust.caPem || '', serverSha256: trust.serverSha256 || '' };
    if (!username) missing.push('username');
    if (!password) missing.push('password');
    if (!validTrust(trust)) missing.push('certificate');
  } else {
    // Only the current scan can establish that an empty password is intentional.
    // Older clients persisted open=true even for failed, empty password reads.
    const open = native.security === 'open';
    config.pass = open ? '' : native.passwordKnown === true ? native.pass || '' : known.pass || '';
    if (!open && !config.pass) missing.push('password');
  }
  let phase = missing.length ? 'credentials-required' : 'ready';
  if (missing.includes('network')) phase = 'choose-network';
  else if (missing.includes('certificate')) phase = native.phase === 'certificate-pending' ? native.phase : 'login-required';
  if (['unsupported-auth', 'choose-network', 'certificate-invalid'].includes(native.phase)) phase = native.phase;
  if (native.phase === 'permissions-required' && missing.length) phase = native.phase;
  if (['network-not-found', 'unsupported-band', 'read-timeout', 'read-failed', 'wifi-unavailable'].includes(native.phase)) phase = native.phase;
  return { config, phase, missing, trustSource,
    source: Object.keys(known).length ? 'service' : 'mac',
    currentSSID: typeof native.currentSSID === 'string' ? native.currentSSID : '', currentChannel: native.currentChannel || 0,
    networks: Array.isArray(native.networks) ? native.networks.filter(n => boundedText(n.name, 1, 32) && Number.isInteger(n.channel) && n.channel >= 1 && n.channel <= 14)
      .map(n => ({ name: n.name, channel: n.channel, enterprise: n.enterprise === true })) : [] };
}

async function readSetupProfile(options = {}, execute = run, probe = networkProbe()) {
  if (!probe?.enterprise) return { phase: 'read-failed', ssid: options.ssid || '' };
  const interactive = options.allowKeychain === true && !!options.ssid;
  const result = JSON.parse(await execute(probe.path, ['--wifi-form-profile',
    ...(options.preferCurrent && !options.ssid ? ['--wifi-prefer-current'] : []),
    ...(options.currentOnly ? ['--wifi-current-only'] : []),
    ...(options.ssid ? ['--wifi-target', options.ssid] : []),
    ...(interactive ? ['--wifi-allow-keychain'] : [])], interactive));
  return result;
}

function createSetupProfiles(read = readSetupProfile, authorize = currentCredentials) {
  // Secrets stay in bounded, expiring process memory. Persistent metadata excludes accounts/passwords.
  const profiles = new Map(), pending = new Map();
  const lifetime = 20 * 60 * 1000;
  function remember(id, config) {
    if (!validCredentials(config)) return;
    profiles.set(id, { config: wireCredentials(config), expires: Date.now() + lifetime });
    if (profiles.size > 32) profiles.delete(profiles.keys().next().value);
  }
  async function prepare(id, options = {}, stored = {}) {
    const entry = profiles.get(id);
    if (entry && entry.expires < Date.now()) profiles.delete(id);
    const cached = profiles.get(id)?.config || {};
    // Empty target means follow the current Mac network, never the last saved network.
    const ssid = options.ssid || '';
    if (ssid && !options.currentOnly && !options.refresh && cached.ssid === ssid && cached.pass !== '' && validCredentials(cached)) return setupProfile({}, { ...stored, ssid }, cached);
    const allowKeychain = options.allowKeychain === true && !!ssid && !options.fresh;
    const currentOnly = allowKeychain && options.currentOnly === true;
    const key = id + '\0' + ssid + (allowKeychain ? '\0keychain' : '') +
      (currentOnly ? '\0current' : '') + (options.fresh ? '\0' + crypto.randomUUID() : '');
    if (pending.has(key)) return pending.get(key);
    const task = (async () => {
      let native;
      // Follow the Mac across bands during pairing, explicit sync or a visible form.
      // A routine attachment must never switch the board to another band.
      const lookup = { ssid };
      if (!ssid && (!options.fresh || options.preferCurrent)) lookup.preferCurrent = true;
      if (currentOnly) lookup.currentOnly = true;
      if (allowKeychain) lookup.allowKeychain = true;
      try { native = await read(lookup); }
      catch (error) { native = { ssid, phase: error.message === 'wifi-read-timeout' ? 'read-timeout' : 'read-failed' }; }
      if (currentOnly && (native.currentSSID !== ssid || native.ssid !== ssid || native.security !== 'personal')) {
        // Do not reuse any loaded secrets if association changed during consent.
        return setupProfile({ phase: 'choose-network' });
      }
      if (ssid && native.ssid && native.ssid !== ssid) native = { ssid, phase: 'network-not-found' };
      const selectedSSID = native.ssid || ssid;
      // Older firmware resets its radio even for unchanged credentials.
      // Only a fresh association check and a live authenticated link can skip it.
      if (options.fresh && selectedSSID && selectedSSID === native.currentSSID &&
          selectedSSID === stored.ssid && options.alreadyConnected?.()) {
        return { phase: 'already-connected' };
      }
      const scoped = stored.ssid === selectedSSID ? stored : { ssid: selectedSSID };
      let result = setupProfile(native, scoped, cached);
      // A USB attachment may request normal Keychain consent once. Background
      // refreshes never prompt. Recheck the Mac association in the native helper.
      if (options.fresh && !options.silent && native.security === 'personal' && result.phase === 'credentials-required' &&
          result.missing.includes('password')) {
        try {
          const approved = await authorize();
          if (approved.ssid === selectedSSID && approved.pass && validCredentials(approved)) {
            result = setupProfile({ ...native, pass: approved.pass, passwordKnown: true }, scoped);
          }
        } catch (_) { /* The form can collect the missing password. */ }
      }
      if (result.phase === 'ready' && validCredentials(result.config) && pending.get(key) === task) remember(id, result.config);
      return result;
    })();
    pending.set(key, task);
    try { return await task; } finally { if (pending.get(key) === task) pending.delete(key); }
  }
  async function confirmedOpen(ssid) {
    try {
      const result = await read({ ssid });
      return result.ssid === ssid && result.security === 'open' && !result.phase;
    } catch (_) { return false; }
  }
  function clear(id) {
    profiles.delete(id);
    // Late lookups from a previous enrollment must not refill the cache.
    for (const key of pending.keys()) if (key.startsWith(id + '\0')) pending.delete(key);
  }
  return { remember, prepare, confirmedOpen, clear };
}

Object.assign(module.exports, { setupMetadata, setupProfile, createSetupProfiles });

// One fresh check per USB attachment. Replugging creates a new Link and retries;
// a cancelled/failed attempt does not nag every daemon tick.
function createUsbSetup({ prepare, send = provision, saved, needsInput, current = () => true, connected = () => false }) {
  const attempts = new WeakMap(), finished = new WeakSet();
  function sync(link, device, source = 'attach') {
    const retry = source !== 'attach';
    const explicit = source === 'pair' || source === 'board';
    if (link.info?.usbPairVerified === false) return Promise.resolve({ ok: false, error: 'pair-first' });
    if (retry && finished.has(link)) { attempts.delete(link); finished.delete(link); }
    if (attempts.has(link)) return attempts.get(link);
    if ((link.kind !== 'usb' && !pairedBle(link, device)) || link.closed || !link.ready || link.info.wifi !== 1 || !device?.key) {
      return Promise.resolve({ ok: false, error: 'paired-usb-required' });
    }
    const task = (async () => {
      try {
        // A routine reattach must not supersede a queued manual sync or
        // interrupt a working Wi-Fi service on another saved network.
        const attach = source === 'attach' && link.kind === 'usb';
        const suggest = attach && link.info.usbPairVerified === true && link.info.wifiSync === 1;
        const unavailable = () => link.info.wifiStatus?.checking || link.info.wifiStatus?.service ||
          link.info.wifiStatus?.enabled === false;
        const skipAttach = () => attach && (((link.info.wifiVerify === 1 || suggest) && unavailable()) ||
          (suggest && (link.info.usbPairVerified !== true || connected(device.id))));
        if (skipAttach()) return { ok: true, unchanged: true };
        const result = await prepare(device.id, { refresh: true, fresh: true, preferCurrent: explicit || suggest,
          silent: suggest || source === 'board' || link.info.ble === 1,
          alreadyConnected: () => !explicit && (!retry || link.info.ble === 1) && connected(device.id) }, device.wifiSetup || {});
        if (link.closed || !current(link, device)) return { ok: false, error: 'device-disconnected' };
        if (result.phase === 'already-connected' || skipAttach()) return { ok: true, unchanged: true };
        // An established pairing is not consent to copy a different network.
        // Keep the offer on this USB link only, never include SSIDs or secrets.
        if (suggest && result.currentSSID && result.currentSSID !== device.wifiSetup?.ssid) {
          link.wifiOffer = crypto.randomUUID();
          return { ok: true, unchanged: true };
        }
        if (result.phase !== 'ready' || !validCredentials(result.config)) {
          needsInput(device.id, result.phase);
          return { ok: false, error: result.phase };
        }
        const ack = await send(link, result.config);
        if (link.closed || !current(link, device)) return { ok: false, error: 'device-disconnected' };
        if (ack.ok) saved(device.id, result.config);
        else if (ack.error !== 'wifi-deferred' && ack.error !== 'wifi-sync-in-progress') needsInput(device.id, ack.error);
        return ack;
      } catch (_) {
        if (!link.closed && current(link, device)) needsInput(device.id, 'read-timeout');
        return { ok: false, error: 'wifi-information-unavailable' };
      }
    })();
    attempts.set(link, task);
    task.finally(() => finished.add(link));
    return task;
  }
  return { sync };
}
module.exports.createUsbSetup = createUsbSetup;
