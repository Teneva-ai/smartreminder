'use strict';

// Like migration.sh this suite runs from a full checkout, without fetching tags
// or depending on a running, user-configured daemon. The previous release includes the Mac inbox.
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { fixture } = require('./fixtures/antigravity-daemon');
const current = require('../antigravity');

const { checkout, release, baseline, inboxRelease } = require('./fixtures/host-revisions');

test('Antigravity baseline and new adapter agree on all reduced fields, delays and notification modes', async t => {
  const { home } = await fixture(t);
  const original = require(path.join(path.dirname(checkout(home, baseline)), 'antigravity'));
  const session = { sessionId: 'thread', host: 'local', project: 'demo', conversation: 'Antigravity · Chat thread' };
  const payload = { conversationId: 'thread', cwd: '/tmp/demo', lastUserInput: 'private', result: 'private' };
  const samples = [];
  for (const name of ['run_command', 'read_file', 'write_file', 'edit_file', 'search_web', 'manage_task', 'schedule',
    'read_url_content', 'browser_subagent', 'invoke_subagent', 'mcp_private', 'call_mcp_tool', 'unknown',
    'ask_question', 'ask_user_question', 'AskUserQuestion', 'request_user_input', 'notify_user', 'request_review',
    'request_approval', 'request_permission']) {
    for (const id of [undefined, 'tool', 'x'.repeat(257)]) {
      const toolCall = { name, id, args: { WaitMsBeforeAsync: 900, question: 'Continue?', Message: 'Summary' } };
      samples.push(['PreToolUse', 'pretool', { toolCall, stepIdx: 1 }]);
      for (const error of ['', '429', 'access denied', '401', 'timeout', 'unknown failure'])
        samples.push(['PostToolUse', 'posttool', { toolCall, error }]);
    }
  }
  for (const terminationReason of ['NO_TOOL_CALL', 'INJECTED_RESPONSE', 'USER_CANCELED', 'ERROR', 'MAX_STEPS', 'other']) {
    for (const extra of [{}, { fullyIdle: false }, { rootConversationId: 'parent' }])
      samples.push(['Stop', 'stop', { terminationReason, ...extra }]);
  }
  samples.push(['PreInvocation', 'beforemodel', {}], ['PostInvocation', 'aftermodel', {}]);
  for (const translate of [en => en, (_, zh) => zh]) for (const idle of [true, false]) for (const stop of [true, false]) {
    for (const [hookEventName, event, fields] of samples) {
      const input = { ...payload, hookEventName, ...fields };
      const args = [input, event, session, { notify: { idle, stop } }, translate];
      const before = original.eventFor(...args);
      const after = current.eventFor(...args);
      assert.deepEqual(after, before);
      const effects = (adapter, update) => {
        const results = [];
        const monitor = adapter.createMonitor(card => results.push(card),
          (fire, delay) => { results.push(delay); fireLater = fire; return { unref() {} }; });
        let fireLater;
        monitor.receive(update);
        fireLater?.();
        return results;
      };
      assert.deepEqual(effects(current, after), effects(original, before));
    }
  }
});

test('the previous installed command can notify and return a single real decision through a new daemon', async t => {
  const { env, file, home, start, api, run, pending } = await fixture(t, { antigravityApprovals: true });
  const previous = checkout(home, baseline);
  execFileSync(process.execPath, [previous, 'install', 'antigravity'], { env });
  const hooks = JSON.parse(fs.readFileSync(file)).smartreminder;
  await start();
  await api();
  const answer = run(hooks, 'PreToolUse', { toolCall: { name: 'run_command', id: 'x', args: { CommandLine: 'echo test' } } });
  const request = await pending();
  assert.deepEqual(await api('/inbox/decision', { id: request.id, decision: 'deny' }), { ok: true });
  assert.equal(JSON.parse(await answer).decision, 'deny');
  await run(hooks, 'Stop', { terminationReason: 'NO_TOOL_CALL' });
  assert.equal((await api()).notifications[0].kind, 'done');
});

test('new launcher falls back to earlier daemons, including one with no Antigravity endpoint', async t => {
  const { home, install, start, stop, api, run } = await fixture(t, { antigravityApprovals: true });
  const hooks = install('--fast-progress');
  for (const revision of [baseline, release, inboxRelease]) {
    await start(checkout(home, revision));
    // Before a menu is registered an unsupported or unattended review must defer.
    assert.equal(await run(hooks, 'PreToolUse', {
      toolCall: { name: 'run_command', id: 'c', args: { CommandLine: 'echo example' } } }), '');
    await run(hooks, 'PostToolUse', { toolCall: { name: 'run_command', id: 'c' } });
    await run(hooks, 'PreToolUse', { toolCall: { name: 'ask_question', id: 'q', args: { question: 'Ready?' } } });
    const { notifications, approvals } = await api();
    assert.deepEqual(approvals, []);
    assert.deepEqual(notifications.map(card => card.detail), ['Ready?']);
    await run(hooks, 'Stop', { terminationReason: 'NO_TOOL_CALL' });
    assert.equal((await api()).notifications[0].kind, 'done');
    await stop();
  }
});
