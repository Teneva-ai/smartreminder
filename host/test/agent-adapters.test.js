'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createAdapter, commandAdapter, agents, namedHooks, hookGroups, requiredHooks } = require('../agent-adapters');
const { deliverNotice } = require('../event-model');
const { normalizeHook, formCard } = require('../command-hooks')(en => en, (text, limit) => String(text).slice(0, limit));
const session = { host: 'local', sessionId: 'same-chat', project: 'example' };
const config = { approvalTimeoutSec: 42, notify: { stop: true, idle: true } };
const normalize = (agent, event, input) => normalizeHook(agent, event, input, session, config);
const choices = ['A', 'B'];

test('registered hooks match the plugins, version fallback, custom dsh matcher and required probes', () => {
  assert.deepEqual(agents, ['codex', 'claude', 'dsh', 'workbuddy', 'antigravity']);
  const command = (agent, kind) => agent + ' --event ' + kind;
  const claude = hookGroups('claude', command, 330, { elicitation: true });
  const plugin = JSON.parse(JSON.stringify(require('../../hooks/hooks.json').hooks));
  for (const groups of Object.values(plugin)) for (const rule of groups)
    rule.hooks[0].command = rule.hooks[0].command.split(' --agent ')[1];
  assert.deepEqual(claude, plugin);
  for (const [name, kind] of Object.entries(namedHooks('codex')))
    assert.equal(require('../../hooks/codex.json').hooks[name][0].hooks[0].command.split(' --agent ')[1], command('codex', kind));
  const oldClaude = hookGroups('claude', command, 330);
  assert.deepEqual(oldClaude.Elicitation, []);
  assert.match(oldClaude.Notification[0].matcher, /elicitation_url_dialog/);
  assert.deepEqual(requiredHooks('claude').sort(), ['PermissionRequest', 'Stop']);
  const dsh = hookGroups('dsh', command, 450, { dshMatcher: 'Custom' });
  assert.deepEqual(dsh.PreToolUse.map(group => [group.matcher, group.hooks[0].timeout]),
    [['Custom', 450], ['AskUserQuestion|ask_user_question', 10]]);
  assert.deepEqual(requiredHooks('dsh'), ['PreToolUse', 'Stop']);
  assert.deepEqual(requiredHooks('workbuddy'), ['Stop']);
});

test('source and channel bound capabilities do not come from the payload', () => {
  assert.throws(() => createAdapter('constructor', 'hook'));
  assert.throws(() => createAdapter('claude', 'desktop'));
  assert.throws(() => createAdapter('codex', '__proto__'));
  assert.equal(normalize('antigravity', 'pretool', {}), undefined);
  assert.equal(normalize('workbuddy', 'permission', {}), undefined);
  for (const source of [createAdapter('workbuddy', 'audit'), commandAdapter('workbuddy', 'stop'),
    commandAdapter('dsh', 'question'), commandAdapter('claude', 'notification'), commandAdapter('codex', 'stop')]) {
    assert.throws(() => source.request(session, 'approval', {}, 5, assert.fail));
    assert.equal(source.activity, undefined);
  }
  const audit = createAdapter('workbuddy', 'audit');
  const event = audit.notice(session, { agent: 'codex', kind: 'input' });
  const delivered = [];
  for (const entry of [event, { ...event, v: 2 }, { ...event, type: 'request' },
    { ...event, payload: { agent: 'codex' } }]) deliverNotice(entry, note => delivered.push(note));
  assert.deepEqual(delivered, [{ agent: 'workbuddy', kind: 'input' }]);
  assert.equal(event.source.channel, 'audit');
  assert.equal(normalize('custom', 'stop', {}).event.source.channel, 'legacy-command');
  assert.throws(() => commandAdapter('custom', 'permission').request(session, 'choice', { choices }, 5, assert.fail));
});

test('a particular command owns its typed response and cancellation, including legacy commands', () => {
  for (const agent of ['codex', 'claude', 'dsh', 'custom']) {
    const open = () => normalize(agent, agent === 'dsh' ? 'pretool' : 'permission', {
      agent: 'workbuddy', tool_name: 'Edit', tool_input: { file_path: '/tmp/unit' },
    });
    const a = open(), b = open();
    assert.equal(a.event.payload.timeoutSec, 42);
    assert.equal(a.event.payload.prompt.agent, agent);
    assert.deepEqual(a.event.payload.actions, ['allow', 'deny', 'handoff']);
    assert.notEqual(a.event.eventId, b.event.eventId);
    assert.equal(a.cancel('closed').payload.requestRef, a.event.eventId);
    assert.equal(a.respond({ decision: 'allow' }), undefined);
    assert.ok(b.respond({ decision: 'deny' }).hookSpecificOutput);
    assert.equal(b.respond({ decision: 'allow' }), undefined);
    for (const reply of [{ index: 1 }, { audio: 'clip' }, { decision: 'skip' }, { decision: 'yes' },
      { decision: 'allow', index: 0 }, { decision: 'allow', audio: 'clip' }, null]) {
      const request = open();
      assert.equal(request.respond(reply), undefined);
      assert.equal(request.respond({ decision: 'allow' }), undefined);
    }
  }
});

test('questions return full labels to this call only, secrets and dsh questions are notice-only', () => {
  const labels = ['a'.repeat(100), 'b'.repeat(100)];
  const question = { question: 'Where?', options: labels.map(label => ({ label })) };
  const data = { tool_input: { questions: [question], extra: 'native-only' } };
  const owner = normalize('claude', 'question', data);
  assert.equal(owner.event.payload.intent, 'choice');
  assert.deepEqual(owner.event.payload.actions, ['choose', 'handoff']);
  assert.doesNotMatch(JSON.stringify(owner), /native-only/);
  const { updatedInput } = owner.respond({ decision: 'allow' }).hookSpecificOutput;
  assert.equal(updatedInput.answers['Where?'], labels[1]);
  assert.equal(updatedInput.extra, 'native-only');
  assert.equal(normalize('claude', 'question', data).respond({ index: 1 }), undefined);
  for (const agent of ['dsh', 'custom']) {
    const dsh = normalize(agent, 'question', data);
    assert.equal(dsh.event.type, 'notice');
    assert.equal(dsh.event.payload.choices, undefined);
    assert.equal(dsh.respond, undefined);
  }
  const secret = normalize('claude', 'question', { tool_input: { questions: [{ ...question, isSecret: true }] } });
  assert.doesNotMatch(JSON.stringify(secret.event), /Where|aaaaa|bbbbb/);
  assert.equal(secret.respond, undefined);
});

test('forms keep enum values private and decode only a supported binary selection', () => {
  const schema = { type: 'object', properties: { hiddenKey: { title: 'Mode', type: 'string',
    enum: ['native-0', 'native-1'], enumNames: choices } } };
  const open = () => normalize('claude', 'elicitation', { mode: 'form', requested_schema: schema });
  assert.equal(open().event.payload.intent, 'form');
  assert.doesNotMatch(JSON.stringify(open()), /native-|hiddenKey/);
  assert.deepEqual(open().respond({ decision: 'deny' }).hookSpecificOutput.content, { hiddenKey: 'native-0' });
  assert.deepEqual(formCard('form', '', schema).content('allow'), { hiddenKey: 'native-1' });
  assert.equal(open().respond({ decision: 'later' }), undefined);
  assert.equal(open().respond({ index: 0 }), undefined);
});

test('only live asynchronous pickers admit voice, and native-only cards have no reply path', () => {
  const rpc = createAdapter('codex', 'desktop', 'connection');
  const asyncSource = createAdapter('codex', 'desktop-question', 'connection');
  const prompt = { questionOptions: ['A', 'B', 'C'], interaction: true };
  const open = source => source.request(session, 'choice', {
    ...prompt, ...(source === asyncSource ? { questionVoice: true } : {}),
  }, 30, answer => answer);
  assert.throws(() => rpc.request(session, 'choice', { ...prompt, questionVoice: true }, 30, assert.fail));
  assert.throws(() => asyncSource.request(session, 'approval', {}, 30, assert.fail));
  assert.throws(() => rpc.request(session, 'choice', { questionOptions: ['one'] }, 30, assert.fail));
  const native = rpc.request(session, 'nativeOnly', { interaction: true }, 30);
  assert.deepEqual(native.event.payload.actions, ['handoff']);
  assert.equal(native.respond({ decision: 'allow' }), undefined);
  assert.equal(open(rpc).respond({ audio: 'private' }), undefined);
  assert.equal(open(asyncSource).respond({ index: 0, audio: 'private' }), undefined);
  assert.equal(open(asyncSource).respond({ decision: 'allow' }), undefined);
  assert.deepEqual(open(rpc).respond({ index: 2 }), { action: 'choose', index: 2 });
  const voice = open(asyncSource);
  assert.deepEqual(voice.respond({ audio: 'private' }), { action: 'answerVoice', audio: 'private' });
  assert.doesNotMatch(JSON.stringify(voice), /private/);
  assert.equal(voice.respond({ index: 0 }), undefined);
});

test('only an eligible desktop question can deliver one well-formed text answer', () => {
  for (const channel of ['desktop', 'desktop-question']) {
    const source = createAdapter('codex', channel, 'connection');
    const open = () => source.request(session, 'choice', { questionOptions: [], questionText: true }, 30, result => result);
    for (const reply of [{ text: ' ' }, { text: 'x\0' }, { text: 'x'.repeat(4001) }, { text: 1 },
      { text: 'yes', decision: 'allow' }, { text: 'yes', index: 0 }, { text: 'yes', audio: 'a' }, { index: 0 }]) {
      const owner = open();
      assert.equal(owner.respond(reply), undefined);
      assert.equal(owner.respond({ text: 'late' }), undefined);
    }
    const owner = open();
    assert.deepEqual(owner.event.payload.actions, ['answerText', 'handoff']);
    assert.deepEqual(owner.respond({ text: '原会话' }), { action: 'answerText', text: '原会话' });
    assert.equal(owner.respond({ text: 'repeat' }), undefined);
  }
});
