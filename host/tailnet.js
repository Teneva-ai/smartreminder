'use strict';

const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const { setTimeout: sleep } = require('node:timers/promises');
const { spawn, execFile } = require('node:child_process');
const { promisify } = require('node:util');
const crypto = require('node:crypto');
const http = require('node:http');
const net = require('node:net');
const { completion, validAttempt } = require('./voice-history');

const run = promisify(execFile);
const PEER_PATH = '/v1/peer';
const hex = /^[0-9a-f]{64}$/;
const CARD_PATH = '/v1/card';
const MAX_BODY = 64 * 1024;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const DISMISSAL_LIMIT = 100;
// Relayed paths can take several seconds per round trip. Delivery includes the probe.
const PROBE_TIMEOUT_MS = 6000;
const COUNT_REFRESH_MS = 30000 - PROBE_TIMEOUT_MS - 2000;
const JOIN_RETRY_MS = [750, 1500, 3000, 5000];
const DELIVERY_TIMEOUT_MS = 12000;

function notificationIds(ids) {
  if (!Array.isArray(ids) || ids.length > DISMISSAL_LIMIT) return [];
  return [...new Set(ids.filter(id => typeof id === 'string' && id.length === 36 && uuid.test(id)))];
}

const peerKey = peer => `${peer.address}:${peer.port}`;

function isTailnetAddress(address) {
  if (!net.isIPv4(address)) return false;
  const [first, second] = address.split('.').map(Number);
  return first === 100 && second >= 64 && second < 128;
}

function validateConfig(config) {
  const { listen, peers, key, port = 47323 } = config;
  const manual = listen !== undefined || peers !== undefined;
  if (!hex.test(typeof key === 'string' ? key : '') || !Number.isInteger(port) || port < 1024 || port > 65535 ||
      (manual && (!isTailnetAddress(listen) || !Array.isArray(peers) || peers.length < 1 || peers.length > 32 ||
        peers.some(peer => peer === listen || !isTailnetAddress(peer))))) {
    throw new Error('invalid Tailnet configuration: expected a 64-hex key and optional port or explicit listen and peers');
  }
  return { listen, peers: manual ? [...new Set(peers)].map(address => ({ address, port })) : null, key, port };
}

function discoverySnapshot(status) {
  if (status.BackendState !== 'Running') return { listen: null, peers: [] };
  const local = (status.TailscaleIPs || []).find(isTailnetAddress);
  const addresses = Object.values(status.Peer || {}).filter(peer => peer.Online !== false)
    .flatMap(peer => (peer.TailscaleIPs || []).filter(isTailnetAddress));
  return { listen: local || null, peers: local ? [...new Set(addresses)].filter(address => address !== local) : [] };
}

async function discoverPeers() {
  const commands = process.platform === 'darwin' ? ['tailscale', '/Applications/Tailscale.app/Contents/MacOS/Tailscale'] : ['tailscale'];
  let failure;
  for (const command of commands) {
    try {
      const { stdout } = await run(command, ['status', '--json'], {
        timeout: 3000, maxBuffer: 8 * 1024 * 1024, env: { ...process.env, TAILSCALE_BE_CLI: '1' },
      });
      return discoverySnapshot(JSON.parse(stdout));
    } catch (error) { failure = error; }
  }
  throw new Error(failure?.code === 'ENOENT' ? 'Tailscale CLI not found' : 'Could not read Tailscale status');
}

async function readText(stream, limit = MAX_BODY) {
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > limit) throw new Error('Tailnet message too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function readJson(stream) {
  return JSON.parse(await readText(stream));
}

function firstDecision(requests) {
  return new Promise(resolve => {
    let remaining = requests.length;
    for (const request of requests) {
      request.then(result => {
        if (result.decision || Number.isInteger(result.index) || result.text || result.action === 'skip' || --remaining === 0) resolve(result);
      });
    }
  });
}

// The Hub returns authorized tunnel addresses only. Never submit card data.
async function allowedAddresses(token) {
  const response = await fetch('https://hub.teneva.ai/v1/approvers', {
    redirect: 'error', headers: { authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(4500),
  });
  if (!response.ok) throw Error('Approval policy unavailable');
  const { addresses } = await response.json();
  return new Set(addresses.filter(isTailnetAddress));
}

// A board can only fetch notifications from its paired Mac. It never gets
// the group HMAC key and cannot use this path for approvals or voice.
function boardMailbox(hub, observe) {
  const sessions = new Map();
  return (from, to, body) => {
    if (!isTailnetAddress(from) || !isTailnetAddress(to) || from === to) return;
    const [nonce, ack, read, proof, ...extra] = body.split(':');
    if (extra.length || !hex.test(nonce) || !hex.test(proof) ||
        (ack !== '' && !uuid.test(ack)) || (read !== '' && !uuid.test(read))) return;
    const request = `sr-poll-v1:${from}:${to}:${nonce}:${ack}:${read}`;
    for (const { id, key } of hub.pairings().values()) {
      if (!hex.test(key)) continue;
      const sign = data => crypto.createHmac('sha256', Buffer.from(key, 'hex')).update(data).digest();
      if (!crypto.timingSafeEqual(sign(request), Buffer.from(proof, 'hex'))) continue;
      const binding = sign('sr-board-v1').toString('hex');
      let session = sessions.get(id);
      if (session?.binding !== binding) {
        session = { binding, sent: new Set(), delivered: new Set(), nonces: new Set() };
        sessions.set(id, session);
      }
      const remember = (set, value, max) => {
        set.add(value);
        if (set.size > max) set.delete(set.values().next().value);
      };
      if (session.nonces.has(nonce)) return;
      remember(session.nonces, nonce, 128);
      if (ack && session.sent.has(ack)) remember(session.delivered, ack, 32);
      if (read && session.sent.has(read)) hub.markNotificationsRead([read]);
      const notes = hub.recentNotifications(true, hub.deviceMessages);
      const next = notes.find(note => note.unread && uuid.test(note.id) && !session.delivered.has(note.id));
      const card = {};
      if (next) {
        remember(session.sent, next.id, 32);
        Object.assign(card, { t: 'notify', id: next.id, ts: next.ts, sequence: next.sequence });
        for (const field of ['agent', 'kind', 'title', 'project', 'conversation', 'detail', 'reason', 'receivedTime', 'host']) {
          if (typeof next[field] === 'string') card[field] = next[field];
        }
        for (const field of ['detail', 'reason', 'conversation', 'project', 'title', 'host', 'agent', 'kind']) {
          if (Buffer.byteLength(JSON.stringify(card)) <= 6144) break;
          delete card[field];
        }
      }
      observe?.({ from, ack: session.delivered.has(ack) ? ack : null, sent: card.id });
      const payload = JSON.stringify(card);
      const tag = sign(`sr-reply-v1:${from}:${to}:${nonce}:${payload}`).toString('hex');
      return tag + ':' + payload;
    }
  };
}

function createMesh(config, hub, log, discover = discoverPeers) {
  const { port, key, bridge } = config;
  const automatic = config.peers === null;
  let listen = config.listen;
  let peers = config.peers || [];
  const outgoing = new Map();
  const challenges = new Map();
  const localDismissals = new Set();
  const peerDismissalVersions = new Map();
  let dismissalVersion = 0, syncingDismissals = false, dismissalTimer;
  let listening = false, closed = false, refreshing = false, timer, discoveryError;
  let nodeSnapshot, nodeCheck, probeController;
  const secret = Buffer.from(key, 'hex');
  const mac = (scope, from, to, data) => crypto.createHmac('sha256', secret)
    .update(`${scope}:${from}:${to}:`).update(data).digest('hex');
  const matches = (actual, expected) => typeof actual === 'string' && hex.test(actual) &&
    crypto.timingSafeEqual(Buffer.from(actual, 'hex'), Buffer.from(expected, 'hex'));
  const nonce = () => crypto.randomBytes(32).toString('hex');

  function request({ address, port: peerPort }, path, data, headers, signal) {
    return new Promise((resolve, reject) => {
      const req = http.request({
        ...(bridge ? { socketPath: bridge + '/out' } : { host: address, port: peerPort, localAddress: listen }),
        path, method: 'POST', signal, agent: false,
        headers: { ...headers, ...(bridge ? { 'x-teneva-to': address } : {}), 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) },
      }, async res => {
        try {
          const result = await readJson(res);
          if (res.statusCode !== 200 || !result || typeof result !== 'object') throw new Error(`HTTP ${res.statusCode}`);
          resolve(result);
        } catch (error) { reject(error); }
      });
      if (path === PEER_PATH) {
        const timer = setTimeout(() => req.destroy(new Error('Tailnet probe timeout')), PROBE_TIMEOUT_MS);
        req.once('close', () => clearTimeout(timer));
      }
      req.on('error', reject);
      req.end(data);
    });
  }

  async function authenticate(peer, signal) {
    const local = listen;
    const probe = nonce();
    const { challenge, proof } = await request(peer, PEER_PATH, '', {
      'x-agentreminder-probe': probe,
      'x-agentreminder-proof': mac('probe', local, peer.address, probe),
    }, signal);
    if (local !== listen || typeof challenge !== 'string' || !hex.test(challenge) ||
        !matches(proof, mac('peer', local, peer.address, probe + challenge))) return null;
    return challenge;
  }

  // Count only same-key services. Menu reads never wait for a remote host or send a card.
  function nodeCount(maxAge = 30000) {
    if (closed || !listening || discoveryError) return null;
    if (!peers.length) return 1;
    if (!nodeSnapshot) return null;
    const age = Date.now() - nodeSnapshot.time;
    return age >= 0 && age < maxAge ? nodeSnapshot.count : null;
  }

  function resetNodeCheck() {
    probeController?.abort();
    probeController = nodeCheck = nodeSnapshot = undefined;
  }

  function checkNodes() {
    if (closed || !listening || discoveryError || !peers.length) return;
    if (nodeCheck) return nodeCheck;
    if (nodeCount(COUNT_REFRESH_MS) !== null) return;
    const controller = new AbortController();
    probeController = controller;
    nodeCheck = probeNodes(controller.signal).finally(() => {
      if (probeController === controller) probeController = nodeCheck = undefined;
    });
    return nodeCheck;
  }

  async function probeNodes(signal) {
    // tsnet may see a peer before that peer has received our address. Retry
    // only missing proofs, without prolonging the lifetime of earlier ones.
    let pending = peers;
    let firstResult;
    for (let round = 0; !signal.aborted; round++) {
      const targets = pending.values();
      const missing = [];
      async function worker() {
        for (const peer of targets) {
          if (signal.aborted) return;
          try {
            if (await authenticate(peer, signal)) continue;
          } catch { /* The peer may not have a listener yet. */ }
          missing.push(peer);
        }
      }
      await Promise.all(Array.from({ length: Math.min(pending.length, 12) }, worker));
      if (signal.aborted) return;
      firstResult ??= Date.now();
      nodeSnapshot = { time: firstResult, count: 1 + peers.length - missing.length };
      const delay = JOIN_RETRY_MS[round];
      if (!bridge || !missing.length || !delay ||
          Date.now() - firstResult + delay >= COUNT_REFRESH_MS) return;
      pending = missing;
      await sleep(delay, undefined, { ref: false, signal }).catch(() => {});
    }
  }

  async function post(peer, card, timeoutMs, signal) {
    try {
      const challenge = await authenticate(peer, signal);
      if (!challenge || signal.aborted) return {};
      const data = JSON.stringify({ card, timeoutMs });
      return await request(peer, CARD_PATH, data, {
        ...(card.t === 'voice' && card.codec === 'ima4' ? { 'x-teneva-voice': 'ima4' } : {}),
        'x-agentreminder-challenge': challenge, 'x-agentreminder-proof': mac('card', listen, peer.address, challenge + data),
      }, signal);
    } catch (error) {
      if (!automatic && !signal.aborted && card.t !== 'dismiss') log('Tailnet peer unavailable', peer.address, error.code || error.message);
      return {};
    }
  }

  // The transport, never card.host or a board-provided thread ID, identifies the peer.
  const scope = () => mac('voice-scope', listen, listen, 'v1');
  const tickets = new Map();
  const receipts = new Map();
  async function allowedVoicePeer(address) {
    if (!config.approvers) return false;
    try { return (await config.approvers()).has(address); } catch { return false; }
  }
  const voiceTransport = {
    reachable(route) {
      return !closed && listening && !discoveryError && scope() === route.scope &&
        peers.some(peer => peer.address === route.address);
    },
    async send(route, id, attempt, bytes, valid, codec) {
      const peer = peers.find(p => p.address === route.address);
      if (!peer || !this.reachable(route)) return 'offline';
      // Ask the original computer to verify the notification and current permission
      // before any audio leaves this computer. Never retry an ambiguous submission.
      const check = await post(peer, { t: 'voice-check', id, attempt }, 0, AbortSignal.timeout(18000));
      if (!hex.test(check.ticket || '')) return ['expired','denied','busy','disabled'].includes(check.status) ? check.status : 'offline';
      if (!this.reachable(route) || !valid()) return 'changed';
      let result = await post(peer, { t: 'voice', id, attempt, ticket: check.ticket, codec, data: bytes.toString('base64') },
        0, AbortSignal.timeout(48000));
      if (!result.status && this.reachable(route) && valid()) {
        // A dropped response must never cause a second upload or a second turn.
        result = await post(peer, { t: 'voice-status', id, attempt }, 0, AbortSignal.timeout(9000));
      }
      return ['sent','busy','expired','denied','disabled','changed','missing','unsupported','silent','unavailable'].includes(result.status)
        ? result.status : 'unknown';
    },
  };
  hub.voice.mesh = voiceTransport;

  async function receiveVoice(card, address, res) {
    if (!hub.voice.peerRepliesAvailable) return { status: 'disabled' };
    const { id, attempt, ticket } = card;
    if (typeof id !== 'string' || !uuid.test(id) || !validAttempt(attempt)) return { status: 'invalid' };
    const route = { scope: scope(), address };
    const connected = () => !res.destroyed && voiceTransport.reachable(route);
    if (card.t === 'voice-status') {
      const receipt = receipts.get(attempt);
      if (!receipt || receipt.id !== id || receipt.address !== address ||
          receipt.scope !== route.scope || receipt.expires <= Date.now()) return { status: 'unknown' };
      return { status: receipt.status };
    }
    if (!hub.voice.crossEnabled) return { status: 'disabled' };
    if (card.t === 'voice') {
      const grant = tickets.get(ticket);
      if (!grant || grant.address !== address || grant.id !== id || grant.attempt !== attempt ||
          grant.expires <= Date.now() || grant.scope !== route.scope) return { status: 'expired' };
      tickets.delete(ticket);
    }
    const note = hub.voice.sharedNote(id, route.scope, address);
    if (!note || hub.voice.attempts.has(attempt)) return { status: 'expired' };
    if (hub.voice.running.has(note.sessionId)) return { status: 'busy' };
    const authorize = () => allowedVoicePeer(address);
    if (!(await authorize()) || !connected()) return { status: 'denied' };
    if (card.t === 'voice-check') {
      const now = Date.now();
      for (const [key, value] of tickets) if (value.expires <= now) tickets.delete(key);
      if (tickets.size >= 128) return { status: 'busy' };
      const value = nonce();
      tickets.set(value, { ...route, id, attempt, expires: now + 30000 });
      return { ticket: value };
    }
    const status = await hub.voice.acceptRemote(card, route.scope, address, connected, authorize);
    receipts.set(attempt, { ...route, id, status, expires: Date.now() + 90000 });
    if (receipts.size > 128) receipts.delete(receipts.keys().next().value);
    return { status };
  }

  // Only the isolated MicroLink test peer supplies this callback. Regular
  // Mac sessions must not expose board polling or accept device credentials.
  const pollBoard = typeof config.observeBoard === 'function' ? boardMailbox(hub, config.observeBoard) : null;
  const server = http.createServer(async (req, res) => {
    const reply = (code, result) => {
      if (res.destroyed) return;
      res.writeHead(code, { 'content-type': 'application/json' });
      res.end(JSON.stringify(result));
    };
    if (req.method !== 'POST' || ![CARD_PATH, PEER_PATH].includes(req.url)) return reply(404, {});
    const address = bridge ? req.headers['x-teneva-from'] : req.socket.remoteAddress;
    if (req.headers.origin || !peers.some(peer => peer.address === address)) return reply(403, {});
    const local = bridge ? listen : req.socket.localAddress;
    if (bridge && req.url === PEER_PATH && req.headers['x-sr-board'] === '1') {
      if (!pollBoard) return reply(403, {});
      try {
        const result = pollBoard(address, local, await readText(req, 256));
        if (!result) return reply(403, {});
        res.writeHead(200, { 'content-type': 'text/plain', 'content-length': Buffer.byteLength(result) });
        return res.end(result);
      } catch { return reply(400, {}); }
    }
    const proof = req.headers['x-agentreminder-proof'];
    if (req.url === PEER_PATH) {
      const probe = req.headers['x-agentreminder-probe'];
      if (typeof probe !== 'string' || !hex.test(probe) || !matches(proof, mac('probe', address, local, probe))) return reply(403, {});
      const now = Date.now();
      for (const [challenge, issued] of challenges) if (issued.expires <= now) challenges.delete(challenge);
      if (challenges.size >= 4096) return reply(429, {});
      const challenge = nonce();
      challenges.set(challenge, { address, expires: now + DELIVERY_TIMEOUT_MS });
      return reply(200, { challenge, proof: mac('peer', address, local, probe + challenge) });
    }
    try {
      const challenge = req.headers['x-agentreminder-challenge'];
      const issued = challenges.get(challenge);
      if (issued?.address !== address || issued.expires <= Date.now()) return reply(403, {});
      const longVoice = req.headers['x-teneva-voice'] === 'ima4';
      const data = await readText(req, longVoice ? 161024 : MAX_BODY);
      if (!challenges.has(challenge) || issued.expires <= Date.now() || !matches(proof, mac('card', address, local, challenge + data))) return reply(403, {});
      challenges.delete(challenge);
      const { card, timeoutMs } = JSON.parse(data);
      if (longVoice && !(card?.t === 'voice' && card.codec === 'ima4')) return reply(400, {});
      if (res.destroyed) return;
      if (card?.t === 'voice-check' || card?.t === 'voice' || card?.t === 'voice-status')
        return reply(200, await receiveVoice(card, address, res));
      if (card?.t === 'dismiss') {
        if (!notificationIds(card.ids).length) return reply(400, {});
        hub.dismissNotifications(card.ids, { relay: false });
        return reply(200, { ok: true });
      }
      if (!card || !uuid.test(card.id) || !['approval', 'notify'].includes(card.t) ||
          typeof card.host !== 'string' || typeof card.receivedTime !== 'string' ||
          !Number.isSafeInteger(card.ts)) return reply(400, {});
      if (card.t === 'notify') {
        const route = { scope: scope(), address, offered: card.voicePeer === 1, stream: card.voiceStream === 1 };
        return reply(200, { delivered: hub.notify(card, card, true, route) });
      }
      if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 3600000) return reply(400, {});
      if (hub.pending.has(card.id) || [...hub.pending.values()].some(pending => pending.target)) {
        return reply(200, { decision: null, reason: 'busy' });
      }
      const { id, promise } = hub.requestApproval(card, timeoutMs, null, null, card);
      res.on('close', () => { if (!res.writableEnded) hub.cancel(id, 'origin-gone'); });
      reply(200, await promise);
    } catch (_) { reply(400, {}); }
  });
  server.on('error', error => log('Tailnet listener error', error.code || error.message));
  function refreshVoice() {
    if ([...hub.deviceMessages.values()].some(note => hub.voice.routes.has(note))) hub.refreshVoice();
  }
  server.on('listening', () => {
    listening = true;
    log('Tailnet listener ready', listen, port);
    refreshVoice();
    if (bridge) void checkNodes();
  });
  server.on('close', () => { listening = false; resetNodeCheck(); });

  function stopListener() {
    return new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections?.();
    });
  }

  async function refresh() {
    if (refreshing || closed) return;
    refreshing = true;
    try {
      const next = await discover();
      if (closed) return;
      if (next.listen !== listen && server.listening) await stopListener();
      if (closed) return;
      const candidates = next.peers.map(address => ({ address, port }));
      const discovered = new Set(candidates.map(peerKey));
      if (listen !== next.listen || peers.length !== candidates.length ||
          peers.some(peer => !discovered.has(peerKey(peer)))) {
        peers = candidates;
        if (listening) refreshVoice();
        resetNodeCheck();
      }
      listen = next.listen;
      for (const id of peerDismissalVersions.keys()) {
        if (!discovered.has(id)) peerDismissalVersions.delete(id);
      }
      discoveryError = undefined;
      if (listen && !server.listening) {
        if (bridge) server.listen(bridge + '/in');
        else server.listen(port, listen);
      }
      else if (listen) {
        if (bridge && !nodeSnapshot) void checkNodes();
        void syncDismissals();
      }
    } catch (error) {
      if (error.message !== discoveryError) log('Tailnet discovery error', error.message);
      discoveryError = error.message;
      resetNodeCheck();
    } finally { refreshing = false; }
  }

  async function syncDismissals() {
    if (closed || !listening || syncingDismissals || !localDismissals.size) return;
    const version = dismissalVersion;
    const targets = peers.filter(peer => peerDismissalVersions.get(peerKey(peer)) !== version);
    if (!targets.length) return;
    syncingDismissals = true;
    const card = { t: 'dismiss', ids: [...localDismissals] };
    try {
      await Promise.all(targets.map(async peer => {
        const result = await post(peer, card, 0, AbortSignal.timeout(DELIVERY_TIMEOUT_MS));
        if (result.ok === true) peerDismissalVersions.set(peerKey(peer), version);
      }));
    } finally {
      syncingDismissals = false;
      if (version !== dismissalVersion) void syncDismissals();
    }
  }

  return {
    start() {
      dismissalTimer = setInterval(syncDismissals, 10000);
      dismissalTimer.unref();
      if (!automatic) return server.listen(port, listen);
      timer = setInterval(refresh, 10000);
      timer.unref();
      return refresh();
    },
    async close() {
      closed = true;
      resetNodeCheck();
      tickets.clear();
      receipts.clear();
      if (hub.voice.mesh === voiceTransport) {
        hub.voice.mesh = undefined;
        refreshVoice();
      }
      clearInterval(timer);
      clearInterval(dismissalTimer);
      await stopListener();
    },
    refresh, checkNodes,
    status: () => ({ listen, port, peers: peers.map(peer => peer.address), listening, automatic, nodeCount: nodeCount(),
      ...(discoveryError ? { error: discoveryError } : {}) }),
    outgoing,
    broadcastDismissals(ids) {
      for (const id of ids) {
        localDismissals.delete(id);
        localDismissals.add(id);
        if (localDismissals.size > DISMISSAL_LIMIT) localDismissals.delete(localDismissals.values().next().value);
      }
      ++dismissalVersion;
      void syncDismissals();
    },
    async approval(info, timeoutMs, res, localQuestion = null) {
      const card = hub.approvalCard(info, timeoutMs);
      const controller = new AbortController();
      const { signal } = controller;
      function cancel(reason) {
        controller.abort();
        hub.cancel(card.id, reason);
      }
      const close = () => { if (!res.writableEnded) cancel('hook-gone'); };
      res.on('close', close);
      const timer = setTimeout(() => cancel('timeout'), timeoutMs);
      let handoff;
      const handedOff = new Promise(resolve => {
        handoff = () => resolve({ decision: null, reason: 'menu-bar' });
      });
      outgoing.set(card.id, { card, handoff });
      try {
        const local = hub.requestApproval(info, timeoutMs, null, null, card, localQuestion).promise;
        // Local approvals stay available during outages. Recheck revocation before accepting a reply.
        async function policy() {
          if (!config.approvers) return bridge ? new Set() : null;
          try { return await config.approvers(); } catch { return new Set(); }
        }
        const permitted = peers.length ? policy() : null;
        const remote = peers.map(async peer => {
          const allowed = await permitted;
          if (closed || signal.aborted || (allowed && !allowed.has(peer.address))) return { decision: null, reason: 'no-device' };
          const result = await post(peer, card, timeoutMs, signal);
          if (result.decision !== 'allow' && result.decision !== 'deny' && result.action !== 'skip') {
            return { decision: null, reason: 'no-device' };
          }
          if (allowed && !(await policy()).has(peer.address)) return { decision: null, reason: 'revoked' };
          if (closed || signal.aborted) return { decision: null, reason: 'closed' };
          return { decision: result.action === 'skip' ? null : result.decision, action: result.action, reason: `tailnet:${peer.address}` };
        });
        const result = await Promise.race([firstDecision([local, ...remote]), handedOff]);
        // Peer responses above never forward indices or text. Only local controls have these routes.
        if (localQuestion && Number.isInteger(result.index)) return { index: result.index };
        if (localQuestion?.text && result.text) return { text: result.text };
        return { decision: result.decision, reason: result.reason };
      } finally {
        cancel('settled');
        clearTimeout(timer);
        res.off('close', close);
        outgoing.delete(card.id);
      }
    },
    async notify(info, desktop) {
      const card = hub.notificationCard(info);
      const local = hub.notify(info, card, false, undefined, desktop);
      const note = hub.deviceMessages.get(card.id);
      delete card.voicePeer;
      delete card.voiceStream;
      if (hub.voice.crossEnabled && config.approvers && peers.length && completion(note) && hub.voice.local.has(note)) {
        hub.voice.shared.set(note, { scope: scope(), peers: peers.map(p => p.address) });
        hub.voice.save();
        card.voicePeer = 1;
        card.voiceStream = 1;
      }
      const results = await Promise.all(peers.map(peer => post(peer, card, 0, AbortSignal.timeout(DELIVERY_TIMEOUT_MS))));
      return local + results.reduce((total, result) => total + (Number.isSafeInteger(result.delivered) && result.delivered > 0 ? result.delivered : 0), 0);
    },
  };
}

// Map only known helper messages to public diagnostics. Never forward stderr,
// which can contain paths, connection details or credentials.
function networkIssue(line) {
  if (line === 'hub unavailable') return 'hub-unavailable';
  if (line === 'invalid session' || /^hub status (401|403)$/.test(line)) return 'hub-session';
  if (line === 'hub status 429') return 'hub-limit';
  if (/^hub status \d{3}$/.test(line) || line === 'invalid grant') return 'hub-response';
  if (line === 'network join failed') return 'mesh-join';
  if (line === 'node disconnected') return 'mesh-disconnected';
  return 'mesh-failed';
}

// Only a confirmed Teneva enrollment can activate the embedded node.
// stdin carries the device credential and closes when the daemon exits.
function watchAccount(home, hub, log, update, executable = path.join(__dirname, 'smartreminder-mesh')) {
  const file = path.join(home, 'teneva', 'account.json');
  let active, retryAt = 0;

  const directory = path.dirname(file);
  let socket = path.join(directory, 'session.sock');
  let temporaryDirectory;
  let session, socketFailed = false, socketReported = false;
  const ready = /^ready:[0-9A-F-]{36}$/;
  function marker() {
    try { return fs.readFileSync(file, 'utf8'); } catch { return ''; }
  }
  function readAccount() {
    if (session?.generation !== marker()) session = undefined;
    return session;
  }

  // The menu unlocks Keychain once. No credential or peer key is written to disk.
  const listener = net.createServer(stream => {
    let body = '';
    stream.setTimeout(2000, () => stream.destroy());
    stream.on('error', () => stream.destroy());
    stream.on('data', chunk => {
      if (body.length + chunk.length > 512) return stream.destroy();
      body += chunk;
    });
    stream.on('end', () => {
      try {
        const { key, deviceToken, generation } = JSON.parse(body);
        if (!hex.test(key) || !hex.test(deviceToken) || !ready.test(generation) ||
            marker() !== generation) return;
        session = { key, deviceToken, generation };
        refresh();
      } catch { /* Discard incomplete sessions. */ }
    });
  });
  listener.maxConnections = 4;
  function socketError() {
    log('Cannot open private Teneva socket');
    socketFailed = true;
    refresh();
  }
  listener.on('error', socketError);
  try {
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const stat = fs.lstatSync(directory);
    if (!stat.isDirectory() || stat.uid !== process.getuid()) throw Error('Invalid directory');
    fs.chmodSync(directory, 0o700);
    // Match HubAccount.sessionSocket. The directory identity is independent of
    // path spelling, TMPDIR and Unicode normalization. Keep old paths when they fit.
    if (Buffer.byteLength(socket) >= 104) {
      const { dev, ino } = fs.lstatSync(directory, { bigint: true });
      const short = '/tmp/sr-hub-' + process.getuid() + '-' + BigInt.asUintN(32, dev) + '-' + ino;
      try { fs.mkdirSync(short, { mode: 0o700 }); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
      const parent = fs.lstatSync(short);
      if (!parent.isDirectory() || parent.uid !== process.getuid() || (parent.mode & 0o777) !== 0o700) {
        throw Error('Invalid private socket directory');
      }
      socket = path.join(short, 'session.sock');
      temporaryDirectory = short;
    }
    const existing = fs.lstatSync(socket, { throwIfNoEntry: false });
    if (existing) {
      if (!existing.isSocket() || existing.uid !== process.getuid()) throw Error('Invalid session socket');
      fs.unlinkSync(socket);
    }
    listener.listen(socket);
    listener.unref();
  } catch { socketError(); }

  function stop(node, failed) {
    if (active !== node) return;
    active = undefined;
    retryAt = failed ? Date.now() + 20000 : 0;
    update(undefined, failed || undefined);
    node.child.stdin.end();
    if (node.child.pid && node.child.exitCode === null && node.child.signalCode === null) {
      const kill = setTimeout(() => node.child.kill(), 2500);
      kill.unref();
      node.child.once('close', () => clearTimeout(kill));
    }
    Promise.resolve(node.mesh?.close()).finally(() => {
      fs.rmSync(node.directory, { recursive: true, force: true });
    });
  }

  function refresh() {
    // A local-only Mac has no session to hand off.
    if (socketFailed) {
      const enrolled = ready.test(marker());
      if (enrolled !== socketReported) {
        socketReported = enrolled;
        update(undefined, enrolled ? 'session-socket' : undefined);
      }
      return;
    }
    const account = readAccount();
    if (active) {
      if (active.token !== account?.deviceToken || active.key !== account?.key) stop(active, false);
      else if (Date.now() > active.deadline) stop(active, 'mesh-timeout');
      else return;
    }
    if (!account) {
      if (retryAt) update(undefined, undefined);
      retryAt = 0;
      return;
    }
    if (Date.now() < retryAt) return;
    let directory;
    try {
      directory = fs.mkdtempSync('/tmp/teneva-');
      const child = spawn(executable, [], { stdio: ['pipe', 'pipe', 'pipe'],
        env: { HOME: home, PATH: '/usr/bin:/bin', TS_NO_LOGS_NO_SUPPORT: 'true' } });
      const node = { child, directory, key: account.key, token: account.deviceToken, deadline: Date.now() + 90000 };
      active = node;
      let diagnostic = '';
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', chunk => { diagnostic = (diagnostic + chunk).slice(-512); });
      child.on('error', error => stop(node, error.code === 'ENOENT' ? 'mesh-missing' : 'mesh-start'));
      child.on('close', () => stop(node, networkIssue(diagnostic.trim().split('\n').pop())));
      // close follows failed writes, after the helper's diagnostic pipe has drained.
      child.stdin.on('error', () => child.kill());
      child.stdin.write(JSON.stringify({ token: node.token, directory }) + '\n');
      readline.createInterface({ input: child.stdout }).on('line', line => {
        if (active !== node) return;
        try {
          const state = JSON.parse(line);
          if (!isTailnetAddress(state.listen) || !Array.isArray(state.peers) || !state.peers.every(isTailnetAddress)) {
            throw new Error('Invalid network state');
          }
          node.state = state;
          node.deadline = Date.now() + 35000;
          if (node.mesh) return void node.mesh.refresh();
          const key = account.key;
          node.mesh = createMesh({ ...validateConfig({ key }), bridge: directory,
            approvers: () => allowedAddresses(node.token) }, hub, log, () => node.state);
          node.mesh.start();
          update(node.mesh);
        } catch { stop(node, 'mesh-invalid'); }
      });
    } catch {
      if (directory) fs.rmSync(directory, { recursive: true, force: true });
      retryAt = Date.now() + 20000;
      update(undefined, 'mesh-start');
    }
  }
  function closeListener() {
    listener.close();
    if (temporaryDirectory) {
      // Only remove an empty directory. A crash can leave a socket for the next launch.
      try { fs.rmdirSync(temporaryDirectory); } catch {}
    }
  }
  if (temporaryDirectory) process.once('exit', closeListener);
  refresh();
  const timer = setInterval(refresh, 1500);
  timer.unref();
  return () => {
    clearInterval(timer);
    session = undefined;
    process.off('exit', closeListener);
    closeListener();
    if (active) stop(active, false);
  };
}

module.exports = { boardMailbox, watchAccount, createMesh, validateConfig, discoverySnapshot, notificationIds, DISMISSAL_LIMIT };
