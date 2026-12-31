#!/usr/bin/env node
/*
 * SmartReminder host and CLI
 *   - the hook entry point called by supported agents   (`hook ...`)
 *   - the background daemon that talks to the ESP32-S3           (`daemon`)
 *   - a small CLI                                                 (`status`, `test`, `wifi`, `install` ...)
 *
 * Device transports:
 *   USB  : /dev/cu.usbmodem* (macOS) or /dev/ttyACM* (Linux), newline-delimited JSON
 *   BLE  : authenticated macOS connection to a board enrolled over USB
 *   Wi-Fi: authenticated TCP connection to the paired device on port 47322
 * See docs/protocol.md.
 */
'use strict';

const { spawn, execFile, execFileSync } = require('child_process');
const { isDeepStrictEqual, promisify } = require('node:util');
const hookProcess = process.argv[2] === 'hook' && (require.main === module ||
  (module.parent === require.main && require.main?.filename === __dirname + '/agentreminder.js'));
const hookAgent = hookProcess && arg(process.argv.slice(3), 'agent', 'agent');
const hostQuery = ['/usr/sbin/scutil', ['--get', 'LocalHostName'],
  { encoding: 'utf8', timeout: 300, stdio: ['ignore', 'pipe', 'ignore'] }];
// Overlap the same Mac name lookup with loading the hook and reading stdin.
// Keep its exact value for forwarded hosts and grouping, without a disk cache.
const pendingHost = hookProcess && process.platform === 'darwin' &&
  promisify(execFile)(...hostQuery).then(({ stdout }) => stdout.trim(), () => '');

const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const http = require('http');
const tty = require('tty');
const { StringDecoder } = require('string_decoder');
const crypto = require('crypto');
// A short-lived Hook never constructs a Hub. A cold start launches a separate
// daemon process, which loads the full transport stack as usual.
const { bluetooth, pairing, wifi, tailnet, workbuddy, voice } = hookProcess ? {} : {
  bluetooth: require('./bluetooth'),
  pairing: require('./device-pairing'),
  wifi: require('./wifi'),
  tailnet: require('./tailnet'),
  workbuddy: require('./workbuddy'),
  voice: require('./codex-voice'),
};
const antigravity = !hookProcess || hookAgent === 'antigravity' ? require('./antigravity') : null;
const { deliverNotice } = require('./event-model');
const codexHooks = hookProcess ? null : require('./codex-hooks');
const { MacHelper, createSleepPrevention } = hookProcess ? {} : require('./mac-helper');
const { DesktopInbox, desktopInboxVersion, validDays, detailLimit: desktopDetailLimit } = require('./desktop-inbox');
const { validAttempt } = hookProcess ? {} : require('./voice-history');

const VERSION = '0.6.20';
const SERVICE_NAME = 'smartreminderd';
const WAVE_BOARD = 'waveshare-amoled-2.16';
const PASSPORT_BOARD = 'folotoy-passport';
const HOME_DIR = require('./launchers').stateDirectory();
if (HOME_DIR !== path.join(os.homedir(), '.agentreminder')) process.env.AGENTREMINDER_HOME = HOME_DIR;

function serviceLanguage() {
  if (['zh', 'en'].includes(process.env.AGENTREMINDER_LANG)) return process.env.AGENTREMINDER_LANG;
  return installedLanguage();
}

function installedLanguage() {
  try {
    if (fs.readFileSync(path.join(HOME_DIR, 'app/language'), 'utf8').trim() === 'zh') return 'zh';
  } catch { /* New installs and standalone CLI use English. */ }
  return 'en';
}

function localize(english, chinese) {
  return serviceLanguage() === 'zh' ? chinese : english;
}

const CONFIG_PATH = path.join(HOME_DIR, 'config.json');
const LOG_PATH = path.join(HOME_DIR, 'daemon.log');
const { agents: INTEGRATION_AGENTS, createAdapter, requiredHooks, namedHooks, noticeHooks, hookGroups } = require('./agent-adapters');
const AGENT_CONFIG_ENV = { codex: 'CODEX_HOME', claude: 'CLAUDE_CONFIG_DIR' };
const WORKBUDDY_DIR = path.join(os.homedir(), '.workbuddy');
const INBOX_HANDOFF_PATH = path.join(HOME_DIR, 'inbox-upgrade.json');
const DEVICE_NOTIFICATION_LIMIT = 20;
const DEVICE_HISTORY_LIMIT = 10;
const BLE_NOTIFICATION_REPLAY_INTERVAL_MS = 100;

const DEFAULT_CONFIG = {
  httpPort: 47321,              // daemon <-> hook (127.0.0.1 only)
  approvalTimeoutSec: 300,      // after this the agent falls back to its own prompt
  preventIdleSleep: true,
  usb: { enabled: true, patterns: ['^cu\\.usbmodem', '^ttyACM'] },
  bluetooth: { enabled: true },
  wifi: { enabled: false, hosts: ['agentreminder.local'], port: 47322 },
  notify: { stop: true, idle: true },
};

function loadConfig() {
  let user = {};
  try { user = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')); } catch (_) { /* defaults */ }
  return {
    ...DEFAULT_CONFIG, ...user,
    usb: { ...DEFAULT_CONFIG.usb, ...(user.usb || {}) },
    bluetooth: { ...DEFAULT_CONFIG.bluetooth, ...(user.bluetooth || {}) },
    wifi: { ...DEFAULT_CONFIG.wifi, ...(user.wifi || {}) },
    notify: { ...DEFAULT_CONFIG.notify, ...(user.notify || {}) },
  };
}

const validDeviceId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);

function registeredDevices(cfg) {
  const devices = new Map();
  const add = (id, key, device = {}) => {
    if (!validDeviceId(id)) return;
    devices.set(id, { id, key: /^[0-9a-f]{64}$/.test(key || '') ? key : null,
      ...(device.wifiHost === `agentreminder-${id.toLowerCase()}.local` ? { wifiHost: device.wifiHost } : {}),
      ...([WAVE_BOARD, PASSPORT_BOARD].includes(device.board) ? { board: device.board } : {}),
      ...(device.bluetooth === false ? { bluetooth: false } : {}),
      ...(net.isIPv4(device.wifiAddress || '') ? { wifiAddress: device.wifiAddress } : {}),
      ...(device.wifiSetup && typeof device.wifiSetup.ssid === 'string' ? { wifiSetup: device.wifiSetup } : {}) });
  };
  add(cfg.usb?.pairedDeviceId, cfg.bluetooth?.key);
  if (Array.isArray(cfg.pairedDevices)) {
    for (const device of cfg.pairedDevices) add(device?.id, device?.key, device);
  }
  return devices;
}

// 0.3.22/23 stored bluetooth:false for all Wi-Fi boards. A new USB
// handshake tells us which firmware is actually installed, in either direction.
function passportPairing(device, info) {
  return { ...device, ...(info.board === WAVE_BOARD ? { board: WAVE_BOARD } : {}), wifiHost: `agentreminder-${device.id.toLowerCase()}.local`, bluetooth: info.ble === 1 };
}

function validUsbProof(key, id, nonce, proof) {
  if (!key || typeof proof !== 'string' || !/^[0-9a-f]{64}$/.test(proof) ||
      !/^[0-9a-f]{32}$/.test(nonce || '') || !/^[0-9a-f]{12}$/i.test(id)) return false;
  const expected = crypto.createHmac('sha256', Buffer.from(key, 'hex'))
    .update(`agentreminder-usb-v1:${id}:${nonce}`).digest();
  return crypto.timingSafeEqual(expected, Buffer.from(proof, 'hex'));
}

function helloFor(link) {
  const hello = { t: 'hello', host: hostName, v: VERSION, notificationDismissals: true, notificationHistory: DEVICE_HISTORY_LIMIT, voiceSessions: 1 };
  if (link.kind === 'usb' || link.kind === 'ble') hello.wifiSync = 1;
  if (link.kind === 'usb') {
    link.pairNonce = crypto.randomBytes(16).toString('hex');
    hello.pairNonce = link.pairNonce;
    pairing.hostProof(link, hello);
  }
  return hello;
}

function ensureHome() { fs.mkdirSync(HOME_DIR, { recursive: true, mode: 0o700 }); }

function firmwareUpdateActive() {
  return processActive(path.join(HOME_DIR, 'firmware-update.pid'));
}

function processActive(file) {
  let pid;
  try { pid = Number(fs.readFileSync(file, 'utf8')); }
  catch (_) { return false; }
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; }
  catch (error) { return error.code === 'EPERM'; }
}

function log(...args) {
  const line = `[${new Date().toISOString()}] ${args.map(a => typeof a === 'string' ? a : JSON.stringify(a)).join(' ')}\n`;
  if (process.env.AGENTREMINDER_FOREGROUND) process.stderr.write(line);
  try { ensureHome(); fs.appendFileSync(LOG_PATH, line); } catch (_) { /* ignore */ }
}

const clip = (s, n) => {
  s = String(s ?? '');
  return s.length > n ? s.slice(0, n - 1).replace(/[\ud800-\udbff]$/, '') + '…' : s;
};
function inboxCard(payload, limit = 500) {
  const { id, title, detail, reason, host, project, conversation, receivedTime, kind } = payload;
  return { id, title: clip(title, 180) || 'SmartReminder',
    detail: clip(payload.t === 'approval' ? reason || detail : detail || reason, limit),
    host: clip(host, 120), project: clip(project, 120), conversation: clip(conversation, 180),
    receivedTime: clip(receivedTime, 24), kind: clip(kind, 24) };
}
function notificationOrder(a, b) {
  return (a.ts ?? 0) - (b.ts ?? 0) || (a.sequence ?? 0) - (b.sequence ?? 0);
}
function sameNotificationGroup(candidate, note) {
  if (candidate.host !== note.host || candidate.project !== note.project) return false;
  if (candidate.sessionId && note.sessionId) return candidate.sessionId === note.sessionId;
  return Boolean(note.conversation) && !["未命名对话", "Untitled chat"].includes(note.conversation) &&
    candidate.conversation === note.conversation;
}
function interactionChoices({ choices }) {
  return Array.isArray(choices) && choices.length === 2 && choices.every(choice => typeof choice === 'string')
    ? choices : undefined;
}
function cardTime(ts) {
  const date = new Date(ts);
  const two = n => String(n).padStart(2, '0');
  return `${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
}
let hostName = (() => {
  if (process.platform === 'darwin' && !hookProcess) {
    try {
      const name = execFileSync(...hostQuery).trim();
      if (name) return clip(name, 100);
    } catch (_) { /* use the system hostname */ }
  }
  return clip(os.hostname(), 100);
})();

/* ------------------------------------------------------------------ */
/* Device link: one NDJSON duplex (serial port or TCP socket)          */
/* ------------------------------------------------------------------ */

class Link {
  constructor(kind, name, writeFn, closeFn, hub, onClosed) {
    this.kind = kind; this.name = name; this.write = writeFn; this.closeFn = closeFn;
    this.hub = hub; this.onClosed = onClosed || (() => {});
    this.decoder = new StringDecoder('utf8');
    this.buf = ''; this.ready = false; this.info = null; this.closed = false;
  }
  feed(chunk) {
    this.buf += this.decoder.write(Buffer.from(chunk));
    let i;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).trim();
      this.buf = this.buf.slice(i + 1);
      if (!line || line[0] !== '{') continue;          // ignore boot logs etc.
      let msg; try { msg = JSON.parse(line); } catch (_) { continue; }
      this.hub.onMessage(this, msg);
    }
    if (this.buf.length > 65536) this.buf = '';
  }
  send(obj) {
    if (this.closed) return;
    try { this.write(JSON.stringify(obj) + '\n'); } catch (e) { log('write fail', this.name, e.message); this.close(); }
  }
  close(reason) {
    if (this.closed) return;
    this.closed = true;
    this.closeReason = reason;
    try { this.closeFn(); } catch (_) { /* ignore */ }
    this.hub.onClose(this);
    this.onClosed(this);
  }
}

// Each firmware report is a full sample. An omitted field clears the
// previous reading, e.g. when charging stops or the gauge is unavailable.
function updateBattery(info, { batteryPercent, batteryPower }) {
  delete info.batteryPercent;
  delete info.batteryPower;
  if (batteryPercent === undefined && batteryPower === 'usb-host') {
    info.batteryPower = batteryPower;
    return;
  }
  if (!Number.isInteger(batteryPercent) || batteryPercent < 0 || batteryPercent > 100) return;
  info.batteryPercent = batteryPercent;
  if (batteryPower === 'charging' || batteryPower === 'usb-host') info.batteryPower = batteryPower;
}

function validFirmwareVersion(value) {
  return typeof value === 'string' && /^\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(value);
}

class Hub {
  constructor(cfg, relayDismissals = () => {}, menuAvailable = () => false, onDeviceAddress = () => {}) {
    this.cfg = cfg;
    this.voice = new voice.VoiceReplies(this);
    this.links = new Set();
    this.pending = new Map();   // id -> { payload, resolve, timer }
    this.notificationSequence = 0;
    this.notifications = new Map();
    this.deviceMessages = new Map(); // Last ten IDs, sharing read state with any matching menu entries.
    this.textAttempts = new Set();
    this.dismissedNotifications = new Set();
    this.relayDismissals = relayDismissals;
    this.menuAvailable = menuAvailable;
    this.onDeviceAddress = onDeviceAddress;
  }
  connectedLinks() { return [...this.links].filter(l => l.ready); }
  pairings() { return registeredDevices(this.cfg); }
  revokeDevice(id, saved, prompted) {
    // Apply the committed registry before closing links so no fallback transport
    // can replay a pending approval to the removed board.
    this.cfg.pairedDevices = saved.pairedDevices;
    this.cfg.usb = { ...DEFAULT_CONFIG.usb, ...saved.usb };
    this.cfg.bluetooth = { ...DEFAULT_CONFIG.bluetooth, ...saved.bluetooth };
    for (const link of [...this.links]) {
      if (link.info?.id !== id && link.pairedDeviceId !== id) continue;
      this.voice.clear(link);
      clearTimeout(link.notificationReplay);
      if (link.ready) {
        for (const [request, item] of this.pending) {
          if (!item.target) link.send({ t: 'cancel', id: request, why: 'unpaired' });
        }
      }
      if (link.kind === 'usb') {
        // Keep the USB port available for an explicit retry in the guide.
        prompted.add(link);
        pairing.resetTransfer(link);
        link.verifiedKey = undefined;
        link.pairNonce = undefined;
        link.info.usbPairVerified = false;
        delete link.wifiOffer;
      } else link.close('unpaired');
    }
    this.cancelUnreachableApprovals('device-disconnected');
  }
  wirelessPairings() {
    const devices = this.pairings();
    const links = this.connectedLinks();
    // A verified mismatch makes repeated radio handshakes futile. Keep the
    // enrollment for USB retry, and never evict an authenticated wireless peer.
    for (const link of links) {
      if (link.kind !== 'usb' || link.info.usbPairVersion !== 1 || link.info.usbPairVerified !== false) continue;
      const id = link.info.id;
      if (!links.some(other => other.pairedDeviceId === id)) devices.delete(id);
    }
    return devices;
  }
  usbPaired(link, device = this.pairings().get(link.info?.id)) {
    return link.kind === 'usb' && link.ready && !link.closed && !!device?.key &&
      link.info.id === device.id && link.verifiedKey === device.key;
  }
  activeWifiOffer(link, device) {
    if (!link?.wifiOffer) return;
    const radio = link.info.wifiStatus;
    const links = this.connectedLinks();
    if (!this.usbPaired(link, device) || radio?.enabled === false || radio?.service ||
        links.some(other => other.kind === 'wifi' && other.pairedDeviceId === device.id &&
          other.info.id === device.id && Date.now() - other.lastSeen < 40000)) {
      delete link.wifiOffer;
      return;
    }
    if (radio?.checking || links.filter(other => other.kind === 'usb' && other.info.id === device.id).length !== 1) return;
    return link.wifiOffer;
  }
  readyLinks() {
    const paired = this.pairings();
    if (this.cfg.usb?.autoPair && !paired.size) return [];
    const links = this.connectedLinks().filter(link => {
      const pairing = paired.get(link.info.id);
      if (link.kind === 'usb' && (link.info.wifi === 1 || pairing?.wifiHost)) {
        return this.usbPaired(link, pairing);
      }
      if (link.kind === 'ble' || (link.kind === 'wifi' && link.pairedDeviceId)) return !!pairing && link.pairedDeviceId === pairing.id;
      return !paired.size || (link.kind === 'usb' && !!pairing);
    });
    // Both dual-radio boards receive one copy per device,
    // and only an authenticated wireless connection can displace USB.
    const best = new Map();
    const priority = { ble: 3, wifi: 2, usb: 1 };
    for (const link of links) {
      const id = link.info.id;
      if (!paired.get(id)?.wifiHost) continue;
      if (link.kind === 'ble' && paired.get(id).bluetooth === false) continue;
      if (!best.has(id) || priority[link.kind] > priority[best.get(id).kind]) best.set(id, link);
    }
    return links.filter(link => !paired.get(link.info.id)?.wifiHost || best.get(link.info.id) === link);
  }
  // Pre-Wi-Fi Passport firmware cannot sign a USB challenge. Only the
  // migration path may use a live authenticated BLE link plus a ROM ID check.
  legacyPassportUpgrade(usb) {
    const info = usb?.info;
    const device = this.pairings().get(info?.id);
    if (!device?.key || device.wifiHost || (device.board && device.board !== PASSPORT_BOARD) ||
        usb.kind !== 'usb' || !usb.ready || usb.closed || info.board !== PASSPORT_BOARD ||
        info.usbPairVersion !== undefined || info.wifi === 1 || info.ble_paired !== true ||
        !/^0\.3\.([0-9]|1[0-9]|2[01])$/.test(info.fw)) return undefined;
    const links = this.connectedLinks();
    if (links.filter(link => link.kind === 'usb').length !== 1) return undefined;
    const ble = links.find(link => link.kind === 'ble' && !link.closed && link.pairedDeviceId === info.id);
    if (!ble || device.bluetooth === false) return 'bluetooth';
    if (ble.info.id === info.id && ble.info.board === info.board && ble.info.fw === info.fw) return 'ready';
  }
  passportStatus(bluetoothStates = []) {
    const ready = this.readyLinks();
    const connected = this.connectedLinks();
    return [...this.pairings().values()].map(device => {
      const matching = ready.filter(link => link.info.id === device.id);
      const active = matching[0];
      const attached = connected.filter(link => link.kind === 'usb' && link.info.id === device.id);
      const usb = attached[0];
      // Pre-Wi-Fi Passports identify themselves in hello without a saved wifiHost.
      // Keep the implicit Passport model for Wi-Fi pairings, but fail closed on conflicts.
      const models = new Set([device.board, usb?.info.board, ...matching.map(link => link.info.board)].filter(Boolean));
      let board;
      if (attached.length > 1 || models.size > 1) board = 'unknown';
      else if (models.has(WAVE_BOARD)) board = WAVE_BOARD;
      else if (models.has(PASSPORT_BOARD)) board = device.wifiHost ? undefined : PASSPORT_BOARD;
      else if (models.size || !device.wifiHost) board = 'unknown';
      const configured = [usb, active].map(link => link?.info.wifiStatus?.configured)
        .find(value => typeof value === 'boolean');
      const radio = (usb && this.usbPaired(usb, device) ? usb : active)?.info.wifiStatus;
      const wifiService = connected.some(link => link.kind === 'wifi' && link.pairedDeviceId === device.id &&
        link.info.id === device.id && Date.now() - link.lastSeen < 40000);
      const battery = {};
      if (active) updateBattery(battery, active.info);
      const legacyUpgrade = board === PASSPORT_BOARD && usb && this.legacyPassportUpgrade(usb);
      return { id: device.id, ...(board ? { board } : {}),
        ...(legacyUpgrade ? { legacyUpgrade } : {}),
        transport: active?.kind || 'offline', usb: !!usb, ...battery,
        ...(usb?.standby ? { macStandby: true } : {}),
        ...(usb && !this.usbPaired(usb, device) ? { usbUpdateSupported: false } : {}),
        ...((usb ? usb.info.wifi !== 1 : active && !device.wifiHost && active.info.wifi !== 1)
          ? { wifiSupported: false } : {}),
        ...(validFirmwareVersion(active?.info.fw) ? { fw: active.info.fw } : {}),
        ...(usb && (device.wifiHost || usb.info.wifi === 1) && !this.usbPaired(usb, device)
          ? { needsPairing: true } : {}),
        bluetooth: !!device.key && device.bluetooth !== false,
        bluetoothState: active?.info.bluetooth_enabled === false ? 'board-off' :
          bluetoothStates.find(state => state.id === device.id)?.state || 'unavailable',
        ...(Number.isInteger(radio?.profiles) && radio.profiles >= 0 && radio.profiles <= 4 ? {
          wifiProfiles: radio.profiles, wifiService: radio.connected === true && wifiService,
          wifiConnected: radio.connected === true, wifiEnabled: radio.enabled === true,
          wifiChecking: radio.checking === true } : {}),
        wifiSaved: configured ?? !!device.wifiSetup };
    });
  }
  usbSetupStatus(busy, prompted) {
    const devices = this.pairings();
    return this.connectedLinks().filter(l => l.kind === 'usb' && validDeviceId(l.info.id)).map(link => {
      const { id, board, fw } = link.info;
      const paired = devices.has(id) && (!(link.info.wifi === 1 || devices.get(id).wifiHost) || this.usbPaired(link, devices.get(id)));
      const wifiOffer = this.activeWifiOffer(link, devices.get(id));
      return { id, board: [WAVE_BOARD, PASSPORT_BOARD].includes(board) ? board : 'unknown',
        ...(validFirmwareVersion(fw) ? { fw } : {}),
        ...(wifiOffer ? { wifiOffer } : {}),
        ...(link.info.multiMac === 1 ? {
          macCount: link.info.macCount,
          ...(link.standby ? { standby: true } : {}),
          ...(busy === link && link.pairCode ? { pairCode: link.pairCode } : {}),
          ...(paired && link.keySession && !link.keyTransfer ?
            { keyAttachment: link.keySession.token, hubKeySaved: link.keySession.saved } : {}),
        } : {}),
        phase: paired ? (busy === link ? 'syncing' : 'paired') :
          busy === link ? 'confirm' : prompted.has(link) || (link.suppressAuto && !link.standby) ? 'retry' : 'waiting' };
    });
  }
  broadcast(obj) { for (const l of this.readyLinks()) l.send(obj); }
  canChoose(link) {
    return link.info.questionPicker === 1 && this.supportsHistory(link);
  }
  canSpeak(link, pending) {
    return pending?.question?.voice === true && this.cfg.codexVoiceReplies === true &&
      this.canChoose(link) && this.voice.sessions(link) && link.info.voiceStream === 1 &&
      this.requestLinks(pending.payload).includes(link);
  }
  sendRequest(link, pending, timeout = pending.payload.timeout) {
    const { payload, question } = pending;
    if (!question?.options.length || !this.canChoose(link)) return link.send({ ...payload, timeout });
    // Legacy devices see the numbered list. Only the authenticated picker gets indices.
    const voice = this.canSpeak(link, pending);
    link.send({ ...payload, timeout, reason: question.title, questionOptions: question.options,
      ...(voice ? { voiceReply: true, voiceStream: 1 } : {}) });
  }
  answerQuestion(pending, link, answer) {
    if (!this.canChoose(link) || !this.requestLinks(pending.payload).includes(link)) return false;
    if (answer.audio && !this.canSpeak(link, pending)) return false;
    return this.finishQuestion(pending, answer.audio ? { audio: answer.audio } : { index: answer.index });
  }
  finishQuestion(pending, answer) {
    if (!pending?.question || pending.target || pending.deadline <= Date.now()) return false;
    const { id } = pending.payload;
    if (this.pending.get(id) !== pending) return false;
    if (answer.text !== undefined) {
      if (!pending.question.text || !voice.validText(answer.text)) return false;
    } else if (!answer.audio && (!Number.isInteger(answer.index) ||
               answer.index < 0 || answer.index >= pending.question.options.length)) return false;
    this.pending.delete(id);
    clearTimeout(pending.timer);
    if (!pending.question.desktopOnly) {
      for (const device of this.readyLinks()) {
        if (device.voice?.note === pending.payload) this.voice.clear(device);
        device.send({ t: 'resolved', id, decision: 'answered' });
      }
    }
    pending.resolve(answer);
    return true;
  }
  requestLinks(payload) {
    if (this.pending.get(payload.id)?.question?.desktopOnly) return [];
    return this.readyLinks().filter(link => !payload.interaction || link.info.interaction === true);
  }

  heartbeat(now = Date.now()) {
    for (const link of this.connectedLinks()) {
      if (link.kind === 'usb') {
        // A sleeping Mac can miss the board's 40s deadline with the USB port
        // still open. A ping alone cannot restore the board's host label.
        if (now - link.lastSeen > 40000) {
          if (link.usbProbeAt && now - link.usbProbeAt >= 10000) {
            link.close('heartbeat-timeout');
            continue;
          }
          link.usbProbeAt = now;
        }
        link.send(helloFor(link));
      } else if (now - link.lastSeen > 40000) {
        link.close('heartbeat-timeout');
        continue;
      }
      link.send({ t: 'ping', ts: now });
    }
  }

  add(link) {
    this.links.add(link);
    log('link open', link.kind, link.name);
    const hello = helloFor(link);
    link.helloRetry = setInterval(() => link.send(hello), 500);
    // A port that never answers hello is not our device.
    link.helloTimer = setTimeout(() => { if (!link.ready) { log('no hello from', link.name); link.close(); } }, 6000);
    link.send(hello);
  }
  onClose(link) {
    pairing.resetTransfer(link);
    this.voice.clear(link);
    clearTimeout(link.helloTimer);
    clearInterval(link.helloRetry);
    clearTimeout(link.notificationReplay);
    const wasPreferred = link.ready && this.readyLinks().includes(link);
    this.links.delete(link);
    log('link closed', link.kind, link.name, link.closeReason || 'closed');
    for (const [id, pending] of this.pending) {
      if (pending.target === link) this.cancel(id, 'device-disconnected');
    }
    if (wasPreferred && link.pairedDeviceId && this.pairings().get(link.pairedDeviceId)?.wifiHost) {
      for (const pending of this.pending.values()) {
        const timeout = Math.ceil((pending.deadline - Date.now()) / 1000);
        if (pending.target || timeout <= 0) continue;
        for (const fallback of this.requestLinks(pending.payload)) {
          if (fallback.info.id === link.info.id) this.sendRequest(fallback, pending, timeout);
        }
      }
    }
    this.cancelUnreachableApprovals('device-disconnected');
  }
  cancelUnreachableApprovals(reason) {
    if (!this.pending.size || this.menuAvailable()) return;
    for (const [id, pending] of this.pending) {
      if (!pending.target && !this.requestLinks(pending.payload).length) this.cancel(id, reason);
    }
  }
  onMessage(link, msg) {
    if (!msg || typeof msg !== 'object' || link.closed) return;
    link.lastSeen = Date.now();
    link.usbProbeAt = undefined;
    switch (msg.t) {
      case 'mac-changed':
        if (link.kind === 'usb' && link.ready && link.info.multiMac === 1) {
          link.suppressAuto = true;
          link.verifiedKey = undefined;
          link.info.usbPairVerified = false;
          delete link.wifiOffer;
          this.voice.clear(link);
          pairing.resetTransfer(link);
          link.send(helloFor(link));
        }
        break;
      case 'hub-key-result':
        if (link.kind === 'usb') link.keyTransfer?.receive(msg);
        break;
      case 'hello': {
        const wasVerified = !!link.verifiedKey && !link.newEnrollment;
        if (msg.app !== 'agentreminder') return;
        if ((link.kind === 'ble' || (link.kind === 'wifi' && link.pairedDeviceId)) && msg.id !== link.pairedDeviceId) { link.close(); return; }
        if (link.kind === 'usb') {
          if (link.ready && msg.id !== link.info.id) { link.close('identity-changed'); return; }
          const { pairProof, pairNonce, macChallenge, macAuth, keyChallenge, hubKeySaved, sealed,
            auth, key, proof, pairCode, keyAttachment, ...info } = msg;
          msg = info; // Keep authentication data out of status, inbox and logs.
          if (msg.usbPairVersion === 1 || link.info?.usbPairVersion === 1 || link.macProbeAttempts) {
            // A delayed duplicate hello must not revoke a later enrollment.
            if (!link.pairNonce || pairNonce !== link.pairNonce) return;
            const device = this.pairings().get(msg.id);
            link.pairNonce = undefined;
            const multi = msg.multiMac === 1 && msg.usbPairVersion === 1 && msg.wifi === 1 &&
              /^[a-f0-9]{12}$/i.test(msg.id) && [PASSPORT_BOARD, WAVE_BOARD].includes(msg.board) &&
              Number.isInteger(msg.macCount) && msg.macCount >= 0 && msg.macCount <= 4 && pairing.challenge(macChallenge);
            if (msg.multiMac === 1 && !multi) { link.close('invalid-mac-handshake'); return; }
            const previous = link.macProbe;
            if (link.macProbeAttempts && (!multi || previous.id !== msg.id || previous.board !== msg.board)) {
              link.close('identity-changed');
              return;
            }
            link.macProbe = multi ? { id: msg.id, board: msg.board, nonce: macChallenge } : undefined;
            if (multi && msg.macState === 'probe' && device?.key) {
              // During boot two queued discovery hellos can rotate the board's
              // challenge before the first proof arrives. Retry once, with a
              // fresh challenge and host nonce, while keeping USB unverified.
              if (link.macProbeAttempts && (link.macProbeAttempts >= 2 || previous.nonce === macChallenge)) {
                link.close('stale-mac-challenge');
                return;
              }
              // The board may have rebooted while retaining its serial port.
              link.verifiedKey = undefined;
              if (link.ready) link.info.usbPairVerified = false;
              delete link.wifiOffer;
              pairing.resetTransfer(link);
              this.voice.clear(link);
              link.macProbeAttempts = (link.macProbeAttempts || 0) + 1;
              clearInterval(link.helloRetry);
              link.send(helloFor(link));
              return;
            }
            link.macProbeAttempts = 0;
            delete link.newEnrollment;
            const proved = msg.ble_paired && msg.usbPairVersion === 1 && pairNonce &&
              validUsbProof(device?.key, msg.id, pairNonce, pairProof);
            link.standby = !!(multi && proved && msg.macState === 'standby');
            link.verifiedKey = proved && (!multi || msg.macState === 'active') ? device.key : undefined;
            pairing.updateSession(link, { ...msg, hubKeySaved }, keyChallenge);
            if (!link.verifiedKey) {
              delete link.wifiOffer;
              this.voice.clear(link);
            }
          }
          if (msg.wifi === 1 || this.pairings().get(msg.id)?.wifiHost) msg.usbPairVerified = !!link.verifiedKey;
        }
        updateBattery(link.ready ? link.info : msg, msg);
        if (link.ready) {
          // A board can restart without losing its USB serial port. Only the
          // latest accepted hello for that model describes the running image.
          if (link.kind === 'usb') {
            link.info.notificationHistory = msg.notificationHistory;
            link.info.notificationHistoryById = msg.notificationHistoryById === true;
            link.info.wifiSync = msg.wifiSync;
            link.info.wifiVerify = msg.wifiVerify;
            link.info.multiMac = msg.multiMac;
            link.info.macCount = msg.macCount;
            link.info.macState = msg.macState;
            link.info.bluetooth_enabled = msg.bluetooth_enabled;
            link.info.voiceSessions = msg.voiceSessions;
            link.info.voiceStream = msg.voiceStream;
            link.info.questionPicker = msg.questionPicker;
            if (msg.board === link.info.board && validFirmwareVersion(msg.fw)) link.info.fw = msg.fw;
            else delete link.info.fw;
          }
          if (link.kind === 'usb' && link.info.usbPairVersion === 1) {
            link.info.usbPairVerified = !!link.verifiedKey;
            link.info.ble_paired = msg.ble_paired === true;
            if (msg.voiceRefresh === true) this.voice.refreshUsb(link);
            if (['muted', 'quiet', 'soft', 'loud'].includes(msg.soundLevel)) {
              link.info.soundLevel = msg.soundLevel;
              link.info.sound = msg.soundLevel !== 'muted';
            }
          }
          if (wasVerified || !link.verifiedKey) return;
        } else {
          link.ready = true; link.info = msg; clearTimeout(link.helloTimer);
          clearInterval(link.helloRetry);
          if (msg.voiceRefresh === true) this.voice.refreshUsb(link);
          log('device ready', link.kind, link.name, msg.board, msg.fw);
        }
        if (link.kind === 'wifi' && link.pairedDeviceId && net.isIPv4(link.name)) this.onDeviceAddress(msg.id, link.name);
        if (this.readyLinks().includes(link)) {
          if (msg.notificationDismissals === true && this.dismissedNotifications.size) {
            link.send({ t: 'dismiss', ids: [...this.dismissedNotifications] });
          }
          for (const p of this.pending.values()) {
            const timeout = Math.ceil((p.deadline - Date.now()) / 1000);
            if (timeout > 0 && !p.target && this.requestLinks(p.payload).includes(link)) {
              this.sendRequest(link, p, timeout);
            }
          }
          if (!link.closed && (link.kind === 'ble' || link.kind === 'wifi' || this.supportsHistory(link))) this.replayNotifications(link);
        }
        break;
      }
      case 'voice-abort': this.voice.abort(link, msg); break;
      case 'voice': this.voice.receive(link, msg); break;
      case 'decision': {
        const pending = this.pending.get(msg.id);
        if (msg.decision === 'choice') {
          if (pending) this.answerQuestion(pending, link, { index: msg.index });
          break;
        }
        if (link.ready && pending && (pending.target ? pending.target === link : this.requestLinks(pending.payload).includes(link)) &&
            (!pending.payload.interaction || interactionChoices(pending.payload) || msg.decision === 'skip') &&
            ['allow', 'deny', 'skip'].includes(msg.decision))
          this.resolve(msg.id, msg.decision, `${link.kind}:${link.name}`, msg.ble_paired === true &&
            (link.info.usbPairVersion !== 1 || validUsbProof(pending.enrollmentKey, link.info.id,
              msg.id.replaceAll('-', ''), msg.pairProof)));
        break;
      }
      case 'read':
        if (this.readyLinks().includes(link) && this.supportsHistory(link)) {
          this.markNotificationsRead(tailnet.notificationIds(msg.ids));
        }
        break;
      case 'dismiss':
        if (this.readyLinks().includes(link)) this.dismissNotifications(msg.ids, { source: link });
        break;
      case 'wifi-sync':
        if (link.info?.wifiSync === 1 && Number.isSafeInteger(msg.id) && msg.id > 0 && msg.id <= 0xffffffff &&
            (this.usbPaired(link) || wifi.pairedBle(link, this.pairings().get(link.info.id)))) {
          this.onWifiSync?.(link, msg.id);
        }
        break;
      case 'wifi-result':
        if ((link.kind === 'usb' && link.ready) || wifi.pairedBle(link, this.pairings().get(link.info?.id))) link.wifiResult?.(msg);
        break;
      case 'pong':
        if (!link.ready || (link.kind !== 'usb' && !link.pairedDeviceId)) break;
        updateBattery(link.info, msg);
        if (typeof msg.bluetooth_enabled === 'boolean') link.info.bluetooth_enabled = msg.bluetooth_enabled;
        if (msg.wifiStatus) {
          const state = msg.wifiStatus;
          link.info.wifiStatus = { connected: state.connected === true,
            ...(link.info.wifiVerify === 1 && Number.isInteger(state.profiles) && state.profiles >= 0 && state.profiles <= 4
              ? { profiles: state.profiles, checking: state.checking === true, service: state.connected === true && state.service === true } : {}),
            ...(typeof state.enabled === 'boolean' ? { enabled: state.enabled } : {}),
            ...(typeof state.configured === 'boolean' ? { configured: state.configured, standby: state.standby === true } : {}), auth: state.auth === 'wpa2-enterprise' ? state.auth : 'personal', reason: state.connected === true ? 0 : Number.isInteger(state.reason) ? state.reason : 0,
            ...(state.auth === 'wpa2-enterprise' ? { pinMatched: state.pinMatched === true, pinRejected: state.pinRejected === true,
              tlsFlags: Number.isInteger(state.tlsFlags) ? state.tlsFlags : 0 } : {}) };
          if (state.connected === true && net.isIP(state.ip) === 4) link.info.ip = state.ip;
          else delete link.info.ip;
        }
        break;
      case 'ack': break;
      case 'log': log('device:', msg.msg); break;
      default: log('unknown device message');
    }
  }

  approvalCard(info, timeoutMs) {
    const ts = Date.now();
    // An already-running desktop bridge may still send file approvals without a project.
    const project = info.project || (!info.host && info.agent === 'codex' ? clip(path.basename(codexThread(info.sessionId).cwd || ''), 80) : '');
    return { ...info, host: info.host || hostName, project, t: 'approval', id: crypto.randomUUID(), ts,
      receivedTime: cardTime(ts), timeout: Math.max(1, Math.ceil(timeoutMs / 1000)) };
  }

  /** Ask connected devices and the menu bar. A null decision lets the agent ask normally. */
  requestApproval(info, timeoutMs, target = null, enrollmentKey = null, card = null, question = null) {
    const payload = card ? { ...card, timeout: Math.max(1, Math.ceil(timeoutMs / 1000)) } : this.approvalCard(info, timeoutMs);
    const { id } = payload;
    const links = target ? [target] : question?.desktopOnly ? [] : this.requestLinks(info);
    if (!question?.desktopOnly && !links.length && info.interaction && this.readyLinks().length) this.notify({ ...info, kind: 'input' });
    if (target ? !target.ready || target.closed : !links.length && !this.menuAvailable()) {
      return { id, promise: Promise.resolve({ decision: null, reason: 'no-device' }) };
    }
    const promise = new Promise(resolve => {
      const timer = setTimeout(() => this.resolve(id, null, 'timeout'), timeoutMs);
      const pending = { payload, resolve, timer, target, enrollmentKey, question, mirrored: Boolean(card), deadline: Date.now() + timeoutMs };
      this.pending.set(id, pending);
      if (enrollmentKey) {
        const multi = target.info.multiMac === 1;
        if (multi) target.pairCode = pairing.pairCode(enrollmentKey, target.info.id, id);
        target.send({ ...payload, t: 'ble-pair', key: enrollmentKey, ...(multi ? { multiMac: 1 } : {}) });
      }
      else for (const link of links) this.sendRequest(link, pending);
      log('approval ->', id, info.agent, info.title);
    });
    return { id, promise };
  }
  resolveFromMenu(id, decision) {
    const pending = this.pending.get(id);
    if (!pending || pending.target || pending.deadline <= Date.now()) return false;
    if (decision !== 'skip' && pending.payload.interaction && !interactionChoices(pending.payload)) return false;
    this.resolve(id, decision, 'menu-bar');
    return true;
  }
  resolve(id, decision, by, bluetoothPaired = false) {
    const p = this.pending.get(id);
    if (!p) return;
    this.pending.delete(id);
    clearTimeout(p.timer);
    const d = decision === 'allow' || decision === 'deny' ? decision : null;
    const result = { t: 'resolved', id, decision: d || 'skip', by };
    if (p.target) p.target.send(result); else if (!p.question?.desktopOnly) this.broadcast(result);
    log('approval <-', id, d || 'skip', by);
    p.resolve({ decision: d, reason: by, ...(p.mirrored && decision === 'skip' ? { action: 'skip' } : {}),
      ...(p.target && bluetoothPaired ? { bluetoothPaired } : {}) });
  }
  cancel(id, why) {
    const p = this.pending.get(id);
    if (!p) return;
    this.pending.delete(id); clearTimeout(p.timer);
    const result = { t: 'cancel', id, why };
    if (p.target) p.target.send(result); else if (!p.question?.desktopOnly) this.broadcast(result);
    log('approval cancelled', id, why);
    p.resolve({ decision: null, reason: why });
  }
  notificationCard(info) {
    const ts = Date.now();
    return { ...info, host: info.host || hostName, t: 'notify', id: crypto.randomUUID(), ts, receivedTime: cardTime(ts),
      sequence: ++this.notificationSequence };
  }
  storeNotification(note) {
    if (this.dismissedNotifications.has(note.id) || this.notifications.has(note.id) || this.deviceMessages.has(note.id)) return;
    // Capture each turn before the menu collapses a conversation into one row.
    this.deviceMessages.set(note.id, note);
    if (this.deviceMessages.size > DEVICE_HISTORY_LIMIT) {
      const oldest = [...this.deviceMessages.values()].sort(notificationOrder)[0];
      this.deviceMessages.delete(oldest.id);
    }
    const matching = [...this.notifications.values()].filter(candidate => sameNotificationGroup(candidate, note));
    const previous = matching.find(candidate => candidate.sessionId === note.sessionId)
      || (matching.length === 1 ? matching[0] : null);
    if (previous) {
      if (notificationOrder(previous, note) > 0) return;
      this.notifications.delete(previous.id);
    }
    this.notifications.set(note.id, note);
    if (this.notifications.size > 100) this.notifications.delete(this.notifications.keys().next().value);
  }
  notify(info, payload = this.notificationCard(info), remote = false, route, desktop) {
    if (this.dismissedNotifications.has(payload.id)) return 0;
    const { ts, sequence, agent, reason } = payload;
    const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId || undefined : undefined;
    const note = { ...inboxCard(payload), sessionId, ts, sequence, unread: true,
      agent: agent ? clip(agent, 80) : undefined, reason: reason ? clip(reason, 500) : undefined };
    this.storeNotification(note);
    this.desktop?.add(note, !remote && note.host === hostName && desktop?.local, desktop?.detail);
    // SSH-forwarded hooks also arrive on loopback. A different host can
    // disqualify a local offer, but a matching name never authorizes a peer.
    if (!remote && note.host === hostName) this.voice.local.add(note);
    else if (route) this.voice.routes.set(note, route);
    this.voice.save();
    const links = this.readyLinks();
    for (const link of links) this.sendNotification(link, payload);
    log('notify ->', info.agent, info.kind, info.kind === 'input' ? 'awaiting input' : info.title);
    return links.length;
  }

  sendNotification(link, payload) {
    // Capability and routing decisions are never copied from a card payload.
    const { voiceReply, voiceReason, voiceRemote, voicePeer, voiceStream, ...card } = payload;
    const note = this.deviceMessages.get(card.id);
    payload = this.voice.offer(link, card.id) ? { ...card, voiceReply: true } : card;
    if (this.voice.sessions(link) && card.agent === 'codex' && card.kind === 'done') {
      const route = this.voice.routes.get(note);
      // Without a reason or an offer the device shows its normal read-only hint.
      if (!this.voice.peerRepliesAvailable && (route || note?.host !== hostName)) return link.send(card);
      if (!payload.voiceReply) payload.voiceReason = this.voice.reason(link, note) || 'expired';
      if (route) payload.voiceRemote = true;
      if (payload.voiceReply && link.info.voiceStream === 1 && (!route || route.stream)) payload.voiceStream = 1;
    }
    if (payload.kind === 'input' && payload.reason && link.info.interaction !== true) {
      link.send({ ...payload, title: clip(`${payload.title} · ${payload.reason}`, 240), reason: '' });
    } else link.send(payload);
  }

  supportsHistory(link) {
    return [PASSPORT_BOARD, WAVE_BOARD].includes(link.info?.board) && link.info.notificationHistory === DEVICE_HISTORY_LIMIT &&
      (link.kind === 'usb' ? this.usbPaired(link) : !!link.pairedDeviceId && link.pairedDeviceId === link.info.id);
  }
  notificationSource(link) {
    return this.supportsHistory(link) && link.info.notificationHistoryById === true
      ? this.deviceMessages : this.notifications;
  }
  recentNotifications(history, source = this.notifications) {
    return [...source.values()].filter(note => history || note.unread)
      .sort(notificationOrder)
      .slice(history ? -DEVICE_HISTORY_LIMIT : -DEVICE_NOTIFICATION_LIMIT);
  }
  pruneDesktop(days) {
    // The device's ten most recent IDs and voice consent have their own lifetime.
    for (const id of this.desktop?.prune(days) || []) this.notifications.delete(id);
  }
  inboxNotifications() {
    return [...this.notifications.values()].reverse().sort((a, b) => (b.ts ?? 0) - (a.ts ?? 0))
      .map(note => {
        // A manual unread flag is a reminder on this Mac. It must not cause
        // a second alert, including on boards that replay unread cards at reconnect.
        const local = this.desktop?.notes.get(note.id);
        return local && local.unread !== note.unread ? { ...note, unread: local.unread } : note;
      });
  }
  editDesktopItems(ids, action) {
    // Freeze the requested UUIDs. Never widen a selection to the current group
    // or include messages that arrived while the confirmation was on screen.
    if (!this.desktop || !ids.length || !['read', 'unread', 'delete'].includes(action) ||
        ids.some(id => !this.desktop.notes.has(id) || this.pending.has(id))) return false;
    const active = [];
    try {
      for (const id of ids) {
        if (action === 'delete') this.desktop.remove(id, { required: true });
        else this.desktop.setUnread(id, action === 'unread', { required: true });
        if (this.notifications.has(id) || this.deviceMessages.has(id)) active.push(id);
      }
    } finally {
      // If a disk write fails, only sync the cards already saved successfully.
      if (action === 'read') this.markNotificationsRead(active);
      if (action === 'delete') {
        for (let i = 0; i < active.length; i += tailnet.DISMISSAL_LIMIT) {
          this.dismissNotifications(active.slice(i, i + tailnet.DISMISSAL_LIMIT), { relay: false });
        }
      }
    }
    return true;
  }
  clearDesktop(revision) {
    if (!this.desktop || revision !== this.desktop.revision) return false;
    // Only current cards have copies on the active links. Never replay the
    // entire archive to peers or boards, even as a list of dismissed IDs.
    const current = [];
    for (const id of this.desktop.notes.keys()) {
      if (this.notifications.has(id) || this.deviceMessages.has(id)) current.push(id);
      else this.desktop.remove(id);
    }
    while (current.length) this.dismissNotifications(current.splice(0, tailnet.DISMISSAL_LIMIT), { relay: false });
    return true;
  }
  replyFromDesktop(id, text, attempt, connected) {
    this.pruneDesktop();
    const note = this.desktop?.notes.get(id);
    if (!note?.canReply) return 'expired';
    if (!voice.validText(text) || !validAttempt(attempt)) return 'invalid';
    if (this.textAttempts.has(attempt)) return 'unknown';
    this.textAttempts.add(attempt);
    if (this.textAttempts.size > 128) this.textAttempts.delete(this.textAttempts.values().next().value);
    // The client supplies a notification ID, never a thread, command, model or policy.
    return new Promise(resolve => this.voice.deliverLocal(note, text, () => {
      this.pruneDesktop();
      return connected() && this.desktop.notes.get(id) === note;
    }, resolve));
  }
  markNotificationsRead(ids, includeHistory = false) {
    const changed = [];
    for (const id of ids) {
      const note = this.notifications.get(id) || this.deviceMessages.get(id);
      if (note || includeHistory) this.desktop?.setUnread(id, false);
      if (!note?.unread) continue;
      note.unread = false;
      changed.push(id);
    }
    if (!changed.length) return;
    this.voice.save();
    for (const link of this.readyLinks()) {
      if (this.supportsHistory(link)) {
        for (let i = 0; i < changed.length; i += tailnet.DISMISSAL_LIMIT)
          link.send({ t: 'read', ids: changed.slice(i, i + tailnet.DISMISSAL_LIMIT) });
      }
    }
  }
  refreshVoice() {
    for (const link of this.readyLinks()) {
      if (!this.voice.sessions(link)) continue;
      clearTimeout(link.notificationReplay);
      this.replayNotifications(link);
    }
  }
  replayNotifications(link) {
    const history = this.supportsHistory(link);
    const source = this.notificationSource(link);
    const ids = this.recentNotifications(history, source).map(note => note.id);
    if (history) ids.reverse(); // The newest card is available during the paced replay.
    const next = () => {
      if (link.closed || !this.readyLinks().includes(link)) return;
      // Pairing, capabilities and the ten most recent cards can change between writes.
      if (history && (!this.supportsHistory(link) || source !== this.notificationSource(link))) return;
      const note = source.get(ids.shift());
      if (note && (history ? this.recentNotifications(true, source).includes(note) : note.unread)) {
        const { unread, ...payload } = note;
        const reason = payload.kind === 'input' ? payload.reason || payload.detail : payload.reason;
        this.sendNotification(link, { ...payload, reason, t: 'notify', ...(history ? { history: true, unread } : {}) });
      }
      if (ids.length && !link.closed) {
        link.notificationReplay = setTimeout(next, BLE_NOTIFICATION_REPLAY_INTERVAL_MS).unref();
      }
    };
    // Give the board time to upload offline dismissals and pace the GATT write queue.
    if (ids.length) link.notificationReplay = setTimeout(next, BLE_NOTIFICATION_REPLAY_INTERVAL_MS).unref();
  }

  clearInboxNotifications(ids, includeHistory = false) {
    // Only a menu clear includes earlier turns. Device and peer dismissals stay ID-specific.
    if (this.desktop && !includeHistory) {
      // Legacy clients can clear their current cards, never an archive-only ID.
      ids = tailnet.notificationIds(ids).filter(id => this.notifications.has(id) || this.deviceMessages.has(id));
    }
    const groups = tailnet.notificationIds(ids).map(id => this.notifications.get(id)).filter(Boolean);
    const archived = [...this.deviceMessages.values()].filter(note => !this.notifications.has(note.id) &&
      groups.some(group => group.sessionId === note.sessionId && sameNotificationGroup(group, note)));
    if (this.desktop && includeHistory) {
      for (const note of this.desktop.notes.values()) {
        if (groups.some(group => group.sessionId === note.sessionId &&
            sameNotificationGroup(group, note) && notificationOrder(group, note) >= 0)) this.desktop.remove(note.id);
      }
    }
    this.dismissNotifications(ids);
    if (archived.length) this.dismissNotifications(archived.map(note => note.id), { relay: false });
  }
  dismissNotifications(ids, { source, relay = true } = {}) {
    const accepted = tailnet.notificationIds(ids);
    const added = accepted.filter(id => !this.dismissedNotifications.has(id));
    for (const id of added) {
      this.notifications.delete(id);
      this.deviceMessages.delete(id);
      this.desktop?.remove(id);
      this.dismissedNotifications.add(id);
      if (this.dismissedNotifications.size > tailnet.DISMISSAL_LIMIT) {
        this.dismissedNotifications.delete(this.dismissedNotifications.values().next().value);
      }
    }
    for (const link of this.readyLinks()) {
      const dismissals = link === source ? accepted : added;
      if (link.info.notificationDismissals === true && dismissals.length) link.send({ t: 'dismiss', ids: dismissals });
    }
    if (added.length) this.voice.save();
    if (relay && added.length) this.relayDismissals(added);
  }
}

/* ---------------------------- USB serial ---------------------------- */

function startUsb(hub, cfg) {
  if (!cfg.usb.enabled) return;
  const open = new Map();                // path -> Link
  const serialStreams = new Set();
  const cooldown = new Map();            // path -> until (ms)
  const res = cfg.usb.patterns.map(p => new RegExp(p));

  const scan = () => {
    if (firmwareUpdateActive()) return;
    let names = [];
    try { names = fs.readdirSync('/dev'); } catch (_) { return; }
    for (const p of cooldown.keys()) if (!fs.existsSync(p)) cooldown.delete(p);
    for (const n of names) {
      if (!res.some(r => r.test(n))) continue;
      const p = '/dev/' + n;
      if (open.has(p) || (cooldown.get(p) || 0) > Date.now()) continue;
      openPort(p);
    }
  };

  const openPort = (p) => {
    try {
      // raw mode, no echo; baud is ignored by USB CDC but set anyway.
      const flag = process.platform === 'darwin' ? '-f' : '-F';
      execFileSync('stty', [flag, p, '115200', 'raw', '-echo', '-echoe', '-echok', '-hupcl', 'clocal'], { stdio: 'ignore', timeout: 1500 });
    } catch (e) { cooldown.set(p, Date.now() + 15000); return; }
    let fd;
    try { fd = fs.openSync(p, fs.constants.O_RDWR | fs.constants.O_NOCTTY); }
    catch (e) { cooldown.set(p, Date.now() + 15000); return; }
    // tty.ReadStream gives event-driven, non-blocking reads on a serial fd.
    let rs;
    try { rs = new tty.ReadStream(fd); }
    catch (_) { fs.closeSync(fd); cooldown.set(p, Date.now() + 15000); return; }
    // libuv may reopen the terminal and leave the original write fd to us.
    const closeWriteFd = rs._handle.fd !== fd;
    serialStreams.add(rs);
    rs.once('close', () => {
      if (closeWriteFd) fs.closeSync(fd);
      serialStreams.delete(rs);
    });
    try { rs.setRawMode(true); } catch (_) { /* stty already did it */ }
    const write = (str) => {
      const buf = Buffer.from(str);
      let off = 0, tries = 0;
      while (off < buf.length) {
        try { off += fs.writeSync(fd, buf, off); }
        catch (e) { if (e.code === 'EAGAIN' && tries++ < 200) continue; throw e; }
      }
    };
    const link = new Link('usb', path.basename(p), write,
      () => { open.delete(p); rs.destroy(); },
      hub,
      (l) => { if (!l.ready) cooldown.set(p, Date.now() + 30000); });
    rs.on('data', d => link.feed(d));
    rs.on('error', error => link.close(error.code || 'serial-error'));
    rs.on('end', () => link.close('serial-end'));
    rs.on('close', () => link.close('serial-close'));
    open.set(p, link);
    hub.add(link);
  };

  scan();
  setInterval(scan, 3000).unref?.();
  // Detect unplug: device file disappears.
  setInterval(() => { for (const [p, l] of open) if (!fs.existsSync(p)) l.close('port-removed'); }, 2000).unref?.();
  return {
    async pauseForFirmware() {
      const closed = [...serialStreams].map(stream =>
        new Promise(resolve => stream.once('close', resolve)));
      for (const link of open.values()) link.close('serial-pause');
      cooldown.clear();
      await Promise.all(closed);
    },
  };
}

/* ----------------------------- Wi-Fi TCP ---------------------------- */

function startWifi(hub, cfg) {
  if (!cfg.wifi.enabled) return;
  for (const host of cfg.wifi.hosts) {
    let link = null, connecting = false;
    const connect = () => {
      if (link || connecting) return;
      connecting = true;
      const sock = net.connect({ host, port: cfg.wifi.port, timeout: 4000 });
      sock.setNoDelay(true);
      sock.once('connect', () => {
        connecting = false;
        sock.setTimeout(0);
        sock.setKeepAlive(true, 5000);
        link = new Link('wifi', `${host}:${cfg.wifi.port}`, s => sock.write(s), () => sock.destroy(), hub,
          () => { link = null; });
        sock.on('data', d => link && link.feed(d));
        hub.add(link);
      });
      const fail = () => { connecting = false; sock.destroy(); if (link) link.close(); };
      sock.once('timeout', fail);
      sock.once('error', fail);
      sock.once('close', fail);
    };
    connect();
    setInterval(connect, 5000).unref?.();
  }
}

/* ------------------------------ Daemon ------------------------------ */

function readBody(req) {
  return new Promise((resolve) => {
    let b = '';
    req.setEncoding('utf8');
    req.on('data', c => { b += c; if (b.length > 1e6) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(b || '{}')); } catch (_) { resolve({}); } });
  });
}

function readSavedConfig() {
  try { return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return {}; throw error; }
}

function writePrivateFile(file, contents, preserveMode) {
  const tmp = `${file}.${crypto.randomUUID()}.tmp`;
  try {
    fs.writeFileSync(tmp, contents, { mode: 0o600, flag: 'wx' });
    if (preserveMode !== undefined) fs.chmodSync(tmp, preserveMode);
    fs.renameSync(tmp, file);
  } finally { fs.rmSync(tmp, { force: true }); }
}

function savePairingConfig(usb, device) {
  ensureHome();
  const config = readSavedConfig();
  config.usb = { ...config.usb, ...usb };
  if (device) {
    const devices = registeredDevices(config);
    devices.set(device.id, device);
    config.pairedDevices = [...devices.values()];
    // Preserve the first enrollment in the legacy fields for older hosts.
    if (!config.usb.pairedDeviceId || config.usb.pairedDeviceId === device.id) {
      config.usb.pairedDeviceId = device.id;
      config.bluetooth = { ...config.bluetooth, key: device.key };
    }
  }
  writePrivateFile(CONFIG_PATH, JSON.stringify(config, null, 2) + '\n');
  return config;
}

function forgetPairing(device) {
  const config = readSavedConfig();
  const devices = registeredDevices(config);
  if (devices.get(device.id)?.key !== device.key) return;
  devices.delete(device.id);
  config.pairedDevices = (config.pairedDevices || []).filter(entry => entry?.id !== device.id);
  config.usb ||= {};
  if (config.usb.pairedDeviceId === device.id || !devices.size) {
    // Older hosts also read this single-device mirror.
    delete config.usb.pairedDeviceId;
    if (config.bluetooth) delete config.bluetooth.key;
    const next = devices.values().next().value;
    if (next) {
      config.usb.pairedDeviceId = next.id;
      if (next.key) config.bluetooth = { ...config.bluetooth, key: next.key };
    }
  }
  // Empty legacy installations otherwise accept anonymous USB/Wi-Fi traffic.
  if (!devices.size) config.usb.autoPair = true;
  writePrivateFile(CONFIG_PATH, JSON.stringify(config, null, 2) + '\n');
  return config;
}

function runDaemon() {
  if (firmwareUpdateActive()) throw new Error("A firmware update is already in progress.");
  process.title = SERVICE_NAME;
  ensureHome();
  const cfg = loadConfig();
  let mesh, meshConfigError, setupToken, menuPid;
  const menuAvailable = () => {
    if (!menuPid) return false;
    try { return process.kill(menuPid, 0); }
    catch (_) { return false; }
  };
  const hub = new Hub(cfg, ids => mesh?.broadcastDismissals(ids), menuAvailable, (id, address) => {
    const device = hub.pairings().get(id);
    if (!device || device.wifiAddress === address) return;
    const saved = savePairingConfig({}, { ...device, wifiAddress: address });
    cfg.pairedDevices = saved.pairedDevices;
  });
  const notify = async (info, desktop) => mesh ? await mesh.notify(info, desktop) :
    hub.notify(info, undefined, false, undefined, desktop);
  const backgroundNotice = (info, desktop) => notify(info, desktop).catch(error => log('notification failed', error.message));
  const gravityMonitor = antigravity.createMonitor(info =>
    notify(info).catch(() => log('Antigravity notification failed')));
  const refreshProgress = require('./antigravity-progress').listen(HOME_DIR, writePrivateFile, frame => {
    const current = loadConfig();
    if (current.httpPort !== cfg.httpPort) return false;
    if (!integrationAllowed(cfg, 'antigravity') || !integrationAllowed(current, 'antigravity')) return true;
    const update = antigravity.progressFor(frame, antigravitySession, current, localize);
    if (!update) return false;
    gravityMonitor.receive(update, Boolean(update.toolId));
    return true;
  }, log);
  const notices = require('./agent-notices');
  const refreshNotices = notices.listen(HOME_DIR, writePrivateFile, frame => {
    const decoded = notices.parseFrame(frame);
    if (!decoded) return false;
    const { agent, event, input, sessionId, project, name, lang } = decoded;
    const current = loadConfig();
    if (current.httpPort !== cfg.httpPort) return false;
    if (!integrationAllowed(current, agent)) {
      // Only the original Codex process knows if a connected desktop owns
      // this Stop independently of the CLI preference. Never trust a flag.
      return agent !== 'codex';
    }
    if (agent !== 'codex' && !integrationAllowed(cfg, agent)) return true;
    // v1 launchers send only the card preview. Ask the original command for
    // the full inbox detail before accepting any truncated notice.
    if (frame.preview.length === 400 && frame.preview.endsWith('…')) return false;
    const language = lang || installedLanguage();
    const translate = (en, zh) => language === 'zh' ? zh : en;
    const session = sessionFields(sessionId, name, project, translate);
    const delivery = commandHooks(translate, clip).normalizeHook(agent, event, input, session, current);
    if (!delivery) return true; // muted, recursive Stop or duplicate permission prompt
    if (delivery.event.type !== 'notice') return false;
    // The private, authenticated socket identifies local notices. A peer
    // receives only the bounded card, never the desktop attachment details.
    deliverNotice(delivery.event, info => backgroundNotice(info,
      info.kind === 'done' || info.detail?.includes('](') ? { local: true, detail: info.detail } : undefined));
    return true;
  }, log, hostName);
  const workbuddyApprovals = workbuddy.createApprovalMonitor(path.join(WORKBUDDY_DIR, 'audit-log'), notify, log, Date.now, localize);
  const mac = new MacHelper();
  const sleepPrevention = createSleepPrevention(mac, log);
  const authorizedSetup = req => {
    const token = req.headers['x-agentreminder-setup'];
    return setupToken && typeof token === 'string' && /^[0-9a-f]{64}$/.test(token) &&
      crypto.timingSafeEqual(Buffer.from(token, 'hex'), Buffer.from(setupToken, 'hex'));
  };
  let ble, usb, pairedWifi, wifiSetupNotice;
  const wifiProfiles = wifi.createSetupProfiles();
  const pairedUsb = (link, device) => hub.usbPaired(link, device) &&
    hub.connectedLinks().includes(link) && hub.pairings().get(device.id)?.key === device.key;
  async function provisionNetwork(link, credentials) {
    const result = await wifi.provision(link, credentials);
    if (result.ok) delete link.wifiOffer;
    if (result.error === 'wifi-verify-failed') wifiProfiles.clear(link.info.id);
    return result;
  }
  const usbWifiSetup = wifi.createUsbSetup({
    send: provisionNetwork,
    prepare: async (...args) => {
      const result = await wifiProfiles.prepare(...args);
      log('Wi-Fi detection', args[0], result.phase);
      if (result.phase === 'already-connected' && wifiSetupNotice?.deviceId === args[0]) wifiSetupNotice = undefined;
      return result;
    },
    current: (link, device) => canProvision(link, device),
    connected: id => hub.connectedLinks().some(link => link.pairedDeviceId === id && link.info.id === id &&
      (link.kind === 'wifi' || (link.kind === 'ble' && (link.info.wifiVerify === 1
        ? link.info.wifiStatus?.service === true : link.info.wifiSync !== 1 && link.info.wifiStatus?.configured === true))) &&
      Date.now() - link.lastSeen < 20000),
    saved: (id, credentials) => {
      const device = hub.pairings().get(id);
      if (!device) return;
      wifiProfiles.remember(id, credentials);
      const saved = savePairingConfig({}, { ...device, wifiSetup: wifi.setupMetadata(credentials) });
      cfg.pairedDevices = saved.pairedDevices;
      log('Wi-Fi saved by device', id);
      if (wifiSetupNotice?.deviceId === id) wifiSetupNotice = undefined;
      ble?.tick(); pairedWifi?.tick();
    },
    needsInput: (deviceId, reason) => { wifiSetupNotice = { id: crypto.randomUUID(), deviceId, reason }; },
  });

  function provisioningLink(device) {
    if (!device?.key) return;
    const links = hub.connectedLinks();
    const usb = links.find(l => l.kind === 'usb' && l.info.id === device.id);
    if (usb && pairedUsb(usb, device)) return usb;
    return links.find(l => wifi.pairedBle(l, device)) || usb;
  }
  const canProvision = (link, device) => pairedUsb(link, device) ||
    (wifi.pairedBle(link, device) && hub.pairings().get(device.id)?.key === device.key && hub.connectedLinks().includes(link));
  const offerCurrent = (body, link, device) => body.wifiOffer === undefined ||
    (typeof body.wifiOffer === 'string' && body.wifiOffer === hub.activeWifiOffer(link, device));

  hub.onWifiSync = async (link, id) => {
    const device = hub.pairings().get(link.info.id);
    if (!canProvision(link, device)) return;
    log('Wi-Fi sync requested', link.kind, device.id.slice(-4));
    const reply = status => {
      log('Wi-Fi sync result', link.kind, device.id.slice(-4), status);
      return link.send({ t: 'wifi-sync-result', id, status });
    };
    if (keyBusy || pairingBusy || firmwareUpdateActive() || hub.pending.size || link.wifiResult || Date.now() < (link.nextSync || 0)) return reply('busy');
    link.nextSync = Date.now() + 10000;
    const result = await usbWifiSetup.sync(link, device, 'board');
    if (!canProvision(link, device)) return;
    if (result.unchanged) return reply('busy');
    if (result.error === 'wifi-deferred') return reply('deferred');
    if (result.error === 'wifi-sync-in-progress') return reply('busy');
    if (!result.ok) wifiSetupNotice = { id: crypto.randomUUID(), deviceId: device.id, reason: result.error,
      requested: true, expires: Date.now() + 45000 };
    reply(result.ok ? 'saved' : 'check-mac');
  };

  function syncCapabilities(link, device) {
    if (!link.info.ble_paired || !device.key || !/^[0-9A-Fa-f]{12}$/.test(device.id)) return device;
    const updated = passportPairing(device, link.info);
    if (updated.board === device.board && updated.wifiHost === device.wifiHost && updated.bluetooth === (device.bluetooth !== false)) return device;
    cfg.pairedDevices = savePairingConfig({}, updated).pairedDevices;
    ble.tick();
    pairedWifi.tick();
    return updated;
  }

  const prompted = new WeakSet();
  let pairingBusy, keyBusy;
  async function pairUsb(response, selected) {
    if (keyBusy) return { error: 'device-busy' };
    if (pairingBusy) {
      // Join an automatic confirmation already on the single attached device.
      const attached = hub.connectedLinks().filter(link => link.kind === 'usb');
      if (response && attached.length === 1 && attached[0] === pairingBusy.selected) {
        return pairingBusy.result;
      }
      return { error: 'pairing-in-progress' };
    }
    pairingBusy = { selected };
    pairingBusy.result = pairUsbDevice(response, selected);
    try { return await pairingBusy.result; }
    finally { pairingBusy = undefined; }
  }
  async function pairUsbDevice(response, selected) {
    const usb = hub.connectedLinks().filter(link => link.kind === 'usb' && validDeviceId(link.info.id));
    if (!usb.length) return { error: 'no-usb' };
    const devices = hub.pairings();
    const unpaired = usb.filter(link => !devices.has(link.info.id) ||
      (link.info.wifi === 1 && !hub.usbPaired(link, devices.get(link.info.id))));
    const candidates = selected ? usb.filter(link => link === selected) : unpaired.length ? unpaired : usb;
    if (!candidates.length) return { error: 'no-usb' };
    if (candidates.length !== 1) return { error: 'multiple-usb' };
    const target = candidates[0];
    pairingBusy.selected = target;
    const deviceId = target.info.id;
    if (target.standby || target.macProbeAttempts) return { error: 'mac-standby' };
    const canPairBluetooth = cfg.bluetooth.enabled && bluetooth.available() && target.info.ble === 1 && /^[0-9A-Fa-f]{12}$/.test(deviceId);
    const canPairWifi = target.info.wifi === 1 && /^[0-9A-Fa-f]{12}$/.test(deviceId);
    let known = devices.get(deviceId);
    if (canPairWifi && hub.usbPaired(target, known)) {
      known = syncCapabilities(target, known);
      const wifiResult = await usbWifiSetup.sync(target, known, response ? 'pair' : 'attach');
      return { deviceId, bluetoothPaired: canPairBluetooth, wifi: wifiResult };
    }
    if (!canPairWifi && known && (!canPairBluetooth || (!response && known.key && target.info.ble_paired))) {
      return { deviceId, bluetoothPaired: !!known.key };
    }
    if (hub.pending.size || mesh?.outgoing.size) return { error: 'approval-pending' };
    if (!response && prompted.has(target)) return { error: 'already-prompted' };
    prompted.add(target);
    if (target.info.multiMac === 1 && target.info.macCount >= 4) return { error: 'mac-limit' };
    const key = canPairWifi || canPairBluetooth ? crypto.randomBytes(32).toString('hex') : null;
    const replacing = canPairWifi && target.info.ble_paired && target.info.multiMac !== 1;
    const { id, promise } = hub.requestApproval({
      agent: 'setup', conversation: hostName, title: replacing ? localize('Pair this Mac again?', '重新配对这台电脑') : localize('Pair this Mac?', '配对这台电脑'),
      ...(replacing ? { reason: localize('Pairing replaces the previous Mac.', '重新配对会替换原电脑') } : {}),
      detail: serviceLanguage() === 'en' ? `Mac: ${hostName}\nFollow the Allow or Deny labels on the board.` : `主机：${hostName}\n请按屏幕「同意」或「拒绝」对应的按键。`,
    }, 60000, target, key);
    response?.on('close', () => { if (!response.writableEnded) hub.cancel(id, 'pairing-client-gone'); });
    const result = await promise;
    delete target.pairCode;
    if (result.decision !== 'allow') return { error: result.decision || result.reason };
    if (target.closed) return { error: 'device-disconnected' };
    if (key && !result.bluetoothPaired) return { error: 'bluetooth-pairing-not-saved' };
    // An enrollment belongs to this computer. Do not reuse a former
    // enrollment's cached credentials, trust metadata or network address.
    const saved = savePairingConfig({ autoPair: false }, canPairWifi
      ? passportPairing({ id: deviceId, key }, target.info) : { ...known, id: deviceId, key });
    cfg.pairedDevices = saved.pairedDevices;
    cfg.usb.autoPair = false;
    if (key) target.info.ble_paired = true;
    if (canPairWifi) {
      target.verifiedKey = key;
      target.pairNonce = undefined;
      target.info.usbPairVerified = true;
      if (target.info.multiMac === 1) {
        target.newEnrollment = true;
        target.send(helloFor(target));
      }
      wifiProfiles.clear(deviceId);
      if (wifiSetupNotice?.deviceId === deviceId) wifiSetupNotice = undefined;
    }
    ble.tick();
    pairedWifi.tick();
    const wifiSync = canPairWifi ? await usbWifiSetup.sync(target, hub.pairings().get(deviceId), 'pair') : { ok: false, error: 'wifi-unsupported' };
    // Only a newly approved automatic enrollment may open optional setup.
    // Manual pairing handles its own response. Reattachments stay silent on BLE.
    if (!response && target.info.ble === 1 && !wifiSync.ok &&
        !target.closed && wifiSetupNotice?.deviceId === deviceId) {
      wifiSetupNotice.enrollment = true;
    }
    return { deviceId, bluetoothPaired: !!key && canPairBluetooth, wifi: wifiSync };
  }

  const server = http.createServer(async (req, res) => {
    const reply = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    try {
      if (req.headers.origin) return reply(403, { error: 'browser requests are not supported' });
      if (req.url === '/hub/key' || req.url === '/unpair' || req.url === '/inbox' || req.url.startsWith('/inbox/') || req.url === '/firmware/prepare' || req.url === '/tailnet/setup' || req.url === '/agent-integrations' || req.url === '/codex-voice' || req.url === '/sleep-prevention' || req.url === '/wifi/configure' || req.url === '/wifi/prepare') {
        if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(req.headers.host || '')) {
          return reply(403, { error: 'endpoint requires a loopback host' });
        }
        res.setHeader('Cache-Control', 'no-store');
      }
      if (['/inbox/history', '/inbox/history/item', '/inbox/history/clear', '/inbox/retention', '/inbox/reply', '/inbox/answer', '/inbox/question'].includes(req.url)) {
        if (!authorizedSetup(req)) return reply(403, { error: 'unauthorized' });
        if (!hub.desktop) return reply(404, { error: 'desktop-unavailable' });
        hub.pruneDesktop();
        if (req.method === 'GET' && req.url === '/inbox/history')
          return reply(200, hub.desktop.snapshot(req.headers['x-agentreminder-history']));
      }
      if (req.method === 'GET' && req.url === '/inbox') {
        hub.pruneDesktop();
        if (wifiSetupNotice?.requested && wifiSetupNotice.expires <= Date.now()) wifiSetupNotice = undefined;
        const menuRequest = authorizedSetup(req);
        if (menuRequest && req.headers['x-agentreminder-menu-open'] === '1') void mesh?.checkNodes();
        const network = mesh?.status();
        const pid = Number(req.headers['x-agentreminder-menu-pid']);
        // Registration lasts while the GUI process is alive, including when macOS throttles its polling.
        if (menuRequest && Number.isInteger(pid) && pid > 1 && pid <= 0x7fffffff) menuPid = pid;
        const notifications = hub.inboxNotifications();
        const approvals = new Map();
        for (const [id, { card }] of mesh?.outgoing || []) approvals.set(id, card);
        for (const { payload, target, question } of hub.pending.values()) {
          if (!target && (menuRequest || !question?.desktopOnly)) approvals.set(payload.id, payload);
        }
        const requestLimit = menuRequest && hub.desktop ? desktopDetailLimit : 500;
        return reply(200, {
          serviceVersion: VERSION, canClear: true, canUpdateFirmware: true, canSendTest: true, groupsNotifications: true,
          canResolveApprovals: !!menuRequest,
          ...(menuRequest ? { desktopInbox: hub.desktop?.status, passports: hub.passportStatus(ble.states()), wifiSetupNotice,
            tailnetNodeCount: network?.nodeCount, tailnetError: !!(meshConfigError || network?.error),
            tailnetIssue: meshConfigError,
            setupDevices: hub.usbSetupStatus(pairingBusy?.selected, prompted) } : {}),
          canInitializeTailnet: !!setupToken, tailnetConfigured: !!mesh, tailnetListening: network?.listening ?? false,
          canManageIntegrations: !!setupToken,
          antigravityApprovals: setupToken ? cfg.antigravityApprovals === true : undefined,
          codexVoiceReplies: setupToken && voice.available() ? cfg.codexVoiceReplies === true : undefined,
          canManageSleepPrevention: !!setupToken && sleepPrevention.supported,
          sleepPrevention: sleepPrevention.status(),
          agentIntegrations: Object.fromEntries(INTEGRATION_AGENTS.map(agent => [agent, integrationStatus(cfg, agent)])),
          notifications: menuRequest && hub.desktop ? notifications.map(note =>
            ({ ...note, inHistory: hub.desktop.notes.has(note.id) })) : notifications,
          unread: notifications.filter(note => note.unread).length,
          approvals: [...approvals.values()].map(payload => ({
            ...inboxCard(payload, requestLimit), interaction: payload.interaction === true,
            ...(menuRequest && hub.desktop ? {
              agent: clip(payload.agent, 80), ts: payload.ts,
              question: hub.pending.get(payload.id)?.question?.title,
              questionOptions: hub.pending.get(payload.id)?.question?.options,
              canReply: hub.pending.get(payload.id)?.question?.text === true,
            } : {}),
            operation: payload.reason && payload.detail && payload.reason !== payload.detail ? clip(payload.detail, requestLimit) : undefined,
            choices: payload.interaction ? interactionChoices(payload) : undefined,
            actionable: hub.pending.has(payload.id),
          })),
          devices: new Set(hub.readyLinks().map(link => link.info.id)).size });
      }
      if (req.method === 'GET' && req.url === '/status') {
        const pairedDeviceIds = [...hub.pairings().keys()];
        return reply(200, {
          version: VERSION, service: SERVICE_NAME, pid: process.pid, canSaveInboxOnRestart: true, desktopInbox: !!hub.desktop, desktopInboxVersion: hub.desktop ? desktopInboxVersion : undefined,
          pairedDeviceId: pairedDeviceIds[0] ?? null, pairedDeviceIds,
          waitingForUsbPairing: !!(cfg.usb.autoPair && !pairedDeviceIds.length),
          bluetooth: ble.status(), bluetoothDevices: ble.states(),
          sleepPrevention: sleepPrevention.status(),
          devices: hub.readyLinks().map(l => ({ kind: l.kind, name: l.name, info: l.info })),
          usbDevices: hub.connectedLinks().filter(l => l.kind === 'usb' && hub.pairings().has(l.info.id))
            .map(l => ({ kind: l.kind, name: l.name, info: l.info })),
          pending: [...new Map([
            ...[...hub.pending].map(([id, pending]) => [id, pending.payload]),
            ...[...(mesh?.outgoing || [])].map(([id, { card }]) => [id, card]),
          ]).values()].map(({ id, agent, title }) => ({ id, agent, title })),
          ...(mesh ? { tailnet: mesh.status() } : meshConfigError ? { tailnet: { listening: false, error: meshConfigError } } : {}),
        });
      }
      if (req.method !== 'POST') return reply(404, { error: 'not found' });
      const body = await readBody(req);
      if (req.url === '/inbox/history/item') {
        const { id, ids, action } = body || {};
        const targets = ids === undefined ? [id] : ids;
        if ((ids !== undefined && id !== undefined) || !Array.isArray(targets) ||
            !targets.length || targets.length > 500 || new Set(targets).size !== targets.length ||
            targets.some(value => !tailnet.notificationIds([value]).length) ||
            !['read', 'unread', 'delete'].includes(action)) {
          return reply(400, { error: 'invalid-item-action' });
        }
        return reply(200, { ok: hub.editDesktopItems(targets, action) });
      }
      if (req.url === '/inbox/history/clear') return reply(200, { ok: hub.clearDesktop(body?.revision) });
      if (req.url === '/inbox/retention') {
        if (!validDays(body?.days)) return reply(400, { error: 'invalid-retention' });
        writePrivateFile(CONFIG_PATH, JSON.stringify({ ...readSavedConfig(), notificationRetentionDays: body.days }, null, 2) + '\n');
        cfg.notificationRetentionDays = body.days;
        hub.pruneDesktop(body.days);
        return reply(200, { ok: true });
      }
      if (req.url === '/inbox/answer') {
        const { id, index, text } = body || {};
        if (typeof id !== 'string' || (index === undefined) === (text === undefined) ||
            (text !== undefined ? !voice.validText(text) : !Number.isInteger(index))) {
          return reply(400, { error: 'invalid-answer' });
        }
        const ok = hub.finishQuestion(hub.pending.get(id), text !== undefined ? { text } : { index });
        return reply(200, { ok });
      }
      if (req.url === '/inbox/reply') {
        const { id, text, attempt } = body || {};
        if (typeof id !== 'string' || !voice.validText(text) || !validAttempt(attempt)) {
          return reply(400, { error: 'invalid-reply' });
        }
        const status = await hub.replyFromDesktop(id, text, attempt, () => !res.destroyed);
        return reply(200, { status });
      }
      if (req.url === '/inbox/read') {
        hub.markNotificationsRead(Array.isArray(body?.ids) ? body.ids : [], authorizedSetup(req));
        return reply(200, { ok: true });
      }
      if (req.url === '/inbox/decision') {
        if (!authorizedSetup(req)) return reply(403, { error: 'unauthorized' });
        const { id, decision } = body || {};
        if (typeof id !== 'string' || !['allow', 'deny', 'skip'].includes(decision)) {
          return reply(400, { error: 'invalid-decision' });
        }
        return reply(200, { ok: hub.resolveFromMenu(id, decision) });
      }
      if (req.url === '/inbox/clear') {
        hub.clearInboxNotifications(body?.notifications, authorizedSetup(req));
        for (const id of Array.isArray(body?.approvals) ? body.approvals : []) {
          if (hub.pending.get(id)?.question?.desktopOnly && !authorizedSetup(req)) continue;
          const outgoing = mesh?.outgoing.get(id);
          if (outgoing) outgoing.handoff();
          else hub.resolveFromMenu(id, 'skip');
        }
        return reply(200, { ok: true });
      }
      if (req.url === '/inbox/test') {
        const english = body.lang === 'en';
        const info = { agent: 'test', kind: 'test', project: 'SmartReminder',
          sessionId: 'agentreminder-menu-test', conversation: english ? 'Connection test' : '连接测试',
          title: english ? 'Test notification' : '测试通知',
          detail: english ? 'SmartReminder received your test notification.' : 'SmartReminder 已收到测试通知。' };
        // A single-board sound check must never replay on the other board.
        if (body.deviceId !== undefined) {
          if (!authorizedSetup(req)) return reply(403, { error: 'unauthorized' });
          const target = hub.readyLinks().find(link => link.info.id === body.deviceId);
          if (!target) return reply(409, { error: 'device-disconnected' });
          hub.sendNotification(target, hub.notificationCard(info));
          return reply(200, { delivered: 1, transport: target.kind });
        }
        return reply(200, { delivered: hub.notify(info) });
      }
      if (req.url === '/tailnet/setup') {
        if (!authorizedSetup(req)) return reply(403, { error: 'unauthorized' });
        return reply(403, { error: 'hub-registration-required' });
      }
      if (req.url === '/agent-integrations') {
        if (!authorizedSetup(req)) return reply(403, { error: 'unauthorized' });
        const { agent, enabled } = body || {};
        if (!INTEGRATION_AGENTS.includes(agent) || typeof enabled !== 'boolean') {
          return reply(400, { error: 'invalid-integration' });
        }
        const config = readSavedConfig();
        const installedHooks = enabled && !integrationHasHooks(agent);
        if (installedHooks) install(agent, () => {}, undefined, true);
        const agentIntegrations = { ...config.agentIntegrations, [agent]: enabled };
        writePrivateFile(CONFIG_PATH, JSON.stringify({ ...config, agentIntegrations }, null, 2) + '\n');
        cfg.agentIntegrations = agentIntegrations;
        if (agent === 'antigravity' && !enabled) gravityMonitor.clear();
        if (agent === 'workbuddy') workbuddyApprovals.setEnabled(enabled);
        return reply(200, { status: integrationStatus(cfg, agent), ...(installedHooks ? { installedHooks } : {}) });
      }
      if (req.url === '/antigravity/approvals') {
        if (!authorizedSetup(req)) return reply(403, { error: 'unauthorized' });
        if (typeof body?.enabled !== 'boolean') return reply(400, { error: 'invalid-setting' });
        writePrivateFile(CONFIG_PATH, JSON.stringify({ ...readSavedConfig(), antigravityApprovals: body.enabled }, null, 2) + '\n');
        cfg.antigravityApprovals = body.enabled;
        return reply(200, { ok: true });
      }
      if (req.url === '/antigravity/event') {
        refreshProgress();
        if (integrationAllowed(cfg, 'antigravity') && body) gravityMonitor.receive(body);
        return reply(202, { accepted: true });
      }
      if (req.url === '/codex-voice') {
        if (!authorizedSetup(req)) return reply(403, { error: 'unauthorized' });
        if (typeof body?.enabled !== 'boolean' || !voice.available()) return reply(400, { error: 'invalid-setting' });
        if (body.peers !== undefined && body.peers !== false)
          return reply(400, { error: 'invalid-setting' });
        const settings = { codexVoiceReplies: body.enabled, codexVoicePeers: false };
        writePrivateFile(CONFIG_PATH, JSON.stringify({ ...readSavedConfig(), ...settings }, null, 2) + '\n');
        Object.assign(cfg, settings);
        if (!hub.voice.crossEnabled) hub.voice.shared = new WeakMap();
        hub.voice.save();
        hub.refreshVoice();
        return reply(200, { ok: true });
      }
      if (req.url === '/sleep-prevention') {
        if (!authorizedSetup(req)) return reply(403, { error: 'unauthorized' });
        if (!sleepPrevention.supported) return reply(409, { error: 'unsupported-platform' });
        const enabled = body?.enabled;
        if (typeof enabled !== 'boolean') return reply(400, { error: 'invalid-setting' });
        const config = readSavedConfig();
        writePrivateFile(CONFIG_PATH, JSON.stringify({ ...config, preventIdleSleep: enabled }, null, 2) + '\n');
        await sleepPrevention.setEnabled(enabled);
        return reply(200, { ok: true });
      }
      if (req.url === '/hub/key') {
        if (!authorizedSetup(req)) return reply(403, { error: 'unauthorized' });
        if (keyBusy || pairingBusy || firmwareUpdateActive() || hub.pending.size || mesh?.outgoing.size)
          return reply(409, { error: 'busy' });
        const links = hub.connectedLinks().filter(link => link.kind === 'usb' && link.info.id === body?.deviceId);
        const target = links[0];
        if (links.length !== 1 || !hub.usbPaired(target) || target.wifiResult ||
            (target.info.wifiStatus?.checking && target.info.wifiStatus.enabled !== false) ||
            target.info.multiMac !== 1 || target.keySession?.token !== body.attachment || !body.attachment)
          return reply(409, { error: 'attachment-changed' });
        keyBusy = target;
        try {
          const result = await pairing.transfer(target, body, res);
          if (hub.usbPaired(target)) target.send(helloFor(target));
          if (!res.destroyed) return reply(result.ok ? 200 : 409, result);
          return;
        } finally { keyBusy = undefined; }
      }
      if (req.url === '/firmware/prepare') {
        if (!firmwareUpdateActive()) return reply(409, { error: 'firmware-update-inactive' });
        if (keyBusy || pairingBusy || hub.pending.size || mesh?.outgoing.size) return reply(409, { error: 'approval-pending' });
        // A first installation can become a paired update while flash tools are being prepared.
        if (body?.deviceId === undefined && hub.connectedLinks().some(link => link.kind === 'usb')) {
          return reply(409, { error: 'firmware-target-changed' });
        }
        // Recheck the live link after the menu confirmation and port discovery.
        if (body?.legacyPassport && !body.deviceId) return reply(409, { error: 'firmware-target-changed' });
        if (body?.deviceId !== undefined) {
          const links = hub.connectedLinks().filter(link => link.kind === 'usb');
          const target = links[0];
          if (links.length !== 1 || target.info.id !== body.deviceId || target.info.board !== body.board ||
              target.name !== body.port ||
              (body.legacyPassport === true ? hub.legacyPassportUpgrade(target) !== 'ready' : !hub.usbPaired(target)) ||
              !validFirmwareVersion(body.expectedFirmware) || target.info.fw !== body.expectedFirmware) {
            return reply(409, { error: 'firmware-target-changed' });
          }
        }
        await usb?.pauseForFirmware();
        return reply(200, { ok: true, deviceId: body?.deviceId, expectedFirmware: body?.expectedFirmware });
      }
      if (req.url === '/unpair') {
        if (!authorizedSetup(req)) return reply(403, { error: 'unauthorized' });
        const id = body?.deviceId;
        if (!validDeviceId(id)) return reply(400, { error: 'invalid-device' });
        if (keyBusy || pairingBusy || firmwareUpdateActive()) return reply(409, { error: 'device-busy' });
        const device = hub.pairings().get(id);
        const saved = device && forgetPairing(device);
        if (!saved) return reply(409, { error: 'pairing-changed' });
        hub.revokeDevice(id, saved, prompted);
        wifiProfiles.clear(id);
        if (wifiSetupNotice?.deviceId === id) wifiSetupNotice = undefined;
        ble.tick();
        pairedWifi.tick();
        return reply(200, { deviceId: id });
      }
      if (req.url === '/pair' || req.url === '/setup-usb') {
        if (req.url === '/setup-usb') {
          if (!hub.pairings().size) {
            savePairingConfig({ enabled: true, autoPair: true });
            if (!cfg.usb.enabled) {
              cfg.usb.enabled = true;
              usb = startUsb(hub, cfg);
            }
            cfg.usb.autoPair = true;
          }
          return reply(200, { ok: true });
        }
        let selected;
        if (body?.deviceId !== undefined) {
          if (!authorizedSetup(req)) return reply(403, { error: 'unauthorized' });
          selected = hub.connectedLinks().find(link => link.kind === 'usb' && link.info.id === body.deviceId);
          if (!selected) return reply(409, { error: 'device-disconnected' });
        }
        const result = await pairUsb(res, selected);
        return reply(result.deviceId ? 200 : 409, result);
      }
      if (req.url === '/approval' || req.url === '/interaction' || req.url === '/inbox/question') {
        if (res.destroyed) return;
        if (pairingBusy || [...hub.pending.values()].some(pending => pending.target)) {
          return reply(200, { decision: null, reason: 'pairing-in-progress' });
        }
        const seconds = Number(body.timeoutSec || cfg.approvalTimeoutSec);
        const timeoutMs = Math.round(Math.max(5, Math.min(Number.isFinite(seconds) ? seconds : 300, 3600)) * 1000);
        const desktopOnly = req.url === '/inbox/question';
        const info = { ...body.info, interaction: req.url !== '/approval' };
        if (desktopOnly && (info.questionText !== true || info.questionOptions === undefined || info.questionVoice || info.choices))
          return reply(400, { error: 'invalid-question' });
        // The Codex CLI switch is checked by its hook. Desktop proxy requests share the same agent name.
        if (info.agent !== 'codex' && !integrationAllowed(cfg, info.agent)) {
          return reply(200, { decision: null, reason: 'agent-disabled' });
        }
        const gravity = info.agent === 'antigravity';
        if (gravity && (!setupToken || cfg.antigravityApprovals !== true || info.interaction ||
            typeof body.nonce !== 'string' || !/^[a-f0-9]{32}$/.test(body.nonce))) {
          return reply(200, { decision: null, reason: 'native-review' });
        }
        const finish = result => {
          if (gravity && result.decision) {
            if (!cfg.antigravityApprovals || !integrationAllowed(cfg, 'antigravity'))
              return reply(200, { decision: null, reason: 'agent-disabled' });
            return reply(200, { ...result, tag: antigravity.decisionTag(setupToken, body.nonce, body.info, result.decision) });
          }
          return reply(200, result);
        };
        let question;
        if (info.questionOptions !== undefined) {
          if (!authorizedSetup(req)) return reply(403, { error: 'unauthorized' });
          const { questionOptions: options, question: title, questionVoice: voice, questionText: text } = info;
          if (!info.interaction || info.agent !== 'codex' || (voice && !info.sessionId) || typeof title !== 'string' ||
              !Array.isArray(options) || (options.length < 2 && !(text === true && !voice && options.length === 0)) || options.length > 16 ||
              !options.every(label => typeof label === 'string' && label.trim()) || (voice && info.choices) ||
              Buffer.byteLength(JSON.stringify([title, options])) > 6000)
            return reply(400, { error: 'invalid-question' });
          question = { options, title, voice, text: text === true, desktopOnly };
          delete info.questionOptions;
          delete info.question;
          delete info.questionVoice;
          delete info.questionText;
        }
        // Recordings can return only to the authenticated local Desktop bridge.
        if (mesh && !question?.voice && !desktopOnly) return finish(await mesh.approval(info, timeoutMs, res, question));
        const { id, promise } = hub.requestApproval(info, timeoutMs, null, null, null, question);
        // If the hook process dies (agent cancelled / user hit Esc), clear the card on the device.
        res.on('close', () => { if (!res.writableEnded) hub.cancel(id, 'hook-gone'); });
        return finish(await promise);
      }
      if (req.url === '/notify') {
        refreshNotices();
        const info = body.info || {};
        if (info.agent !== 'codex' && !integrationAllowed(cfg, info.agent)) return reply(200, { delivered: 0 });
        const desktop = authorizedSetup(req) && hub.desktop && typeof body.desktopDetail === 'string'
          ? { local: true, detail: body.desktopDetail } : undefined;
        if (body.background === true) {
          // Hooks only need local acceptance. The daemon keeps sending to slow peers.
          backgroundNotice(info, desktop);
          return reply(202, { accepted: true });
        }
        return reply(200, { delivered: await notify(info, desktop) });
      }
      if (req.url === '/wifi/prepare') {
        if (!authorizedSetup(req)) return reply(403, { error: 'unauthorized' });
        if (!validDeviceId(body.deviceId) || (body.ssid !== undefined && (typeof body.ssid !== 'string' || Buffer.byteLength(body.ssid) > 32 || body.ssid.includes('\0')))) return reply(400, { error: 'invalid-wifi-selection' });
        const device = hub.pairings().get(body.deviceId);
        if (!device) return reply(409, { error: 'pair-first' });
        const attached = provisioningLink(device);
        if (attached && !canProvision(attached, device)) return reply(409, { error: 'pair-first' });
        if (!offerCurrent(body, attached, device)) return reply(409, { error: 'wifi-offer-expired' });
        if (wifiSetupNotice?.deviceId === device.id) wifiSetupNotice = undefined;
        const allowKeychain = body.allowKeychain === true;
        if (allowKeychain && (!body.ssid || attached?.info.wifi !== 1)) {
          return reply(409, { error: 'paired-usb-required' });
        }
        const prepared = await wifiProfiles.prepare(device.id, { ssid: body.ssid, refresh: body.refresh === true,
          allowKeychain, currentOnly: body.currentOnly === true }, device.wifiSetup || {});
        if (attached && !canProvision(attached, device)) return reply(409, { error: 'pair-first' });
        if (!offerCurrent(body, attached, device)) return reply(409, { error: 'wifi-offer-expired' });
        return reply(200, prepared);
      }
      if (req.url === '/wifi/configure') {
        if (!authorizedSetup(req)) return reply(403, { ok: false, error: 'unauthorized' });
        if (!validDeviceId(body.deviceId) || !wifi.validCredentials(body.config)) return reply(400, { ok: false, error: 'invalid-wifi-credentials' });
        if (keyBusy || pairingBusy || [...hub.pending.values()].some(item => item.target) || firmwareUpdateActive()) return reply(409, { ok: false, error: 'wifi-setup-busy' });
        const device = hub.pairings().get(body.deviceId);
        const target = provisioningLink(device);
        if (!device?.key || !target) return reply(409, { ok: false, error: 'paired-usb-required' });
        if (!canProvision(target, device)) return reply(409, { ok: false, error: 'pair-first' });
        // A suggested USB sync is valid only for the original attachment.
        // Never fall back to Bluetooth after the cable was removed.
        if (!offerCurrent(body, target, device)) return reply(409, { ok: false, error: 'wifi-offer-expired' });
        if (body.config.pass === '' && !await wifiProfiles.confirmedOpen(body.config.ssid)) {
          return reply(409, { ok: false, error: 'wifi-password-required' });
        }
        if (!canProvision(target, device)) return reply(409, { ok: false, error: 'pair-first' });
        if (!offerCurrent(body, target, device)) return reply(409, { ok: false, error: 'wifi-offer-expired' });
        const result = await provisionNetwork(target, body.config);
        if (!result.ok) return reply(409, result);
        if (!canProvision(target, device)) return reply(409, { ok: false, error: 'pair-first' });
        wifiProfiles.remember(device.id, body.config);
        const saved = savePairingConfig({}, { ...passportPairing(hub.pairings().get(device.id), target.info), wifiSetup: wifi.setupMetadata(body.config) });
        cfg.pairedDevices = saved.pairedDevices;
        ble.tick(); pairedWifi.tick();
        return reply(200, { ok: true });
      }
      if (req.url === '/raw') {
        if (typeof body?.t !== 'string' || !/^[a-z0-9-]+$/.test(body.t) ||
            ['hello', 'mac-changed', 'hub-key', 'hub-key-cancel', 'hub-key-result'].includes(body.t))
          return reply(409, { error: 'reserved-device-message' });
        if (body.t === 'ble-pair') return reply(409, { error: 'use USB pairing' });
        const links = body.t === 'wifi'
          ? hub.connectedLinks().filter(link => link.kind === 'usb' && hub.pairings().has(link.info.id))
          : hub.readyLinks();
        if (body.t === 'wifi') {
          if (keyBusy) return reply(409, { error: 'device-busy' });
          if (!wifi.validCredentials(body)) return reply(400, { error: 'invalid-wifi-credentials' });
          if (links.length !== 1) return reply(409, { error: 'connect-one-usb-device' });
          const target = links[0];
          const device = hub.pairings().get(target.info.id);
          if (device?.wifiHost && target.info.wifi !== 1) return reply(409, { error: 'pair-first' });
          if (target.info.wifi === 1) {
            if (!device?.key || !pairedUsb(target, device)) return reply(409, { error: 'pair-first' });
            const result = await provisionNetwork(target, body);
            if (!result.ok) return reply(409, result);
            if (!pairedUsb(target, device)) return reply(409, { error: 'pair-first' });
            wifiProfiles.remember(device.id, body);
            const saved = savePairingConfig({}, { ...passportPairing(hub.pairings().get(device.id), target.info), wifiSetup: wifi.setupMetadata(body) });
            cfg.pairedDevices = saved.pairedDevices;
            ble.tick(); pairedWifi.tick();
            return reply(200, { delivered: 1 });
          }
        }
        for (const link of links) link.send(body);
        return reply(200, { delivered: links.length });
      }
      if (req.url === '/shutdown') {
        if (body?.pid !== undefined && body.pid !== process.pid) return reply(409, { error: 'service-changed' });
        if (body?.restart && (hub.pending.size || mesh?.outgoing.size || hub.voice.running.size ||
            keyBusy || pairingBusy || firmwareUpdateActive() || hub.connectedLinks().some(link => link.wifiResult))) {
          return reply(409, { error: 'service-busy' });
        }
        // Capture the latest cards here, after checking the live owners and
        // pending work, instead of relying on a snapshot from a separate CLI.
        if (body?.restart) writePrivateFile(INBOX_HANDOFF_PATH, JSON.stringify([...hub.notifications.values()].reverse()));
        reply(200, { ok: true });
        log('shutdown');
        setTimeout(() => process.exit(0), 100);
        return;
      }
      return reply(404, { error: 'not found' });
    } catch (e) { log('http error', e.stack || e.message); reply(500, { error: e.message }); }
  });

  server.on('error', (e) => { log('http listen error', e.message); process.exit(e.code === 'EADDRINUSE' ? 0 : 1); });
  server.listen(cfg.httpPort, '127.0.0.1', () => {
    log(`daemon ${VERSION} listening on 127.0.0.1:${cfg.httpPort} pid=${process.pid}`);
    try {
      const pidPath = path.join(HOME_DIR, 'daemon.pid');
      writePrivateFile(pidPath, String(process.pid));
      process.once('exit', () => {
        try { if (localDaemonPid() === process.pid) fs.unlinkSync(pidPath); } catch { /* Already removed. */ }
      });
    } catch (error) { log('could not record the local service PID', error.code || 'write failed'); }
    if (process.platform === 'darwin') {
      hub.desktop = new DesktopInbox(HOME_DIR, cfg.notificationRetentionDays, writePrivateFile, log);
      setInterval(() => hub.pruneDesktop(), 60000).unref();
    }
    refreshProgress();
    refreshNotices();
    const imported = new Set();
    try {
      const notifications = JSON.parse(fs.readFileSync(INBOX_HANDOFF_PATH, 'utf8'));
      for (const note of notifications.slice(0, 100).reverse()) {
        hub.storeNotification(note);
        if (hub.desktop?.add(note)) imported.add(note.id);
      }
      fs.unlinkSync(INBOX_HANDOFF_PATH);
    } catch (error) {
      if (error.code !== 'ENOENT') log('could not restore inbox after upgrade', error.message);
    }
    try {
      const token = crypto.randomBytes(32).toString('hex');
      writePrivateFile(path.join(HOME_DIR, 'menu-setup.token'), token + '\n');
      setupToken = token;
    } catch (error) { log('could not create local menu setup token', error.code || 'write failed'); }
    hub.voice.open(path.join(HOME_DIR, 'codex-voice-history.json'), writePrivateFile, log,
      localize('Codex task complete', 'Codex 任务已完成'), saved => {
        if (imported.has(saved.id)) hub.desktop.restoreLocalCompletion(saved);
      });
    // Only the process that owns the HTTP port may open the device transports.
    ble = bluetooth.startBluetooth(hub, Link, log, mac);
    usb = startUsb(hub, cfg);
    startWifi(hub, cfg);
    pairedWifi = wifi.startPairedWifi(hub, Link, log);
    tailnet.watchAccount(HOME_DIR, hub, log, (next, error) => {
      mesh = next;
      meshConfigError = error;
    });
    workbuddyApprovals.setEnabled(integrationStatus(cfg, 'workbuddy') === 'enabled');
    void sleepPrevention.setEnabled(cfg.preventIdleSleep);
    setInterval(() => {
      if (menuPid && !menuAvailable()) {
        menuPid = undefined;
        hub.cancelUnreachableApprovals('menu-closed');
      }
      const devices = hub.pairings();
      const upgrade = hub.connectedLinks().find(link => link.kind === 'usb' && devices.has(link.info.id) && !prompted.has(link) &&
        !link.standby && !link.suppressAuto && !link.macProbeAttempts &&
        ((link.info.wifi === 1 && (!link.info.ble_paired ||
          (link.info.usbPairVersion === 1 && !hub.usbPaired(link, devices.get(link.info.id))))) ||
         (cfg.bluetooth.enabled && bluetooth.available() && link.info.ble === 1 &&
          (!devices.get(link.info.id).key || !link.info.ble_paired))));
      const unpaired = hub.connectedLinks().find(link => link.kind === 'usb' && validDeviceId(link.info.id) &&
        !devices.has(link.info.id) && !prompted.has(link));
      if (upgrade || unpaired) {
        pairUsb(undefined, upgrade || unpaired).catch(error => log('USB pairing failed', error.message));
      } else if (!keyBusy && !pairingBusy && !firmwareUpdateActive() && ![...hub.pending.values()].some(item => item.target)) {
        for (const link of hub.connectedLinks()) {
          if (link.kind === 'usb' && link.info.wifi === 1 && hub.usbPaired(link, devices.get(link.info.id))) {
            const device = syncCapabilities(link, devices.get(link.info.id));
            usbWifiSetup.sync(link, device);
          }
        }
      }
    }, 1000).unref();
    setInterval(() => {
      void sleepPrevention.ensureActive();
      hub.heartbeat();
    }, 15000).unref();
  });
  process.once('exit', () => sleepPrevention.setEnabled(false));
  process.on('SIGTERM', () => process.exit(0));
}

/* --------------------------- HTTP client ---------------------------- */

function call(method, urlPath, body, timeoutMs, signal, setupToken) {
  const cfg = loadConfig();
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const req = http.request({
      host: '127.0.0.1', port: cfg.httpPort, method, path: urlPath,
      headers: { ...(data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {}),
        ...(setupToken ? { 'X-AgentReminder-Setup': setupToken } : {}) },
      timeout: timeoutMs, signal,
    }, (res) => {
      res.setEncoding('utf8');
      let b = ''; res.on('data', c => b += c);
      res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(e); } });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

// Keep the internal event and its owner local. Older services receive the
// same card and timeout, including setup authentication for desktop pickers.
function sendAgentEvent(event, { signal, token, nonce, desktopOnly = false, noticeTimeout = 3000 } = {}) {
  if (event.v !== 1) throw Error('Unsupported event version');
  if (event.type === 'notice') return deliverNotice(event, info => call('POST', '/notify', { background: true, info }, noticeTimeout));
  if (event.type !== 'request') throw Error('Unsupported event type');
  const { intent, prompt: info, timeoutSec } = event.payload;
  if (!['approval', 'choice', 'form', 'nativeOnly'].includes(intent) || info.agent !== event.source.agent)
    throw Error('Invalid agent request');
  if (desktopOnly && (event.source.channel !== 'desktop-question' || intent !== 'choice' || !token))
    throw Error('Invalid desktop question');
  const route = desktopOnly ? '/inbox/question' : intent === 'approval' ? '/approval' : '/interaction';
  return call('POST', route, { timeoutSec, info, ...(nonce ? { nonce } : {}) }, (timeoutSec + 10) * 1000, signal, token);
}

// A progress edge or ordinary notification only needs an acknowledgement.
// Never replay a write after an ambiguous timeout, reset or lost response.
async function postUpdate(send) {
  try { return await send(); }
  catch (error) {
    if (error.code !== 'ECONNREFUSED') throw error;
    if (await ensureDaemon()) return send();
  }
}

function localDaemonPid() {
  let pid;
  try { pid = Number(fs.readFileSync(path.join(HOME_DIR, 'daemon.pid'), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  return Number.isSafeInteger(pid) && pid > 0 ? pid : null;
}

async function serviceStatus() {
  try { return await call('GET', '/status', null, 1000); }
  catch (error) { if (error.code === 'ECONNREFUSED') return null; throw error; }
}

async function stopLocalDaemon({ restart = false, expectedPid } = {}) {
  const pid = localDaemonPid();
  if (!pid || (expectedPid !== undefined && pid !== expectedPid)) return false;
  // A localhost port may be forwarded to another host over SSH.
  const running = await serviceStatus();
  if (running?.pid !== pid || !Array.isArray(running.pending)) return false;
  if (restart && (running.pending.length || firmwareUpdateActive())) return false;
  const result = await call('POST', '/shutdown', { pid, restart }, 1000);
  if (result.error === 'service-busy' || result.error === 'service-changed') return false;
  if (!result.ok) throw new Error('The local SmartReminder daemon did not accept the shutdown request.');
  for (let attempt = 0; attempt < 20; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 100));
    try {
      if ((await serviceStatus())?.pid !== pid) return true;
    } catch (error) {
      if (error.code !== 'ECONNRESET') throw error;
    }
  }
  throw new Error('The local SmartReminder daemon is still running.');
}

function spawnDaemon() {
  ensureHome();
  const out = fs.openSync(LOG_PATH, 'a');
  const child = spawn(process.execPath, [__filename, 'daemon'], {
    argv0: SERVICE_NAME, detached: true, stdio: ['ignore', out, out],
  });
  child.unref();
  fs.closeSync(out);
}

// The menu, hooks and CLI can all arrive together on first use. Only the
// caller that created the marker launches a process. The daemon itself is
// still the sole owner of the listening port and the device transports.
async function ensureDaemon({ waitForDevice = true } = {}) {
  if (await serviceStatus()) return true;
  if (firmwareUpdateActive()) return false;
  ensureHome();
  const marker = path.join(HOME_DIR, 'daemon-start.pid');
  let starting = false;
  try {
    for (let i = 0; i < 25; i++) {
      if (!starting) {
        try {
          fs.writeFileSync(marker, String(process.pid), { flag: 'wx', mode: 0o600 });
          starting = true;
        } catch (error) {
          if (error.code !== 'EEXIST') throw error;
          const entry = fs.lstatSync(marker, { throwIfNoEntry: false });
          // Allow time for the owner to write its PID. A killed launcher
          // must not prevent a later unattended start.
          if (entry?.isFile() && Date.now() - entry.mtimeMs > 1000 && !processActive(marker)) {
            fs.rmSync(marker, { force: true });
          }
        }
        if (starting) {
          if (await serviceStatus()) return true;
          if (firmwareUpdateActive()) return false;
          if (process.platform !== 'linux' || !require('./linux-service').start(HOME_DIR)) spawnDaemon();
        }
      }
      await new Promise(resolve => setTimeout(resolve, 200));
      const status = await serviceStatus();
      if (!status) continue;
      if (!waitForDevice || status.devices?.length) return true;
      // A hook waiting on the initial launch needs time for USB/BLE to
      // reconnect. Interactive start and restart can return immediately.
      const paired = [...registeredDevices(loadConfig()).values()].some(device => device.key);
      for (; i < (paired ? 24 : 16); i++) {
        await new Promise(resolve => setTimeout(resolve, 200));
        if ((await serviceStatus())?.devices?.length) return true;
      }
      return true;
    }
    return false;
  } finally {
    if (starting) fs.rmSync(marker, { force: true });
  }
}

async function prepareService({ autoSetup = false, replacedMenu = false, restart = false } = {}) {
  const status = restart ? await serviceStatus() : await call('GET', '/status', null, 800).catch(() => null);
  // A daemon launched by a replaced macOS app can lose LAN access even
  // when the version hasn't changed. Reuse the guarded upgrade handoff.
  const refreshRuntime = replacedMenu && status?.pid && status.service !== SERVICE_NAME && status.pid === localDaemonPid();
  const refreshWifi = replacedMenu && [...registeredDevices(loadConfig()).values()].some(d => d.wifiHost);
  const refreshInbox = replacedMenu && process.platform === 'darwin' && !(status?.desktopInboxVersion >= desktopInboxVersion);
  if (status && (restart || refreshRuntime || status.version !== VERSION || refreshWifi || refreshInbox)) {
    if (firmwareUpdateActive()) throw new Error(localize("Wait for the firmware update to finish.", '请等待固件更新完成。'));
    const localPid = localDaemonPid();
    if (!localPid || localPid !== status.pid || !Array.isArray(status.pending)) {
      if (restart) throw new Error(localize("Cannot restart a forwarded or unrecognized service.", '无法重启转发的服务或未识别的进程。'));
      throw new Error(localize("Update SmartReminder on the connected Mac before pairing.", '请在设备连接的电脑更新 SmartReminder 守护进程后再配对。'));
    }
    if (restart && status.pending.length) throw new Error(localize("Finish pending requests before restarting.", '请先处理待办请求再重启服务。'));
    if (status.pending.length) throw new Error(localize("Resolve pending approvals before pairing again.", '请先处理当前审批，再重新运行配对。'));
    // Older releases need the CLI to write their handoff file.
    let saved = false;
    if (!status.canSaveInboxOnRestart) {
      const inbox = await call('GET', '/inbox', null, 800);
      if (inbox.notifications?.length) {
        writePrivateFile(INBOX_HANDOFF_PATH, JSON.stringify(inbox.notifications));
        saved = true;
      }
    }
    try {
      if (!await stopLocalDaemon({ restart: true, expectedPid: localPid })) {
        throw new Error(localize("Service busy or changed. Try again later.", '服务正忙或已变化，请稍后重试。'));
      }
    } catch (error) {
      if (saved) fs.rmSync(INBOX_HANDOFF_PATH, { force: true });
      throw error;
    }
  }
  if (!(await ensureDaemon({ waitForDevice: false }))) throw new Error(`${localize("Cannot start SmartReminder. See ", "无法启动 SmartReminder。日志：")}${LOG_PATH}`);
  if (autoSetup) {
    const result = await call('POST', '/setup-usb', {}, 2000);
    if (!result.ok) throw new Error(result.error || localize("Could not enable automatic pairing.", '无法启用自动配对。'));
  }
}

async function setupUsb(replacedMenu = false) {
  if (!registeredDevices(loadConfig()).size) savePairingConfig({ enabled: true, autoPair: true });
  await prepareService({ autoSetup: true, replacedMenu });
  console.log(localize("Connect a board with firmware installed. Follow the on-screen pairing prompts.", '插入已烧录的设备，出现配对卡片后按屏幕提示同意。'));
}

async function pairDevice() {
  await prepareService();
  console.log(localize("Connect one board by USB. If it shows a code, check it here before confirming on the board.", '用 USB 连接一台设备。如有配对码，请与此处核对后在设备上同意。'));
  let stopped = false, checking = false;
  const poll = setInterval(async () => {
    if (stopped || checking) return;
    checking = true;
    try {
      const token = fs.readFileSync(path.join(HOME_DIR, 'menu-setup.token'), 'utf8').trim();
      const inbox = await call('GET', '/inbox', null, 800, undefined, token);
      const target = inbox.setupDevices?.length === 1 && inbox.setupDevices[0];
      if (!stopped && target?.phase === 'confirm' && /^[0-9]{6}$/.test(target.pairCode)) {
        console.log(localize('Compare pairing code  ', '核对配对码  ') + target.pairCode);
        clearInterval(poll);
      }
    } catch { /* Older services may have no owner token. */ }
    finally { checking = false; }
  }, 350);
  let result;
  try {
    for (let attempt = 0; attempt < 40; attempt++) {
      result = await call('POST', '/pair', {}, 250000);
      if (result.error !== 'no-usb') break;
      await new Promise(resolve => setTimeout(resolve, 500));
    }
  } finally {
    stopped = true;
    clearInterval(poll);
  }
  if (result?.deviceId) {
    console.log(`${result.bluetoothPaired ? localize("Paired. Wait for Bluetooth before unplugging", '蓝牙配对完成，请等待蓝牙连接后拔线') : result.wifi?.ok ? localize("Wi-Fi synced. Wait for connection before unplugging", 'Wi-Fi 已同步，请等待 Wi-Fi 连接后拔线') : localize("USB paired", 'USB 配对完成')}：${result.deviceId}`);
    if (!result.bluetoothPaired && result.wifi && !result.wifi.ok && result.wifi.error !== 'wifi-unsupported') console.log(localize("Automatic Wi-Fi setup failed. Connect USB and run wifi <SSID> <password>.", '无法自动读取 Wi-Fi 信息。可连接 USB 后运行 wifi <SSID> <密码> 手动配置。'));
    return;
  }
  const message = {
    'no-usb': localize("No handshake. Check the USB cable, firmware and serial permissions, then retry pair.", '未收到设备握手。请检查 USB 数据线、设备固件和本机串口权限，再运行 pair。'),
    'mac-standby': localize('Select this Mac or Auto in the board settings.', '请在设备设置中选择本机或自动。'),
    'mac-limit': localize('Four Macs are saved. Use Forget Mac on the board to free a slot.', '已保存 4 台电脑。请先在设备上移除一台。'),
    'multiple-usb': localize("Connect only the target board and retry pair.", '检测到多个设备。请只保留要配对的设备，再运行 pair。'),
    'approval-pending': localize("Resolve pending approvals before pairing.", '有待处理的审批。请结束后再配对。'),
    'device-disconnected': localize("Reconnect the device before pairing.", '设备已断开，请重新连接再配对。'),
  };
  throw new Error(message[result?.error] || `${localize("Pairing failed. ", "配对未完成：")}${result?.error || localize("Unknown error", "未知错误")}`);
}

/* ------------------------------- Hook ------------------------------- */

function readStdin() {
  return new Promise((resolve) => {
    if (process.stdin.isTTY) return resolve({});
    let b = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', c => b += c);
    process.stdin.on('end', () => { try { resolve(JSON.parse(b || '{}')); } catch (_) { resolve({}); } });
    setTimeout(() => resolve({}), 3000).unref();
  });
}

/* Read only the current session's title, never forward its transcript. */
function transcriptTitle(file, sessionId) {
  if (!file) return '';
  try {
    const index = path.join(path.dirname(file), 'sessions-index.json');
    if (fs.statSync(index).size < 2e6) {
      const entry = JSON.parse(fs.readFileSync(index, 'utf8')).entries?.find(e => e.sessionId === sessionId);
      if (entry?.customTitle || entry?.summary) return entry.customTitle || entry.summary;
    }
  } catch (_) { /* no index: inspect bounded transcript slices */ }
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const read = (start, length) => { const b = Buffer.alloc(length); fs.readSync(fd, b, 0, length, start); return b.toString('utf8'); };
    const head = read(0, Math.min(size, 32768));
    const tail = size > 32768 ? read(Math.max(0, size - 65536), Math.min(size, 65536)) : '';
    let named = '', firstPrompt = '';
    for (const line of (head + '\n' + tail).split('\n')) {
      let row; try { row = JSON.parse(line); } catch (_) { continue; }
      if (row.type === 'custom-title' && typeof row.customTitle === 'string') named = row.customTitle;
      if (row.type === 'session_meta') named = row.payload?.title || named;
      if (!firstPrompt && row.type === 'user' && !row.isMeta) {
        const content = row.message?.content;
        const txt = typeof content === 'string' ? content : Array.isArray(content) ? content.filter(c => c.type === 'text').map(c => c.text).join(' ') : '';
        if (txt && !txt.trimStart().startsWith('<')) firstPrompt = txt;
      }
    }
    return named || firstPrompt;
  } catch (_) { return ''; }
  finally { if (fd !== undefined) fs.closeSync(fd); }
}

function codexThread(sessionId) {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(sessionId || '')) return {};
  const home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
  try {
    const dbs = fs.readdirSync(home).filter(f => /^state_\d+\.sqlite$/.test(f)).sort((a, b) => Number(b.match(/\d+/)[0]) - Number(a.match(/\d+/)[0]));
    const bin = process.platform === 'darwin' ? '/usr/bin/sqlite3' : 'sqlite3';
    for (const db of dbs) {
      // Prefer the desktop's renamed chat name, then its generated title.
      for (const title of ["COALESCE(NULLIF(name, ''), title)", 'title']) {
        const query = `SELECT ${title} AS title, cwd FROM threads WHERE id='${sessionId}' LIMIT 1;`;
        try {
          const result = execFileSync(bin, ['-readonly', '-json', path.join(home, db), query], { encoding: 'utf8', timeout: 400, maxBuffer: 32768, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
          if (result) return JSON.parse(result)[0] || {};
          break;
        } catch (_) { /* older databases may lack the name column */ }
      }
    }
  } catch (_) { /* optional local metadata */ }
  return {};
}

function describeSession(input, agent, fallbackCwd = '', translate = localize) {
  const sessionId = input.session_id || input.thread_id || (agent === 'workbuddy' && input.sessionId) || '';
  const explicit = input.conversation_title || input.session_title || input.thread_title || input.session_name ||
    (agent === 'workbuddy' && (input.conversationTitle || input.sessionTitle));
  const cwd = typeof input.cwd === 'string' ? input.cwd : '';
  const thread = agent === 'codex' && (!explicit || !cwd) ? codexThread(sessionId) : {};
  const title = explicit || thread.title || transcriptTitle(input.transcript_path, sessionId);
  return sessionFields(sessionId, title, path.basename(cwd || thread.cwd || fallbackCwd), translate);
}

function sessionFields(sessionId, title, project, translate) {
  return {
    sessionId: clip(sessionId, 128),
    conversation: clip(String(title || (sessionId ? `${translate("Chat", "对话")} ${sessionId.slice(0, 8)}` : translate("Untitled chat", "未命名对话"))).replace(/\s+/g, ' ').trim(), 100),
    host: hostName,
    project: clip(project, 80),
  };
}

const commandHooks = hookAgent === 'antigravity' ? null : require('./command-hooks');
const { describeTool, questionCard, formCard, normalizeHook } = commandHooks ? commandHooks(localize, clip) : {};

function arg(argv, name, def) {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : def;
}

async function notifyFromHook(info, detail) {
  let token;
  if (process.platform === 'darwin' && (info.kind === 'done' || detail.length > 400 || detail.includes(']('))) {
    try {
      const pid = Number(fs.readFileSync(path.join(HOME_DIR, 'daemon.pid'), 'utf8'));
      const status = await call('GET', '/status', null, 500);
      if (status.desktopInbox === true && status.pid === pid)
        token = fs.readFileSync(path.join(HOME_DIR, 'menu-setup.token'), 'utf8').trim();
    } catch { /* Older and SSH-forwarded services still receive the short notification. */ }
  }
  // Extra text is never part of the card relayed to boards and peers.
  await call('POST', '/notify', { background: true, desktopDetail: token ? clip(detail, desktopDetailLimit) : undefined,
    info: { ...info, detail: clip(detail, 400) } }, 3000, undefined, token);
}

function antigravitySession(sessionId, cwd, translate = localize) {
  const session = describeSession({ session_id: sessionId, cwd }, 'antigravity', '', translate);
  session.conversation = 'Antigravity · ' + session.conversation;
  return session;
}

async function runAntigravityHook(input, event, cfg) {
  if (typeof input?.conversationId !== 'string') return;
  const cwd = input.cwd || (Array.isArray(input.workspacePaths) ? input.workspacePaths[0] : '');
  const session = antigravitySession(input.conversationId, cwd);
  const update = antigravity.eventFor(input, event, session, cfg, localize);
  if (!update) return;
  const send = async data => {
    const response = await call('POST', '/antigravity/event', data, 2000);
    // During handoff an older daemon can still deliver immediate cards.
    if (response?.error === 'not found' && data.info && !data.delay)
      await sendAgentEvent(createAdapter('antigravity', 'hook').notice(
        { host: session.host, sessionId: session.sessionId }, data.info), { noticeTimeout: 2000 });
    return response?.accepted === true;
  };
  if (!input.error && antigravity.isProgress(event, input.toolCall?.name) && (!update.info || update.delay))
    return postUpdate(() => send(update));
  if (!(await ensureDaemon())) return;
  const command = event === 'pretool' && cfg.antigravityApprovals === true &&
    typeof input.toolCall?.id === 'string' && input.toolCall.id && antigravity.approval(input, localize);
  if (command) {
    // Pause the model watchdog while the existing approval card owns the wait.
    if (!await send({ ...update, info: undefined })) return;
    const timeoutSec = Math.min(3600, Math.max(5, Number(cfg.approvalTimeoutSec) || 300));
    const nonce = crypto.randomBytes(16).toString('hex');
    let token;
    try { token = fs.readFileSync(path.join(HOME_DIR, 'menu-setup.token'), 'utf8').trim(); }
    catch { await send(update); return; }
    const review = createAdapter('antigravity', 'hook').request(
      { host: session.host, sessionId: session.sessionId, toolId: update.toolId },
      'approval', { agent: 'antigravity', ...session, ...command }, timeoutSec, ({ action }) => action);
    const reply = await sendAgentEvent(review.event, { nonce }).catch(error => {
      review.cancel('unavailable');
      throw error;
    });
    const verified = antigravity.verifiedDecision(token, nonce, review.event.payload.prompt, reply);
    const current = loadConfig();
    if (current.antigravityApprovals !== true || !integrationAllowed(current, 'antigravity')) {
      review.cancel('disabled');
      return;
    }
    const decision = review.respond({ decision: verified });
    if (decision === 'deny') return process.stdout.write(JSON.stringify({ decision: 'deny', reason: 'Denied from SmartReminder' }));
    if (decision === 'allow') {
      // Explicit client rules may still require native confirmation.
      await send(update).catch(() => {});
      return process.stdout.write(JSON.stringify({ decision: 'auto_approve' }));
    }
    // Skip, timeout or unavailable device: leave the native policy in control.
  }
  await send(update);
}

async function runHook(argv) {
  const agent = hookAgent;
  const event = arg(argv, 'event', 'permission');     // permission | pretool | stop | notification
  if (agent === 'workbuddy' && event !== 'stop') return;
  const desktopCodex = agent === 'codex' && process.env.AGENTREMINDER_CODEX_DUAL_APPROVAL === '1';
  if (agent === 'codex' && event === 'permission' && (desktopCodex ||
      require('./codex-hooks').deferPermission(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), HOME_DIR))) {
    // The app-server proxy mirrors the native request after Codex creates it.
    return;
  }
  const input = await readStdin();
  const cfg = loadConfig();
  if (!desktopCodex && !integrationAllowed(cfg, agent)) return;
  if (pendingHost) hostName = clip(await pendingHost || hostName, 100);
  if (agent === 'antigravity') {
    try { await runAntigravityHook(input, event, cfg); }
    catch { log('Antigravity hook unavailable'); }
    return;
  }
  let delivery;
  try {
    const session = describeSession(input, agent, process.cwd());
    delivery = normalizeHook(agent, event, input, session, cfg);
    if (!delivery) return;
    if (delivery.event.type === 'notice') {
      const send = () => deliverNotice(delivery.event, info =>
        delivery.desktopDetail === undefined ? call('POST', '/notify', { background: true, info }, 3000)
          : notifyFromHook(info, delivery.desktopDetail));
      if (delivery.event.source.channel === 'hook') return await postUpdate(send);
      if (await ensureDaemon()) return await send();
      return;
    }
    if (!(await ensureDaemon())) return delivery.cancel?.('unavailable');
    const result = await sendAgentEvent(delivery.event);
    const output = delivery.respond?.(result);
    if (output) process.stdout.write(JSON.stringify(output));
  } catch (e) {
    delivery?.cancel?.('unavailable');
    log('hook error', agent, event, e.message);       // never break the agent
  }
}

/* -------------------------------- CLI ------------------------------- */

function integrationAllowed(config, agent) {
  return !INTEGRATION_AGENTS.includes(agent) || config.agentIntegrations?.[agent] !== false;
}

function readHookSettings(file) {
  let settings;
  try { settings = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return {}; throw error; }
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw new Error('Invalid settings: ' + file);
  return settings;
}

function mergeHooks(file, hooks, agent) {
  const cur = readHookSettings(file);
  cur.hooks = cur.hooks || {};
  const fast = usesFastNotices(cur, agent);
  for (const [ev, groups] of Object.entries(hooks)) {
    if (fast && Object.hasOwn(noticeHooks(agent), ev)) {
      for (const group of groups) for (const rule of group.hooks) rule.command = noticePrefix() + rule.command;
    }
    const newCommands = new Set(groups.flatMap(group => group.hooks.map(hook => hook.command)).filter(command => typeof command === 'string'));
    const keep = (cur.hooks[ev] || []).flatMap(group => {
      if (!Array.isArray(group?.hooks)) return [group];
      const rules = group.hooks.filter(hook =>
        !newCommands.has(hook?.command) && !(agent && managedHookAgent(hook) === agent));
      if (rules.length === group.hooks.length) return [group];
      return rules.length ? [{ ...group, hooks: rules }] : [];
    });
    if (keep.length || groups.length) cur.hooks[ev] = [...keep, ...groups];
    else delete cur.hooks[ev];
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak');
  fs.writeFileSync(file, JSON.stringify(cur, null, 2) + '\n');
  return file;
}

function shellQuote(s) { return "'" + s.replace(/'/g, "'\\''") + "'"; }
function hookCmd(agent, event) { return `${shellQuote(process.execPath)} ${shellQuote(__filename)} hook --agent ${agent} --event ${event}`; }

function agentConfigDirectory(agent) {
  return path.resolve(process.env[AGENT_CONFIG_ENV[agent]] ||
    loadConfig().agentConfigDirs?.[agent] || path.join(os.homedir(), '.' + agent));
}

const hookSettings = {
  get codex() { return path.join(agentConfigDirectory('codex'), 'hooks.json'); },
  get claude() { return path.join(agentConfigDirectory('claude'), 'settings.json'); },
  dsh: path.join(HOME_DIR, 'dsh-hooks.json'),
  workbuddy: path.join(WORKBUDDY_DIR, 'settings.json'),
  antigravity: path.join(os.homedir(), '.gemini', 'config', 'hooks.json'),
};

// Match the hook command generated by install, including installations from a checkout.
const managedCommand = /^'(?:[^']|'\\'')+' '(?:[^']|'\\'')*\/host\/(?:smart|agent)reminder\.js' hook --agent (codex|claude|dsh|workbuddy|antigravity) --event (permission|pretool|stop|notification|question|elicitation|posttool|beforemodel|aftermodel)$/;

function managedHookAgent(hook) {
  if (hook?.type !== 'command' || typeof hook.command !== 'string') return;
  if (!hook.command.startsWith('sr_dir=')) return hook.command.match(managedCommand)?.[1];
  const notices = noticePrefix();
  if (hook.command.startsWith(notices)) {
    const match = hook.command.slice(notices.length).match(managedCommand);
    if (match && Object.values(noticeHooks(match[1])).includes(match[2])) return match[1];
    return;
  }
  const prefix = require('./antigravity-progress').installation(HOME_DIR).prefix(shellQuote);
  if (!hook.command.startsWith(prefix)) return;
  const match = hook.command.slice(prefix.length).match(managedCommand);
  if (match?.[1] === 'antigravity' && ['beforemodel', 'aftermodel', 'pretool', 'posttool'].includes(match[2]))
    return 'antigravity';
}

function noticePrefix() {
  return require('./agent-notices').installation(HOME_DIR).prefix(shellQuote);
}

function usesFastNotices(settings, agent) {
  return Object.keys(noticeHooks(agent)).some(event =>
    settings.hooks?.[event]?.some(group => Array.isArray(group?.hooks) && group.hooks.some(hook =>
      managedHookAgent(hook) === agent && hook.command.startsWith(noticePrefix()))));
}

function sameInterpreter(command, suffix) {
  if (!command.endsWith(suffix)) return false;
  const interpreter = command.slice(0, -suffix.length).slice(1, -1).replaceAll("'\\''", "'");
  return path.isAbsolute(interpreter) && codexHooks.realPath(interpreter) === codexHooks.realPath(process.execPath);
}

function matchesLocalHook(original, agent, kind) {
  const entries = [__filename, path.join(__dirname, 'agentreminder.js')];
  return entries.some(entry => sameInterpreter(original, ' ' + shellQuote(entry) + ' hook --agent ' + agent + ' --event ' + kind));
}

// Mode switches edit only existing, unambiguous commands from this installation.
// Never regenerate matchers or interactive hooks, including trusted Codex rules.
function switchNotices(agent, fast) {
  const files = require('./agent-notices').installation(HOME_DIR);
  const prefix = files.prefix(shellQuote);
  const file = hookSettings[agent];
  const unavailable = () => Error(localize('Check the installed SmartReminder hooks before switching notice mode.',
    '请先核对已安装的 SmartReminder hooks，再切换通知模式。'));
  if (!fs.existsSync(file)) throw unavailable();
  const target = fs.realpathSync(file);
  const before = fs.readFileSync(target, 'utf8');
  const settings = JSON.parse(before);
  const changed = new Map();
  for (const [event, kind] of Object.entries(noticeHooks(agent))) {
    const groups = settings?.hooks?.[event];
    if (!Array.isArray(groups)) throw unavailable();
    const rules = groups.flatMap(group => Array.isArray(group?.hooks) ? group.hooks : [])
      .filter(hook => hook?.type === 'command' && typeof hook.command === 'string' &&
        hook.command.includes(' hook --agent ' + agent + ' --event ' + kind));
    if (rules.length !== 1 || managedHookAgent(rules[0]) !== agent) throw unavailable();
    const rule = rules[0];
    const original = rule.command.startsWith(prefix) ? rule.command.slice(prefix.length) : rule.command;
    if (!matchesLocalHook(original, agent, kind)) throw unavailable();
    const desired = fast ? prefix + original : original;
    if (desired !== rule.command) {
      changed.set(rule.command, desired);
      rule.command = desired;
    }
  }
  // Preserve formatting and unrelated JSON (including large integer literals).
  // Refuse if the same text also appeared outside the managed hook.
  const after = before.replace(/"(?:[^"\\]|\\.)*"/g, literal => {
    const replacement = changed.get(JSON.parse(literal));
    return replacement ? JSON.stringify(replacement) : literal;
  });
  if (!isDeepStrictEqual(JSON.parse(after), settings)) throw unavailable();
  if (fast) files.build();
  if (changed.size) {
    // Compilation can take seconds. Do not overwrite intervening user edits.
    if (fs.realpathSync(file) !== target || fs.readFileSync(target, 'utf8') !== before) throw unavailable();
    writePrivateFile(target, after, fs.statSync(target).mode & 0o777);
  }
  if (!fast && !INTEGRATION_AGENTS.some(other => {
    if (other === agent || !Object.keys(noticeHooks(other)).length) return false;
    try { return usesFastNotices(readHookSettings(hookSettings[other]), other); }
    catch { return true; } // keep a shared launcher if another profile is unreadable
  })) files.remove();
  if (!changed.size) console.log(localize('Notice hooks are unchanged.', '通知 hooks 未变。'));
  else if (agent === 'codex') console.log(localize(
    'Codex Stop changed. Review Stop in Settings → Hooks or /hooks. PermissionRequest was left unchanged.',
    'Codex Stop 已变更，请在「设置 → Hooks」或 /hooks 审核 Stop。PermissionRequest 保持不变。'));
  else console.log(localize('Reopen the agent to load the selected notice mode.', '请重开客户端以加载所选通知模式。'));
}

const codexEvents = namedHooks('codex');

function codexHookPositions(settings) {
  return Object.fromEntries(Object.entries(codexEvents).map(([event, kind]) => {
    const groups = settings.hooks?.[event] || [];
    const indices = groups.flatMap((group, i) => Array.isArray(group?.hooks)
      ? group.hooks.flatMap((hook, j) => managedHookAgent(hook) === 'codex' ? [`${i}:${j}`] : []) : []);
    return [kind === 'permission' ? 'permissionRequest' : kind, indices];
  }));
}

function installCodexHooks(file, approvalTimeout, existingOnly) {
  const previous = readHookSettings(file);
  if (existingOnly && !Object.values(codexHookPositions(previous)).some(indices => indices.length)) return null;
  const hooks = { ...previous.hooks };
  const runningNode = codexHooks.realPath(process.execPath);
  const stableNode = codexHooks.findExecutable('node', candidate => codexHooks.realPath(candidate) === runningNode)
    || process.execPath;
  const changed = [];

  for (const [event, kind] of Object.entries(codexEvents)) {
    const timeout = event === 'Stop' ? 10 : approvalTimeout;
    const suffix = ` ${shellQuote(__filename)} hook --agent codex --event ${kind}`;
    const legacy = ` ${shellQuote(path.join(__dirname, 'agentreminder.js'))} hook --agent codex --event ${kind}`;
    const desired = { type: 'command', command: shellQuote(stableNode) + suffix, timeout };
    const before = hooks[event] || [];
    let retained = false;
    const after = before.flatMap(group => {
      if (!Array.isArray(group?.hooks)) return [group];
      const unfiltered = group.matcher == null || group.matcher === '' || group.matcher === '*';
      const rules = group.hooks.flatMap(hook => {
        if (managedHookAgent(hook) !== 'codex') return [hook];
        if (retained || !unfiltered) return [];
        retained = true;
        // Preserve exact executable, entry point and prefix for a trusted
        // rule belonging to this installation, including the old CLI name.
        const prefix = kind === 'stop' && hook.command.startsWith(noticePrefix()) ? noticePrefix() : '';
        const sameCommand = [suffix, legacy].some(end => sameInterpreter(hook.command.slice(prefix.length), end));
        return [sameCommand && hook.timeout === timeout ? hook : { ...hook, ...desired, command: prefix + desired.command }];
      });
      if (rules.length === group.hooks.length && rules.every((rule, i) => rule === group.hooks[i])) return [group];
      return rules.length ? [{ ...group, hooks: rules }] : [];
    });
    if (!retained) after.push({ hooks: [desired] });
    if (!isDeepStrictEqual(before, after)) {
      hooks[event] = after;
      changed.push(event);
    }
  }
  if (changed.length) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak');
    writePrivateFile(codexHooks.realPath(file), JSON.stringify({ ...previous, hooks }, null, 2) + '\n');
  }
  return changed;
}

function reportCodexInstall(changed, report) {
  if (!changed) return;
  const english = serviceLanguage() === 'en';
  if (!changed.length) {
    report(english ? 'Codex hooks are unchanged. Existing trust settings are preserved.'
      : 'Codex hooks 定义未变，保留现有信任。');
    return;
  }
  const events = changed.join(', ');
  report(english
    ? `Codex hooks configured or changed (${events}). In desktop Settings → Hooks or CLI /hooks, review and trust the SmartReminder PermissionRequest and Stop hooks marked for review.`
    : `Codex hooks 已配置或变更（${events}）。请在桌面端「设置 → Hooks」或 CLI /hooks 审核并信任待审核的 SmartReminder hooks。`);
}

function integrationHasHooks(agent) {
  let file;
  try { file = JSON.parse(fs.readFileSync(hookSettings[agent], 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return false; throw error; }
  if (agent === 'antigravity') return antigravity.owned(file, hook => managedHookAgent(hook) === agent, true);
  return requiredHooks(agent).every(event => {
    const groups = file?.hooks?.[event];
    return Array.isArray(groups) && groups.some(group =>
      Array.isArray(group?.hooks) && group.hooks.some(hook => managedHookAgent(hook) === agent));
  });
}

function integrationStatus(config, agent) {
  if (!integrationAllowed(config, agent)) return 'disabled';
  try { return integrationHasHooks(agent) ? 'enabled' : 'unconfigured'; }
  catch (_) { return 'unavailable'; }
}

function claudeExecutableOnPath() {
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!path.isAbsolute(dir)) continue;
    const candidate = path.join(dir, 'claude');
    try {
      if (!fs.statSync(candidate).isFile()) continue;
      fs.accessSync(candidate, fs.constants.X_OK);
      return candidate;
    } catch (_) { /* try the next PATH entry */ }
  }
}

function claudeElicitationSupported(executable) {
  if (!executable) return false;
  try {
    const output = execFileSync(executable, ['--version'], { encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] });
    const version = output.match(/^(\d+)\.(\d+)\.(\d+)/);
    if (!version) return false;
    const [, major, minor, patch] = version.map(Number);
    return major > 2 || (major === 2 && (minor > 1 || (minor === 1 && patch >= 76)));
  } catch (_) { return false; }
}

function install(target, report = console.log, claudeExecutable, enable = false, progressMode) {
  const appr = loadConfig().approvalTimeoutSec + 30;
  if (target === 'codex') {
    reportCodexInstall(installCodexHooks(hookSettings.codex, appr, false), report);
  } else if (target === 'dsh') {
    const f = mergeHooks(hookSettings.dsh, hookGroups(target, hookCmd, appr, loadConfig()), target);
    report(serviceLanguage() === 'en' ? `Saved ${f}. See the README for client setup and restart instructions.` : `已写入 ${f}\n把 integrations/dsh/cordis.patch.yml 里的 configPath 指向它（见 README）。`);
  } else if (target === 'claude') {
    const savedExecutable = loadConfig().claudeExecutable;
    const executable = claudeExecutable || (typeof savedExecutable === 'string' && path.isAbsolute(savedExecutable)
      && fs.existsSync(savedExecutable) ? savedExecutable : claudeExecutableOnPath());
    const elicitation = claudeElicitationSupported(executable);
    const f = mergeHooks(hookSettings.claude, hookGroups(target, hookCmd, appr, { elicitation }), target);
    report(serviceLanguage() === 'en' ? `Saved ${f}. See the README for client setup and restart instructions.` : `已写入 ${f}（推荐改用插件方式安装，见 README）`);
  } else if (target === 'antigravity') {
    const file = hookSettings.antigravity;
    const settings = readHookSettings(file);
    if (Object.hasOwn(settings, antigravity.key) && !antigravity.owned(settings, hook => managedHookAgent(hook) === target)) {
      throw Error(localize('Existing Antigravity hook name in use', 'Antigravity hook 名称已被占用'));
    }
    const progress = require('./antigravity-progress').installation(HOME_DIR);
    const existing = settings[antigravity.key];
    const group = antigravity.configuredDefinition(existing, hookCmd, appr, enable,
      progress.prefix(shellQuote), progressMode, localize, matchesLocalHook);
    if (progressMode === '--fast-progress') progress.build();
    if (!isDeepStrictEqual(group, existing)) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak');
      settings[antigravity.key] = group;
      writePrivateFile(codexHooks.realPath(file), JSON.stringify(settings, null, 2) + '\n');
    }
    if (progressMode === '--standard-progress') progress.remove();
    report(localize('Reopen Antigravity to load SmartReminder hooks.', '请重开 Antigravity 加载 SmartReminder hooks。'));
  } else if (target === 'workbuddy') {
    const f = mergeHooks(hookSettings.workbuddy, hookGroups(target, hookCmd, appr), target);
    report(serviceLanguage() === 'en' ? `Saved ${f}. See the README for client setup and restart instructions.` : `已写入 ${f}。请重开 WorkBuddy。`);
  } else {
    report(localize('Usage', '用法') + `: smartreminder install codex|dsh|claude|workbuddy|antigravity`);
  }
}

function showHelp(args) {
  const english = arg(args, 'lang', serviceLanguage()) === 'en';
  const file = path.join(__dirname, english ? 'help.en.md' : 'help.zh.md');
  if (!fs.existsSync(file)) throw Error(english ? 'Reinstall SmartReminder to restore offline help.' : '离线帮助文件缺失，请重新安装 SmartReminder。');
  const manual = fs.readFileSync(file, 'utf8');
  const topic = args.find((value, i) => value !== '--lang' && args[i - 1] !== '--lang');
  if (!topic) return process.stdout.write(manual);
  const selected = manual.split(/^## /m).slice(1).find(section => section.startsWith(topic.padStart(2, '0') + ' · '));
  if (!selected) throw Error(english ? 'Choose a topic from 01 to 10, or run help.' : '请输入 01 到 10 的主题编号，或运行 help 查看全部帮助。');
  process.stdout.write(selected.trimEnd() + '\n');
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  switch (cmd) {
    case 'help': case '--help': case '-h': return showHelp(rest);
    case 'hook': return runHook(rest);
    case 'daemon': return runDaemon();
    case 'pair': return pairDevice();
    case 'open': {
      const app = process.platform === 'darwin' && require('./launchers').installed(HOME_DIR);
      if (!app) throw new Error(localize('Install the SmartReminder Mac app to use open.', '请先安装 SmartReminder 的 Mac 应用。'));
      execFileSync('/usr/bin/open', [app.bundle], { stdio: 'inherit' });
      return;
    }
    case 'uninstall': return require('./uninstall').main(rest);
    // Older menus pass these two command names. New clients all use start.
    case 'setup-usb': case 'menu-start': case 'start': case 'restart': {
      const replacedMenu = rest.includes('--replace-existing');
      if (cmd === 'restart') {
        await prepareService({ restart: true });
        console.log(localize('SmartReminder service restarted.', 'SmartReminder 服务已重启。'));
        return;
      }
      if (cmd === 'setup-usb' || rest.includes('--setup-usb')) return setupUsb(replacedMenu);
      if (cmd === 'menu-start' || rest.includes('--menu')) return prepareService({ replacedMenu });
      const ok = await ensureDaemon({ waitForDevice: false });
      console.log(ok ? 'daemon running' : 'daemon failed, see ' + LOG_PATH);
      if (!ok) process.exitCode = 1;
      return;
    }
    case 'firmware-prepare': {
      const [language, deviceId, board, port, expectedFirmware, mode] = rest;
      const target = deviceId ? { deviceId, board, port: path.basename(port), expectedFirmware } : {};
      if (mode === 'legacy-passport') target.legacyPassport = true;
      const result = await call('POST', '/firmware/prepare', target, 2000);
      if (!deviceId && result.error === 'firmware-target-changed') {
        throw new Error(language === 'en' ? 'Firmware detected. Return to device setup to pair or update.' : '已识别现有固件，请返回设备向导配对或从设备菜单更新。');
      }
      if (result.error === 'approval-pending') {
        throw new Error(rest.includes('en') ? 'Finish pending approvals or pairing before updating firmware.' : '请先处理待审批或配对请求，再更新固件。');
      }
      if (deviceId && (result.deviceId !== deviceId || !validFirmwareVersion(expectedFirmware) ||
          result.expectedFirmware !== expectedFirmware)) {
        throw new Error(language === 'en' ? 'USB target changed. Check the device and firmware version before retrying.' : 'USB 设备或固件版本已变化。请核对后重试。');
      }
      if (!result.ok) throw new Error(rest.includes('en') ? 'The service could not release USB.' : '服务未能释放 USB 串口。');
      return;
    }
    case 'stop': {
      const stopped = await stopLocalDaemon();
      if (!stopped && rest[0] === '--if-running') process.exitCode = 3;
      console.log(stopped ? 'stopped' : 'local daemon not running');
      return;
    }
    case 'inbox': {
      const { unread, notifications, approvals } = await call('GET', '/inbox', null, 2000);
      console.log(JSON.stringify({ unread, notifications, approvals }, null, 2));
      return;
    }
    case 'status': try { console.log(JSON.stringify(await call('GET', '/status', null, 1000), null, 2)); } catch (_) { console.log('daemon not running'); } return;
    case 'test': {
      await ensureDaemon();
      await call('POST', '/notify', { background: true, info: { agent: 'test', project: 'SmartReminder', kind: 'done', title: localize('Test notification', '测试通知'), detail: 'Hello from SmartReminder' } }, 3000);
      console.log(localize("Test sent. Allow or deny the test request on the device.", '已发送测试通知；现在发一个测试审批，请在设备上点 同意/拒绝 …'));
      const r = await call('POST', '/approval', { timeoutSec: 60, info: { agent: 'test', project: 'SmartReminder', title: 'Bash', detail: 'rm -rf ./build && npm run build' } }, 70000);
      console.log(localize("Result", '结果:'), r.decision || `${localize("None", "无")} (${r.reason})`);
      return;
    }
    case 'wifi': {
      const [ssid, pass] = rest;
      if (!ssid) return console.log(localize(
        `Connect USB and run smartreminder wifi <SSID> <password>`,
        `先通过 USB 连接设备，再运行 smartreminder wifi <SSID> <密码>`));
      await ensureDaemon();
      const r = await call('POST', '/raw', { t: 'wifi', ssid, pass: pass || '' }, 30000);
      console.log(r.delivered ? localize("Wi-Fi sent. The device will reconnect.", '已发送 Wi-Fi 配置，设备会自动重连。') : `${localize("Wi-Fi setup failed. ", "Wi-Fi 配置失败：")}${r.error || localize("Connect USB and pair first.", '请先连接 USB 并配对。')}`);
      return;
    }
    case 'codex-hook-status': {
      const file = hookSettings.codex;
      const positions = codexHookPositions(readHookSettings(file));
      console.log(JSON.stringify(await codexHooks.trustStatus(file, positions, process.env.AGENTREMINDER_CODEX_APP)));
      return;
    }
    case 'refresh-codex-hooks':
      return reportCodexInstall(installCodexHooks(hookSettings.codex, loadConfig().approvalTimeoutSec + 30, true), console.log);
    case 'install': {
      const agent = rest[0];
      if (rest.some(arg => ['--fast-notices', '--standard-notices'].includes(arg))) {
        if (rest.length !== 2 || !Object.keys(noticeHooks(agent)).length)
          throw Error('install codex|claude|dsh|workbuddy [--fast-notices|--standard-notices]');
        return switchNotices(agent, rest[1] === '--fast-notices');
      }
      const claudeExecutable = agent === 'claude' ? claudeExecutableOnPath() : undefined;
      const modes = rest.slice(1).filter(arg => ['--fast-progress', '--standard-progress'].includes(arg));
      if (modes.length && (agent !== 'antigravity' || rest.length !== 2))
        throw Error('install antigravity [--fast-progress|--standard-progress]');
      install(agent, console.log, claudeExecutable, false, modes[0]);
      // Menu daemons launched at login do not inherit the installer's shell variables.
      const directory = Object.hasOwn(AGENT_CONFIG_ENV, agent) && process.env[AGENT_CONFIG_ENV[agent]]
        ? agentConfigDirectory(agent) : undefined;
      if (!directory && !claudeExecutable) return;
      const settings = readSavedConfig();
      if (directory) settings.agentConfigDirs = { ...settings.agentConfigDirs, [agent]: directory };
      if (claudeExecutable) settings.claudeExecutable = claudeExecutable;
      ensureHome();
      writePrivateFile(CONFIG_PATH, JSON.stringify(settings, null, 2) + '\n');
      return;
    }
    case 'log': process.stdout.write(fs.existsSync(LOG_PATH) ? fs.readFileSync(LOG_PATH, 'utf8').split('\n').slice(-60).join('\n') + '\n' : ''); return;
    case '-v': case '--version': case 'version': console.log(VERSION); return;
    default:
      console.log(serviceLanguage() === 'en' ? `SmartReminder ${VERSION}
  help [01-10] [--lang en|zh]       Offline help
  open                              Open the Mac app
  start | stop | restart            Manage the local service
  status | log                      Check connections and recent activity
  daemon                            Run the service in the foreground
  uninstall                         Remove the installation and keep settings
  inbox                             List recent notifications and pending approvals
  pair                              Confirm USB pairing on the device
  test                              Send a test notification and approval
  wifi <SSID> <password>            Set up Wi-Fi over USB
  install codex|dsh|claude|workbuddy|antigravity Configure hooks
  install codex|claude|dsh|workbuddy --fast-notices | --standard-notices   Switch existing macOS notice hooks
  install antigravity --fast-progress | --standard-progress   macOS pilot / revert
  hook --agent <a> --event <e>      Called by the agent` : `SmartReminder ${VERSION}
  help [01-10] [--lang zh|en]       操作指南 / Offline help
  open                              打开 Mac 应用
  start | stop | restart            启动、停止或重启本机服务
  status | log                      查看连接状态或最近日志
  daemon                            在前台运行本机服务
  uninstall                         卸载应用并保留设置
  inbox                             查看近期通知和待审批事项
  pair                              通过 USB 配对，需在设备上确认
  test                              向设备发测试通知和审批
  wifi <SSID> <密码>                通过 USB 给设备配 Wi-Fi
  install codex|dsh|claude|workbuddy|antigravity 手动写入 hook 配置
  install codex|claude|dsh|workbuddy --fast-notices | --standard-notices   切换已安装的 macOS 通知入口
  install antigravity --fast-progress | --standard-progress   macOS 试用 / 恢复
  hook --agent <a> --event <e>      (由 agent 调用)`);
  }
}

async function launch() {
  const [, , command, target] = process.argv;
  if (command === 'daemon') process.env.AGENTREMINDER_FOREGROUND = process.stdout.isTTY ? '1' : '';
  else process.title = 'smartreminder';
  try {
    const receipt = process.env.SMARTREMINDER_INSTALL_RECEIPT;
    const agent = command === 'refresh-codex-hooks' ? 'codex' : command === 'install' ? target : null;
    const file = receipt && agent && hookSettings[agent];
    const record = file && require('./launchers').trackInstall(receipt, [file, file + '.bak', CONFIG_PATH]);
    try { await main(); }
    finally { if (record) record(); }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { launch, localize, serviceLanguage, Hub, Link, passportPairing, mergeHooks, describeTool, describeSession, transcriptTitle, questionCard, formCard, shellQuote, call, sendAgentEvent, ensureDaemon, stopLocalDaemon, loadConfig, HOME_DIR, hookSettings, managedHookAgent };

if (require.main === module) launch();
