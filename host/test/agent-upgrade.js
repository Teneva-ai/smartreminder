'use strict';

// Full-history suite. Never install into the developer's home, start real
// clients or send decisions to the running service.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('node:child_process');
const { once } = require('node:events');
const { setImmediate: tick } = require('node:timers/promises');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { fixture } = require('./fixtures/antigravity-daemon');
const { checkout, release, baseline, inboxRelease } = require('./fixtures/host-revisions');

const current = require.resolve('../smartreminder');
const session = { session_id: 'demo', conversation_title: 'Build', cwd: '/tmp/项目' };
const tool = { tool_name: 'Bash', tool_input: { command: 'printf demo' }, permission_message: 'Test' };
const question = { question: 'Where?', options: [{ label: '本地' }, { label: 'Remote' }] };
const form = field => ({ mode: 'form', message: 'Ready?', requested_schema: {
  type: 'object', properties: { mode: field }, required: ['mode'],
} });

async function hook(cli, env, agent, event, input) {
  const child = spawn(process.execPath, [cli, 'hook', '--agent', agent, '--event', event], {
    env: { ...env, CODEX_HOME: env.HOME, AGENTREMINDER_CODEX_DUAL_APPROVAL: '0' }, timeout: 8000,
  });
  const output = [];
  child.stdout.on('data', chunk => output.push(chunk));
  child.stdin.end(JSON.stringify({ ...session, ...input }));
  const [code] = await once(child, 'close');
  assert.equal(code, 0);
  return Buffer.concat(output).toString();
}

test('generated commands, matchers, order and timeouts match historical installers', async t => {
  const { home, env } = await fixture(t);
  const old = checkout(home, release);
  const main = checkout(home, baseline);
  const latest = checkout(home, inboxRelease);
  const bin = path.join(home, 'bin');
  fs.mkdirSync(bin);
  const settings = new Map();
  for (const version of ['2.1.75', '2.1.76']) {
    fs.writeFileSync(path.join(bin, 'claude'), '#!/bin/sh\necho "' + version + '"\n', { mode: 0o700 });
    for (const [i, cli] of [current, latest, main, old].entries()) {
      const root = path.join(home, version + '-' + i);
      const state = path.join(root, '.agentreminder');
      fs.mkdirSync(state, { recursive: true });
      fs.writeFileSync(path.join(state, 'config.json'), JSON.stringify({ approvalTimeoutSec: 45, dshMatcher: 'Custom' }));
      const local = { ...env, HOME: root, AGENTREMINDER_HOME: state, CODEX_HOME: path.join(root, '.codex'),
        CLAUDE_CONFIG_DIR: path.join(root, '.claude'), PATH: bin + ':/usr/bin:/bin' };
      const files = { codex: '.codex/hooks.json', claude: '.claude/settings.json', dsh: '.agentreminder/dsh-hooks.json',
        workbuddy: '.workbuddy/settings.json', antigravity: '.gemini/config/hooks.json' };
      for (const [agent, file] of Object.entries(files)) {
        if (cli === old && agent === 'antigravity') continue;
        execFileSync(process.execPath, [cli, 'install', agent], { env: local, stdio: 'pipe' });
        // Only the checkout location is different. Keep the interpreter,
        // quoting, native event names and flags in the comparison.
        const quoted = "'" + fs.realpathSync(cli).replaceAll("'", "'\\''") + "'";
        const actual = JSON.parse(fs.readFileSync(path.join(root, file)), (key, value) =>
          key === 'command' ? value.replace(quoted, "'<host>'") : value);
        const key = version + '/' + agent;
        if (i === 0) settings.set(key, JSON.stringify(actual));
        else assert.equal(JSON.stringify(actual), settings.get(key), key);
      }
    }
  }
});

test('cached fast notice commands deliver once through pre-socket services without changing their settings',
  { skip: process.platform !== 'darwin' }, async t => {
    const { home, state, env, start, stop, api } = await fixture(t);
    const local = { ...env, CODEX_HOME: path.join(home, '.codex'), CLAUDE_CONFIG_DIR: path.join(home, '.claude') };
    const files = { codex: '.codex/hooks.json', claude: '.claude/settings.json',
      dsh: '.agentreminder/dsh-hooks.json', workbuddy: '.workbuddy/settings.json' };
    const installed = [];
    for (const [agent, file] of Object.entries(files)) {
      for (const args of [[], ['--fast-notices']])
        execFileSync(process.execPath, [current, 'install', agent, ...args], { env: local, stdio: 'pipe' });
      const { hooks } = JSON.parse(fs.readFileSync(path.join(home, file)));
      for (const event of ['Stop', 'Notification']) {
        if (hooks[event]) installed.push([agent, event, hooks[event][0].hooks[0].command]);
      }
    }
    const config = path.join(state, 'config.json');
    const before = fs.readFileSync(config);
    for (const revision of [baseline, release, inboxRelease]) {
      await start(checkout(home, revision));
      const initial = (await api()).notifications.length;
      for (const [agent, event, command] of installed) {
        const marker = agent + '-' + event;
        const input = JSON.stringify({ ...session, session_id: marker, hook_event_name: event, last_assistant_message: marker,
          notification_type: 'agent_needs_input', message: marker });
        assert.equal(execFileSync('/bin/sh', ['-c', command], { input, env: local, timeout: 5000 }).length, 0);
        const { notifications: [note], approvals } = await api();
        assert.equal(note.agent, agent);
        assert.equal(note.detail, marker);
        assert.deepEqual(approvals, []);
      }
      assert.equal((await api()).notifications.length, initial + installed.length);
      assert.deepEqual(fs.readFileSync(config), before);
      await stop();
    }
  });

test('command hooks retain the released and mainline HTTP contracts and native stdout', async t => {
  const { home, env, state } = await fixture(t);
  const hosts = [checkout(home, release), checkout(home, baseline), checkout(home, inboxRelease), current];
  let reply, posts, paths;
  const recorder = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    paths.push(req.url);
    if (req.method === 'POST') posts.push([req.url, JSON.parse(Buffer.concat(chunks))]);
    res.end(JSON.stringify(req.url === '/status' ? {} : reply));
  });
  t.after(() => recorder.close());
  recorder.listen(0, '127.0.0.1');
  await once(recorder, 'listening');
  function configure(settings) {
    fs.writeFileSync(path.join(state, 'config.json'), JSON.stringify({
      httpPort: recorder.address().port, approvalTimeoutSec: 45, ...settings,
    }));
  }
  const samples = [];
  const agents = ['codex', 'claude', 'dsh', 'workbuddy'];
  for (const agent of agents) {
    samples.push([agent, 'stop', { last_assistant_message: 'done'.repeat(130) }]);
    samples.push([agent, 'stop', { stop_hook_active: true }]);
    if (agent === 'workbuddy') continue;
    for (const decision of ['allow', 'deny', null])
      samples.push([agent, agent === 'dsh' ? 'pretool' : 'permission', tool, decision]);
  }
  for (const agent of ['claude', 'dsh']) {
    for (const notification_type of ['agent_needs_input', 'elicitation_dialog', 'elicitation_url_dialog',
      'auth_storage_failure', 'quota_auto_resume_disabled', 'idle_prompt', 'permission_prompt', 'other'])
      samples.push([agent, 'notification', { notification_type, message: 'Example' }]);
    for (const fields of [{}, { multiSelect: true }, { isSecret: true }])
      samples.push([agent, 'question', { tool_input: { questions: [{ ...question, ...fields }] } }, 'allow']);
  }
  samples.push(['claude', 'question', { tool_input: { questions: [question], answers: { old: 'value' } } }]);
  for (const decision of ['allow', 'deny', null]) {
    samples.push(['claude', 'question', { tool_input: { questions: [question], extra: 'kept' } }, decision]);
    for (const field of [{ type: 'boolean' }, { type: 'string', enum: ['x', 'y'], enumNames: ['Left', 'Right'] },
      { type: 'string', oneOf: [{ title: 'No', const: 'a' }, { title: 'Yes', const: 'b' }] }])
      samples.push(['claude', 'elicitation', form(field), decision]);
  }
  samples.push(['claude', 'elicitation', { mode: 'url', message: 'private' }]);
  samples.push(['claude', 'elicitation', form({ type: 'integer' })]);
  samples.push(['workbuddy', 'stop', { session_id: '', conversation_title: '', sessionId: 'wb', sessionTitle: 'Work' }]);
  samples.push(['workbuddy', 'permission', tool, 'allow']);
  samples.push(['custom', 'permission', tool, 'deny'], ['custom', 'pretool', tool, 'allow'],
    ['custom', 'question', { tool_input: { questions: [question] } }, 'allow'],
    ['custom', 'elicitation', form({ type: 'boolean' }), 'deny'],
    ['custom', 'stop', { last_assistant_message: 'manual hook' }]);
  configure({});
  for (const language of ['en', 'zh']) for (const [i, [agent, event, data, decision = null]] of samples.entries()) {
    const results = [];
    for (const cli of hosts) {
      posts = [];
      paths = [];
      reply = { decision };
      const output = await hook(cli, { ...env, AGENTREMINDER_LANG: language }, agent, event, data);
      if (cli === current && posts.length) {
        const route = posts[0][0];
        assert.deepEqual(paths, route === '/notify' && agent !== 'custom' ? [route] : ['/status', route]);
      }
      results.push({ output, posts });
    }
    // Main renamed the two stock decision messages after the 0.6.18 tag.
    results[0].output = results[0].output.replace(/(Denied|Approved) from AgentReminder"/, '$1 from SmartReminder"');
    for (const result of results.slice(1)) assert.deepEqual(result, results[0], language + '/' + agent + '/' + event + ' #' + i);
  }
  t.diagnostic(samples.length + ' fixtures in both languages compared against three previous hosts');

  // Filtering happens before the direct POST or any daemon startup probe.
  const muted = agents.map(agent => [agent, 'stop', { last_assistant_message: 'muted' }]);
  for (const agent of ['claude', 'dsh']) muted.push([agent, 'notification', { notification_type: 'agent_needs_input' }]);
  const paused = [...muted, ['codex', 'permission', tool], ['claude', 'permission', tool], ['dsh', 'pretool', tool],
    ['claude', 'elicitation', form({ type: 'boolean' })],
    ...['claude', 'dsh'].map(agent => [agent, 'question', { tool_input: { questions: [question] } }])];
  for (const [cases, settings] of [
    [muted, { notify: { stop: false, idle: false } }],
    [paused, { agentIntegrations: Object.fromEntries(agents.map(agent => [agent, false])) }],
  ]) {
    configure(settings);
    for (const [agent, event, data] of cases) for (const cli of hosts) {
      paths = [];
      assert.equal(await hook(cli, env, agent, event, data), '');
      assert.deepEqual(paths, [], agent + '/' + event);
    }
  }
  t.diagnostic(muted.length + ' muted and ' + paused.length + ' paused hooks made no requests');
});

test('old and new daemons accept each other’s approval, choice and notification hooks', async t => {
  const { home, env, api, start, stop, pending } = await fixture(t, { approvalTimeoutSec: 5 });
  for (const revision of [release, baseline, inboxRelease]) {
    const previous = checkout(home, revision);
    for (const [daemon, cli] of [[previous, current], [current, previous]]) {
      await start(daemon);
      await api(); // register the isolated test menu
      const decide = async (agent, event, fields, decision) => {
        const answer = hook(cli, env, agent, event, fields);
        const { id } = await pending();
        assert.deepEqual(await api('/inbox/decision', { id, decision }), { ok: true });
        return JSON.parse(await answer).hookSpecificOutput;
      };
      assert.equal((await decide('codex', 'permission', tool, 'deny')).decision.behavior, 'deny');
      assert.equal((await decide('dsh', 'pretool', tool, 'allow')).permissionDecision, 'allow');
      const result = await decide('claude', 'question', { tool_input: { questions: [question] } }, 'deny');
      assert.deepEqual(result.updatedInput.answers, { 'Where?': '本地' });
      await hook(cli, env, 'workbuddy', 'stop', { last_assistant_message: 'check' });
      const { approvals, notifications } = await api();
      assert.deepEqual(approvals, []);
      assert.equal(notifications[0].detail, 'check');
      await stop();
    }
  }
});

test('desktop RPCs, asynchronous questions and WorkBuddy audit notices match the inbox release and preserve earlier controls', async t => {
  const { home, env, state } = await fixture(t);
  const hosts = [checkout(home, release), checkout(home, baseline), checkout(home, inboxRelease), current];
  const results = [];
  for (const key of ['CODEX_HOME', 'AGENTREMINDER_HOME', 'AGENTREMINDER_LANG']) {
    const value = process.env[key];
    process.env[key] = key === 'CODEX_HOME' ? home : env[key];
    t.after(() => { if (value === undefined) delete process.env[key]; else process.env[key] = value; });
  }
  for (const cli of hosts) {
    const { ApprovalBridge } = require(path.join(path.dirname(cli), 'codex-approval-proxy'));
    const { createApprovalMonitor } = require(path.join(path.dirname(cli), 'workbuddy'));
    const cards = [], desktop = [], replies = [], audit = [];
    let reply;
    const bridge = new ApprovalBridge({
      toDesktop: line => desktop.push(JSON.parse(line)),
      toServer: line => {
        const message = JSON.parse(line);
        if (message.method === 'turn/steer') message.id = '<generated>';
        replies.push(message);
      },
      askDevice: async info => { cards.push(info); return reply; },
    });
    async function send(method, params, answer) {
      reply = answer;
      bridge.fromServer(JSON.stringify({ id: desktop.length, method, params: {
        threadId: 'original', turnId: 'active', ...params,
      } }));
      await tick();
    }
    for (const decision of ['allow', 'deny', null]) {
      await send('item/commandExecution/requestApproval', { command: 'printf demo', availableDecisions: ['accept', 'cancel'] }, { decision });
      await send('item/fileChange/requestApproval', { reason: 'Edit' }, { decision });
      await send('item/permissions/requestApproval', { permissions: { network: { enabled: true } } }, { decision });
      await send('item/tool/requestUserInput', { questions: [{ ...question, id: 'place' }] }, { decision });
      await send('mcpServer/elicitation/request', { mode: 'form', message: 'Ready?',
        requestedSchema: form({ type: 'boolean' }).requested_schema }, { decision });
    }
    await send('item/permissions/requestApproval', { permissions: { unknown: true } }, { decision: 'allow' });
    await send('item/tool/requestUserInput', { questions: [{ ...question, id: 'id', isSecret: true }] }, { index: 0 });
    await send('item/completed', { item: { type: 'agentMessage', delivery: 'async', id: 'item',
      questions: [{ title: 'Where?', options: ['Local', 'Other', 'Remote'] }] } }, { index: 2 });
    bridge.close();
    assert.equal(cards.length, 18);
    assert.equal(replies.length, 11);

    const now = Date.now();
    const file = path.join(state, new Date(now).toISOString().slice(0, 10) + '.jsonl');
    const monitor = createApprovalMonitor(state, card => audit.push(card), assert.fail, () => now);
    try {
      monitor.setEnabled(true);
      fs.writeFileSync(file, JSON.stringify({ eventType: 'command-safety.ask-matched', timestamp: now,
        sessionId: 'original', requestId: 'r', toolCallId: 'tool', commandPreview: 'private' }) + '\n');
      monitor.poll();
      monitor.poll();
    } finally { monitor.setEnabled(false); }
    assert.equal(audit.length, 1);
    assert.doesNotMatch(JSON.stringify(audit), /private/);
    results.push({ cards, desktop, replies, audit });
  }
  assert.deepEqual(results[3], results[2]); // full 0.6.19 inbox and native reply contract
  const older = structuredClone(results[3]);
  for (const card of older.cards) delete card.questionText; // introduced for the 0.6.19 desktop
  assert.deepEqual(older, results[0]);
  assert.deepEqual(older, results[1]);
});
