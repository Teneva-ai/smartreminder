'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { eventFor, createMonitor, approval, definition, owned, removeHooks, decisionTag, verifiedDecision } = require('../antigravity');
const { managedHookAgent } = require('../agentreminder');

const en = a => a;
const zh = (_, b) => b;
const config = { notify: { stop: true, idle: true } };
const session = { sessionId: 'chat', host: 'mac', project: 'test' };
const tool = (name, args = {}) => ({ id: 'tool', name, args });
const input = { conversationId: 'chat', hookEventName: 'PreToolUse', lastUserInput: 'private prompt', cwd: '/tmp/demo' };
const pre = (name, args, t = en) => eventFor({ ...input, toolCall: tool(name, args) }, 'pretool', session, config, t);
const stop = (terminationReason, extra = {}, cfg = config) => eventFor({ ...input,
  hookEventName: 'Stop', terminationReason, fullyIdle: true, ...extra }, 'stop', session, cfg, en);

test('native hook format distinguishes direct handlers from tool groups, detects disabled and partial installs', () => {
  const group = definition((agent, event) => `'/bin/node' '/app/host/agentreminder.js' hook --agent ${agent} --event ${event}`, 330);
  const matches = hook => managedHookAgent(hook) === 'antigravity';
  assert.equal(group.PostInvocation[0].timeout, 10);
  assert.equal(group.PostToolUse[0].hooks[0].timeout, 10);
  const settings = { smartreminder: group };
  assert(owned(settings, matches, true));
  group.enabled = false;
  assert(!owned(settings, matches, true));
  assert(owned(settings, matches));
  delete group.enabled;
  delete group.Stop;
  assert(!owned(settings, matches, true));
  assert(owned(settings, matches));
  group.PreToolUse[0].hooks.push({ command: 'custom' });
  assert(!owned(settings, matches));
  assert.equal(removeHooks(settings, matches), 4);
  assert.deepEqual(settings, { smartreminder: { PreToolUse: [{ matcher: '*', hooks: [{ command: 'custom' }] }] } });
});

test('install preserves same-name user hooks and malformed files', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sr-agy-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const file = path.join(home, '.gemini/config/hooks.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  for (const source of ['{', '[]', '{"smartreminder":{"Stop":[{"command":"mine"}]}}']) {
    fs.writeFileSync(file, source);
    const result = spawnSync(process.execPath, [require.resolve('../agentreminder'), 'install', 'antigravity'],
      { env: { ...process.env, HOME: home, AGENTREMINDER_HOME: home } });
    assert.equal(result.status, 1);
    assert.equal(fs.readFileSync(file, 'utf8'), source);
  }
});

test('multiple questions, native review, notifications and sensitive arguments', () => {
  const prompt = pre('ask_question', { questions: [
    { question: '哪项？', options: ['甲', { label: '乙' }], is_multi_select: true },
    { question: '继续？', options: ['好', '取消'] },
  ], other: 'hidden argument' }, zh);
  assert.equal(prompt.info.kind, 'input');
  assert.match(prompt.info.reason, /哪项？.*甲.*乙.*继续？.*好.*取消/);
  assert(!prompt.info.choices);
  assert.doesNotMatch(JSON.stringify(prompt), /private prompt|hidden argument/);
  assert.equal(pre('notify_user', { Message: 'Ready', BlockedOnUser: false }).info.kind, 'info');
  assert.equal(pre('notify_user', { Message: 'Read this', PathsToReview: ['/private'] }).info.kind, 'input');
  assert.equal(pre('request_review').info.kind, 'input');
  assert.doesNotMatch(JSON.stringify(pre('ask_question', { question: 'Token: sensitive' })), /sensitive/);
  assert.doesNotMatch(JSON.stringify(pre('mcp_internal_name', { Arguments: 'sensitive' })), /internal_name|sensitive/);
  assert.equal(eventFor(input, 'stop', session, config, en), undefined);
  assert.equal(eventFor(null, 'pretool', session, config, en), undefined);
});

test('command review presents exact command and context, falls back for unsafe previews', () => {
  const command = (CommandLine, extra) => approval({ ...input, toolCall: tool('run_command', { CommandLine, ...extra }) }, en);
  assert.match(command('echo 你好', { BypassSandbox: true }).reason, /Outside sandbox\n\/tmp\/demo\necho 你好$/);
  for (const text of ['a'.repeat(500), 'echo 1\nrm file', 'echo \u202etest', 'export SECRET=abc', 'curl -H "Authorization: abc"']) {
    assert.equal(command(text), undefined);
  }
  assert.equal(command('echo test', { Cwd: '/other' }), undefined);
  assert.equal(approval({ ...input, toolCall: tool('ask_question', { CommandLine: 'echo test' }) }, en), undefined);
});

test('stops distinguish errors, budget limits, background work, cancellation and completed top-level turns', () => {
  for (const reason of ['MAX_INVOCATIONS', 'MAX_FORCED_INVOCATIONS', 'MAX_TOKEN_BUDGET_EXCEEDED', 'ERROR',
    'TERMINAL_STEP_TYPE', 'TERMINAL_CUSTOM_HOOK', 'UNKNOWN']) assert.equal(stop(reason).info.kind, 'input');
  assert.equal(stop('USER_CANCELED').info, undefined);
  assert.equal(stop('NO_TOOL_CALL', { fullyIdle: false }).info.kind, 'info');
  assert.equal(stop('NO_TOOL_CALL', { rootConversationId: 'parent' }).info, undefined);
  assert.equal(stop('INJECTED_RESPONSE').info.kind, 'done');
  assert.equal(stop('NO_TOOL_CALL', {}, { notify: { stop: false } }).info, undefined);
  assert.equal(stop('ERROR', {}, { notify: { idle: false } }).info, undefined);
  for (const error of ['401 unauthorized', 'Permission denied', '429 rate limit', 'timeout']) {
    const event = eventFor({ ...input, hookEventName: 'PostToolUse', toolCall: tool('run_command'),
      result: 'hidden output', error: error + ' hidden error' }, 'posttool', session, config, en);
    assert.equal(event.info.kind, 'input');
    assert.doesNotMatch(JSON.stringify(event), /hidden/);
  }
});

test('only the visible last model answer in the current local log can become a preview', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sr-agy-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const previous = process.env.HOME;
  process.env.HOME = home;
  t.after(() => { process.env.HOME = previous; });
  const file = path.join(home, '.gemini/antigravity/brain/chat/.system_generated/logs/transcript.jsonl');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const response = { type: 'PLANNER_RESPONSE', status: 'DONE', source: 'MODEL', created_at: new Date().toISOString(),
    content: 'Which option?', thinking: 'private' };
  const end = (last, transcriptPath = file) => {
    fs.writeFileSync(file, JSON.stringify(last) + '\n');
    return stop('NO_TOOL_CALL', { transcriptPath }).info;
  };
  assert.equal(end(response).kind, 'input');
  assert.equal(end(response).detail, 'Which option?');
  assert.match(end({ ...response, content: 'x'.repeat(500) + ' Continue?' }).detail, /Continue\?$/);
  assert.equal(end({ ...response, content: 'Finished' }).detail, 'Finished');
  for (const extra of [{ source: 'USER_EXPLICIT' }, { type: 'GENERIC' }, { tool_calls: [{}] },
    { created_at: '2024-01-01' }, { content: 'secret key' }]) assert.equal(end({ ...response, ...extra }).detail, 'Antigravity');
  const full = path.join(path.dirname(file), 'transcript_full.jsonl');
  fs.writeFileSync(full, JSON.stringify({ ...response, content: 'Desktop result' }) + '\n');
  assert.equal(stop('NO_TOOL_CALL', { transcriptPath: full }).info.detail, 'Desktop result');
  const otherLog = path.join(path.dirname(file), 'transcript_backup.jsonl');
  fs.copyFileSync(full, otherLog);
  assert.equal(stop('NO_TOOL_CALL', { transcriptPath: otherLog }).info.detail, 'Antigravity');
  const outside = path.join(home, 'other');
  fs.writeFileSync(outside, JSON.stringify(response));
  assert.equal(end(response, outside).detail, 'Antigravity');
  fs.unlinkSync(file);
  fs.symlinkSync(outside, file);
  assert.equal(stop('NO_TOOL_CALL', { transcriptPath: file }).info.detail, 'Antigravity');
});

test('watchdogs follow host, conversation and parallel call IDs and stop on progress or disable', () => {
  const timers = new Set(), notes = [];
  const monitor = createMonitor(info => notes.push(info), (run, delay) => {
    const timer = { run, delay, unref() {} };
    timers.add(timer);
    return timer;
  }, timer => timers.delete(timer));
  const first = pre('run_command', { WaitMsBeforeAsync: 2000 });
  const other = { ...first, host: 'other', info: { ...first.info, host: 'other' } };
  const model = hookEventName => eventFor({ ...input, hookEventName },
    hookEventName === 'PreInvocation' ? 'beforemodel' : 'aftermodel', session, config, en);
  monitor.receive(model('PreInvocation'));
  assert.equal([...timers][0].delay, 120000);
  monitor.receive(model('PostInvocation'));
  assert.equal([...timers][0].delay, 30000);
  monitor.receive(first);
  monitor.receive(first);
  assert.equal(timers.size, 1);
  assert.equal([...timers][0].delay, 17000);
  monitor.receive(other);
  monitor.receive({ ...first, toolId: 'second' });
  monitor.receive({ ...first, event: 'posttool', info: undefined });
  assert.equal(timers.size, 2);
  monitor.receive(stop('USER_CANCELED'));
  assert.equal(timers.size, 1);
  for (const timer of timers) timer.run();
  assert.deepEqual(notes, [other.info]);
  timers.clear();
  monitor.receive(first);
  monitor.receive(model('PreInvocation'));
  assert.equal(timers.size, 1);
  monitor.clear();
  assert.equal(timers.size, 0);
});

test('only a decision for this command and this invocation can authorize execution', () => {
  const token = '1'.repeat(64), nonce = '2'.repeat(32), info = { reason: 'echo test' };
  const result = { decision: 'allow', tag: decisionTag(token, nonce, info, 'allow') };
  assert.equal(verifiedDecision(token, nonce, info, result), 'allow');
  assert.equal(verifiedDecision(token, nonce, info, { decision: 'allow' }), undefined);
  assert.equal(verifiedDecision(token, nonce, info, { ...result, decision: 'deny' }), undefined);
  assert.equal(verifiedDecision(token, '3'.repeat(32), info, result), undefined);
  assert.equal(verifiedDecision(token, nonce, { reason: 'other' }, result), undefined);
});

test('older daemon receives immediate cards without an unverified command approval', async t => {
  const http = require('node:http');
  const { spawn } = require('node:child_process');
  const { once } = require('node:events');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sr-agy-compat-'));
  const requests = [];
  const daemon = http.createServer(async (req, res) => {
    let body = '';
    for await (const part of req) body += part;
    requests.push([req.url, JSON.parse(body || '{}')]);
    if (req.url === '/antigravity/event') {
      res.writeHead(404);
      return res.end('{"error":"not found"}');
    }
    res.end('{}');
  });
  t.after(() => { daemon.close(); fs.rmSync(home, { recursive: true, force: true }); });
  daemon.listen(0, '127.0.0.1');
  await once(daemon, 'listening');
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ httpPort: daemon.address().port, antigravityApprovals: true }));
  for (const call of [tool('run_command', { CommandLine: 'echo test' }), tool('ask_question', { question: 'Ready?' })]) {
    const handler = spawn(process.execPath, [require.resolve('../agentreminder'), 'hook', '--agent', 'antigravity', '--event', 'pretool'],
      { env: { ...process.env, HOME: home, AGENTREMINDER_HOME: home } });
    let output = '';
    handler.stdout.on('data', part => output += part);
    handler.stdin.end(JSON.stringify({ ...input, toolCall: call }));
    assert.equal((await once(handler, 'close'))[0], 0);
    assert.equal(output, '');
  }
  assert.deepEqual(requests.map(([url]) => url), ['/status', '/antigravity/event', '/status', '/antigravity/event', '/notify']);
  assert.equal(requests.at(-1)[1].info.detail, 'Ready?');
  assert.doesNotMatch(JSON.stringify(requests), /echo test|private prompt/);
});
