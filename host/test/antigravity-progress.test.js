'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { once } = require('node:events');
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { fixture } = require('./fixtures/antigravity-daemon');
const { installation } = require('../antigravity-progress');
const { progressFor, eventFor } = require('../antigravity');

const mac = { skip: process.platform !== 'darwin' };
const tool = (id, name = 'read_file', args = {}) => ({ toolCall: { id, name, args } });
const read = { v: 1, token: 'dummy', sessionId: 'chat', project: '项目', event: 'PreToolUse', tool: 'read_file', toolId: 'a' };
const session = (sessionId, project, t) => ({ host: 'local', sessionId, project, conversation: t('Chat', '对话') });

test('every permitted progress frame agrees with the original adapter in both languages and idle modes', () => {
  const tools = ['read_file', 'write_file', 'edit_file', 'search_web', 'manage_task', 'schedule',
    'read_url_content', 'browser_subagent', 'invoke_subagent', 'run_command'];
  for (const lang of ['zh', 'en']) for (const idle of [true, false]) {
    const config = { notify: { idle } };
    const translate = (en, zh) => lang === 'zh' ? zh : en;
    for (const [event, kind] of [['PreInvocation', 'beforemodel'], ['PostInvocation', 'aftermodel'],
      ['PreToolUse', 'pretool'], ['PostToolUse', 'posttool']]) {
      for (const name of event.endsWith('ToolUse') ? tools : [null]) {
        if (name === 'run_command' && kind === 'pretool') continue;
        const frame = { v: 1, event, sessionId: 'chat', project: '项目', lang, ...(name && { tool: name, toolId: 'id' }) };
        const input = { hookEventName: event, conversationId: 'chat', ...(name && tool('id', name)) };
        assert.deepEqual(progressFor(frame, session, config, () => assert.fail('Ignored Hook language')),
          eventFor(input, kind, session('chat', '项目', translate), config, translate));
      }
    }
  }
});

test('progress cannot select hosts, create requests, read transcripts, schedule its own timer or imply an error', () => {
  for (const changes of [{ event: 'Stop' }, { event: 'PostInvocation' }, { host: 'remote' }, { delay: 1 },
    { tool: 'run_command' }, { tool: 'ask_question' }, { tool: 'notify_user' }, { tool: 'mcp_private' },
    { decision: 'allow' }, { info: { agent: 'codex' } }, { error: 'failure' }, { transcriptPath: '/tmp/demo' },
    { toolId: '' }, { toolId: 'x'.repeat(257) }, { sessionId: 'invalid/session' }, { project: '/tmp/project' }]) {
    assert.equal(progressFor({ ...read, ...changes }, session, {}, String), undefined);
  }
});

test('a foreign or modified definition is left byte-for-byte intact when switching modes', async t => {
  const { install, file, state } = await fixture(t);
  const group = install();
  const original = group.PreInvocation[0].command;
  for (const command of ['unrelated', original + ' extra', original.replace(/'[^']+' /, "'/other/node' "),
    original.replace('/host/', '/other/host/')]) {
    group.PreInvocation[0].command = command;
    const content = JSON.stringify({ smartreminder: group });
    fs.writeFileSync(file, content);
    for (const flag of ['--fast-progress', '--standard-progress']) {
      assert.throws(() => install(flag));
      assert.equal(fs.readFileSync(file, 'utf8'), content);
      assert.equal(fs.existsSync(installation(state).dir), false);
    }
  }
});

test('progress switches preserve the original installation command across the CLI rename', mac, async t => {
  const { install, file } = await fixture(t);
  const group = install();
  const legacy = JSON.parse(JSON.stringify(group).replaceAll('smartreminder.js', 'agentreminder.js'));
  assert.notDeepEqual(legacy, group);
  fs.writeFileSync(file, JSON.stringify({ smartreminder: legacy }));
  const fast = install('--fast-progress');
  assert(fast.PreInvocation[0].command.endsWith(legacy.PreInvocation[0].command));
  assert.deepEqual(fast.Stop, legacy.Stop);
  assert.deepEqual(install('--standard-progress'), legacy);
});

test('failed activation leaves hooks and an unrelated private directory alone', mac, async t => {
  const { home, state, file, install } = await fixture(t);
  const group = install();
  const files = installation(state);
  const elsewhere = path.join(home, 'elsewhere');
  fs.mkdirSync(elsewhere, { mode: 0o700 });
  fs.writeFileSync(path.join(elsewhere, 'launcher'), 'unrelated');
  fs.symlinkSync(elsewhere, files.dir);
  assert.throws(() => install('--fast-progress'));
  assert.deepEqual(JSON.parse(fs.readFileSync(file)).smartreminder, group);
  files.remove();
  assert.equal(fs.readFileSync(files.launcher, 'utf8'), 'unrelated');
});

test('refused progress connections obey the existing firmware update lock', async t => {
  const { state, run, install } = await fixture(t);
  const hooks = install();
  fs.writeFileSync(path.join(state, 'firmware-update.pid'), String(process.pid));
  assert.equal(await run(hooks, 'PreToolUse', tool('locked')), '');
  assert.equal(fs.existsSync(path.join(state, 'daemon.pid')), false);
});

function exchange(socket, data) {
  return new Promise((resolve, reject) => {
    const client = net.connect(socket);
    let result = '';
    client.on('connect', () => client.write(JSON.stringify(data) + '\n'));
    client.on('data', chunk => result += chunk);
    client.on('end', () => resolve(result));
    client.on('error', reject);
  });
}

async function waitFor(predicate) {
  for (let i = 0; i < 150; i++) {
    if (await predicate()) return;
    await delay(20);
  }
  assert.fail('Timed out waiting for the isolated daemon');
}

test('installed macOS pilot coexists with original Hooks, cancels across both paths and rolls back', mac, async t => {
  const { state, file, env, install, start, stop, api, run, pending } = await fixture(t, { antigravityApprovals: true });
  const standard = install();
  const files = installation(state);
  assert(!fs.existsSync(files.dir));
  await start();
  const fast = install('--fast-progress');
  assert(files.valid());
  assert.deepEqual(fast.Stop, standard.Stop);
  assert.notEqual(fast.PreToolUse[0].hooks[0].command, standard.PreToolUse[0].hooks[0].command);
  assert.deepEqual(install(), fast);
  const nativeOnly = { NODE_OPTIONS: '--fail-if-node-runs' };
  // First request to an already running daemon uses HTTP and publishes a private socket.
  await run(fast, 'PreInvocation');
  await waitFor(() => fs.existsSync(files.session));
  const { token, socket } = JSON.parse(fs.readFileSync(files.session));
  assert.equal(fs.statSync(files.session).mode & 0o777, 0o600);
  assert.equal(fs.statSync(socket).mode & 0o777, 0o600);
  assert.equal((await api()).agentIntegrations.antigravity, 'enabled');

  await t.test('only current credentials and a supported frame can affect local progress', async () => {
    assert.equal(await exchange(socket, read), 'L');
    assert.equal(await exchange(socket, { ...read, v: 2, token }), 'L');
    assert.equal(await exchange(socket, { ...read, token, decision: 'allow' }), 'L');
    assert.equal(await exchange(socket, { ...read, token, tool: 'run_command' }), 'L');
    assert.equal(await exchange(socket, { ...read, token, event: 'PostToolUse' }), 'K');
    assert.equal((await api()).approvals.length, 0);
    assert.equal((await api()).notifications.length, 0);
  });

  await t.test('known activity stays native, model/Stop/disable cancel and a single delayed card survives', async () => {
    const toggle = enabled => api('/agent-integrations', { agent: 'antigravity', enabled });
    await run(fast, 'PreToolUse', tool('disabled'), nativeOnly);
    await toggle(false);
    await run(fast, 'PreToolUse', tool('paused'), nativeOnly);
    await toggle(true);
    await run(fast, 'PreToolUse', tool('stopped'), nativeOnly);
    await run(fast, 'Stop', { terminationReason: 'USER_CANCELED' });
    await run(fast, 'PreToolUse', { ...tool('model'), conversationId: 'next' }, nativeOnly);
    await run(fast, 'PreInvocation', { conversationId: 'next' }, nativeOnly);
    await run(fast, 'PostInvocation', { conversationId: 'next' }, nativeOnly);
    await run(fast, 'Stop', { conversationId: 'next', terminationReason: 'USER_CANCELED' });
    await run(fast, 'PostToolUse', tool('late'), nativeOnly);
    await run(fast, 'PreToolUse', tool('late'), nativeOnly);
    const configPath = path.join(state, 'config.json');
    const config = fs.readFileSync(configPath);
    fs.writeFileSync(configPath, JSON.stringify({ ...JSON.parse(config), notify: { idle: false } }));
    await run(fast, 'PreToolUse', tool('silent'), nativeOnly);
    fs.writeFileSync(configPath, config);
    await Promise.all([run(standard, 'PreToolUse', tool('old')),
      run(fast, 'PreToolUse', tool('new'), nativeOnly),
      run(fast, 'PreToolUse', { ...tool('survivor'), cwd: '', workspacePaths: ['/secret/项目/'] },
        { ...nativeOnly, AGENTREMINDER_LANG: 'zh' })]);
    await Promise.all([run(fast, 'PostToolUse', tool('old'), nativeOnly), run(standard, 'PostToolUse', tool('new'))]);
    assert.deepEqual((await api()).notifications, []);
    await delay(15200);
    const { notifications } = await api();
    assert.equal(notifications.length, 1);
    assert.equal(notifications[0].sequence, 1);
    assert.equal(notifications[0].title, '可能需要确认');
    assert.equal(notifications[0].project, '项目');
    assert.equal(notifications[0].conversation, 'Antigravity · 对话 chat');
    assert.equal(notifications[0].detail, 'read_file · 请查看 Antigravity');
  });

  await t.test('questions, oversize data, errors and command decisions keep the original contract', async () => {
    await run(fast, 'PreToolUse', { padding: 'x'.repeat(600000), ...tool('q', 'ask_question', { question: 'Ready?' }) });
    const question = await api();
    assert.equal(question.notifications.length, 1);
    assert.equal(question.notifications[0].sequence, 2);
    assert.equal(question.notifications[0].detail, 'Ready?');
    await run(fast, 'PostToolUse', { ...tool('error'), error: '429 PRIVATE ERROR' });
    const { notifications } = await api();
    assert.equal(notifications.length, 1);
    assert.equal(notifications[0].sequence, 3);
    assert.equal(notifications[0].title, 'Quota or rate limit reached');
    assert.doesNotMatch(JSON.stringify(notifications), /PRIVATE ERROR|secret/);
    for (const decision of ['allow', 'deny']) {
      const review = run(fast, 'PreToolUse', tool('cmd', 'run_command', { CommandLine: 'echo 你好' }));
      const card = await pending();
      assert.match(card.detail, /项目\necho 你好/);
      assert.deepEqual(await api('/inbox/decision', { id: card.id, decision }), { ok: true });
      assert.deepEqual(JSON.parse(await review), decision === 'allow' ? { decision: 'auto_approve' } :
        { decision: 'deny', reason: 'Denied from SmartReminder' });
      assert.deepEqual(await api('/inbox/decision', { id: card.id, decision }), { ok: false });
      await run(fast, 'PostToolUse', tool('cmd', 'run_command'), nativeOnly);
    }
  });

  for (const bytes of [0, 600000]) await t.test('cancelling the caller withdraws a pending review, extra bytes ' + bytes, async () => {
    const command = fast.PreToolUse[0].hooks[0].command;
    const child = spawn('/bin/sh', ['-c', command], { env, timeout: 8000 });
    child.stdin.end(JSON.stringify({ hookEventName: 'PreToolUse', conversationId: 'cancel',
      padding: 'x'.repeat(bytes), cwd: '/tmp/demo', ...tool('cmd', 'run_command', { CommandLine: 'echo cancelled' }) }));
    await pending();
    child.kill('SIGTERM');
    await once(child, 'close');
    await waitFor(async () => (await api()).approvals.length === 0);
  });

  await stop();
  await t.test('frames contain only allowed fields and an uncertain acknowledgement never triggers Node', async st => {
    const dir = fs.mkdtempSync('/tmp/sr-agy-');
    const endpoint = path.join(dir, 'progress.sock');
    const frames = [];
    let reply = 'K';
    const server = net.createServer(stream => {
      stream.once('data', data => {
        frames.push(JSON.parse(data));
        if (reply === 'slow') return setTimeout(() => stream.destroy(), 180);
        stream.end(reply);
      });
      stream.on('error', () => {});
    });
    st.after(() => {
      server.close();
      fs.rmSync(dir, { recursive: true, force: true });
      fs.rmSync(files.session, { force: true });
    });
    server.listen(endpoint);
    await once(server, 'listening');
    fs.chmodSync(endpoint, 0o600);
    fs.writeFileSync(files.session, JSON.stringify({ v: 1, socket: endpoint, token }), { mode: 0o600 });
    const sensitive = { ...tool('id', 'read_file', { file: 'private args' }), cwd: '/secret/path/项目',
      lastUserInput: 'private prompt', thinking: 'private reasoning', result: 'private output' };
    for (reply of ['K', '', 'slow', '?']) assert.equal(await run(fast, 'PreToolUse', sensitive, nativeOnly), '');
    assert.equal(frames.length, 4);
    for (const frame of frames) assert.deepEqual(frame, { ...read, token, lang: 'en', toolId: 'id' });
    // Synthetic original command echoes bytes only inside this disposable test.
    const fallback = path.join(dir, 'original.js');
    fs.writeFileSync(fallback, 'process.stdin.pipe(process.stdout); process.exitCode = 17;');
    const check = async (input, expectedCount) => {
      const proc = spawn(files.launcher, [process.execPath, fallback, 'hook', '--agent', 'antigravity', '--event', 'pretool'],
        { env, timeout: 5000 });
      const chunks = [];
      proc.stdout.on('data', chunk => chunks.push(chunk));
      proc.stdin.end(input);
      assert.equal((await once(proc, 'close'))[0], 17);
      assert(Buffer.concat(chunks).equals(input));
      assert.equal(frames.length, expectedCount);
    };
    const original = Buffer.from(JSON.stringify({ conversationId: 'chat', hookEventName: 'PreToolUse', ...sensitive }));
    reply = 'L';
    await check(original, 5);
    await check(Buffer.from('{bad input'), 5);
    await check(Buffer.alloc(660000, 0xc3), 5);
    fs.chmodSync(files.session, 0o644);
    await check(original, 5);
    fs.unlinkSync(files.session);
    fs.symlinkSync(fallback, files.session);
    await check(original, 5);
  });
  assert(!fs.existsSync(socket));
  assert(!fs.existsSync(files.session));
  await start();
  await waitFor(() => fs.existsSync(files.session));
  assert.notEqual(JSON.parse(fs.readFileSync(files.session)).token, token);
  await run(fast, 'PostToolUse', tool('restarted'), nativeOnly);
  const crashed = JSON.parse(fs.readFileSync(files.session));
  await stop('SIGKILL');
  await start();
  await waitFor(() => JSON.parse(fs.readFileSync(files.session)).token !== crashed.token);
  assert(!fs.existsSync(crashed.socket));
  await run(fast, 'PostToolUse', tool('after-crash'), nativeOnly);
  const binary = fs.readFileSync(files.launcher);
  fs.writeFileSync(files.launcher, 'broken executable');
  assert.equal(files.valid(), false);
  await run(fast, 'PreToolUse', tool('recover', 'ask_question', { question: 'Still working?' }));
  assert.equal((await api()).notifications[0].detail, 'Still working?');
  fs.unlinkSync(files.launcher);
  fs.writeFileSync(files.launcher, binary, { mode: 0o700 });
  fs.renameSync(files.launcher, files.launcher + '.offline');
  await run(fast, 'PreToolUse', tool('fallback', 'ask_question', { question: 'Still there?' }));
  assert.equal((await api()).notifications[0].detail, 'Still there?');
  fs.renameSync(files.launcher + '.offline', files.launcher);
  assert.deepEqual(install('--standard-progress'), standard);
  assert(!fs.existsSync(files.dir));
  assert.deepEqual(JSON.parse(fs.readFileSync(file)).smartreminder, standard);
  await run(fast, 'Stop', { terminationReason: 'NO_TOOL_CALL' });
  assert.equal((await api()).notifications[0].kind, 'done');
});
