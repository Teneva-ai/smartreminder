'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Hub, Link } = require('../agentreminder');
const { wav } = require('../codex-voice');

function setup(t) {
  const id = 'AABBCCDDEEFF';
  const hub = new Hub({ codexVoiceReplies: true, pairedDevices: [{ id, key: '1'.repeat(64) }] });
  const sent = [], calls = [];
  const link = new Link('ble', id, line => sent.push(JSON.parse(line)), () => {}, hub);
  link.pairedDeviceId = id;
  hub.add(link);
  hub.onMessage(link, { t: 'hello', id, app: 'agentreminder', board: 'folotoy-passport' });
  t.after(() => link.close());
  hub.voice.deliver = async (thread, audio, valid, ack) => {
    calls.push({ thread, audio });
    assert(valid());
    ack('turn');
  };
  const info = { agent: 'codex', kind: 'done', sessionId: randomUUID(), title: 'done' };
  function part(id, seq, final = false) {
    const msg = { t: 'voice', id, seq, final, sessionId: randomUUID(), data: Buffer.alloc(1024, 50).toString('base64') };
    const line = JSON.stringify(msg) + '\n';
    link.feed(line.slice(0, 32));
    link.feed(line.slice(32));
    return sent.at(-1).status;
  }
  return { hub, info, sent, calls, part, link };
}

test('notification delivery, replay and dismissal never submit a Codex message', t => {
  const { hub, info, sent, calls, link, part } = setup(t);
  hub.notify(info);
  const { id } = sent.at(-1);
  hub.sendNotification(link, hub.notifications.get(id));
  assert.equal(sent.at(-1).id, id);
  hub.onMessage(link, { t: 'dismiss', ids: [id] });
  assert(!hub.notifications.has(id));
  assert.equal(part(id, 0), 'invalid');
  assert.deepEqual(calls, []);
});

test('confirmed audio uses only the original local notification thread, once', t => {
  const { hub, info, sent, calls, part } = setup(t);
  hub.notify(info);
  const { id, voiceReply } = sent.at(-1);
  assert.equal(voiceReply, true);
  assert.equal(part(id, 0), 'next');
  assert.equal(part(id, 1), 'next');
  assert.equal(calls.length, 0);
  assert.equal(part(id, 2, true), 'sent');
  assert.equal(calls[0].thread, info.sessionId);
  assert.equal(calls[0].audio.readUInt32LE(24), 8000);
  assert.equal(calls[0].audio.readUInt32LE(40), 6144);
  assert.equal(part(id, 0), 'invalid');
  assert.equal(calls.length, 1);
});

test('reject remote capabilities, out of order data and removed or disabled targets', t => {
  const { hub, info, sent, calls, part, link } = setup(t);
  const remote = hub.notificationCard({ ...info, voiceReply: true });
  hub.notify(remote, remote, true);
  assert(!sent.at(-1).voiceReply);
  assert.equal(part(remote.id, 0), 'invalid');
  hub.notify(info);
  const { id } = sent.at(-1);
  assert.equal(part(id, 0), 'next');
  assert.equal(part(id, 2, true), 'invalid');
  assert.equal(part(id, 0), 'next');
  hub.cfg.codexVoiceReplies = false;
  assert.equal(part(id, 1), 'invalid');
  hub.cfg.codexVoiceReplies = true;
  link.pairedDeviceId = null;
  assert.equal(part(id, 0), 'invalid');
  link.pairedDeviceId = link.info.id;
  hub.notifications.delete(id);
  assert.equal(part(id, 0), 'invalid');
  assert.equal(calls.length, 0);
});

test('skip other agents, missing thread identities and silent recordings', t => {
  const { hub, info, sent } = setup(t);
  for (const change of [{ agent: 'claude' }, { kind: 'input' }, { sessionId: 'latest' }]) {
    hub.notify({ ...info, ...change });
    assert(!sent.at(-1).voiceReply);
  }
  assert.throws(() => wav(Buffer.alloc(3000, 255)), /silent/);
});

test('voice and text resume only the original thread, with no fallback to creating or forking a thread', async t => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { submit } = require('../codex-voice');
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'voice-rpc-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const previous = process.env.AGENTREMINDER_HOME;
  process.env.AGENTREMINDER_HOME = root;
  t.after(() => {
    if (previous === undefined) delete process.env.AGENTREMINDER_HOME;
    else process.env.AGENTREMINDER_HOME = previous;
  });
  const threadId = randomUUID();
  const audio = wav(Buffer.alloc(3000, 77));
  const steps = ['initialize', 'initialized', 'thread/read', 'model/list', 'thread/resume', 'turn/start'];
  const cases = [
    ['ok', null, 6], ['busy', /busy/, 3], ['unsupported', /unsupported/, 4],
    ['missing', /missing/, 3], ['wrongRead', /missing/, 3],
    ['activeWriter', /busy/, 5], ['desktopWriter', null, 5],
    ['resumeFailed', /rejected/, 5], ['wrongResume', /missing/, 5], ['changed', /changed/, 5],
    ['interrupted', /disconnected/, 6]
  ];
  for (const [mode, error, count] of cases) {
    const binary = path.join(root, mode);
    const trace = binary + '.log';
    fs.writeFileSync(binary, `#!/usr/bin/env node
const mode = ${JSON.stringify(mode)};
const check = require('node:assert/strict');
const threadId = ${JSON.stringify(threadId)};
const thread = {id:threadId, model:'audio-test', turns:[{id:'original',status:mode==='busy'?'inProgress':'completed'}]};
const emit = r => console.log(JSON.stringify(r));
require('node:readline').createInterface({input:process.stdin}).on('line', line => {
  const {id,method,params} = JSON.parse(line);
  require('node:fs').appendFileSync(${JSON.stringify(trace)}, method + '\\n');
  if (!id) return;
  if (method === 'initialize') return emit({id,result:{}});
  if (method === 'model/list') return emit({id,result:{data:[{id:thread.model,inputModalities:mode==='unsupported'?['text']:['audio']}]}});
  check.equal(params.threadId,threadId);
  if (method === 'thread/read') {
    if (mode === 'missing') return emit({id,error:{message:'missing'}});
    if (mode === 'wrongRead') thread.id = require('node:crypto').randomUUID();
    return emit({id,result:{thread}});
  }
  if (method === 'thread/resume') {
    if (mode === 'activeWriter' || mode === 'desktopWriter') return emit({id,error:{code:-32600,message:'thread '+threadId+' already has an active writer'}});
    check.equal(params.sandbox,'read-only');
    if (mode === 'resumeFailed') return emit({id,error:{message:'unavailable'}});
    if (mode === 'wrongResume') thread.id = require('node:crypto').randomUUID();
    if (mode === 'changed') thread.turns[0].id = 'changed';
    return emit({id,result:{thread,model:thread.model}});
  }
  check.equal(method,'turn/start');
  if (mode === 'interrupted') process.exit(1);
  check.equal(mode,'ok');
  check.equal(params.input.length,1);
  check.equal(params.input[0].type,'audio');
  check.ok(params.input[0].url.startsWith('data:audio/wav;base64,UklGR'));
  emit({id,result:{turn:{id:'reply'}}});
  emit({method:'turn/completed',params:{threadId,turn:{id:'reply',status:'completed'}}});
});
`, { mode: 0o700 });
    const ack = [], desktopCalls = [];
    let owner;
    if (mode === 'desktopWriter') {
      owner = require('../voice-desktop').desktopBridge(root, line => {
        const { id, method, params } = JSON.parse(line);
        desktopCalls.push({ method, params });
        const thread = { id: threadId, model: 'audio-test', status: { type: 'idle' }, canAcceptDirectInput: true,
          turns: [{ id: 'original', status: 'completed' }] };
        owner.response({ id, result: method === 'thread/read' ? { thread } : { turn: { id: 'reply' } } });
      }, () => true, () => {});
      t.after(() => owner.close());
    }
    const send = submit(threadId, audio, () => true, turn => ack.push(turn), binary);
    if (error) await assert.rejects(send, error);
    else await send;
    assert.deepEqual(fs.readFileSync(trace, 'utf8').trim().split('\n'), steps.slice(0, count), mode);
    assert.deepEqual(ack, mode === 'ok' || owner ? ['reply'] : []);
    if (owner) {
      assert.deepEqual(desktopCalls.map(c => c.method), ['thread/read', 'turn/start']);
      assert(desktopCalls.every(c => c.params.threadId === threadId));
      assert.equal(desktopCalls[1].params.input[0].url, 'data:audio/wav;base64,' + audio.toString('base64'));
    }
    // Text skips the audio model probe. It must still stop on every ambiguous
    // or changed destination and hand off only on a definite writer conflict.
    if (mode === 'ok' || mode === 'unsupported') continue;
    fs.writeFileSync(trace, '');
    const textAck = [];
    desktopCalls.length = 0;
    const typed = submit(threadId, '继续', () => true, turn => textAck.push(turn), binary);
    if (error) await assert.rejects(typed, error);
    else await typed;
    assert.deepEqual(fs.readFileSync(trace, 'utf8').trim().split('\n'),
      steps.slice(0, count).filter(step => step !== 'model/list'), mode);
    assert.deepEqual(textAck, owner ? ['reply'] : []);
    if (owner) {
      assert.deepEqual(desktopCalls.map(c => c.method), ['thread/read', 'turn/start']);
      assert(desktopCalls.every(c => c.params.threadId === threadId));
      assert.deepEqual(desktopCalls[1].params.input, [{ type:'text', text:'继续', text_elements:[] }]);
    }
  }
});

test('a fresh USB proof restores only previous offers to that Passport without repeating the card', t => {
  const { createHmac } = require('node:crypto');
  const devices = ['AABBCCDDEEFF', '010203040506'].map((id, i) =>
    ({ id, key: String(i + 1).repeat(64), wifiHost: 'device-' + i + '.local' }));
  const hub = new Hub({ codexVoiceReplies: true, pairedDevices: devices });
  function connect({ id, key }) {
    const sent = [];
    const link = new Link('usb', id, line => sent.push(JSON.parse(line)), () => {}, hub);
    hub.add(link);
    t.after(() => link.close());
    const hello = (secret = key) => {
      const pairNonce = link.pairNonce;
      const pairProof = createHmac('sha256', Buffer.from(secret, 'hex'))
        .update('agentreminder-usb-v1:' + id + ':' + pairNonce).digest('hex');
      hub.onMessage(link, { t: 'hello', app: 'agentreminder', id, board: 'folotoy-passport',
        wifi: 1, usbPairVersion: 1, ble_paired: true, pairNonce, pairProof, voiceRefresh: true });
      return sent.filter(m => m.t === 'voice-ready');
    };
    hello();
    return { link, sent, hello };
  }
  const original = connect(devices[0]);
  const notify = () => hub.notify({ agent: 'codex', kind: 'done', sessionId: randomUUID(), title: 'clip' });
  notify();
  const { id } = original.sent.at(-1);
  notify();
  hub.notifications.get(original.sent.at(-1).id).unread = false;
  notify();
  hub.voice.used.add(hub.notifications.get(original.sent.at(-1).id));
  const other = connect(devices[1]);
  hub.heartbeat();
  assert.deepEqual(other.hello(), []);
  assert.deepEqual(original.hello('a'.repeat(64)), []);
  hub.heartbeat();
  assert.deepEqual(original.hello(), [{ t: 'voice-ready', id }]);
  assert.equal(original.sent.filter(m => m.t === 'notify').length, 3);
  original.link.close();
  const restored = connect(devices[0]);
  assert.deepEqual(restored.sent.at(-1), { t: 'voice-ready', id });
  hub.cfg.codexVoiceReplies = false;
  hub.heartbeat();
  assert.equal(restored.hello().length, 1);
});

test('a completion arriving before turn/completed retains Reply without allowing concurrent audio', async t => {
  const { hub, info, sent, part } = setup(t);
  let complete, submitted = 0;
  hub.voice.deliver = (thread, audio, valid, ack) => {
    assert.equal(thread, info.sessionId);
    assert(valid());
    submitted++;
    ack('turn');
    return new Promise(resolve => { complete = resolve; });
  };
  hub.notify(info);
  const first = sent.at(-1).id;
  const send = id => {
    assert.equal(part(id, 0), 'next');
    assert.equal(part(id, 1), 'next');
    assert.equal(part(id, 2, true), 'sent');
  };
  send(first);
  hub.notify({ ...info, detail: 'response' });
  const followUp = sent.at(-1);
  assert.notEqual(followUp.id, first);
  assert.equal(followUp.voiceReply, true);
  assert.equal(part(followUp.id, 0), 'invalid');
  assert.equal(submitted, 1);
  complete();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(part(first, 0), 'invalid');
  send(followUp.id);
  assert.equal(submitted, 2);
  complete();
});

test('Passport can reply once from recent read history without resurrecting deleted, old or remote offers', t => {
  const { hub, info, sent, calls, part, link } = setup(t);
  link.info.notificationHistory = 10;
  hub.notify(info);
  const { id } = sent.at(-1);
  hub.onMessage(link, { t: 'read', ids: [id] });
  assert.equal(hub.notifications.get(id).unread, false);
  assert.equal(hub.voice.offer(link, id), true);
  assert.equal(calls.length, 0);
  assert.equal(part(id, 0), 'next');
  assert.equal(part(id, 1), 'next');
  assert.equal(part(id, 2, true), 'sent');
  assert.equal(calls[0].thread, info.sessionId);
  assert.equal(part(id, 0), 'invalid');
  const add = () => {
    hub.notify({ ...info, sessionId: randomUUID() });
    const noteId = sent.at(-1).id;
    hub.markNotificationsRead([noteId]);
    return noteId;
  };
  const expired = add();
  for (let i = 0; i < 10; i++) add();
  assert(!hub.voice.offer(link, expired));
  const cleared = add();
  hub.dismissNotifications([cleared]);
  assert(!hub.voice.offer(link, cleared));
  const remote = hub.notificationCard({ ...info, sessionId: randomUUID() });
  hub.notify(remote, remote, true);
  hub.markNotificationsRead([remote.id]);
  assert(!hub.voice.offer(link, remote.id));
  assert.equal(calls.length, 1);
});

test('Legacy Passport keeps earlier turns read-only and can reply to the latest after automatic read', t => {
  const { hub, info, sent, calls, link, part } = setup(t);
  Object.assign(link.info, { notificationHistory: 10, notificationHistoryById: true });
  hub.notify(info);
  const old = sent.at(-1).id;
  hub.notify(info);
  const latest = sent.at(-1).id;
  hub.markNotificationsRead([old, latest]);
  assert.equal(hub.deviceMessages.size, 2);
  assert.equal(part(old, 0), 'invalid');
  assert.equal(calls.length, 0);
  assert.equal(part(latest, 0), 'next');
  assert.equal(part(latest, 1), 'next');
  assert.equal(part(latest, 2, true), 'sent');
  assert.deepEqual(calls.map(call => call.thread), [info.sessionId]);
  assert.equal(part(latest, 0), 'invalid');
});

function sessionBoard(t, hub, board = 'folotoy-passport') {
  const id = 'AABBCCDDEEFF', sent = [];
  const link = new Link('ble', id, line => sent.push(JSON.parse(line)), () => {}, hub);
  link.pairedDeviceId = id;
  hub.add(link);
  hub.onMessage(link, { t: 'hello', id, app: 'agentreminder', board,
    notificationHistory: 10, notificationHistoryById: true, voiceSessions: 1, voiceStream: 1 });
  t.after(() => link.close());
  const send = async (id, attempt, count = 3, codec) => {
    for (let seq = 0; seq < count; seq++) {
      const data = Buffer.alloc(codec ? (seq === 117 ? 192 : 1024) : (seq === 46 ? 896 : 1024), 50).toString('base64');
      hub.onMessage(link, { t: 'voice', id, attempt, codec, data, seq, final: seq === count - 1, sessionId: randomUUID() });
      for (let n = 0; n < 300 && !sent.some(m => m.attempt === attempt && m.seq === seq); n++)
        await new Promise(resolve => setTimeout(resolve, 10));
      const result = sent.findLast(m => m.attempt === attempt && m.seq === seq);
      assert(result, 'missing acknowledgement ' + seq);
      if (result.status !== 'next') return result.status;
    }
  };
  return { link, sent, send };
}

const sessionConfig = () => ({ codexVoiceReplies: true, codexVoicePeers: true,
  pairedDevices: [{ id: 'AABBCCDDEEFF', key: '1'.repeat(64) }] });
const nextAttempt = () => randomUUID().replaceAll('-', '');

test('session replies survive a restart and use the original thread on each confirmation', async t => {
  const fs = require('node:fs'), path = require('node:path');
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'voice-history-'));
  const file = path.join(root, 'history.json');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const open = () => {
    const hub = new Hub(sessionConfig());
    hub.voice.open(file, (file, text) => fs.writeFileSync(file, text, { mode: 0o600 }), () => {});
    return hub;
  };
  const first = open();
  const info = { agent: 'codex', kind: 'done', sessionId: randomUUID(), title: 'private body', detail: 'private detail' };
  for (let i = 0; i < 12; i++) first.notify(info);
  const original = [...first.deviceMessages.keys()][0];
  first.markNotificationsRead([original]);
  const log = fs.readFileSync(file, 'utf8');
  assert(!log.includes('private'));
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  const hub = open(), calls = [];
  const board = sessionBoard(t, hub);
  hub.voice.deliver = async (thread, audio, valid, ack) => {
    assert(valid({ startedAt: Date.now() / 1000 + 60 }));
    calls.push(thread);
    ack('turn');
  };
  assert.equal(hub.deviceMessages.size, 10);
  assert.equal(hub.deviceMessages.get(original).unread, false);
  assert.equal(hub.notifications.size, 1);
  assert(hub.voice.offer(board.link, original));
  const attempt = nextAttempt();
  assert.equal(await board.send(original, attempt), 'sent');
  assert.equal(await board.send(original, attempt), 'unknown');
  assert.equal(await board.send(original, nextAttempt()), 'sent');
  assert.deepEqual(calls, [info.sessionId, info.sessionId]);
  const restored = open();
  assert.equal(await sessionBoard(t, restored).send(original, attempt), 'unknown');
  hub.dismissNotifications([original]);
  assert(!open().deviceMessages.has(original));
  hub.cfg.codexVoiceReplies = false;
  hub.voice.save();
  assert(!fs.existsSync(file));
});

test('local-only release keeps peer completions read-only even with preview consent and offers', async t => {
  const hub = new Hub(sessionConfig());
  const board = sessionBoard(t, hub);
  const info = { agent: 'codex', kind: 'done', sessionId: randomUUID(), title: 'remote result' };
  const card = hub.notificationCard({ ...info, voiceReply: true, voiceRemote: true, voicePeer: 1,
    voiceReason: 'peer-disabled', voiceStream: 1 });
  const route = { scope: 'a'.repeat(64), address: '127.0.0.1', offered: true, stream: true };
  hub.voice.mesh = { reachable: () => true, send: t.mock.fn() };
  assert.equal(hub.voice.crossEnabled, false);
  assert.equal(hub.notify(info, card, true, route), 1);
  const received = board.sent.at(-1);
  assert.equal(received.title, info.title);
  for (const field of ['voiceReply', 'voiceRemote', 'voicePeer', 'voiceReason', 'voiceStream'])
    assert.equal(received[field], undefined);
  assert.equal(await board.send(card.id, nextAttempt()), 'peer-disabled');
  assert.equal(hub.voice.mesh.send.mock.callCount(), 0);
  hub.notify({ ...info, host: 'other-host.invalid' });
  const forwarded = board.sent.at(-1);
  assert(!forwarded.voiceReply && !forwarded.voiceReason);
  assert.equal(await board.send(forwarded.id, nextAttempt()), 'expired');
  hub.notify({ ...info, title: 'local result' });
  assert.equal(board.sent.at(-1).voiceReply, true);
});

test('deferred Tailnet replies send confirmed audio only to the issuing peer and check live policy', async t => {
  const { createMesh } = require('../tailnet');
  const { once } = require('node:events');
  const host = '127.0.0.1', calls = [];
  const [origin, target] = [new Hub(sessionConfig()), new Hub(sessionConfig())];
  for (const hub of [origin, target]) t.mock.getter(hub.voice, 'peerRepliesAvailable', () => true);
  let allowed = true;
  const peers = [[], []];
  const meshes = [origin, target].map((hub, i) => createMesh({
    listen: host, port: 0, peers: peers[i], key: 'a1'.repeat(32),
    approvers: async () => new Set(allowed ? [host] : []),
  }, hub, () => {}));
  t.after(() => Promise.all(meshes.map(m => m.close())));
  const servers = meshes.map(mesh => mesh.start());
  await Promise.all(servers.map(server => once(server, 'listening')));
  for (let i = 0; i < 2; i++) peers[i].push({ address: host, port: servers[1-i].address().port });
  const board = sessionBoard(t, target);
  const info = { agent: 'codex', kind: 'done', sessionId: randomUUID(), title: 'test' };
  await meshes[0].notify(info);
  const card = board.sent.find(m => m.t === 'notify');
  assert(card.voiceReply && card.voiceRemote && card.voiceStream === 1);
  await meshes[0].notify(info);
  const route = target.voice.routes.get(target.deviceMessages.get(card.id));
  assert.equal(route.address, host);
  assert(!origin.voice.sharedNote(card.id, route.scope, '127.0.0.2'));
  assert(!target.voice.local.has(target.deviceMessages.get(card.id)));
  target.voice.deliver = async () => { throw Error('wrong host'); };
  origin.voice.deliver = async (id, audio, valid, ack, _, authorize) => {
    assert(valid() && await authorize());
    calls.push({ id, bytes: audio.length });
    ack('turn');
  };
  allowed = false;
  assert.equal(await board.send(card.id, nextAttempt()), 'denied');
  assert.deepEqual(calls, []);
  allowed = true;
  // Drop the response after acceptance. A status lookup must not replay the audio.
  let uploads = 0;
  servers[0].prependListener('request', (req, res) => {
    if (Number(req.headers['content-length']) > 64000) {
      uploads++;
      res.end = () => res.destroy();
    }
  });
  const onceOnly = nextAttempt();
  assert.equal(await board.send(card.id, onceOnly, 47), 'sent');
  assert.equal(uploads, 1);
  assert.equal(await board.send(card.id, onceOnly), 'unknown');
  assert.deepEqual(calls, [{ id: info.sessionId, bytes: 96044 }]);
  assert.equal(await board.send(card.id, nextAttempt(), 118, 'ima4'), 'sent');
  assert.equal(uploads, 2);
  assert.deepEqual(calls[1], { id: info.sessionId, bytes: 480044 });
  origin.voice.running.add(info.sessionId);
  assert.equal(await board.send(card.id, nextAttempt()), 'busy');
  origin.voice.running.clear();
  origin.cfg.codexVoicePeers = false;
  assert.equal(await board.send(card.id, nextAttempt()), 'disabled');
  origin.cfg.codexVoicePeers = true;
  origin.dismissNotifications([card.id]);
  assert.equal(await board.send(card.id, nextAttempt()), 'expired');
  assert.equal(calls.length, 2);
  await meshes[0].close();
  assert.equal(await board.send(card.id, nextAttempt()), 'offline');
});


for (const model of ['folotoy-passport', 'waveshare-amoled-2.16'])
test(model + ' live speech remains local until release, clears on abort, rejects mixed and oversized clips', async t => {
  const hub = new Hub(sessionConfig());
  const { link, sent, send } = sessionBoard(t, hub, model);
  const info = { agent: 'codex', kind: 'done', sessionId: randomUUID(), title: 'talk' };
  hub.notify(info);
  const { id, voiceStream } = sent.at(-1);
  assert.equal(voiceStream, 1);
  const calls = [];
  hub.voice.deliver = async (thread, audio, valid, ack) => {
    assert(valid());
    calls.push([thread, audio.length]);
    ack('turn');
  };
  const attempt = nextAttempt();
  const chunk = { t: 'voice', id, attempt, data: Buffer.alloc(1024, 50).toString('base64'), codec: 'ima4', final: false };
  for (let seq = 0; seq < 117; seq++) hub.onMessage(link, { ...chunk, seq });
  assert.equal(sent.at(-1).status, 'next');
  assert.equal(calls.length, 0);
  const stored = link.voice.parts[0];
  hub.onMessage(link, { t: 'voice-abort', attempt: nextAttempt() });
  assert(link.voice);
  hub.onMessage(link, { t: 'voice-abort', attempt });
  assert(!link.voice && stored.every(byte => byte === 0));
  hub.onMessage(link, { ...chunk, seq: 117, final: true });
  assert.equal(sent.at(-1).status, 'invalid');
  hub.onMessage(link, { ...chunk, seq: 0 });
  hub.onMessage(link, { ...chunk, seq: 1, codec: undefined, final: true });
  assert.equal(sent.at(-1).status, 'invalid');
  assert.equal(await send(id, nextAttempt(), 1, 'ima4'), 'invalid');
  assert.equal(await send(id, nextAttempt(), 117, 'ima4'), 'sent');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(await send(id, nextAttempt(), 118, 'ima4'), 'sent');
  assert.deepEqual(calls, [[info.sessionId, 479276], [info.sessionId, 480044]]);
  await new Promise(resolve => setImmediate(resolve));
  for (let seq = 0; seq < 118; seq++) hub.onMessage(link, { ...chunk, seq, final: seq === 117 });
  assert.equal(sent.at(-1).status, 'invalid');
  assert.equal(calls.length, 2);
  assert.throws(() => wav(Buffer.alloc(32000), 'ima4'), /silent/);
});

test('both paired models answer a live question once, independently of an approval', async t => {
  for (const mode of ['voice', 'option', 'disabled', 'legacy']) {
    const { hub, sent, link, calls } = setup(t);
    hub.cfg.codexVoiceReplies = mode !== 'disabled';
    const features = { interaction: true, notificationHistory: 10, notificationHistoryById: true,
      voiceSessions: 1, voiceStream: 1, questionPicker: 1 };
    Object.assign(link.info, features);
    const id = 'FFEEDDCCBBAA';
    hub.cfg.pairedDevices.push({ id, key: '2'.repeat(64) });
    const copies = [];
    const wave = new Link('ble', id, line => copies.push(JSON.parse(line)), () => {}, hub);
    wave.pairedDeviceId = id;
    hub.add(wave);
    hub.onMessage(wave, { t: 'hello', app: 'agentreminder', id, board: 'waveshare-amoled-2.16', ...features });
    if (mode === 'legacy') delete wave.info.questionPicker;
    t.after(() => wave.close());
    const approval = hub.requestApproval({ agent: 'codex', title: 'approve' }, 2000);
    const q = { options: ['A', 'B', 'C', 'D'], voice: true, title: 'Choose' };
    const card = hub.requestApproval({ agent: 'codex', interaction: true, sessionId: randomUUID(),
      reason: 'Choose\n1. A\n2. B\n3. C\n4. D' }, 2000, null, null, null, q);
    assert.deepEqual(sent.at(-1).questionOptions, q.options);
    assert.equal(!!sent.at(-1).voiceReply, mode !== 'disabled');
    assert.equal(!!copies.at(-1).questionOptions, mode !== 'legacy');
    const select = (device, index) => hub.onMessage(device, { t: 'decision', id: card.id, decision: 'choice', index });
    select(link, 4);
    select(link, -1);
    if (mode === 'legacy') select(wave, 0);
    assert(hub.pending.has(card.id));
    if (mode === 'voice') {
      for (let seq = 0; seq < 2; ++seq) hub.onMessage(wave, { t: 'voice', id: card.id, seq,
        attempt: 'a'.repeat(32), codec: 'ima4', data: Buffer.alloc(1024, 50).toString('base64'), final: seq === 1 });
      assert.match((await card.promise).audio, /^UklGR/);
    } else {
      select(link, 3);
      select(wave, 1);
      assert.deepEqual(await card.promise, { index: 3 });
    }
    assert.equal(sent.at(-1).t, 'resolved');
    assert.equal(copies.at(-1).t, 'resolved');
    assert(hub.pending.has(approval.id));
    assert.deepEqual(calls, []);
    hub.cancel(approval.id, 'end');
  }
});
