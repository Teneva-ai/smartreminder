'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const testHome = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-bridge-'));
process.env.AGENTREMINDER_HOME = testHome;
test.after(() => fs.rmSync(testHome, { recursive: true, force: true }));
const { ApprovalBridge, approvalCard } = require('../codex-approval-proxy');
const request = (id = 7) => JSON.stringify({
  id, method: 'item/commandExecution/requestApproval',
  params: { threadId: 'thread', command: 'printf test', reason: '验证双端审批' },
});
const response = (id, decision) => JSON.stringify({ id, result: { decision } });
const resolved = id => JSON.stringify({ method: 'serverRequest/resolved', params: { requestId: id } });
const nextTick = () => new Promise(resolve => setImmediate(resolve));
const permission = (permissions, params = {}) => JSON.stringify({
  id: 'permission-1', method: 'item/permissions/requestApproval',
  params: { threadId: 'thread', turnId: 'turn', itemId: 'item', startedAtMs: 1,
    cwd: '/tmp/fixture', permissions, reason: 'Verify the test outputs', ...params },
});
const consent = (params = {}) => JSON.stringify({
  id: 'tool-1', method: 'mcpServer/elicitation/request',
  params: { threadId: 'thread', serverName: 'local-tool', mode: 'form', message: 'Allow access to the test folder?',
    requestedSchema: { type: 'object', properties: {}, required: [] }, ...params },
});

function fixture() {
  const desktop = [], server = [], device = [], notices = [];
  const bridge = new ApprovalBridge({
    toDesktop: line => desktop.push(line),
    toServer: line => server.push(line),
    askDevice: (card, signal, desktopOnly) => new Promise(resolve => device.push({ card, signal, desktopOnly, resolve })),
    notify: async info => notices.push(info),
  });
  return { bridge, desktop, server, device, notices };
}

test('native request is visible immediately; desktop answer cancels its device card and wins the race', async () => {
  const { bridge, desktop, server, device } = fixture();
  bridge.fromServer(request());
  assert.deepEqual(desktop, [request()]);
  assert.equal(device[0].card.reason, '验证双端审批');
  bridge.fromDesktop(response(7, 'decline'));
  assert.equal(device[0].signal.aborted, true);
  device[0].resolve({ decision: 'allow' });
  await nextTick();
  assert.deepEqual(server, [response(7, 'decline')]);
});

test('right/left device outcomes send a one-shot native decision and desktop receives resolution', async () => {
  for (const [deviceChoice, nativeChoice] of [['allow', 'accept'], ['deny', 'decline']]) {
    const { bridge, desktop, server, device } = fixture();
    bridge.fromServer(request());
    device[0].resolve({ decision: deviceChoice });
    await nextTick();
    bridge.fromServer(resolved(7));
    bridge.fromDesktop(response(7, 'acceptForSession'));
    assert.deepEqual(server, [response(7, nativeChoice)]);
    assert.deepEqual(desktop, [request(), resolved(7)]);
  }
});

test('native cancellation aborts the matching card only; device skip leaves desktop available', async () => {
  const { bridge, desktop, server, device } = fixture();
  bridge.fromServer(request(1));
  bridge.fromServer(request(2));
  bridge.fromServer(resolved(1));
  assert.equal(device[0].signal.aborted, true);
  assert.equal(device[1].signal.aborted, false);
  device[1].resolve({ decision: null });
  await nextTick();
  assert.deepEqual(server, []);
  bridge.fromDesktop(response(2, 'accept'));
  assert.deepEqual(server, [response(2, 'accept')]);
  assert.equal(desktop.length, 3);
});

test('unsupported approval decisions are display-only; desktop requests keep their IDs', () => {
  const { bridge, server, device } = fixture();
  const body = JSON.parse(request());
  body.params.availableDecisions = ['decline', 'acceptForSession'];
  assert.equal(approvalCard(body), null);
  bridge.fromServer(JSON.stringify(body));
  assert.equal(device.length, 1);
  assert.equal(device[0].card.interaction, true);
  assert.equal(device[0].card.choices, undefined);
  bridge.fromServer(request(8));
  const clientRequest = JSON.stringify({ id: 8, method: 'thread/list', params: {} });
  bridge.fromDesktop(clientRequest);
  assert.equal(server[0], clientRequest);
  assert.equal(device[0].signal.aborted, false);
  bridge.close();
  assert.equal(device[0].signal.aborted, true);
  assert.equal(device[1].signal.aborted, true);
});

function questionRequest(options, extra = {}) {
  return JSON.stringify({ id: 14, method: 'item/tool/requestUserInput', params: { threadId: 'thread', questions: [{
    id: 'choice', question: '选择目标', options: options.map(label => ({ label })), ...extra,
  }] } });
}

test('a binary question can be answered while an approval in the same thread is pending', async () => {
  const { bridge, server, device } = fixture();
  bridge.fromServer(request());
  bridge.fromServer(questionRequest(['A', 'B']));
  assert.equal(device[0].card.sessionId, device[1].card.sessionId);
  device[1].resolve({ decision: 'deny' });
  await nextTick();
  assert.deepEqual(JSON.parse(server[0]), { id: 14, result: { answers: { choice: { answers: ['A'] } } } });
  assert.equal(device[0].signal.aborted, false);
  device[0].resolve({ decision: 'allow' });
  await nextTick();
  assert.equal(server[1], response(7, 'accept'));
});

test('binary questions with the optional Other choice send exact labels in the native Codex answer', async () => {
  const { bridge, server, device } = fixture();
  bridge.fromServer(questionRequest(['第一项', '第二项'], { isOther: true }));
  assert.deepEqual(device[0].card.choices, ['第一项', '第二项']);
  device[0].resolve({ decision: 'allow' });
  await nextTick();
  assert.deepEqual(JSON.parse(server[0]), { id: 14, result: { answers: { choice: { answers: ['第二项'] } } } });
  bridge.fromDesktop(JSON.stringify({ id: 14, result: {} }));
  assert.equal(server.length, 1);
});

test('handing off a binary question leaves the custom answer in Codex', async () => {
  const { bridge, server, device } = fixture();
  bridge.fromServer(questionRequest(['A', 'B'], { isOther: true }));
  assert.deepEqual(device[0].card.choices, ['A', 'B']);
  device[0].resolve({ decision: null });
  await nextTick();
  assert.deepEqual(server, []);
  const line = JSON.stringify({ id: 14, result: { answers: { choice: { answers: ['自定义答案'] } } } });
  bridge.fromDesktop(line);
  assert.deepEqual(server, [line]);
});

test('questions requiring the computer never submit a device answer', async () => {
  for (const [options, extra, multiple] of [
    [['A', 'B', 'C'], { isOther: true }], [[], { isOther: true }],
    [['A', 'B'], { isOther: true, isSecret: true }], [['A', 'B'], { multiSelect: true }],
    [['A', 'B'], { isOther: true }, true],
  ]) {
    const { bridge, server, device } = fixture();
    const prompt = JSON.parse(questionRequest(options, extra));
    if (multiple) prompt.params.questions.push({ ...prompt.params.questions[0], id: 'second' });
    bridge.fromServer(JSON.stringify(prompt));
    assert.equal(device[0].card.choices, undefined);
    if (extra.isSecret) assert.doesNotMatch(device[0].card.reason, /选择目标/);
    device[0].resolve({ decision: 'allow' });
    await nextTick();
    assert.equal(server.length, 0);
    bridge.fromDesktop(JSON.stringify({ id: 14, result: { answers: {} } }));
    assert.equal(server.length, 1);
  }
});

test('a prompt that offers cancel instead of decline can be rejected on the device', async () => {
  const { bridge, server, device } = fixture();
  const body = JSON.parse(request());
  body.params.availableDecisions = ['accept', 'cancel'];
  bridge.fromServer(JSON.stringify(body));
  device[0].resolve({ decision: 'deny' });
  await nextTick();
  assert.deepEqual(server, [response(7, 'cancel')]);
});

test('permission cards show every grant and return only the requested profile for this turn', async () => {
  for (const permissions of [
    { network: { enabled: true }, fileSystem: null },
    { network: null, fileSystem: { read: ['/tmp/input'], write: ['/tmp/项目一'] } },
    { network: { enabled: true }, fileSystem: { read: null, write: null, globScanMaxDepth: null, entries: [
      { access: 'read', path: { type: 'path', path: '/tmp/input' } },
      { access: 'write', path: { type: 'path', path: '/tmp/项目一' } },
    ] } },
  ]) for (const decision of ['allow', 'deny']) {
    const { bridge, server, desktop, device } = fixture();
    const prompt = permission(permissions, { environmentId: 'local' });
    bridge.fromServer(prompt);
    assert.deepEqual(desktop, [prompt]);
    const { card } = device[0];
    assert(!card.interaction);
    assert.equal(card.project, 'fixture');
    assert.match(card.reason, /this turn only|仅本轮/);
    assert.match(card.reason, /local/);
    assert.match(card.reason, /Verify the test outputs/);
    if (permissions.network) assert.match(card.reason, /Network access|允许联网/);
    if (permissions.fileSystem) {
      assert.match(card.reason, /(?:Read|读取)  \/tmp\/input/);
      assert.match(card.reason, /(?:Write|写入)  \/tmp\/项目一/);
    }
    device[0].resolve({ decision });
    await nextTick();
    bridge.fromDesktop(JSON.stringify({ id: 'permission-1', result: { permissions, scope: 'session' } }));
    assert.deepEqual(server.map(JSON.parse), [
      { id: 'permission-1', result: { permissions: decision === 'allow' ? permissions : {}, scope: 'turn' } },
    ]);
  }
});

test('unknown, ambiguous or clipped permissions stay in the original window', async () => {
  for (const profile of [null, {}, { network: { enabled: false } }, { network: { enabled: true, extra: true } },
    { network: { enabled: true }, futurePermission: true },
    ...[ { read: 'not-a-list' }, { write: ['../relative'] }, { read: ['/'] }, { read: ['/tmp/a/../b'] },
      { write: ['/tmp/a\nRead /tmp/b'] }, { read: ['/tmp/\u202eabc'] }, { read: ['/tmp/' + 'a'.repeat(500)] },
      { entries: [{ access: 'write', path: { type: 'special', value: { kind: 'root' } } }] },
      { entries: [{ access: 'deny', path: { type: 'path', path: '/tmp/private' } }] },
      { entries: [{ access: 'read', path: { type: 'glob_pattern', pattern: '/tmp/*' } }] },
    ].map(fileSystem => ({ network: { enabled: true }, fileSystem }))]) {
    const { bridge, device, server } = fixture();
    bridge.fromServer(permission(profile));
    assert(device[0].card.interaction && !device[0].card.choices);
    device[0].resolve({ decision: 'allow' });
    await nextTick();
    assert.deepEqual(server, []);
  }
});

test('empty tool consent forms accept and decline without inventing form values', async () => {
  for (const mode of ['form', 'openai/form', 'openaiForm']) for (const decision of ['allow', 'deny']) {
    const { bridge, server, device } = fixture();
    bridge.fromServer(consent({ mode }));
    assert(!device[0].card.interaction);
    assert.match(device[0].card.reason, /this request only|仅本次/);
    assert(device[0].card.reason.endsWith('local-tool\nAllow access to the test folder?'));
    device[0].resolve({ decision });
    await nextTick();
    assert.deepEqual(server.map(JSON.parse), [{ id: 'tool-1', result: decision === 'allow'
      ? { action: 'accept', content: {} } : { action: 'decline', content: null } }]);
  }
});

test('login, hidden choices, missing text and unsupported form fields stay on the computer', async () => {
  for (const extra of [{ mode: 'url' }, { message: '' }, { message: 'x'.repeat(501) }, { serverName: 'x\nx' },
    { message: 'Allow\rhidden?' }, { environmentId: 'a\nb' }, { _meta: { codex_approval_kind: 'browser_auth' } },
    { _meta: { codex_approval_kind: 'tool_suggestion' } }, { _meta: { codex_approval_kind: 'mcp_tool_call' } },
    { _meta: { codex_requires_user_input: true } }, { _meta: { codex_request_type: 'unknown' } },
    { _meta: { codex_requires_user_input: true }, requestedSchema: { type: 'object', properties: { ok: { type: 'boolean' } } } },
    { requestedSchema: { type: 'object', properties: {}, required: ['secret'] } },
    { requestedSchema: { type: 'object', properties: { token: { type: 'string' } } } },
    { mode: 'openai/form', requestedSchema: { type: 'object', properties: {}, actions: ['once', 'always'] } }]) {
    const { bridge, device, server } = fixture();
    bridge.fromServer(consent(extra));
    assert(device[0].card.interaction && !device[0].card.choices);
    device[0].resolve({ decision: 'allow' });
    await nextTick();
    assert.deepEqual(server, []);
  }
});

test('a Codex tool permission names the tool and grants once without leaking arguments or persisting consent', async () => {
  const events = [], cards = [], replies = [];
  const bridge = new ApprovalBridge({
    toDesktop() {}, toServer: line => replies.push(JSON.parse(line)),
    askDevice: async card => { cards.push(card); return { decision: 'allow' }; },
    trace: (...args) => events.push(args),
  });
  bridge.fromServer(consent({ serverName: 'codex_apps', environmentId: 'local', _meta: {
    codex_approval_kind: 'mcp_tool_call', connector_name: 'Files', tool_name: 'list_directory',
    tool_params: { private: 'private-argument' }, persist: ['session', 'always'], codex_conversation_grant: true,
  } }));
  await nextTick();
  assert(cards[0].reason.endsWith('codex_apps\nlocal\nFiles\nlist_directory\nAllow access to the test folder?'));
  assert.deepEqual(replies, [{ id: 'tool-1', result: { action: 'accept', content: {} } }]);
  assert.deepEqual(events[0], ['permission-route', { method: 'mcpServer/elicitation/request', route: 'approval' }]);
  assert.doesNotMatch(JSON.stringify([events, cards, replies]), /private-argument|persist|always/);
});

test('app access shows the target and rejects ambiguous or credential-bearing origins', async () => {
  for (const [params, expected] of [
    [{ app_name: 'Example', bundle_id: 'app.example', token: 'hidden-value' }, 'Example\napp.example'],
    [{ origin: 'https://example.com' }, 'https://example.com'],
    [{ origin: 'https://user:password@example.com' }, null],
    [{ origin: 'https://example.com/?key=hidden-value' }, null],
    [{ appName: 'Example\nAnother' }, null],
  ]) {
    const { bridge, server, device } = fixture();
    bridge.fromServer(consent({ serverName: 'local', message: 'Allow access?', _meta: {
      codex_request_type: 'approval_request', codex_approval_kind: 'mcp_tool_call',
      tool_name: 'request_access', tool_title: 'Access request', tool_params: params,
    } }));
    const { card } = device[0];
    assert.doesNotMatch(JSON.stringify(card), /hidden-value|password/);
    if (expected) assert(!card.interaction && card.reason.includes(expected));
    else assert(card.interaction && !card.choices);
    device[0].resolve({ decision: 'allow' });
    await nextTick();
    assert.equal(server.length, expected ? 1 : 0);
  }
});

test('permission and consent handoff, cancellation and desktop wins never submit a late grant', async () => {
  for (const prompt of [consent(), permission({ network: { enabled: true } })]) {
    const { id } = JSON.parse(prompt);
    for (const winner of ['desktop', 'cancel', 'handoff']) {
      const { bridge, server, device } = fixture();
      const native = JSON.stringify({ id, result: id === 'tool-1'
        ? { action: 'decline', content: null } : { permissions: {}, scope: 'turn' } });
      bridge.fromServer(prompt);
      if (winner === 'desktop') bridge.fromDesktop(native);
      if (winner === 'cancel') bridge.fromServer(resolved(id));
      device[0].resolve({ decision: winner === 'handoff' ? null : 'allow' });
      await nextTick();
      if (winner === 'handoff') bridge.fromDesktop(native);
      assert.deepEqual(server, winner === 'cancel' ? [] : [native]);
    }
  }
});

test('both board models can answer a tool or permission card and settle its other copies', async () => {
  const { Hub, Link } = require('../agentreminder');
  const profile = { network: { enabled: true }, fileSystem: { read: ['/tmp/fixture'] } };
  for (const prompt of [consent(), permission(profile)]) for (const winner of [0, 1]) {
    const hub = new Hub({}, undefined, () => true);
    const boards = ['folotoy-passport', 'waveshare-amoled-2.16'].map(board => {
      const frames = [];
      const link = new Link('usb', board, line => frames.push(JSON.parse(line)), () => {}, hub);
      hub.add(link);
      hub.onMessage(link, { t: 'hello', app: 'agentreminder', id: board, board, interaction: true });
      return { link, frames };
    });
    const responses = [];
    const bridge = new ApprovalBridge({
      toDesktop() {}, toServer: line => responses.push(JSON.parse(line)),
      askDevice: card => hub.requestApproval(card, 2000).promise,
    });
    bridge.fromServer(prompt);
    const [id] = hub.pending.keys();
    assert(id);
    for (const { frames } of boards) {
      const card = frames.find(frame => frame.t === 'approval');
      assert.equal(card.id, id);
      assert(!card.interaction);
      assert.match(card.reason, /test folder|\/tmp\/fixture/);
    }
    hub.onMessage(boards[winner].link, { t: 'decision', id, decision: 'allow' });
    hub.onMessage(boards[1 - winner].link, { t: 'decision', id, decision: 'deny' });
    await nextTick();
    assert.equal(hub.pending.size, 0);
    assert.equal(hub.resolveFromMenu(id, 'deny'), false);
    const requestID = JSON.parse(prompt).id;
    assert.deepEqual(responses, [{ id: requestID, result: requestID === 'tool-1'
      ? { action: 'accept', content: {} } : { permissions: profile, scope: 'turn' } }]);
    for (const { link, frames } of boards) {
      assert.equal(frames.filter(frame => frame.t === 'resolved' && frame.id === id).length, 1);
      link.close();
    }
    bridge.close();
  }
});

test('native file approval uses the chat working directory when the request has none', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'agentreminder-codex-thread-'));
  const original = process.env.CODEX_HOME;
  t.after(() => {
    if (original === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = original;
    fs.rmSync(home, { recursive: true, force: true });
  });
  const db = path.join(home, 'state_1.sqlite');
  try {
    execFileSync('sqlite3', [db, "CREATE TABLE threads (id TEXT, title TEXT, cwd TEXT); INSERT INTO threads VALUES ('test-thread', '项目聊天', '/tmp/项目一');"]);
  } catch (error) {
    if (error.code === 'ENOENT') { t.skip('sqlite3 is unavailable'); return; }
    throw error;
  }
  process.env.CODEX_HOME = home;
  const request = { id: 1, method: 'item/fileChange/requestApproval', params: { threadId: 'test-thread' } };
  const card = approvalCard(request);
  assert.equal(card.project, '项目一');
  assert.equal(card.conversation, '项目聊天');
  assert(card.host);
  assert.equal(approvalCard({ ...request, params: { ...request.params, cwd: '/tmp/项目二' } }).project, '项目二');
});

test('Codex labels follow the current service language without translating user content', t => {
  const previous = process.env.AGENTREMINDER_LANG;
  t.after(() => {
    if (previous === undefined) delete process.env.AGENTREMINDER_LANG;
    else process.env.AGENTREMINDER_LANG = previous;
  });
  const body = JSON.parse(request());
  process.env.AGENTREMINDER_LANG = 'en';
  assert.equal(approvalCard(body).title, 'Run command');
  assert.equal(approvalCard(body).reason, body.params.reason);
  process.env.AGENTREMINDER_LANG = 'zh';
  assert.equal(approvalCard(body).title, '执行命令');
});

test('desktop, menu and two boards share one request and only the first decision wins', async () => {
  const { Hub, Link } = require('../agentreminder');
  for (const winner of ['desktop', 'menu', 'passport', 'wave', 'cancel']) {
    const hub = new Hub({}, undefined, () => true);
    function board(name) {
      const messages = [];
      const link = new Link('usb', name, line => messages.push(JSON.parse(line)), () => {}, hub);
      hub.add(link);
      hub.onMessage(link, { t: 'hello', app: 'agentreminder', id: name });
      return { link, messages };
    }
    const passport = board('passport'), wave = board('wave');
    const desktop = [], server = [];
    const bridge = new ApprovalBridge({
      toDesktop: line => desktop.push(line), toServer: line => server.push(line),
      askDevice: (card, signal) => {
        const pending = hub.requestApproval(card, 2000);
        signal.addEventListener('abort', () => hub.cancel(pending.id, 'hook-gone'));
        return pending.promise;
      },
    });
    bridge.fromServer(request());
    assert.deepEqual(desktop, [request()]);
    assert.equal(hub.pending.size, 1);
    const [id] = hub.pending.keys();
    for (const b of [passport, wave]) {
      assert.deepEqual(b.messages.filter(m => m.t === 'approval').map(m => m.id), [id]);
    }
    if (winner === 'desktop') bridge.fromDesktop(response(7, 'decline'));
    else if (winner === 'cancel') bridge.fromServer(resolved(7));
    else if (winner === 'menu') assert(hub.resolveFromMenu(id, 'deny'));
    else hub.onMessage((winner === 'passport' ? passport : wave).link, { t: 'decision', id, decision: 'allow' });
    await nextTick();
    assert.equal(hub.pending.size, 0);
    assert.equal(hub.resolveFromMenu(id, 'allow'), false);
    for (const b of [passport, wave]) {
      hub.onMessage(b.link, { t: 'decision', id, decision: 'deny' });
      assert.equal(b.messages.filter(m => ['cancel', 'resolved'].includes(m.t) && m.id === id).length, 1);
      b.link.close();
    }
    if (winner !== 'cancel') bridge.fromServer(resolved(7));
    bridge.fromDesktop(response(7, 'acceptForSession')); // delayed click on an old card
    assert.deepEqual(server, winner === 'cancel' ? [] :
      [response(7, ['menu', 'desktop'].includes(winner) ? 'decline' : 'accept')]);
    assert.deepEqual(desktop, [request(), resolved(7)]);
    bridge.close();
  }
});

test('a fresh server request can reuse a resolved ID, an unrelated RPC response cannot reopen it', async () => {
  const { bridge, server, device } = fixture();
  bridge.fromServer(request());
  bridge.fromServer(resolved(7));
  bridge.fromServer(JSON.stringify({ id: 7, result: {} }));
  bridge.fromDesktop(response(7, 'accept'));
  assert.deepEqual(server, []);
  bridge.fromServer(request());
  device[0].resolve({ decision: 'allow' });
  device[1].resolve({ decision: 'deny' });
  await nextTick();
  assert.deepEqual(server, [response(7, 'decline')]);
});

function asyncChoice(options = ['甲', '乙', '丙', '丁']) {
  return JSON.stringify({ method: 'item/completed', params: { threadId: 'thread', turnId: 'active',
    item: { type: 'agentMessage', delivery: 'async', id: 'call_test',
      questions: [{ title: '哪一项？', options }] } } });
}

test('reused question IDs and late answers stay bound to their turn and writer', async () => {
  const { bridge, server, device } = fixture();
  const other = fixture();
  bridge.fromServer(asyncChoice());
  other.bridge.fromServer(asyncChoice());
  bridge.fromServer(JSON.stringify({ method: 'turn/started', params: { threadId: 'thread', turn: { id: 'second' } } }));
  assert(device[0].signal.aborted);
  const next = JSON.parse(asyncChoice());
  next.params.turnId = 'second';
  bridge.fromServer(JSON.stringify(next));
  bridge.fromServer(JSON.stringify(next));
  assert.equal(device.length, 2);
  const questionItemId = JSON.stringify(['request_user_input_async', 'call_test', 0]);
  const text = '<send_user_message_question_reply>\n' + JSON.stringify([{ questionItemId }]) + '\n</send_user_message_question_reply>';
  bridge.fromServer(JSON.stringify({ method: 'item/completed', params: { threadId: 'thread', turnId: 'active',
    item: { type: 'userMessage', content: [{ type: 'text', text }] } } }));
  assert(!device[1].signal.aborted);
  assert(!other.device[0].signal.aborted);
  other.bridge.close();
  device[0].resolve({ index: 0 });
  other.device[0].resolve({ index: 1 });
  device[1].resolve({ index: 2 });
  await nextTick();
  assert.deepEqual(other.server, []);
  assert.deepEqual(server.map(line => JSON.parse(line).params.expectedTurnId), ['second']);
  bridge.close();
});

test('numeric and string RPC IDs do not collide, ambiguous answers leave the original window active', async () => {
  const { bridge, device, server } = fixture();
  bridge.fromServer(request(7));
  bridge.fromServer(request('7'));
  device[0].resolve({ decision: 'allow', index: 0 });
  device[1].resolve({ decision: 'deny' });
  await nextTick();
  bridge.fromDesktop(response(7, 'accept'));
  bridge.fromDesktop(response('7', 'accept'));
  assert.deepEqual(server, [response('7', 'decline'), response(7, 'accept')]);
});

test('question picker steers only the question turn and suppresses the private RPC response', async () => {
  const { bridge, desktop, device, server } = fixture();
  bridge.fromServer(request());
  bridge.fromServer(asyncChoice());
  bridge.fromServer(asyncChoice());
  assert.equal(device.length, 2);
  assert.deepEqual(device[1].card.questionOptions, ['甲', '乙', '丙', '丁']);
  // A display adapter can decorate an option. The answer must still use
  // the exact original string held by the live writer.
  device[1].card.questionOptions[2] = '③ 丙';
  device[1].resolve({ index: 2 });
  await nextTick();
  assert.equal(server.length, 1);
  const { id, method, params } = JSON.parse(server[0]);
  assert.equal(method, 'turn/steer');
  assert.equal(params.threadId, 'thread');
  assert.equal(params.expectedTurnId, 'active');
  assert.deepEqual(JSON.parse(params.input[0].text.split('\n')[1]), [{
    questionItemId: JSON.stringify(['request_user_input_async', 'call_test', 0]), question: '哪一项？', answer: '丙',
  }]);
  bridge.fromServer(JSON.stringify({ id, result: { turnId: 'active' } }));
  assert.equal(desktop.length, 3);
  assert(!device[0].signal.aborted);
  bridge.close();
});

test('desktop answer, turn end, skip and invalid indices cannot send a late reply', async () => {
  for (const change of ['answer', 'end', 'skip', -1, 4, 1.5, '1']) {
    const { bridge, device, server } = fixture();
    bridge.fromServer(asyncChoice());
    if (change === 'answer') {
      const text = '<send_user_message_question_reply>\n' +
        JSON.stringify([{ questionItemId: JSON.stringify(['request_user_input_async', 'call_test', 0]) }]) +
        '\n</send_user_message_question_reply>';
      bridge.fromDesktop(JSON.stringify({ method: 'turn/steer', params: {
        threadId: 'thread', input: [{ type: 'text', text }] } }));
      assert(device[0].signal.aborted);
    }
    if (change === 'end') {
      bridge.fromServer(JSON.stringify({ method: 'turn/completed', params: { threadId: 'thread', turn: { id: 'active' } } }));
      assert(device[0].signal.aborted);
    }
    device[0].resolve(change === 'skip' ? { decision: null } : { index: ['answer', 'end'].includes(change) ? 0 : change });
    await nextTick();
    assert.equal(server.length, change === 'answer' ? 1 : 0);
  }
});

test('native picker answers the original string-only RPC with the exact label', async () => {
  const { bridge, device, server } = fixture();
  bridge.fromServer(questionRequest(['A', 'B', 'C'], { isOther: true }));
  device[0].resolve({ index: 2 });
  await nextTick();
  assert.deepEqual(JSON.parse(server[0]), { id: 14, result: { answers: { choice: { answers: ['C'] } } } });
});

test('descriptions appear only with their option in Details and never become the answer', async () => {
  const { bridge, device, server } = fixture();
  const options = [{ label: 'A', description: 'First' }, { label: 'B', description: 'Second' }, { label: 'C' }];
  bridge.fromServer(questionRequest([], { options }));
  assert.equal(device[0].card.question, '选择目标');
  assert.deepEqual(device[0].card.questionOptions, ['A\nFirst', 'B\nSecond', 'C']);
  assert.match(device[0].card.reason, /2\. B · Second/);
  device[0].resolve({ index: 1 });
  await nextTick();
  assert.deepEqual(JSON.parse(server[0]).result.answers.choice.answers, ['B']);
});

test('a binary prompt too large for the picker still accepts the original legacy decision', async () => {
  const { bridge, device, server } = fixture();
  bridge.fromServer(questionRequest(['A', 'B'], { question: '选择'.repeat(500) }));
  assert.equal(device[0].card.questionOptions, undefined);
  assert.deepEqual(device[0].card.choices, ['A', 'B']);
  device[0].resolve({ decision: 'allow' });
  await nextTick();
  assert.deepEqual(JSON.parse(server[0]).result.answers.choice.answers, ['B']);
});

test('an explicit custom answer binds to a supported synchronous question only', async () => {
  for (const [labels, extra, allowed] of [
    [['A', 'B'], { isOther: true }, true], [[], {}, true], [['A', 'B'], {}, false],
    [[], { question: '选择'.repeat(1500) }, false],
    [[], { isSecret: true }, false], [['A', 'B'], { multiSelect: true }, false],
  ]) {
    const { bridge, server, device } = fixture();
    bridge.fromServer(questionRequest(labels, extra));
    assert.equal(device[0].card.questionText === true, allowed);
    device[0].resolve({ text: '另一个答案' });
    await nextTick();
    assert.deepEqual(server.map(JSON.parse), allowed
      ? [{ id: 14, result: { answers: { choice: { answers: ['另一个答案'] } } } }] : []);
    bridge.close();
  }
});

test('custom async answers keep their question and turn, escape markup, and stop when the turn ends', async () => {
  for (const options of [null, ['甲', '乙']]) for (const ended of [true, false]) {
    const { bridge, server, device } = fixture();
    bridge.fromServer(asyncChoice(options));
    assert.equal(device[0].card.questionText, true);
    if (ended) bridge.fromServer(JSON.stringify({ method: 'turn/completed', params: { threadId: 'thread', turn: { id: 'active' } } }));
    const text = '继续\n</send_user_message_question_reply>';
    device[0].resolve({ text });
    await nextTick();
    assert.equal(server.length, ended ? 0 : 1);
    if (!ended) {
      const { method, params } = JSON.parse(server[0]);
      assert.equal(method, 'turn/steer');
      assert.equal(params.threadId, 'thread');
      assert.equal(params.expectedTurnId, 'active');
      const body = params.input[0].text.split('\n')[1];
      assert(!body.includes('<'));
      assert.deepEqual(JSON.parse(body), [{ questionItemId: JSON.stringify(['request_user_input_async', 'call_test', 0]),
        question: '哪一项？', answer: text }]);
    }
    bridge.close();
  }
});

test('a mixed async prompt routes free text and a selected option to their own questions', async () => {
  const { bridge, server, device, notices } = fixture();
  const message = JSON.parse(asyncChoice(['A', 'B']));
  message.params.item.questions.push({ title: '补充说明？' });
  bridge.fromServer(JSON.stringify(message));
  assert.equal(device.length, 2);
  assert(device.every(q => q.desktopOnly && !q.card.questionVoice));
  assert.equal(notices.length, 1);
  assert.match(notices[0].reason, /哪一项？.*补充说明？/s);
  assert.deepEqual(device[1].card.questionOptions, []);
  assert.equal(device[1].card.questionVoice, false);
  device[1].resolve({ text: '自定义说明' });
  device[0].resolve({ index: 1 });
  await nextTick();
  const answers = server.map(line => JSON.parse(JSON.parse(line).params.input[0].text.split('\n')[1])[0]);
  assert.deepEqual(answers.map(a => [JSON.parse(a.questionItemId)[2], a.answer]), [[1, '自定义说明'], [0, 'B']]);
  bridge.close();
});

test('voice is attached to the exact asynchronous question only when enabled', async () => {
  const config = path.join(testHome, 'config.json');
  try {
    for (const enabled of [false, true]) {
      fs.writeFileSync(config, JSON.stringify({ codexVoiceReplies: enabled }));
      const { bridge, device, server } = fixture();
      bridge.fromServer(asyncChoice());
      device[0].resolve({ audio: 'UklGRgAAAAAX' });
      await nextTick();
      if (!enabled) { assert.deepEqual(server, []); continue; }
      const { method, params } = JSON.parse(server[0]);
      assert.equal(method, 'turn/steer');
      assert.equal(params.threadId, 'thread');
      assert.equal(params.expectedTurnId, 'active');
      assert.match(params.input[0].text, /call_test/);
      assert.equal(params.input[1].type, 'audio');
    }
  } finally { fs.rmSync(config, { force: true }); }
});
