'use strict';

const fs = require('node:fs');

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const attemptId = /^[0-9a-f]{32}$/;
const scopeId = /^[0-9a-f]{64}$/;
const address = value => typeof value === 'string' && require('node:net').isIPv4(value);
const completion = note => note?.agent === 'codex' && note.kind === 'done' &&
  typeof note.id === 'string' && uuid.test(note.id) &&
  typeof note.sessionId === 'string' && uuid.test(note.sessionId);
const validAttempt = value => typeof value === 'string' && attemptId.test(value);

// Only the daemon opens this file. A notification's payload and the menu upgrade
// handoff cannot grant local authority or supply the return address.
class VoiceHistory {
  constructor(hub) {
    this.hub = hub;
    this.local = new WeakSet();
    this.routes = new WeakMap();
    this.shared = new WeakMap();
    this.attempts = new Set();
  }
  // The local-only release must ignore consent saved by a cross-computer preview.
  get peerRepliesAvailable() { return false; }
  get crossEnabled() {
    return this.peerRepliesAvailable && this.hub.cfg.codexVoiceReplies === true && this.hub.cfg.codexVoicePeers === true;
  }
  open(file, write, log, restoredTitle = 'Codex task complete', onLocal) {
    this.file = file;
    this.write = write;
    this.log = log;
    if (!this.hub.cfg.codexVoiceReplies) return this.save();
    try {
      const stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.uid !== process.getuid() || (stat.mode & 0o077) || stat.size > 131072) throw Error();
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (data.version !== 1 || !Array.isArray(data.cards) || data.cards.length > 10 ||
          !Array.isArray(data.attempts) || !data.attempts.every(validAttempt)) throw Error();
      this.attempts = new Set(data.attempts.slice(-128));
      for (const saved of data.cards) {
        if (!completion(saved) || !Number.isSafeInteger(saved.ts) || !Number.isSafeInteger(saved.sequence) ||
            !['host', 'conversation', 'project', 'receivedTime'].every(k => typeof saved[k] === 'string' && saved[k].length <= 200)) continue;
        const { id, sessionId, host, conversation, project, ts, sequence, receivedTime, agent, kind } = saved;
        const { origin, scope, peers } = saved;
        if (origin !== 'local' && !(this.crossEnabled && address(origin) && scopeId.test(scope))) continue;
        if (!this.hub.deviceMessages.has(id)) {
          this.hub.storeNotification({ id, sessionId, host, conversation, project, ts, sequence, receivedTime,
            agent, kind, title: restoredTitle, unread: saved.unread === true });
        }
        const note = this.hub.deviceMessages.get(id);
        if (!completion(note) || note.sessionId !== sessionId || note.host !== host || note.ts !== ts) continue;
        if (origin === 'local') {
          this.local.add(note);
          onLocal?.(saved);
          if (this.crossEnabled && scopeId.test(scope) && Array.isArray(peers) && peers.every(address))
            this.shared.set(note, { scope, peers });
        } else {
          this.routes.set(note, { scope, address: origin, offered: true, stream: saved.stream === true });
        }
      }
    } catch (error) {
      if (error.code !== 'ENOENT') log('Ignoring invalid Codex reply history');
    }
  }
  save() {
    if (!this.file) return true;
    try {
      const cards = [];
      if (this.hub.cfg.codexVoiceReplies) {
        for (const note of this.hub.recentNotifications(true, this.hub.deviceMessages)) {
          if (!completion(note)) continue;
          const local = this.local.has(note);
          const route = this.routes.get(note);
          if (!local && !(this.crossEnabled && route?.offered)) continue;
          const { id, sessionId, agent, kind, host, conversation, project, ts, sequence, receivedTime, unread } = note;
          cards.push({ id, sessionId, agent, kind, host, conversation, project, ts, sequence, receivedTime, unread,
            origin: local ? 'local' : route.address,
            ...(this.crossEnabled && (local ? this.shared.get(note) : { scope: route.scope, stream: route.stream === true })) });
        }
      }
      if (!cards.length) fs.rmSync(this.file, { force: true });
      else this.write(this.file, JSON.stringify({ version: 1, cards, attempts: [...this.attempts] }));
      return true;
    } catch {
      this.log('Cannot save Codex reply history');
      return false;
    }
  }
  reserve(attempt) {
    if (!validAttempt(attempt) || this.attempts.has(attempt)) return false;
    this.attempts.add(attempt);
    if (this.attempts.size > 128) this.attempts.delete(this.attempts.values().next().value);
    return this.save();
  }
}

module.exports = { VoiceHistory, completion, validAttempt };
