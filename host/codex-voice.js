'use strict';

const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const fs = require('node:fs');
const { VoiceHistory, completion, validAttempt } = require('./voice-history');
const { submitDesktop, validText, textInput } = require('./voice-desktop');
const desktop = '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex';
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

const steps = [
  7,8,9,10,11,12,13,14,16,17,19,21,23,25,28,31,34,37,41,45,50,55,60,66,73,80,88,97,
  107,118,130,143,157,173,190,209,230,253,279,307,337,371,408,449,494,544,598,658,
  724,796,876,963,1060,1166,1282,1411,1552,1707,1878,2066,2272,2499,2749,3024,3327,
  3660,4026,4428,4871,5358,5894,6484,7132,7845,8630,9493,10442,11487,12635,13899,
  15289,16818,18500,20350,22385,24623,27086,29794,32767,
];
const adjustments = [-1,-1,-1,-1,2,4,6,8];
const validLength = (length, codec) => codec === 'ima4' ? length >= 1600 && length <= 120000 :
  codec === undefined && length >= 2400 && length <= 48000;

// Both wire formats decode to 8 kHz mono PCM. Predictor state is per recording.
function wav(samples, codec) {
  const count = samples.length * (codec === 'ima4' ? 2 : 1);
  const out = Buffer.alloc(44 + count * 2);
  out.write('RIFF'); out.writeUInt32LE(out.length - 8, 4);
  out.write('WAVEfmt ', 8); out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22);
  out.writeUInt32LE(8000, 24); out.writeUInt32LE(16000, 28);
  out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34);
  out.write('data', 36); out.writeUInt32LE(out.length - 44, 40);
  let peak = 0, index = 0, predictor = 0;
  for (let i = 0; i < count; i++) {
    let sample;
    if (codec === 'ima4') {
      const code = (samples[i >> 1] >> ((i & 1) * 4)) & 15;
      const step = steps[index];
      const diff = (step >> 3) + (code & 4 ? step : 0) + (code & 2 ? step >> 1 : 0) + (code & 1 ? step >> 2 : 0);
      predictor = Math.max(-32768, Math.min(32767, predictor + (code & 8 ? -diff : diff)));
      index = Math.max(0, Math.min(88, index + adjustments[code & 7]));
      sample = predictor;
    } else {
      const value = samples[i] ^ 255;
      const magnitude = (((value & 15) * 8 + 132) << ((value >> 4) & 7)) - 132;
      sample = (value & 128 ? -1 : 1) * magnitude;
    }
    peak = Math.max(peak, Math.abs(sample));
    out.writeInt16LE(sample, 44 + i * 2);
  }
  if (peak < 96) throw new Error('silent');
  return out;
}

// Keep the app-server alive through completion. Never retry an ambiguous turn/start.
function submit(threadId, content, valid, accepted, binary = desktop, authorize) {
  if (!uuid.test(threadId)) return Promise.reject(new Error('thread'));
  const typed = typeof content === 'string';
  if (typed && (authorize || !validText(content))) return Promise.reject(new Error('invalid'));
  let handoff;
  return new Promise((resolve, reject) => {
    const child = spawn(binary, ['app-server'], { cwd: require('node:os').homedir(), stdio: ['pipe','pipe','ignore'] });
    const lines = createInterface({ input: child.stdout });
    let timer, closed = false, turnId, model, original;
    function finish(reason) {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      lines.close();
      child.stdin.end();
      child.kill();
      if (reason) reject(new Error(reason)); else resolve();
    }
    const write = message => child.stdin.write(JSON.stringify(message) + '\n');
    const rpc = (id, method, params) => write({ id, method, params });
    child.once('error', () => finish('unavailable'));
    child.once('exit', () => finish('disconnected'));
    child.stdin.on('error', () => finish('disconnected'));
    timer = setTimeout(() => finish('timeout'), 30000);
    lines.on('line', async line => {
      if (closed) return;
      try {
        const { id, method, params, result, error } = JSON.parse(line);
        if (method && id != null) {
          // This sidecar has no authority to approve tools or answer questions.
          write({ id, error: { code: -32601, message: 'Requires interactive approval' } });
          return;
        }
        if (method === 'turn/completed' && params.threadId === threadId && turnId && params.turn.id === turnId)
          return finish(params.turn.status === 'completed' ? null : 'failed');
        if (id == null) return;
        if (error) {
          // A completed thread can still be held open by another Codex process.
          if (id === 4 && /already has an active writer/i.test(error.message)) {
            // Only a definitive pre-submit conflict permits a local handoff.
            if (authorize) return finish('busy');
            handoff = { threadId, model, lastTurn: original.id, ...(typed ? { text: content } : { audio: content }),
              valid: () => valid(original), accepted };
            return finish();
          }
          if ((id === 2 || id === 4) && /not found|missing|does not exist|no rollout/i.test(error.message)) return finish('missing');
          return finish('rejected');
        }
        if (id === 1) {
          write({ method: 'initialized' });
          rpc(2, 'thread/read', { threadId, includeTurns: true });
        } else if (id === 2 || id === 4) {
          const t = result.thread;
          const last = t.turns.at(-1);
          if (t.id !== threadId) return finish('missing');
          if (t.status?.type === 'active' || t.canAcceptDirectInput === false ||
              last?.status !== 'completed' || !last.id) return finish('busy');
          if (!valid(last)) return finish('changed');
          if (id === 2) {
            model = t.model;
            if (!model || typeof model !== 'string') return finish('unsupported');
            original = last;
            if (typed) rpc(4, 'thread/resume', { threadId, model, sandbox: 'read-only', approvalPolicy: 'never' });
            else rpc(3, 'model/list', {});
          } else {
            if (last.id !== original.id || result.model !== model) return finish('changed');
            if (authorize && !(await authorize())) return finish('denied');
            if (closed || !valid(last)) return finish('changed');
            rpc(5, 'turn/start', { threadId, model, input: [
              typed ? textInput(content) : { type: 'audio', url: 'data:audio/wav;base64,' + content.toString('base64') }
            ] });
          }
        } else if (id === 3) {
          if (!result.data.some(m => m.id === model && m.inputModalities?.includes('audio')))
            return finish('unsupported');
          rpc(4, 'thread/resume', { threadId, model, sandbox: 'read-only', approvalPolicy: 'never' });
        } else if (id === 5) {
          turnId = result.turn.id;
          if (!turnId) return finish('rejected');
          clearTimeout(timer);
          timer = setTimeout(() => finish('timeout'), 15 * 60 * 1000);
          accepted(turnId);
        }
      } catch { finish('protocol'); }
    });
    rpc(1, 'initialize', { clientInfo: { name: 'smartreminder_voice', version: '1' } });
  }).then(() => handoff ? submitDesktop(handoff) : undefined);
}

class VoiceReplies extends VoiceHistory {
  constructor(hub, deliver = submit) {
    super(hub);
    this.deliver = deliver;
    this.used = new WeakSet();
    this.usbOffers = new WeakMap();
    this.running = new Set();
  }
  offer(link, id) {
    const note = this.eligible(link, id);
    if (!note) return false;
    if (link.kind === 'usb') {
      if (!this.usbOffers.has(note)) this.usbOffers.set(note, new Set());
      this.usbOffers.get(note).add(link.info.id);
    }
    return true;
  }
  refreshUsb(link) {
    // Only renew an earlier offer to this paired device. Never replay text or audio.
    if (link.kind !== 'usb' || !this.hub.usbPaired(link)) return;
    for (const [id, note] of this.hub.notificationSource(link)) {
      if (this.usbOffers.get(note)?.has(link.info.id) && this.eligible(link, id))
        link.send({ t: 'voice-ready', id });
    }
  }
  replyable(link, note) {
    // Only the paired device history can reopen a read notification.
    if (!this.hub.supportsHistory(link)) return note.unread;
    if (link.info.notificationHistoryById === true) return this.hub.deviceMessages.get(note.id) === note;
    return note.unread || this.hub.recentNotifications(true).includes(note);
  }
  sessions(link) {
    return link.info?.voiceSessions === 1 && link.info.notificationHistoryById === true && this.hub.supportsHistory(link);
  }
  reason(link, note) {
    if (!completion(note)) return 'missing';
    if (this.hub.cfg.codexVoiceReplies !== true) return 'disabled';
    if (this.local.has(note)) return '';
    const route = this.routes.get(note);
    if (!route) return 'expired';
    if (!this.crossEnabled) return 'peer-disabled';
    if (!route.offered) return 'peer-unavailable';
    if (!this.mesh?.reachable(route)) return 'offline';
    return '';
  }
  eligible(link, id) {
    const sessions = this.sessions(link);
    const note = (sessions ? this.hub.deviceMessages : this.hub.notifications).get(id);
    if (!note || !this.replyable(link, note) || this.reason(link, note) ||
        (!sessions && (!this.local.has(note) || this.used.has(note))) ||
        !this.hub.readyLinks().includes(link)) return;
    if (link.kind === 'usb' ? !this.hub.usbPaired(link) : !link.pairedDeviceId) return;
    return note;
  }
  // Only a completion generated here and shared with this specific peer can be resumed.
  sharedNote(id, scope, address) {
    const note = this.hub.deviceMessages.get(id);
    const grant = this.shared.get(note);
    if (this.crossEnabled && completion(note) && this.local.has(note) &&
        grant?.scope === scope && grant.peers.includes(address)) return note;
  }
  deliverLocal(note, content, valid, reply, authorize) {
    if (this.running.has(note.sessionId)) return reply('busy');
    this.running.add(note.sessionId);
    let sent = false;
    const failed = error => {
      if (sent) return;
      const status = ['busy', 'changed', 'missing', 'unsupported', 'denied', 'unavailable'].includes(error.message)
        ? error.message : 'unknown';
      this.log?.('Codex reply failed', status);
      reply(status);
    };
    try {
      this.deliver(note.sessionId, content, valid, () => { sent = true; reply('sent'); }, undefined, authorize)
        .catch(failed).finally(() => this.running.delete(note.sessionId));
    } catch (error) {
      this.running.delete(note.sessionId);
      failed(error);
    }
  }
  acceptRemote(card, scope, address, connected, authorize) {
    const { id, attempt, data, codec } = card;
    const note = this.sharedNote(id, scope, address);
    if (!note || !connected()) return 'expired';
    if (this.running.has(note.sessionId)) return 'busy';
    if (typeof data !== 'string' || data.length > (codec === 'ima4' ? 160000 : 64000)) return 'invalid';
    const bytes = Buffer.from(data, 'base64');
    if (!validLength(bytes.length, codec) || bytes.toString('base64') !== data) return 'invalid';
    let audio;
    try { audio = wav(bytes, codec); } catch { return 'silent'; }
    if (!this.reserve(attempt)) return 'unknown';
    return new Promise(resolve => this.deliverLocal(note, audio,
      () => connected() && this.sharedNote(id, scope, address) === note, resolve, authorize));
  }
  receive(link, msg) {
    const { id, seq, data, final, codec } = msg;
    const sessions = this.sessions(link);
    const attempt = sessions ? msg.attempt : undefined;
    const reply = status => link.send({ t: 'voice-result', id, seq, status, ...(sessions ? { attempt } : {}) });
    const fail = (status = 'invalid') => { this.clear(link); reply(status); };
    if (typeof id !== 'string' || !uuid.test(id) || !Number.isInteger(seq) || seq < 0 || seq >= (codec === 'ima4' ? 118 : 64) ||
        (sessions && !validAttempt(attempt))) return;
    if (codec !== undefined && !(codec === 'ima4' && sessions && link.info.voiceStream === 1)) return fail();
    const question = this.hub.pending.get(id);
    const note = question ? (this.hub.canSpeak(link, question) && codec === 'ima4' ? question.payload : null)
      : this.eligible(link, id);
    if (!note) return fail(sessions ? this.reason(link, this.hub.deviceMessages.get(id)) || 'expired' : 'invalid');
    const route = this.routes.get(note);
    if (codec === 'ima4' && route && !route.stream) return fail('peer-unavailable');
    if (sessions && this.attempts.has(attempt)) return fail('unknown');
    if (!route && this.running.has(note.sessionId)) return fail(sessions ? 'busy' : 'invalid');
    if (typeof data !== 'string' || data.length > 1368 || typeof final !== 'boolean') return fail();
    const bytes = Buffer.from(data, 'base64');
    if (bytes.toString('base64') !== data || !bytes.length || bytes.length > 1024 || (!final && bytes.length !== 1024)) return fail();
    if (seq === 0) {
      this.clear(link);
      link.voice = { note, attempt, codec, parts: [] };
    }
    const stream = link.voice;
    if (!stream || codec !== stream.codec || note !== stream.note || attempt !== stream.attempt || seq !== stream.parts.length) return fail();
    stream.parts.push(bytes);
    clearTimeout(stream.timer);
    if (!final) {
      stream.timer = setTimeout(() => this.clear(link), codec ? 16000 : 12000);
      return reply('next');
    }
    const raw = Buffer.concat(stream.parts);
    this.clear(link);
    if (!validLength(raw.length, codec)) return fail();
    let audio;
    try { audio = wav(raw, codec); } catch { return reply('silent'); }
    if (sessions && !this.reserve(attempt)) return reply('unknown');
    if (question) {
      // The originating bridge owns the question and its turn. Never resume it as a completion.
      if (!this.hub.answerQuestion(question, link, { audio: audio.toString('base64') })) reply('expired');
      return;
    }
    if (route) {
      this.mesh.send(route, id, attempt, raw, () => this.eligible(link, id) === note, codec)
        .then(reply, () => reply('unknown'));
      return;
    }
    if (!sessions) this.used.add(note);
    // A confirmed session reply continues at the current end of the same thread.
    // Legacy uploads are single-use and still bind to the original completion.
    const valid = last => sessions ? this.eligible(link, id) === note :
      (!last?.startedAt || last.startedAt * 1000 <= note.ts + 1000) &&
      this.hub.notifications.get(id) === note && this.replyable(link, note) &&
      this.hub.cfg.codexVoiceReplies === true && this.hub.readyLinks().includes(link);
    this.deliverLocal(note, audio, valid, reply);
  }
  abort(link, msg) {
    if (link.voice?.codec === 'ima4' && link.voice.attempt === msg.attempt)
      this.clear(link);
  }
  clear(link) {
    if (!link.voice) return;
    clearTimeout(link.voice.timer);
    for (const part of link.voice.parts) part.fill(0);
    delete link.voice;
  }
}
module.exports = { VoiceReplies, submit, wav, validText, available: () => fs.existsSync(desktop) };
