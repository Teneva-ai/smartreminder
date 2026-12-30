'use strict';

// The desktop history is independent of the grouped bell and the boards' replay
// window. Only the process that owns the daemon port opens this directory.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { completion } = require('./voice-history');

const day = 86400000;
const desktopInboxVersion = 5;
const retentionOptions = Object.freeze([1, 2, 3, 4, 5, 6, 7, 14, 30, 60, 90]);
const defaultDays = 30;
const validDays = value => retentionOptions.includes(value);
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const directory = home => path.join(home, 'desktop-inbox');
const privateEntry = stat => stat.uid === process.getuid() && !(stat.mode & 0o077);
const isRecord = name => name.endsWith('.json') && uuid.test(name.slice(0, -5));
const detailLimit = 16000;
const fields = { title: 180, detail: detailLimit, host: 120, project: 120, conversation: 180,
  sessionId: 128, receivedTime: 24, kind: 24, agent: 80 };

function record(source, local, detail) {
  if (!source || typeof source.id !== 'string' || !uuid.test(source.id) ||
      !Number.isSafeInteger(source.ts) || source.ts <= 0 || source.ts > Date.now() + 60000) return;
  const note = { id: source.id, ts: source.ts, unread: source.unread === true,
    sequence: Number.isSafeInteger(source.sequence) ? source.sequence : 0 };
  for (const [key, limit] of Object.entries(fields)) {
    const value = key === 'detail' ? detail ?? source.detail : source[key];
    if (typeof value === 'string') note[key] = value.length <= limit ? value :
      value.slice(0, limit - 1).replace(/[\ud800-\udbff]$/, '') + '…';
  }
  if (!note.title) return;
  // Never infer a destination from a title, host name, peer card or menu handoff.
  note.canReply = local === true && completion(note);
  if (local === true) note.localImages = true;
  return note;
}

class DesktopInbox {
  constructor(home, days, write, log) {
    this.days = validDays(days) ? days : defaultDays;
    this.write = write;
    this.log = log;
    this.notes = new Map();
    this.generation = randomUUID();
    this.cursor = 0;
    this.modified = new Map();
    this.nextExpiry = Infinity;
    const dir = directory(home);
    try {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const stat = fs.lstatSync(dir);
      if (!stat.isDirectory() || !privateEntry(stat)) throw Error();
      this.dir = dir;
      for (const name of fs.readdirSync(dir).filter(isRecord)) {
        try {
          const file = path.join(dir, name);
          const stat = fs.lstatSync(file);
          if (!stat.isFile() || !privateEntry(stat) || stat.size > 131072) throw Error();
          const data = JSON.parse(fs.readFileSync(file, 'utf8'));
          const note = record(data, data.canReply);
          if (note && data.localImages === true) note.localImages = true;
          if (!note || name !== note.id + '.json') throw Error();
          this.notes.set(note.id, note);
        } catch { this.warn(); }
      }
      this.prune(this.days);
    } catch { this.warn(); }
  }

  warn() {
    if (!this.warning) this.log('Desktop notification history storage is unavailable or incomplete');
    this.warning = true;
  }

  get revision() { return this.generation + '.' + this.cursor; }

  get status() {
    return { days: this.days, retentionOptions, revision: this.revision, warning: !!this.warning, itemActions: true, batchActions: true };
  }

  snapshot(previous) {
    // A read receipt should not download every message body again. The ordered
    // IDs also cover deletions. After a service restart, send a fresh snapshot.
    const cursor = typeof previous === 'string' && previous.startsWith(this.generation + '.')
      ? Number(previous.slice(this.generation.length + 1)) : NaN;
    const delta = Number.isSafeInteger(cursor) && cursor >= 0 && cursor <= this.cursor;
    const sorted = [...this.notes.values()].sort((a, b) => b.ts - a.ts || b.sequence - a.sequence);
    const changed = delta ? sorted.filter(note => this.modified.get(note.id) > cursor) : sorted;
    return { revision: this.revision, ...(delta ? { base: previous, order: sorted.map(n => n.id) } : {}),
      notifications: changed.map(({ sessionId, sequence, ...card }) => card) };
  }

  // Changing one read flag should never require rewriting days of other messages.
  persist(note, { remove = false, required = false } = {}) {
    // Explicit edits must be durable before acknowledging them. Incoming
    // notifications and expiry still work in memory when storage is unavailable.
    try {
      if (!this.dir) throw Error('Notification history unavailable');
      const file = path.join(this.dir, note.id + '.json');
      if (remove) fs.rmSync(file, { force: true });
      else this.write(file, JSON.stringify(note));
    } catch (error) {
      this.warn();
      if (required) throw error;
    }
    this.cursor++;
    if (remove) this.modified.delete(note.id);
    else this.modified.set(note.id, this.cursor);
  }

  add(source, local = false, detail) {
    const note = record(source, local, detail);
    if (!note || this.notes.has(note.id) || note.ts <= Date.now() - this.days * day) return;
    this.notes.set(note.id, note);
    this.nextExpiry = Math.min(this.nextExpiry, note.ts + this.days * day);
    this.persist(note);
    return note;
  }

  // An older bell supplies display data only. A separate, private local reply
  // record must agree with the entire identity of that particular completion.
  restoreLocalCompletion(saved) {
    if (saved?.origin !== 'local' || !completion(saved)) return;
    const note = this.notes.get(saved.id);
    if (!note || note.canReply || !completion(note) ||
        !['sessionId', 'host', 'ts', 'sequence', 'project', 'conversation', 'receivedTime']
          .every(key => note[key] === saved[key])) return;
    note.canReply = true;
    note.localImages = true;
    this.persist(note);
  }

  setUnread(id, unread, { required = false } = {}) {
    const note = this.notes.get(id);
    if (!note || note.unread === unread) return;
    this.persist({ ...note, unread }, { required });
    // A pending original-thread reply checks the identity of this object.
    note.unread = unread;
  }

  remove(id, { required = false } = {}) {
    const note = this.notes.get(id);
    if (!note) return;
    this.persist(note, { remove: true, required });
    this.notes.delete(id);
  }

  prune(days, now = Date.now()) {
    if (days === undefined && now < this.nextExpiry) return [];
    if (validDays(days)) this.days = days;
    this.nextExpiry = Infinity;
    const expired = [];
    for (const note of this.notes.values()) {
      const expiry = note.ts + this.days * day;
      if (expiry <= now) {
        expired.push(note.id);
        this.remove(note.id);
      } else this.nextExpiry = Math.min(this.nextExpiry, expiry);
    }
    return expired;
  }
}

function removeDesktopInbox(home) {
  const dir = directory(home);
  const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (!stat?.isDirectory() || !privateEntry(stat)) return;
  for (const name of fs.readdirSync(dir).filter(isRecord)) {
    const file = path.join(dir, name);
    if (fs.lstatSync(file).isFile()) fs.unlinkSync(file);
  }
  if (!fs.readdirSync(dir).length) fs.rmdirSync(dir);
}

module.exports = { DesktopInbox, desktopInboxVersion, validDays, removeDesktopInbox, detailLimit };
