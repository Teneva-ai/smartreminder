'use strict';

// A separate app-server cannot resume a thread while Desktop holds its writer.
// Ask the owning stdio bridge for a live check before sending any reply.
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const os = require('node:os');
const { randomUUID, createHash } = require('node:crypto');
const { createInterface } = require('node:readline');

const validText = text => typeof text === 'string' && text.length <= 4000 && !!text.trim() && !text.includes('\0');
const textInput = text => ({ type: 'text', text, text_elements: [] });

function directory(home, create) {
  let dir = path.join(home, 'voice-bridges');
  // Darwin limits the entire Unix socket path to 103 bytes.
  if (Buffer.byteLength(dir) > 80) {
    const key = createHash('sha256').update(home).digest('hex').slice(0, 20);
    dir = path.join('/tmp', `sr-voice-${process.getuid()}-${key}`);
  }
  if (create) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stat = fs.lstatSync(dir);
  if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o077)) throw Error('unavailable');
  return dir;
}

function messages(socket) {
  socket.setTimeout(12000, () => socket.destroy());
  socket.on('error', () => socket.destroy());
  socket.setEncoding('utf8');
  let bytes = 0;
  socket.on('data', data => { if ((bytes += data.length) > 650000) socket.destroy(); });
  const lines = createInterface({ input: socket });
  lines.on('error', () => socket.destroy());
  socket.on('close', () => lines.close());
  const reader = lines[Symbol.asyncIterator]();
  return async () => {
    const { value, done } = await reader.next();
    if (done) throw Error('disconnected');
    return JSON.parse(value);
  };
}

const send = (socket, data) => socket.write(JSON.stringify(data) + '\n');

function desktopBridge(home, write, enabled, trace) {
  const prefix = 'smartreminder-voice-' + randomUUID() + '-';
  const pending = new Map(), sessions = new Map();
  let sequence = 0;
  function rpc(socket, method, params) {
    return new Promise((resolve, reject) => {
      const id = prefix + (++sequence);
      const close = () => { pending.delete(id); reject(Error('disconnected')); };
      socket.once('close', close);
      pending.set(id, response => {
        socket.off('close', close);
        pending.delete(id);
        if (response.error) reject(Error('rejected'));
        else resolve(response.result);
      });
      write(JSON.stringify({ id, method, params }));
    });
  }

  async function handle(socket) {
    const read = messages(socket);
    const { threadId, lastTurn, model, kind } = await read();
    const typed = kind === 'text';
    if ((!typed && !enabled()) || typeof threadId !== 'string' || typeof lastTurn !== 'string' || !lastTurn ||
        typeof model !== 'string' || !model) return 'unavailable';
    if (sessions.has(threadId)) return 'busy';
    const session = { changed: false };
    sessions.set(threadId, session);
    try {
      const { thread } = await rpc(socket, 'thread/read', { threadId, includeTurns: true });
      if (thread?.id !== threadId || thread.status?.type === 'notLoaded') return 'unavailable';
      const last = thread.turns?.at(-1);
      if (thread.status?.type !== 'idle' || thread.canAcceptDirectInput !== true ||
          last?.status !== 'completed') return 'busy';
      if (thread.model !== model || last.id !== lastTurn || session.changed) return 'changed';
      send(socket, { status: 'ready', ...(typed ? { kind } : {}) });
      const { audio, text } = await read();
      if (session.changed || (!typed && !enabled()) || socket.destroyed) return 'changed';
      if (typed ? !validText(text) || audio !== undefined :
        typeof audio !== 'string' || !/^UklGR[A-Za-z0-9+/]+=*$/.test(audio) || audio.length > 640060)
        return 'invalid';
      // No arbitrary RPCs or client-supplied options cross the socket.
      const result = await rpc(socket, 'turn/start', {
        threadId, model, sandboxPolicy: { type: 'readOnly', networkAccess: false }, approvalPolicy: 'never',
        input: [typed ? textInput(text) : { type: 'audio', url: 'data:audio/wav;base64,' + audio }],
      });
      if (!result?.turn?.id) return 'unknown';
      return { status: 'sent', turnId: result.turn.id };
    } finally {
      sessions.delete(threadId);
    }
  }

  const server = net.createServer(socket => {
    handle(socket).catch(() => 'unknown').then(result => {
      trace('voice-original-thread', { status: result.status || result });
      if (!socket.destroyed) socket.end(JSON.stringify(typeof result === 'string' ? { status: result } : result) + '\n');
    });
  });
  server.on('error', error => trace('voice-bridge-error', { code: error.code }));
  try {
    server.listen(path.join(directory(home, true), process.pid + '.sock')).unref();
  } catch { trace('voice-bridge-error', { code: 'unavailable' }); }
  return {
    response(message) {
      if (message?.method || typeof message?.id !== 'string' || !message.id.startsWith(prefix)) return false;
      pending.get(message.id)?.(message);
      return true; // Also suppress late replies to our own requests.
    },
    observe(message) {
      const session = sessions.get(message?.params?.threadId);
      if (session && /^(turn\/|thread\/(settings\/update|resume|closed|status\/changed))/.test(message.method))
        session.changed = true;
    },
    close() { server.close(); },
  };
}

async function submitDesktop({ threadId, model, lastTurn, audio, text, valid, accepted,
  home = process.env.AGENTREMINDER_HOME || path.join(os.homedir(), '.agentreminder') }) {
  const typed = text !== undefined;
  if (typed && (!validText(text) || audio !== undefined)) throw Error('invalid');
  let dir, sockets;
  try {
    dir = directory(home, false);
    sockets = fs.readdirSync(dir, { withFileTypes: true }).filter(f => f.isSocket() && /^\d+\.sock$/.test(f.name));
  } catch { throw Error('busy'); }
  // Probe only with metadata. Never try another bridge after sending the input.
  for (const entry of sockets) {
    const socket = net.createConnection(path.join(dir, entry.name));
    const read = messages(socket);
    let committed = false;
    try {
      send(socket, { threadId, lastTurn, model, ...(typed ? { kind: 'text' } : {}) });
      const { status, kind } = await read();
      if (status === 'busy' || status === 'changed') throw Error(status);
      if (status !== 'ready') continue;
      if (typed && kind !== 'text') throw Error('unavailable');
      if (!valid()) throw Error('changed');
      committed = true;
      send(socket, typed ? { text } : { audio: audio.toString('base64') });
      const reply = await read();
      if (reply.status !== 'sent' || !reply.turnId) throw Error(reply.status === 'changed' ? 'changed' : 'unknown');
      accepted(reply.turnId);
      return;
    } catch (error) {
      if (committed || ['busy', 'changed', 'unavailable'].includes(error.message)) throw error;
    } finally { socket.destroy(); }
  }
  throw Error('busy');
}

module.exports = { desktopBridge, submitDesktop, validText, textInput };
