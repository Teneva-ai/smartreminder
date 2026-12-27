'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { desktopBridge, submitDesktop } = require('../voice-desktop');
const { ApprovalBridge } = require('../codex-approval-proxy');

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sr-voice-'));
  const threadId = randomUUID(), lastTurn = randomUUID(), model = 'audio-test';
  const thread = { id: threadId, model, status: { type: 'idle' }, canAcceptDirectInput: true,
    turns: [{ id: lastTurn, status: 'completed' }] };
  const calls = [], desktop = [], accepted = [], errors = [];
  let enabled = true, rejectStart = false;
  const bridge = new ApprovalBridge({
    toDesktop: line => desktop.push(JSON.parse(line)),
    toServer: line => {
      const msg = JSON.parse(line);
      calls.push(msg);
      if (msg.method === 'thread/read') bridge.fromServer(JSON.stringify({ id: msg.id, result: { thread } }));
      if (msg.method === 'turn/start' && msg.id !== 1) bridge.fromServer(JSON.stringify(rejectStart ?
        { id: msg.id, error: { message: 'failed' } } : { id: msg.id, result: { turn: { id: 'reply' } } }));
    },
  });
  bridge.voice = desktopBridge(home, bridge.toServer, () => enabled, (event, data) => {
    if (event === 'voice-bridge-error') errors.push(data);
  });
  t.after(() => {
    bridge.voice.close();
    fs.rmSync(home, { recursive: true, force: true });
    assert.deepEqual(errors, []);
  });
  const submit = (valid = () => true) => submitDesktop({ home, threadId, lastTurn, model,
    audio: Buffer.from('RIFF\0\0\0\0WAVE'), valid, accepted: id => accepted.push(id) });
  const type = (text, valid = () => true) => submitDesktop({ home, threadId, lastTurn, model,
    text, valid, accepted: id => accepted.push(id) });
  return { submit, type, thread, calls, desktop, accepted, bridge, disable: () => { enabled = false; },
    reject: () => { rejectStart = true; } };
}

test('typed replies use the exact idle desktop writer independently of voice consent', async t => {
  const { type, disable, thread, calls, desktop, accepted, reject } = fixture(t);
  disable();
  for (const value of ['', ' ', 'a'.repeat(4001), 'bad\0text']) await assert.rejects(type(value), /invalid/);
  await assert.rejects(type('changed', () => false), /changed/);
  assert.deepEqual(calls.map(c => c.method), ['thread/read']);
  await type('Next step\n下一步');
  assert.deepEqual(calls.map(c => c.method), ['thread/read', 'thread/read', 'turn/start']);
  assert(calls.every(c => c.params.threadId === thread.id));
  assert.deepEqual(calls[2].params.input, [{ type: 'text', text: 'Next step\n下一步', text_elements: [] }]);
  assert.deepEqual(calls[2].params.sandboxPolicy, { type: 'readOnly', networkAccess: false });
  assert.equal(calls[2].params.approvalPolicy, 'never');
  assert.deepEqual(accepted, ['reply']);
  thread.status.type = 'active';
  await assert.rejects(type('busy'), /busy/);
  thread.status.type = 'idle';
  reject();
  await assert.rejects(type('no retry'), /unknown/);
  assert.equal(calls.filter(c => c.method === 'turn/start').length, 2);
  assert.deepEqual(desktop, []);
});

test('an idle desktop writer accepts one audio turn in the exact original thread', async t => {
  const { submit, thread, calls, desktop, accepted, bridge } = fixture(t);
  await submit();
  assert.deepEqual(calls.map(c => c.method), ['thread/read', 'turn/start']);
  assert(calls.every(c => c.params.threadId === thread.id));
  assert.equal(calls[1].params.model, thread.model);
  assert.equal(calls[1].params.approvalPolicy, 'never');
  assert.deepEqual(calls[1].params.sandboxPolicy, { type: 'readOnly', networkAccess: false });
  assert.equal(calls[1].params.input[0].type, 'audio');
  assert.deepEqual(accepted, ['reply']);
  assert.deepEqual(desktop, []);
  bridge.fromServer(JSON.stringify({ id: 19, result: { ok: true } }));
  assert.deepEqual(desktop, [{ id: 19, result: { ok: true } }]);
});

test('never create, fork, steer or send to a changed, active or unavailable thread', async t => {
  const { submit, thread, calls, accepted, disable } = fixture(t);
  const original = structuredClone(thread);
  for (const [change, error] of [
    [{ id: randomUUID() }, /busy/], [{ status: { type: 'notLoaded' } }, /busy/],
    [{ status: { type: 'active' } }, /busy/], [{ canAcceptDirectInput: false }, /busy/],
    [{ turns: [{ id: randomUUID(), status: 'completed' }] }, /changed/], [{ model: 'other' }, /changed/],
  ]) {
    Object.assign(thread, original, change);
    await assert.rejects(submit(), error);
  }
  Object.assign(thread, original);
  await assert.rejects(submit(() => false), /changed/);
  await assert.rejects(submit(() => { disable(); return true; }), /changed/);
  assert.deepEqual(accepted, []);
  assert(calls.every(c => c.method === 'thread/read'));
});

test('a desktop turn racing the final voice check wins, and rejected starts are never retried', async t => {
  const { submit, thread, calls, bridge, accepted, reject } = fixture(t);
  await assert.rejects(submit(() => {
    bridge.fromDesktop(JSON.stringify({ id: 1, method: 'turn/start', params: { threadId: thread.id } }));
    return true;
  }), /changed/);
  assert.equal(calls.length, 2);
  reject();
  await assert.rejects(submit(), /unknown/);
  assert.deepEqual(calls.map(c => c.method), ['thread/read', 'turn/start', 'thread/read', 'turn/start']);
  assert.deepEqual(accepted, []);
});
