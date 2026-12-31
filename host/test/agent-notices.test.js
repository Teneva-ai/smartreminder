'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { once } = require('node:events');
const { createInterface } = require('node:readline');
const { randomUUID } = require('node:crypto');
const { execFileSync, spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { fixture } = require('./fixtures/antigravity-daemon');
const { parseFrame, installation } = require('../agent-notices');
const { noticeHooks } = require('../agent-adapters');

const host = require.resolve('../agentreminder');
const nativeOnly = { NODE_OPTIONS: '--fail-if-node-runs' };
const locations = { codex: '.codex/hooks.json', claude: '.claude/settings.json',
  workbuddy: '.workbuddy/settings.json', dsh: '.agentreminder/dsh-hooks.json' };
const agents = Object.keys(locations);
const base = { session_id: 'shared-session', conversation_title: 'A  项目\nname', cwd: '/tmp/demo/' };

async function setup(t) {
  const f = await fixture(t);
  const { home, env } = f;
  Object.assign(env, { CODEX_HOME: path.join(home, '.codex'), CLAUDE_CONFIG_DIR: path.join(home, '.claude'),
    AGENTREMINDER_CODEX_DUAL_APPROVAL: '0', PATH: '/usr/bin:/bin' });
  const pathFor = agent => path.join(home, locations[agent]);
  const read = agent => JSON.parse(fs.readFileSync(pathFor(agent)));
  const cli = (...args) => execFileSync(process.execPath, [host, ...args], { env, cwd: home, stdio: 'pipe' }).toString();
  const install = (agent, ...args) => {
    cli('install', agent, ...args);
    return read(agent);
  };
  async function run(command, input, extra = {}) {
    const child = spawn('/bin/sh', ['-c', command], { env: { ...env, ...extra }, cwd: home, timeout: 10000 });
    const out = [], errors = [];
    child.stdout.on('data', c => out.push(c));
    child.stderr.on('data', c => errors.push(c));
    child.stdin.end(Buffer.isBuffer(input) ? input : JSON.stringify(input));
    const [code] = await once(child, 'close');
    assert.equal(code, 0, Buffer.concat(errors).toString());
    return Buffer.concat(out).toString();
  }
  return { ...f, pathFor, read, cli, install, run };
}

const command = (settings, event = 'Stop') => settings.hooks[event][0].hooks[0].command;
const card = ({ ts, receivedTime, sequence, id, ...rest }) => rest;

function samples(home) {
  const transcript = path.join(home, 'chat.jsonl');
  const indexed = path.join(home, 'indexed', 'chat.jsonl');
  const user = path.join(home, 'user.jsonl');
  const tail = path.join(home, 'tail.jsonl');
  fs.writeFileSync(user, [
    { type: 'user', isMeta: true, message: { content: 'hidden metadata' } },
    { type: 'user', message: { content: '  <command>' } },
    { type: 'user', message: { content: [{ type: 'text', text: ' First ' },
      { type: 'image', text: 'hidden' }, { type: 'text', text: '\nrequest' }] } },
  ].map(row => JSON.stringify(row)).join('\n'));
  fs.writeFileSync(tail, JSON.stringify({ type: 'custom-title', customTitle: 'Original' }) + '\n' +
    'x'.repeat(130000) + '\n' + JSON.stringify({ type: 'session_meta', payload: { title: 'Late title' } }));
  fs.writeFileSync(transcript, [
    { type: 'user', message: { content: [{ type: 'text', text: 'first prompt' }] } },
    { type: 'custom-title', customTitle: 'Transcript title' },
  ].map(row => JSON.stringify(row)).join('\n'));
  fs.mkdirSync(path.dirname(indexed));
  fs.writeFileSync(indexed, '');
  fs.writeFileSync(path.join(home, 'indexed/sessions-index.json'), JSON.stringify({
    entries: [{ sessionId: 'indexed', summary: 'Index title' }],
  }));
  const rows = agents.map(agent => [agent, 'Stop', { ...base, last_assistant_message: '小'.repeat(430) }]);
  rows.push(['workbuddy', 'Stop', { sessionId: 'wb1', sessionTitle: 'Work', cwd: '/tmp/项目' }],
    ['claude', 'Stop', { session_id: 'indexed', transcript_path: indexed }],
    ['claude', 'Stop', { session_id: 'transcript', transcript_path: transcript }],
    ['dsh', 'Stop', { thread_id: 'new', cwd: '/tmp/where' }], ['dsh', 'Stop', {}],
    ['claude', 'Stop', { session_id: 'user', transcript_path: user }],
    ['claude', 'Stop', { session_id: 'tail', transcript_path: tail }],
    ['dsh', 'Stop', { session_id: 'long', session_name: '\uFEFF\t demo \n' + '中文'.repeat(100), cwd: '/tmp/项目/' }]);
  if (process.platform === 'darwin') {
    execFileSync('/usr/bin/sqlite3', [path.join(home, '.codex/state_5.sqlite'),
      "CREATE TABLE threads(id TEXT, title TEXT, name TEXT, cwd TEXT);" +
      "INSERT INTO threads VALUES('lookup','Generated','Renamed','/tmp/db-project')"]);
    rows.push(['codex', 'Stop', { session_id: 'lookup', transcript_path: transcript }]);
    execFileSync('/usr/bin/sqlite3', [path.join(home, '.codex/state_4.sqlite'),
      "CREATE TABLE threads(id TEXT, title TEXT, cwd TEXT);" +
      "INSERT INTO threads VALUES('earlier','Older title','/tmp/older')"]);
    rows.push(['codex', 'Stop', { thread_id: 'earlier' }]);
  }
  for (const agent of ['claude', 'dsh']) {
    for (const notification_type of ['idle_prompt', 'agent_needs_input', 'elicitation_dialog', 'elicitation_url_dialog',
      'auth_storage_failure', 'quota_auto_resume_disabled']) {
      rows.push([agent, 'Notification', { ...base, notification_type, message: 'Details'.repeat(110) }]);
    }
    rows.push([agent, 'Notification', { ...base, matcher: 'agent_needs_input', title: 'Input', message: 'Answer' }]);
  }
  return rows;
}

async function capture(f, commands, cases, extra = {}) {
  const result = [];
  let previous;
  for (const lang of ['en', 'zh']) for (const [agent, event, input] of cases) {
    const shell = command(commands[agent], event);
    assert.equal(await f.run(shell, { hook_event_name: event, ...input }, { ...extra, AGENTREMINDER_LANG: lang }), '');
    const { approvals, notifications: [latest] } = await f.api();
    assert.deepEqual(approvals, []);
    assert.notEqual(latest?.id, previous, agent + '/' + event);
    previous = latest.id;
    assert.equal(latest.agent, agent);
    if (input.session_id === 'lookup') {
      assert.equal(latest.conversation, 'Renamed');
      assert.equal(latest.project, 'db-project');
    }
    if (input.session_id === 'indexed') assert.equal(latest.conversation, 'Index title');
    if (input.session_id === 'transcript') assert.equal(latest.conversation, 'Transcript title');
    if (input.session_id === 'user') assert.equal(latest.conversation, 'First request');
    if (input.session_id === 'tail') assert.equal(latest.conversation, 'Late title');
    if (input.thread_id === 'earlier') assert.equal(latest.conversation, 'Older title');
    if (input.notification_type === 'elicitation_url_dialog') assert.doesNotMatch(JSON.stringify(latest), /Details/);
    result.push(card(latest));
  }
  return result;
}

async function waitFor(predicate) {
  for (let i = 0; i < 150; i++) {
    if (await predicate()) return;
    await delay(20);
  }
  assert.fail('Timed out waiting for the local notice path');
}

test('the socket accepts only the six built-in notice commands and bounded display fields', () => {
  const safe = { v: 1, token: 'test', event: 'stop', agent: 'codex', sessionId: 't1', project: 'demo',
    name: 'Renamed', preview: 'Ready' };
  for (const agent of agents) {
    const supportsNotification = ['dsh', 'claude'].includes(agent);
    assert.deepEqual(noticeHooks(agent), { Stop: 'stop', ...(supportsNotification ? { Notification: 'notification' } : {}) });
    assert.equal(parseFrame({ ...safe, agent }).event, 'stop');
    assert.equal(!!parseFrame({ ...safe, agent, event: 'notification', type: 'idle_prompt', title: '' }), supportsNotification);
  }
  for (const fields of [{ agent: 'antigravity' }, { agent: 'constructor' }, { v: 2 }, { event: 'pretool' },
    { event: 'question' }, { event: 'permission' }, { decision: 'allow' }, { choices: ['A', 'B'] },
    { voiceReply: true }, { info: { kind: 'input' } }, { host: 'remote' }, { route: 'other' }, { desktop: true },
    { transcript_path: '/tmp/private' }, { cwd: '/tmp' }, { project: '/tmp/private' }, { sessionId: '../other' },
    { sessionId: 'a'.repeat(129) }, { preview: 'x'.repeat(401) }, { lang: 'other' }, { active: 'no' }])
    assert.equal(parseFrame({ ...safe, ...fields }), undefined);
  const notice = { ...safe, agent: 'claude', event: 'notification', title: '', type: 'elicitation_url_dialog', preview: '' };
  assert.equal(parseFrame(notice).input.message, '');
  for (const fields of [{ type: 'other' }, { title: 'x'.repeat(257) }, { preview: 'private' }, { active: false },
    { audio: 'data' }, { tool_input: {} }, { event: 'elicitation' }])
    assert.equal(parseFrame({ ...notice, ...fields }), undefined);
});

test('foreign, ambiguous, edited and unsupported commands cannot be switched', async t => {
  const f = await setup(t);
  const installed = f.install('claude');
  const original = command(installed);
  const file = f.pathFor('claude');
  const files = installation(f.state);
  for (const change of [original + ' extra', 'unrelated', original.replace(/(?:agent|smart)reminder\.js/, 'custom.js'),
    original.replace(/'[^']+' /, "'/another/node' "), original.replace('/host/', '/other/host/')]) {
    assert.notEqual(change, original);
    const data = JSON.stringify(installed).replace(original, change);
    fs.writeFileSync(file, data);
    for (const flag of ['--fast-notices', '--standard-notices']) {
      assert.throws(() => f.install('claude', flag));
      assert.equal(fs.readFileSync(file, 'utf8'), data);
    }
  }
  const shared = JSON.stringify({ ...installed, custom: { example: original } });
  fs.writeFileSync(file, shared);
  assert.throws(() => f.install('claude', '--fast-notices'));
  assert.equal(fs.readFileSync(file, 'utf8'), shared);
  installed.hooks.Stop.push(installed.hooks.Stop[0]);
  fs.writeFileSync(file, JSON.stringify(installed));
  assert.throws(() => f.install('claude', '--fast-notices'));
  assert.throws(() => f.cli('install', 'antigravity', '--fast-notices'));
  assert.throws(() => f.cli('install', 'codex', '--standard-notices', '--fast-notices'));
  assert(!fs.existsSync(files.dir));
});

test('a failed launcher self-check keeps the installed notification commands intact',
  { skip: process.platform !== 'darwin' }, async t => {
    const f = await setup(t);
    f.install('claude');
    const saved = fs.readFileSync(f.pathFor('claude'));
    const stub = path.join(f.home, 'compiler.cjs');
    // Stand in for a compiler that produced an executable which fails its first run.
    fs.writeFileSync(stub, `
      const cp = require('node:child_process'), run = cp.execFileSync;
      cp.execFileSync = (binary, args, options) => {
        if (binary === '/usr/bin/xcrun' && args[0] === 'swiftc')
          return require('node:fs').writeFileSync(args.at(-1), '#!/bin/sh\\nexit 19\\n');
        return run(binary, args, options);
      };`);
    assert.throws(() => execFileSync(process.execPath, ['-r', stub, host, 'install', 'claude', '--fast-notices'],
      { env: f.env, cwd: f.home, stdio: 'pipe' }), /launcher --check/);
    assert.deepEqual(fs.readFileSync(f.pathFor('claude')), saved);
    assert(!fs.existsSync(installation(f.state).launcher));
  });

test('installed read-only hooks preserve session lookup, localized notices and URL privacy', async t => {
  const f = await setup(t);
  const standard = Object.fromEntries(agents.map(agent => [agent, f.install(agent)]));
  const cases = samples(f.home);
  await f.start();
  const original = await capture(f, standard, cases);
  assert.equal(original[0].conversation, 'A 项目 name');
  assert.equal(original[0].detail, '小'.repeat(399) + '…');
  assert.equal(original[4].conversation, 'Work');
  assert.equal(original[4].sessionId, 'wb1');
  assert.equal(original[cases.length].title, '任务完成');
  if (process.platform !== 'darwin') {
    assert.throws(() => f.install('dsh', '--fast-notices'));
    assert.deepEqual(f.read('dsh'), standard.dsh);
    return;
  }
  const files = installation(f.state);
  const fast = {};
  for (const agent of agents) {
    fast[agent] = f.install(agent, '--fast-notices');
    const restored = structuredClone(fast[agent]);
    for (const event of Object.keys(noticeHooks(agent))) {
      const original = command(standard[agent], event);
      assert.notEqual(command(restored, event), original);
      assert(command(restored, event).endsWith(original));
      restored.hooks[event][0].hooks[0].command = original;
    }
    assert.deepEqual(restored, standard[agent]); // all matchers, timeouts and interactive hooks
    assert.deepEqual(f.install(agent), fast[agent]);
  }
  const binary = fs.statSync(files.launcher);
  assert.deepEqual(f.install('codex', '--fast-notices'), fast.codex);
  assert.equal(fs.statSync(files.launcher).ino, binary.ino);
  assert.match(f.cli('refresh-codex-hooks'), /unchanged/);
  assert.deepEqual(f.read('codex'), fast.codex);
  // No endpoint until the next standard notification on this already running daemon.
  assert(!fs.existsSync(files.session));
  await f.run(command(fast.claude), base);
  await waitFor(() => fs.existsSync(files.session));
  assert.equal(fs.statSync(files.session).mode & 0o777, 0o600);
  for (const agent of agents) assert.equal((await f.api()).agentIntegrations[agent], 'enabled');
  // v1 carries a preview. Long messages are explicitly declined before
  // delivery so the original hook can supply the entire private Mac detail.
  assert.deepEqual(await capture(f, fast, cases), original);
  const short = cases.map(([agent, event, input]) => [agent, event, {
    ...input, last_assistant_message: '小'.repeat(400), message: 'Details'.repeat(30),
  }]);
  assert.deepEqual(await capture(f, fast, short, nativeOnly), await capture(f, standard, short));

  await t.test('long Stop and Notification preserve private detail with a single bounded device notice', async () => {
    for (const [agent, event, key] of [['codex', 'Stop', 'last_assistant_message'], ['dsh', 'Notification', 'message']]) {
      const full = '语音'.repeat(350) + ' 🔔 ' + randomUUID();
      await f.run(command(fast[agent], event), { ...base, notification_type: 'idle_prompt', [key]: full });
      const latest = (await f.api()).notifications[0];
      assert.equal(latest.detail, full.slice(0, 399) + '…');
      const items = (await f.api('/inbox/history')).notifications.filter(row => row.detail === full);
      assert.deepEqual(items.map(row => row.id), [latest.id]);
    }
  });

  await t.test('the caller language overrides the current installation independently of the daemon', async () => {
    const language = path.join(f.state, 'app/language');
    fs.mkdirSync(path.dirname(language), { recursive: true });
    for (const [saved, override, title] of [['zh', undefined, '任务完成'], ['zh', 'en', 'Task complete'],
      ['en', 'zh', '任务完成'], ['en', undefined, 'Task complete']]) {
      fs.writeFileSync(language, saved + '\n');
      const cards = [];
      for (const commands of [standard, fast]) {
        await f.run(command(commands.dsh), { session_id: 'locale' },
          { ...(commands === fast ? nativeOnly : {}), AGENTREMINDER_LANG: override });
        cards.push(card((await f.api()).notifications[0]));
      }
      assert.deepEqual(cards[0], cards[1]);
      assert.equal(cards[1].title, title);
    }
  });

  await t.test('mode changes preserve user formatting, permissions, symlinks and trusted hook positions', () => {
    const file = f.pathFor('codex');
    const target = file + '.actual';
    const custom = structuredClone(fast.codex);
    custom.hooks.Stop[0].hooks[0].timeout = 18;
    custom.hooks.Stop[0].hooks.unshift({ type: 'command', command: 'echo custom' });
    custom.hooks.Stop.unshift({ hooks: [{ type: 'command', command: 'echo unrelated' }] });
    const raw = JSON.stringify(custom, null, 4).replace('{', '{ "counter" : 9007199254740993,') + '\n\n';
    fs.renameSync(file, target);
    fs.symlinkSync(target, file);
    fs.writeFileSync(file, raw);
    fs.chmodSync(target, 0o640);
    const reverted = f.install('codex', '--standard-notices');
    assert.equal(reverted.hooks.Stop[1].hooks[1].command, command(standard.codex));
    assert.equal(reverted.hooks.Stop[1].hooks[1].timeout, 18);
    assert.deepEqual(reverted.hooks.PermissionRequest, standard.codex.hooks.PermissionRequest);
    assert(fs.lstatSync(file).isSymbolicLink());
    assert.equal(fs.statSync(target).mode & 0o777, 0o640);
    assert.match(f.cli('install', 'codex', '--fast-notices'), /Review Stop/);
    assert.equal(fs.readFileSync(file, 'utf8'), raw);
    fs.writeFileSync(file, JSON.stringify(fast.codex));
  });

  await t.test('a decision stays on its own original hook while fast notices arrive concurrently', async () => {
    const permission = f.run(command(fast.claude, 'PermissionRequest'), { ...base, tool_name: 'Bash',
      tool_input: { command: 'printf demo' } });
    const { id } = await f.pending();
    await Promise.all(Array.from({ length: 8 }, (_, i) => f.run(command(fast[agents[i % agents.length]]),
      { ...base, session_id: 'parallel-' + i, last_assistant_message: String(i) }, nativeOnly)));
    const { notifications, approvals } = await f.api();
    assert.deepEqual(approvals.map(a => a.id), [id]);
    for (let i = 0; i < 8; i++) {
      const card = notifications.find(n => n.sessionId === 'parallel-' + i);
      assert.equal(card.detail, String(i));
      assert.equal(card.agent, agents[i % agents.length]);
    }
    assert.deepEqual(await f.api('/inbox/decision', { id, decision: 'deny' }), { ok: true });
    assert.equal(JSON.parse(await permission).hookSpecificOutput.decision.behavior, 'deny');
    assert.deepEqual((await f.api()).approvals, []);
  });

  await t.test('muting, pausing and the independent Codex desktop preference survive mode switches', async () => {
    const latest = async () => (await f.api()).notifications[0].id;
    const old = await latest();
    const file = path.join(f.state, 'config.json');
    const source = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(source), notify: { stop: false, idle: false } }));
    for (const agent of agents) await f.run(command(fast[agent]), base, nativeOnly);
    await f.run(command(fast.claude, 'Notification'), { ...base, notification_type: 'idle_prompt' }, nativeOnly);
    fs.writeFileSync(file, source);
    await f.run(command(fast.claude, 'Notification'), { ...base, notification_type: 'permission_prompt' }, nativeOnly);
    await f.run(command(fast.dsh), { ...base, stop_hook_active: true }, nativeOnly);
    for (const agent of agents) {
      assert.equal((await f.api('/agent-integrations', { agent, enabled: false })).status, 'disabled');
      await f.run(command(fast[agent]), base);
      assert.equal(await latest(), old);
    }
    await f.run(command(fast.codex), { ...base, last_assistant_message: 'desktop' }, { AGENTREMINDER_CODEX_DUAL_APPROVAL: '1' });
    assert.equal((await f.api()).notifications[0].detail, 'desktop');
    for (const agent of agents) {
      assert.equal((await f.api('/agent-integrations', { agent, enabled: true })).status, 'enabled');
      assert.deepEqual(f.read(agent), fast[agent]);
    }
  });

  await t.test('notice and progress channels coexist, keep separate credentials and revert independently', async () => {
    f.cli('install', 'antigravity', '--fast-progress');
    const hooks = JSON.parse(fs.readFileSync(f.file)).smartreminder;
    const model = hooks.PreInvocation[0].command;
    const input = { conversationId: 'same', hookEventName: 'PreInvocation', cwd: '/tmp/project' };
    const progress = require('../antigravity-progress').installation(f.state);
    await f.run(model, input);
    await waitFor(() => fs.existsSync(progress.session));
    const a = JSON.parse(fs.readFileSync(files.session));
    const b = JSON.parse(fs.readFileSync(progress.session));
    assert.notEqual(a.socket, b.socket);
    assert.notEqual(a.token, b.token);
    await f.run(model, input, nativeOnly);
    await f.run(command(fast.claude), { ...base, session_id: 'same' }, nativeOnly);
    await f.run(hooks.Stop[0].command, { conversationId: 'same', hookEventName: 'Stop', terminationReason: 'USER_CANCELED' });
    f.cli('install', 'antigravity', '--standard-progress');
    assert(!fs.existsSync(progress.dir));
    assert.deepEqual(JSON.parse(fs.readFileSync(files.session)), a);
    await f.run(command(fast.workbuddy), base, nativeOnly);
  });

  await t.test('restart rotates the token, unavailable and damaged launchers fall back', async () => {
    const session = () => JSON.parse(fs.readFileSync(files.session));
    const first = session();
    await f.stop('SIGKILL');
    await f.start();
    await waitFor(() => fs.existsSync(files.session) && session().token !== first.token);
    assert(!fs.existsSync(first.socket));
    const socket = session().socket;
    assert.equal(fs.statSync(socket).mode & 0o777, 0o600);
    const exchange = async frame => {
      const stream = net.connect(socket);
      const chunks = [];
      stream.on('data', data => chunks.push(data));
      stream.write(JSON.stringify(frame) + '\n');
      await once(stream, 'end');
      return Buffer.concat(chunks).toString();
    };
    const frame = { v: 1, token: first.token, agent: 'codex', event: 'stop',
      sessionId: 'original', name: 'Example', project: 'local', preview: 'done' };
    assert.equal(await exchange(frame), 'L');
    assert.equal(await exchange({ ...frame, token: session().token, decision: 'allow' }), 'L');
    assert.equal(await exchange({ ...frame, token: session().token, event: 'permission' }), 'L');
    assert.deepEqual((await f.api()).notifications, []);
    await f.run(command(fast.codex), base, nativeOnly);
    fs.renameSync(files.launcher, files.launcher + '.saved');
    await f.run(command(fast.codex), { ...base, last_assistant_message: 'missing' });
    assert.equal((await f.api()).notifications[0].detail, 'missing');
    fs.writeFileSync(files.launcher, 'damaged', { mode: 0o700 });
    assert(!files.valid());
    await f.run(command(fast.workbuddy), { ...base, last_assistant_message: 'damaged' });
    assert.equal((await f.api()).notifications[0].detail, 'damaged');
    fs.renameSync(files.launcher + '.saved', files.launcher);
    await f.run(command(fast.claude), base);
    await waitFor(() => fs.existsSync(files.session));
    // Copying the binary may preserve its digest but lose its executable bit.
    fs.chmodSync(files.launcher, 0o600);
    assert(!files.valid());
    await f.run(command(fast.dsh), { ...base, last_assistant_message: 'not executable' });
    assert.equal((await f.api()).notifications[0].detail, 'not executable');
    assert.deepEqual(f.install('claude', '--fast-notices'), fast.claude);
    assert(files.valid());
    await f.run(command(fast.dsh), base);
    await waitFor(() => fs.existsSync(files.session));
    await f.run(command(fast.dsh), { ...base, last_assistant_message: 'repaired' }, nativeOnly);
    assert.equal((await f.api()).notifications[0].detail, 'repaired');
    // macOS sh treats distinct timestamps within a second as equal.
    const second = Math.floor(Date.now() / 1000) - 5;
    fs.utimesSync(files.launcher, second, second + 0.2);
    fs.utimesSync(files.session, second, second + 0.7);
    await f.run(command(fast.claude), base);
    await waitFor(() => fs.existsSync(files.session) && fs.statSync(files.session).mtimeMs >= (second + 1) * 1000);
    await f.run(command(fast.codex), base, nativeOnly);
  });

  await t.test('only display fields cross the socket and only a definite rejection permits replay', async st => {
    const { localHost } = JSON.parse(fs.readFileSync(files.session));
    await f.stop();
    const directory = fs.mkdtempSync('/tmp/sr-msg-');
    const socket = path.join(directory, 'notice.sock');
    const token = 'a'.repeat(48);
    let answer = 'K';
    const frames = [];
    const server = net.createServer(stream => {
      let data = '';
      stream.on('data', chunk => {
        data += chunk;
        if (data.endsWith('\n')) {
          frames.push(JSON.parse(data));
          stream.end(answer);
        }
      });
    });
    st.after(() => {
      server.close();
      fs.rmSync(directory, { force: true, recursive: true });
      fs.rmSync(files.session, { force: true });
    });
    server.listen(socket);
    await once(server, 'listening');
    fs.chmodSync(socket, 0o600);
    const writeSession = name => fs.writeFileSync(files.session,
      JSON.stringify({ v: 1, localHost: name, socket, token }), { mode: 0o600 });
    writeSession(localHost);
    const script = path.join(f.home, 'echo.js');
    fs.writeFileSync(script, 'process.stdin.pipe(process.stdout); process.exitCode = 17;');
    const check = async (event, input, replay, count) => {
      const bytes = Buffer.isBuffer(input) ? input : Buffer.from(JSON.stringify(input) + ' \n');
      const proc = spawn(files.launcher, [process.execPath, script, 'hook', '--agent', 'claude', '--event', event],
        { env: f.env, timeout: 5000 });
      const output = [];
      proc.stdout.on('data', chunk => output.push(chunk));
      proc.stdin.end(bytes);
      assert.equal((await once(proc, 'close'))[0], replay ? 17 : 0);
      assert.deepEqual(Buffer.concat(output), replay ? bytes : Buffer.alloc(0));
      assert.equal(frames.length, count);
    };
    const sensitive = { ...base, cwd: '/private/hidden/demo', transcript_path: '/tmp/hidden',
      last_assistant_message: 'x'.repeat(400) + 'hidden', tool_input: { command: 'hidden' },
      host: 'remote', agent: 'codex', voiceReply: true, decision: 'allow', message: 'hidden' };
    await check('stop', sensitive, false, 1);
    assert.deepEqual(frames[0], { v: 1, token, agent: 'claude', event: 'stop', project: 'demo', sessionId: base.session_id,
      name: 'A 项目 name', lang: 'en', preview: 'x'.repeat(399) + '…' });
    await check('notification', { ...sensitive, notification_type: 'elicitation_url_dialog' }, false, 2);
    assert.equal(frames[1].preview, '');
    assert.doesNotMatch(JSON.stringify(frames), /hidden|remote|allow|codex|voiceReply/);
    answer = ''; // the daemon may already have applied this event
    await check('stop', sensitive, false, 3);
    answer = 'L';
    await check('stop', sensitive, true, 4);
    await check('stop', { ...sensitive, ignored: 'x'.repeat(32000) }, true, 5);
    for (const input of [Buffer.from('{bad'), Buffer.alloc(620000, 42), { ...base, session_id: 'bad/session' },
      { ...base, hook_event_name: 'PermissionRequest' }, { ...base, last_assistant_message: 'x'.repeat(398) + '🌏!' }])
      await check('stop', input, true, 5);
    await check('notification', { ...sensitive, notification_type: 'future' }, true, 5);
    await check('permission', sensitive, true, 5);
    writeSession('a different host');
    await check('stop', sensitive, true, 5);
    writeSession(localHost);
    const cfg = path.join(f.state, 'config.json');
    const saved = fs.readFileSync(cfg);
    fs.writeFileSync(cfg, JSON.stringify({ agentIntegrations: { claude: false } }));
    await check('stop', { session_id: 'paused', transcript_path: path.join(f.home, 'chat.jsonl') }, true, 5);
    fs.writeFileSync(cfg, saved);
    fs.chmodSync(files.session, 0o644);
    await check('stop', sensitive, true, 5);
  });

  await t.test('both board profiles receive one identical card per hook and only Codex retains its local reply target', async st => {
    const config = path.join(f.state, 'config.json');
    const saved = fs.readFileSync(config);
    const boards = ['folotoy-passport', 'waveshare-amoled-2.16'];
    const links = [];
    const server = net.createServer(socket => {
      const index = links.length;
      const cards = [];
      links.push({ socket, cards });
      const lines = createInterface({ input: socket });
      lines.on('line', line => {
        const msg = JSON.parse(line);
        if (msg.t === 'hello') socket.write(JSON.stringify({
          t: 'hello', app: 'agentreminder', board: boards[index], id: 'device-' + index,
          interaction: index === 0, voiceSessions: 1, voiceStream: 1, notificationHistoryById: true,
        }) + '\n');
        if (msg.t === 'notify') cards.push(msg);
      });
    });
    st.after(async () => {
      await f.stop();
      links.forEach(({ socket }) => socket.destroy());
      server.close();
      fs.writeFileSync(config, saved);
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    fs.writeFileSync(config, JSON.stringify({ ...JSON.parse(saved), codexVoiceReplies: true,
      wifi: { enabled: true, hosts: boards.map(() => '127.0.0.1'), port: server.address().port } }));
    await f.start();
    await waitFor(async () => fs.existsSync(files.session) && (await f.api()).devices === 2);
    const thread = randomUUID();
    const expected = [];
    // Keep the two Codex completions in the ten most recent messages.
    for (const agent of ['claude', 'dsh', 'workbuddy', 'codex']) for (const event of Object.keys(noticeHooks(agent))) {
      const input = { ...base, session_id: thread, hook_event_name: event, notification_type: 'agent_needs_input',
        last_assistant_message: 'ready', message: 'continue?', voiceReply: true, voiceRemote: true, choices: ['a', 'b'] };
      for (const commands of [standard, fast]) {
        assert.equal(await f.run(command(commands[agent], event), input, commands === fast ? nativeOnly : {}), '');
        const { notifications: [note], approvals } = await f.api();
        assert.deepEqual(approvals, []);
        assert.equal(note.agent, agent);
        assert.equal(note.sessionId, thread);
        expected.push(note.id);
        await waitFor(() => links.every(({ cards }) => cards.length >= expected.length));
        for (const { cards } of links) {
          assert.deepEqual(cards.map(c => c.id), expected);
          const latest = cards.at(-1);
          assert.equal(latest.sessionId, thread);
          assert(!latest.voiceReply && !latest.voiceRemote && !latest.choices); // no authority on unpaired links
          if (commands === fast) assert.deepEqual(card(latest), card(cards.at(-2)));
        }
      }
    }
    const { cards } = JSON.parse(fs.readFileSync(path.join(f.state, 'codex-voice-history.json')));
    assert.deepEqual(cards.map(c => [c.id, c.sessionId, c.origin]), expected.slice(-2).map(id => [id, thread, 'local']));
  });

  await f.start();
  await waitFor(() => fs.existsSync(files.session));

  for (const agent of agents) {
    assert.deepEqual(f.install(agent, '--standard-notices'), standard[agent]);
    if (agent !== 'dsh') await f.run(command(fast.dsh), base, nativeOnly);
  }
  assert(!fs.existsSync(files.dir));
  await f.run(command(fast.dsh), { ...base, last_assistant_message: 'cached' });
  assert.equal((await f.api()).notifications[0].detail, 'cached');
});
