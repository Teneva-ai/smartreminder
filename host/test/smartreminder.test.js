'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
process.env.AGENTREMINDER_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'agentreminder-test-'));
const { Hub, Link, loadConfig, mergeHooks, shellQuote } = require('../agentreminder');
function device(hub, name = 'test') {
  const messages = [];
  const link = new Link('usb', name, s => messages.push(JSON.parse(s)), () => {}, hub);
  hub.add(link);
  link.feed(Buffer.from('{"t":"hello","app":"agentreminder","notificationDismissals":true}\n'));
  return { link, messages };
}

test('device dismissal clears the exact UUID locally and suppresses late delivery', () => {
  const relayed = [];
  const hub = new Hub({}, ids => relayed.push(ids));
  const a = device(hub);
  const b = device(hub, 'second');
  const info = { host: 'mac', project: 'repo', conversation: 'chat', sessionId: 'chat', kind: 'done' };
  const older = hub.notificationCard(info);
  const newer = hub.notificationCard(info);
  hub.notify(info, older);
  hub.notify(info, newer);
  const dismiss = { t: 'dismiss', ids: [older.id] };
  b.link.close();
  const unknown = new Link('usb', 'unknown', () => {}, () => {}, hub);
  hub.onMessage(unknown, dismiss);
  assert.deepEqual(relayed, []);
  hub.onMessage(a.link, dismiss);
  hub.onMessage(a.link, dismiss); // retransmission is acknowledged without re-relaying
  assert.deepEqual(a.messages.filter(m => m.t === 'dismiss'), [dismiss, dismiss]);
  assert.deepEqual(relayed, [[older.id]]);
  assert.deepEqual([...hub.notifications.keys()], [newer.id]);
  assert.equal(hub.notify(info, older), 0);
  const reconnected = device(hub, 'reconnected');
  assert.deepEqual(reconnected.messages.at(-1), dismiss);
  hub.onMessage(a.link, { t: 'dismiss', ids: [newer.id] });
  assert.equal(hub.notifications.size, 0);
  assert.deepEqual(reconnected.messages.at(-1), { t: 'dismiss', ids: [newer.id] });
  a.link.close();
  reconnected.link.close();
});
for (const decision of ['allow', 'deny', 'skip']) {
  test(`device ${decision} settles exactly one pending approval on both links`, async () => {
    const hub = new Hub({}); const a = device(hub); const b = device(hub, 'second');
    const r = hub.requestApproval({ agent: 'claude' }, 1000);
    a.link.feed(Buffer.from(JSON.stringify({ t: 'decision', id: r.id, decision }) + '\n'));
    assert.equal((await r.promise).decision, decision === 'skip' ? null : decision);
    b.link.feed(Buffer.from(JSON.stringify({ t: 'decision', id: r.id, decision: 'deny' }) + '\n'));
    assert.equal(hub.pending.size, 0);
    assert.equal(b.messages.filter(m => m.t === 'resolved').length, 1);
    a.link.close(); b.link.close();
  });
}
test('unidentified device cannot approve; UTF-8 survives split USB reads', async () => {
  const hub = new Hub({}); const a = device(hub);
  const bad = new Link('wifi', 'unknown', () => {}, () => {}, hub);
  const r = hub.requestApproval({}, 1000);
  hub.onMessage(bad, { t: 'decision', id: r.id, decision: 'allow' });
  assert.equal(hub.pending.size, 1);
  hub.onMessage(a.link, { t: 'decision', id: r.id, decision: 'invalid' });
  assert.equal(hub.pending.size, 1);
  let received; bad.hub = { onMessage: (_l, m) => { received = m; } };
  const bytes = Buffer.from('{"msg":"审批完成"}\n');
  for (const byte of bytes) bad.feed(Buffer.from([byte]));
  assert.equal(received.msg, '审批完成');
  a.link.close(); assert.equal((await r.promise).reason, 'device-disconnected');
});
test('no device, timeout and cancelled hook return control to terminal', async () => {
  const hub = new Hub({});
  assert.equal((await hub.requestApproval({}, 100).promise).reason, 'no-device');
  const a = device(hub);
  assert.equal((await hub.requestApproval({}, 5).promise).reason, 'timeout');
  const r = hub.requestApproval({}, 1000); hub.cancel(r.id, 'hook-gone');
  assert.equal((await r.promise).decision, null);
  assert(a.messages.some(m => m.t === 'cancel'));
  a.link.close();
});

test('a live menu keeps approvals without a board and never decides USB pairing', async () => {
  let menu = true;
  const hub = new Hub({}, undefined, () => menu);
  const board = device(hub);
  const pairing = hub.requestApproval({}, 1000, board.link, 'pairing-key');
  assert.equal(hub.resolveFromMenu(pairing.id, 'allow'), false);
  board.link.close();
  assert.equal((await pairing.promise).reason, 'device-disconnected');

  const input = hub.requestApproval({ interaction: true }, 1000);
  assert.equal(hub.resolveFromMenu(input.id, 'allow'), false);
  assert.equal(hub.resolveFromMenu(input.id, 'skip'), true);
  assert.equal((await input.promise).decision, null);
  const approval = hub.requestApproval({}, 1000);
  menu = false;
  hub.cancelUnreachableApprovals('menu-closed');
  assert.equal((await approval.promise).reason, 'menu-closed');
});

test('concurrent approvals keep separate deadlines and finish independently', async t => {
  const hub = new Hub({});
  const a = device(hub);
  t.after(() => a.link.close());
  const timeoutSec = loadConfig().approvalTimeoutSec;
  assert.equal(timeoutSec, 300);
  const first = hub.requestApproval({ title: 'first' }, 10);
  const next = hub.requestApproval({ title: 'second' }, timeoutSec * 1000);
  assert.deepEqual([...hub.pending.keys()], [first.id, next.id]);
  assert.equal(a.messages.at(-1).timeout, 300);
  assert.equal((await first.promise).reason, 'timeout');
  assert.deepEqual([...hub.pending.keys()], [next.id]);
  hub.onMessage(a.link, { t: 'decision', id: next.id, decision: 'allow' });
  assert.equal((await next.promise).decision, 'allow');
});

test('legacy firmware receives a reminder, while display-only cards reject device choices', async t => {
  const hub = new Hub({});
  const legacy = device(hub);
  t.after(() => legacy.link.close());
  const input = { interaction: true, title: '等待回答', reason: '请输入答案' };
  assert.equal((await hub.requestApproval({ ...input, choices: ['A', 'B'] }, 1000).promise).decision, null);
  assert.equal(legacy.messages.at(-1).t, 'notify');
  assert.match(legacy.messages.at(-1).title, /请输入答案/);
  const current = device(hub, 'current');
  t.after(() => current.link.close());
  current.link.info.interaction = true;
  const pending = hub.requestApproval(input, 1000);
  assert.equal(current.messages.at(-1).id, pending.id);
  hub.onMessage(current.link, { t: 'decision', id: pending.id, decision: 'allow' });
  assert(hub.pending.has(pending.id));
  hub.onMessage(current.link, { t: 'decision', id: pending.id, decision: 'skip' });
  assert.equal((await pending.promise).decision, null);
});
test('install preserves unrelated settings and refuses malformed config', () => {
  const file = path.join(process.env.AGENTREMINDER_HOME, 'settings.json');
  const original = { model: 'existing', hooks: { Stop: [{ hooks: [{ command: 'other' }] }] } };
  fs.writeFileSync(file, JSON.stringify(original));
  const hooks = { Stop: [{ hooks: [{ command: 'node agentreminder.js hook' }] }] };
  mergeHooks(file, hooks); mergeHooks(file, hooks);
  const result = JSON.parse(fs.readFileSync(file));
  assert.equal(result.model, 'existing'); assert.equal(result.hooks.Stop.length, 2);
  fs.writeFileSync(file, '{broken'); assert.throws(() => mergeHooks(file, hooks));
  assert.equal(fs.readFileSync(file, 'utf8'), '{broken');
  assert.equal(shellQuote("a'b"), "'a'\\''b'");
});

test('cards carry conversation names and the actual approval reason', () => {
  const { describeSession, describeTool, transcriptTitle } = require('../agentreminder');
  assert.equal(describeSession({ session_id: 'abc', conversation_title: '修复审批设备' }, 'claude').conversation, '修复审批设备');
  const file = path.join(process.env.AGENTREMINDER_HOME, 'conversation.jsonl');
  fs.writeFileSync(file, [
    { type: 'user', message: { content: [{ type: 'text', text: '最初的用户请求' }] } },
    { type: 'custom-title', customTitle: '用户重命名后的对话' },
  ].map(row => JSON.stringify(row)).join('\n'));
  assert.equal(transcriptTitle(file), '用户重命名后的对话');
  assert.equal(describeSession({ session_id: 'abc', transcript_path: file }, 'claude').conversation, '用户重命名后的对话');
  const tool = describeTool({ tool_name: 'Bash', tool_input: { command: 'pio run -t upload', description: '将修复后的中文字库烧录到设备' } });
  assert.equal(tool.reason, '将修复后的中文字库烧录到设备');
  assert.equal(tool.detail, 'pio run -t upload');
});

test('when the agent runs on a remote host, card metadata preserves its source', async () => {
  const hub = new Hub({});
  const a = device(hub);
  const info = { host: 'remote-agent', project: '远程项目' };
  const request = hub.requestApproval(info, 1000);
  assert.equal(a.messages.at(-1).host, info.host);
  assert.equal(a.messages.at(-1).project, info.project);
  hub.notify(info);
  assert.equal(a.messages.at(-1).host, info.host);
  assert.equal(a.messages.at(-1).project, info.project);
  a.link.close();
  await request.promise;
});

test('inbox keeps the latest notification per host, project and conversation', () => {
  const hub = new Hub({});
  const notify = (id, ts, extra = {}) => {
    const note = {
      id, ts, sequence: 1, t: 'notify', kind: 'done', title: id,
      host: 'Host A', project: 'Project A', conversation: 'Chat A', sessionId: 'chat-a',
      receivedTime: ts === 1000 ? '11-26 13:01' : '11-26 13:02',
      ...extra,
    };
    hub.notify(note, note);
  };

  notify('first', 1000);
  notify('latest', 2000, { conversation: 'Chat renamed', sequence: 2 });
  notify('older-with-late-delivery', 1000);
  notify('earlier-in-same-millisecond', 2000);
  notify('another-host', 2000, { host: 'Host B' });
  notify('another-project', 2000, { project: 'Project B' });
  notify('same-title-distinct-chat', 2000, { sessionId: 'chat-b', conversation: 'Chat renamed' });
  notify('unnamed-a', 2000, { sessionId: '', conversation: '未命名对话' });
  notify('unnamed-b', 2000, { sessionId: '', conversation: '未命名对话' });
  notify('legacy-title-only', 2000, { sessionId: '', conversation: 'Chat renamed' });
  notify('legacy-title-latest', 2000, { sessionId: '', conversation: 'Chat renamed', sequence: 2 });

  assert.deepEqual([...hub.notifications.keys()], [
    'latest', 'another-host', 'another-project', 'same-title-distinct-chat', 'unnamed-a', 'unnamed-b', 'legacy-title-latest',
  ]);
  assert.equal(hub.notifications.get('latest').conversation, 'Chat renamed');
  assert.equal(hub.notifications.get('latest').receivedTime, '11-26 13:02');
});

test('USB pairing confirmation reaches only the selected link and locks future cards to that device', async () => {
  const cfg = { usb: {} };
  const hub = new Hub(cfg);
  const selected = device(hub, 'selected');
  const other = device(hub, 'other');
  selected.link.info.id = 'paired-board';
  other.link.info.id = 'another-board';
  const pairing = hub.requestApproval({ title: 'Pair' }, 1000, selected.link);
  assert(!other.messages.some(message => message.id === pairing.id));
  hub.onMessage(other.link, { t: 'decision', id: pairing.id, decision: 'allow' });
  assert(hub.pending.has(pairing.id));
  hub.onMessage(selected.link, { t: 'decision', id: pairing.id, decision: 'allow' });
  assert.equal((await pairing.promise).decision, 'allow');
  cfg.usb.pairedDeviceId = 'paired-board';

  const approval = hub.requestApproval({ title: 'Check' }, 1000);
  assert(selected.messages.some(message => message.id === approval.id));
  assert(!other.messages.some(message => message.id === approval.id));
  hub.onMessage(other.link, { t: 'decision', id: approval.id, decision: 'allow' });
  assert(hub.pending.has(approval.id));
  selected.link.close();
  assert.equal((await approval.promise).reason, 'device-disconnected');
  other.link.close();
});

test('unpair cuts radio and USB access without deciding a shared approval', async () => {
  const first = { id: 'old', key: 'ab'.repeat(32) }, second = { id: 'other' };
  const hub = new Hub({ pairedDevices: [first, second] });
  const usb = device(hub), other = device(hub, 'other');
  usb.link.info.id = first.id;
  usb.link.verifiedKey = first.key;
  other.link.info.id = second.id;
  const wireless = ['ble', 'wifi'].map(kind => {
    const link = new Link(kind, kind, () => {}, () => {}, hub);
    link.pairedDeviceId = first.id;
    hub.add(link);
    hub.onMessage(link, { t: 'hello', app: 'agentreminder', id: first.id });
    return link;
  });
  const pending = hub.requestApproval({ title: 'only the remaining board can decide' }, 2000);
  hub.revokeDevice(first.id, { pairedDevices: [second] }, new WeakSet());
  assert(wireless.every(link => link.closed));
  assert.equal(usb.link.verifiedKey, undefined);
  assert(usb.messages.some(m => m.t === 'cancel' && m.id === pending.id));
  assert.deepEqual(hub.readyLinks(), [other.link]);
  for (const link of [usb.link, ...wireless]) {
    hub.onMessage(link, { t: 'decision', id: pending.id, decision: 'allow' });
    assert(hub.pending.has(pending.id));
  }
  hub.onMessage(other.link, { t: 'decision', id: pending.id, decision: 'deny' });
  assert.equal((await pending.promise).decision, 'deny');
  hub.revokeDevice(second.id, { pairedDevices: [], usb: { autoPair: true } }, new WeakSet());
  assert.deepEqual(hub.readyLinks(), []);
  assert.equal(hub.notify({ title: 'private' }), 0);
});

for (const interaction of [false, true]) test(`mixed progress stays silent and one shared card reaches both boards (interaction=${interaction})`, t => {
  const { progressFor, eventFor, createMonitor } = require('../antigravity');
  const pairedDevices = ['folotoy-passport', 'waveshare-amoled-2.16'].map((board, i) =>
    ({ id: 'test-' + i, board, key: String(i + 1).repeat(64) }));
  const hub = new Hub({ pairedDevices });
  const clients = pairedDevices.map(({ id, board, key }) => {
    const client = device(hub, id);
    Object.assign(client.link.info, { id, board, interaction, notificationHistory: 10, notificationHistoryById: true });
    client.link.verifiedKey = key;
    client.messages.length = 0;
    t.after(() => client.link.close());
    return client;
  });
  const timers = new Set();
  const monitor = createMonitor(note => hub.notify(note), run => {
    const timer = { run, unref() {} };
    timers.add(timer);
    return timer;
  }, timer => timers.delete(timer));
  const cfg = { notify: { idle: true } }, en = text => text;
  const session = { host: 'local', sessionId: 'chat', project: 'demo' };
  const start = toolId => monitor.receive(progressFor({ event: 'PreToolUse', sessionId: 'chat',
    project: 'demo', tool: 'read_file', toolId }, () => session, cfg, en), true);
  start('waiting');
  for (let i = 0; i < 500; i++) {
    const id = 'call-' + i;
    start(id);
    monitor.receive(eventFor({ hookEventName: 'PostToolUse', conversationId: 'chat', toolCall: { id, name: 'read_file' } },
      'posttool', session, cfg, en));
  }
  assert.equal(timers.size, 1);
  assert.equal(hub.notifications.size, 0);
  assert.equal(hub.deviceMessages.size, 0);
  for (const client of clients) assert.deepEqual(client.messages, []);
  const [remaining] = timers;
  remaining.run();
  remaining.run();
  assert.equal(hub.pending.size, 0);
  assert.equal(hub.deviceMessages.size, 1);
  const [id] = hub.notifications.keys();
  hub.markNotificationsRead([id]);
  for (const { messages } of clients) {
    assert.deepEqual(messages.map(frame => frame.t), ['notify', 'read']);
    assert.equal(messages[0].id, id);
    assert.equal(messages[0].kind, 'input');
    const reason = 'read_file · Check Antigravity';
    assert.equal(messages[0].title, interaction ? 'May need approval' : 'May need approval · ' + reason);
    assert.equal(messages[0].reason, interaction ? reason : '');
    assert.deepEqual(messages[1].ids, [id]);
    assert.equal(messages[0].voiceReply, undefined);
  }
});

test('Antigravity questions stay read-only during a shared Passport and Waveshare command approval', async () => {
  const { eventFor, approval } = require('../antigravity');
  const hub = new Hub({ codexVoiceReplies: true });
  const boards = ['folotoy-passport', 'waveshare-amoled-2.16'].map((board, index) => {
    const client = device(hub, board);
    Object.assign(client.link.info, { id: 'board-' + index, board, interaction: true, questionPicker: 1,
      notificationHistory: 10, voiceSessions: 1, voiceStream: 1 });
    return client;
  });
  const session = { host: 'mac', sessionId: 'chat', project: 'demo' };
  const input = { hookEventName: 'PreToolUse', cwd: '/tmp/demo', conversationId: 'chat' };
  const en = text => text;
  const command = approval({ ...input, toolCall: { name: 'run_command', args: { CommandLine: 'echo test' } } }, en);
  const request = hub.requestApproval({ ...session, ...command, agent: 'antigravity' }, 1000);
  const question = eventFor({ ...input, toolCall: { name: 'ask_question', id: 'q',
    args: { questions: [{ question: 'Which?', options: ['Blue', 'Green'] }] } } }, 'pretool', session, loadConfig(), en);
  assert.equal(hub.notify(question.info), 2);
  for (const { messages } of boards) {
    assert.match(messages.find(m => m.t === 'approval').reason, /echo test/);
    const prompt = messages.at(-1);
    assert.equal(prompt.kind, 'input');
    assert.match(prompt.reason, /Which.*Blue.*Green/);
    assert.equal(prompt.voiceReply, undefined);
    assert.equal(prompt.questionOptions, undefined);
  }
  hub.onMessage(boards[1].link, { t: 'decision', id: request.id, decision: 'deny' });
  hub.onMessage(boards[0].link, { t: 'decision', id: request.id, decision: 'allow' });
  assert.equal((await request.promise).decision, 'deny');
  for (const { link, messages } of boards) {
    assert.equal(messages.filter(m => m.t === 'resolved').length, 1);
    link.close();
  }
});

test('both board profiles receive legacy cards and can independently settle each command hook type', async () => {
  const { normalizeHook } = require('../command-hooks')(en => en, (text, n) => String(text).slice(0, n));
  const session = { host: 'local', sessionId: 's', project: 'demo' };
  const normalize = (agent, kind, input) => normalizeHook(agent, kind, input, session, loadConfig());
  const question = { tool_input: { questions: [{ question: 'Place?', options: [{ label: 'A' }, { label: 'B' }] }] } };
  const form = { mode: 'form', requested_schema: { type: 'object', properties: { save: { type: 'boolean' } } } };
  const hub = new Hub({});
  const boards = ['folotoy-passport', 'waveshare-amoled-2.16'].map((board, index) => {
    const client = device(hub, board);
    Object.assign(client.link.info, { id: 'board-' + index, board, interaction: true });
    return client;
  });
  for (const delivery of [normalize('workbuddy', 'stop', {}), normalize('dsh', 'question', question)]) {
    hub.notify(delivery.event.payload);
    for (const { messages } of boards) {
      const card = messages.at(-1);
      assert.equal(card.t, 'notify');
      assert.equal(card.agent, delivery.event.source.agent);
      assert(!card.choices && !card.questionOptions && !card.voiceReply);
    }
  }
  for (const [agent, kind, data] of [['codex', 'permission', {}], ['claude', 'permission', {}],
    ['dsh', 'pretool', {}], ['claude', 'question', question], ['claude', 'elicitation', form]]) {
    for (const winner of [0, 1]) {
      const delivery = normalize(agent, kind, data);
      const { id, promise } = hub.requestApproval(delivery.event.payload.prompt, 1000);
      for (const { messages } of boards) {
        const card = messages.at(-1);
        assert.equal(card.t, 'approval');
        assert.equal(card.id, id);
        assert(!('eventId' in card || 'actions' in card || 'source' in card || 'requestRef' in card));
      }
      const decision = winner ? 'allow' : 'deny';
      hub.onMessage(boards[winner].link, { t: 'decision', decision, id });
      hub.onMessage(boards[1 - winner].link, { t: 'decision', decision: winner ? 'deny' : 'allow', id });
      const output = delivery.respond(await promise).hookSpecificOutput;
      if (kind === 'question') assert.equal(output.updatedInput.answers['Place?'], winner ? 'B' : 'A');
      else if (kind === 'elicitation') assert.equal(output.content.save, Boolean(winner));
      else assert.equal(output.permissionDecision || output.decision.behavior, decision);
      for (const { messages } of boards)
        assert.equal(messages.filter(m => m.id === id && m.t === 'resolved').length, 1);
    }
  }
  for (const { link } of boards) link.close();
});
