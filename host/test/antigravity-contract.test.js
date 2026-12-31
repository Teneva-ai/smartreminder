'use strict';

// Characterization of the original command/daemon contract. No production
// settings, models, devices or external services are involved.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { createMonitor, decisionTag, eventFor } = require('../antigravity');
const { fixture: realDaemon } = require('./fixtures/antigravity-daemon');

const cli = require.resolve('../agentreminder');
const config = { notify: { stop: true, idle: true } };
const session = { host: 'local', sessionId: 'chat', project: 'demo', conversation: 'Antigravity · Chat chat' };
const base = { conversationId: 'chat', workspacePaths: ['/tmp/demo'], lastUserInput: 'never forward' };
const aliases = { PreInvocation: 'beforemodel', PostInvocation: 'aftermodel',
  PreToolUse: 'pretool', PostToolUse: 'posttool', Stop: 'stop' };
const tool = (id, name = 'read_file', args = {}) => ({ id, name, args });
function convert(event, fields = {}, notify = config.notify) {
  const input = { ...base, hookEventName: event, ...fields };
  return eventFor(input, aliases[event], session, { notify }, en => en);
}

test('progress, errors and termination retain the wire fields and do not expose inputs', () => {
  const envelope = { host: 'local', sessionId: 'chat' };
  const card = { agent: 'antigravity', ...session };
  const check = 'Check Antigravity';
  for (const [event, delay] of [['PreInvocation', 120000], ['PostInvocation', 30000]]) {
    assert.deepEqual(convert(event), { ...envelope, event: aliases[event], delay,
      info: { ...card, kind: 'input', title: 'No progress reported', detail: check, reason: check } });
  }
  for (const [name, label] of [['read_file', 'read_file'], ['mcp_private', 'MCP'], ['private', 'Tool']]) {
    const toolCall = tool('r', name, { other: 'private' });
    const detail = label + ' · ' + check;
    assert.deepEqual(convert('PreToolUse', { toolCall }), { ...envelope, event: 'pretool', toolId: 'r', delay: 15000,
      info: { ...card, kind: 'input', title: 'May need approval', detail, reason: detail } });
    assert.deepEqual(convert('PostToolUse', { toolCall, result: 'private' }), { ...envelope, event: 'posttool', toolId: 'r' });
    assert.deepEqual(convert('PostToolUse', { toolCall, error: 'private' }), { ...envelope, event: 'posttool', toolId: 'r', delay: 0,
      info: { ...card, kind: 'info', title: 'Tool failed', detail: check } });
  }
  for (const [wait, expected] of [[-1, 15000], [3000, 18000], [1e8, 135000], ['30', 15000]]) {
    const toolCall = tool('c', 'run_command', { WaitMsBeforeAsync: wait, CommandLine: 'never forward' });
    assert.equal(convert('PreToolUse', { toolCall }).delay, expected);
    assert.deepEqual(convert('PreToolUse', { toolCall }, { idle: false }), { ...envelope, event: 'pretool', toolId: 'c' });
  }
  assert.deepEqual(convert('Stop', { terminationReason: 'USER_CANCELED' }), { ...envelope, event: 'stop' });
  assert.deepEqual(convert('Stop', { terminationReason: 'NO_TOOL_CALL' }), { ...envelope, event: 'stop',
    info: { ...card, kind: 'done', title: 'Task complete', detail: 'Antigravity' } });
  for (const conversationId of ['', 'bad/path', 'x'.repeat(129), 5]) assert.equal(convert('PreInvocation', { conversationId }), undefined);
});

test('absent native IDs retain the legacy step/name fallback, questions and reviews remain read-only', () => {
  for (const event of ['PreToolUse', 'PostToolUse']) {
    assert.equal(convert(event, { toolCall: tool(''), stepIdx: 0 }).toolId, '#0');
    assert.equal(convert(event, { toolCall: tool('x'.repeat(257)), stepIdx: 12 }).toolId, '#12');
    assert.equal(convert(event, { toolCall: tool(undefined) }).toolId, 'read_file');
    assert.equal(convert(event, { toolCall: {} }), undefined);
  }
  for (const name of ['ask_question', 'ask_user_question', 'AskUserQuestion', 'request_user_input',
    'request_review', 'request_permission', 'request_approval', 'notify_user']) {
    const toolCall = tool('q', name, { question: 'Ready?', message: 'Ready?', blocked_on_user: true });
    const { info, delay } = convert('PreToolUse', { toolCall });
    assert.equal(delay, 0);
    assert.equal(info.detail, 'Ready?');
    assert.equal(info.kind, 'input');
    assert.deepEqual(Object.keys(info).sort(), ['agent', 'conversation', 'detail', 'host', 'kind', 'project', 'reason', 'sessionId', 'title']);
  }
});

test('identical tool names remain independent across calls, chats and hosts, with bounded timers', () => {
  const timers = new Set(), sent = [];
  const monitor = createMonitor(note => sent.push(note), (run, ms) => {
    const handle = { run, ms, unref() {} };
    timers.add(handle);
    return handle;
  }, handle => timers.delete(handle));
  const start = convert('PreToolUse', { toolCall: tool('a') });
  for (const [host, sessionId, toolId] of [['local','chat','a'], ['local','chat','b'], ['remote','chat','a'], ['local','next','a']]) {
    monitor.receive({ ...start, host, sessionId, toolId, info: { ...start.info, host, sessionId } });
  }
  assert.equal(timers.size, 4);
  monitor.receive(convert('PostToolUse', { toolCall: tool('a') }));
  assert.equal(timers.size, 3);
  monitor.receive(convert('Stop', { terminationReason: 'USER_CANCELED' }));
  assert.equal(timers.size, 2);
  for (const handle of [...timers]) { timers.delete(handle); handle.run(); }
  assert.deepEqual(sent.map(note => [note.host, note.sessionId]), [['remote','chat'], ['local','next']]);
  for (let i = 0; i < 520; i++) monitor.receive({ ...start, toolId: 'a' + i });
  assert.equal(timers.size, 512);
  monitor.clear();
  assert.equal(timers.size, 0);
  for (const delay of [-1, 1, 14999, 135001, Infinity, '15000']) monitor.receive({ ...start, delay });
  assert.equal(timers.size, 0);
  assert.equal(sent.length, 2);
});

async function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sr-contract-'));
  const env = { ...process.env, HOME: home, AGENTREMINDER_HOME: home, AGENTREMINDER_LANG: 'zh' };
  const requests = [], paths = [];
  const token = '1'.repeat(64);
  let answer = () => ({});
  const daemon = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
    paths.push(req.url);
    if (req.method === 'POST') requests.push([req.url, body]);
    if (req.url === '/antigravity/event' && body.toolId === 'drop-response') return res.destroy();
    res.end(JSON.stringify(req.url === '/approval' ? answer(body) : { accepted: true }));
  });
  t.after(() => { daemon.close(); fs.rmSync(home, { recursive: true, force: true }); });
  daemon.listen(0, '127.0.0.1');
  await once(daemon, 'listening');
  const configure = settings => fs.writeFileSync(path.join(home, 'config.json'),
    JSON.stringify({ httpPort: daemon.address().port, ...settings }));
  configure({});
  execFileSync(process.execPath, [cli, 'install', 'antigravity'], { env });
  const hooks = JSON.parse(fs.readFileSync(path.join(home, '.gemini/config/hooks.json'))).smartreminder;
  const invoke = async (event, fields = {}) => {
    const rule = hooks[event][0];
    const child = spawn('/bin/sh', ['-c', (rule.hooks?.[0] || rule).command], { env, timeout: 5000 });
    const output = [];
    child.stdout.on('data', chunk => output.push(chunk));
    child.stdin.end(JSON.stringify({ ...base, hookEventName: event, ...fields }));
    const [code] = await once(child, 'close');
    assert.equal(code, 0);
    return Buffer.concat(output).toString();
  };
  return { requests, paths, configure, invoke, token, home, reply: fn => { answer = fn; } };
}

test('a progress edge sends one POST and never resends after an ambiguous disconnect', async t => {
  const { invoke, paths } = await fixture(t);
  for (const id of ['ordinary', 'drop-response']) {
    assert.equal(await invoke('PreToolUse', { toolCall: tool(id) }), '');
    assert.equal(await invoke('PostToolUse', { toolCall: tool(id) }), '');
  }
  assert.deepEqual(paths, Array(4).fill('/antigravity/event'));
});

test('installed commands honor language, workspace fallback, controls and sanitized content for all five events', async t => {
  const { requests, invoke, configure } = await fixture(t);
  const toolCall = tool('message', 'read_file', { path: 'never forward' });
  for (const event of Object.keys(aliases)) {
    assert.equal(await invoke(event, { toolCall, terminationReason: 'NO_TOOL_CALL', result: 'never forward' }), '');
  }
  assert.deepEqual(requests.map(([url, data]) => [url, data.event, data.delay]),
    Object.values(aliases).map((event, i) => ['/antigravity/event', event, [120000,30000,15000,undefined,undefined][i]]));
  assert.doesNotMatch(JSON.stringify(requests), /never forward/);
  for (const [, { info }] of requests) if (info) {
    assert.equal(info.project, 'demo');
    assert.equal(info.conversation, 'Antigravity · 对话 chat');
  }
  assert.equal(requests.at(-1)[1].info.title, '任务完成');
  configure({ notify: { stop: false, idle: false } });
  for (const event of Object.keys(aliases)) {
    assert.equal(await invoke(event, { toolCall, terminationReason: 'NO_TOOL_CALL' }), '');
    assert.equal(requests.at(-1)[1].info, undefined);
  }
  assert.equal(requests.length, 10);
  configure({ agentIntegrations: { antigravity: false } });
  await invoke('PreToolUse', { toolCall });
  await invoke('Stop', { terminationReason: 'NO_TOOL_CALL' });
  assert.equal(requests.length, 10);
});

test('review is opt-in and rechecks authorization after waiting, even with a valid reply', async t => {
  const { invoke, configure, requests, token, home, reply } = await fixture(t);
  const command = { cwd: '/tmp/demo', toolCall: tool('cmd', 'run_command', { CommandLine: 'echo hello' }) };
  configure({ antigravityApprovals: true });
  assert.equal(await invoke('PreToolUse', command), '');
  assert(!requests.some(([url]) => url === '/approval'), 'no menu token');
  fs.writeFileSync(path.join(home, 'menu-setup.token'), token);
  for (const change of [{ antigravityApprovals: false }, { antigravityApprovals: true, agentIntegrations: { antigravity: false } }]) {
    configure({ antigravityApprovals: true });
    const count = requests.length;
    reply(({ nonce, info }) => {
      configure(change);
      return { decision: 'allow', tag: decisionTag(token, nonce, info, 'allow') };
    });
    assert.equal(await invoke('PreToolUse', command), '');
    assert.deepEqual(requests.slice(count).map(([url]) => url), ['/antigravity/event', '/approval']);
  }
  configure({ antigravityApprovals: true });
  reply(() => ({ decision: 'allow' }));
  assert.equal(await invoke('PreToolUse', command), '');
  assert.equal(requests.at(-1)[1].delay, 15000);
});

test('one real daemon keeps a question and approval separate and rejects a stale menu answer', async t => {
  const { api, run, install, start, pending } = await realDaemon(t, { antigravityApprovals: true });
  const hooks = install();
  await start();
  await api();
  const result = run(hooks, 'PreToolUse', { toolCall: tool('cmd', 'run_command', { CommandLine: 'echo hello' }) });
  const card = await pending();
  assert.match(card.detail, /项目\necho hello/);
  await run(hooks, 'PreToolUse', { toolCall: tool('ask', 'ask_question', { question: 'Ready?' }) });
  const { notifications, approvals } = await api();
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].detail, 'Ready?');
  assert.equal(approvals[0].id, card.id);
  const decision = id => api('/inbox/decision', { id, decision: 'allow' });
  assert.deepEqual(await decision(notifications[0].id), { ok: false });
  await api('/inbox/read', { ids: [notifications[0].id] });
  await api('/antigravity/approvals', { enabled: false });
  assert.deepEqual(await decision(card.id), { ok: true });
  assert.equal(await result, '');
  assert.deepEqual(await decision(card.id), { ok: false });
  assert.deepEqual((await api()).approvals, []);
});
