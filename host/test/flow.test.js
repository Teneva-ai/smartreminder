'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const { spawn } = require('node:child_process');
const host = path.resolve(__dirname, '../agentreminder.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function listen(server) {
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  return server.address().port;
}
function childResult(child, input) {
  return new Promise((resolve, reject) => {
    let stdout = '', stderr = '';
    child.stdout.on('data', d => stdout += d); child.stderr.on('data', d => stderr += d);
    child.on('error', reject); child.on('exit', code => code === 0 ? resolve(stdout) : reject(new Error(stderr)));
    child.stdin.end(JSON.stringify(input));
  });
}
test('real hook processes → daemon → TCP device → agent-compatible JSON', { timeout: 20000 }, async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'agentreminder-flow-'));
  const sockets = new Set(), received = [];
  let decision = 'allow';
  let acceptDevices = true;
  const device = net.createServer(sock => {
    if (!acceptDevices) { sock.destroy(); return; }
    sockets.add(sock); sock.on('close', () => sockets.delete(sock)); let buf = '';
    sock.on('data', d => {
      buf += d; let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); received.push(m);
        if (m.t === 'hello') sock.write('{"t":"hello","app":"agentreminder","id":"flow-test","interaction":true,"notificationDismissals":true}\n');
        if (m.t === 'approval' && decision) sock.write(JSON.stringify({ t: 'decision', id: m.id, decision }) + '\n');
      }
    });
  });
  const wifiPort = await listen(device);
  const temp = net.createServer(); const httpPort = await listen(temp); await new Promise(r => temp.close(r));
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ httpPort, usb: { enabled: false }, wifi: { enabled: true, hosts: ['127.0.0.1'], port: wifiPort } }));
  const env = { ...process.env, AGENTREMINDER_HOME: home, CODEX_HOME: home };
  delete env.AGENTREMINDER_CODEX_DUAL_APPROVAL;
  const daemon = spawn(process.execPath, [host, 'daemon'], { env, stdio: 'ignore' });
  t.after(() => { daemon.kill(); for (const sock of sockets) sock.destroy(); device.close(); fs.rmSync(home, { recursive: true, force: true }); });
  for (let i = 0; i < 100 && !received.some(m => m.t === 'hello'); i++) await sleep(30);
  assert(received.some(m => m.t === 'hello')); await sleep(30);
  const inbox = () => fetch(`http://127.0.0.1:${httpPort}/inbox`).then(r => r.json());
  const markRead = ids => fetch(`http://127.0.0.1:${httpPort}/inbox/read`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids }),
  }).then(r => r.json());
  const relayHost = received.find(m => m.t === 'hello').host;
  assert(relayHost);
  const hook = (agent, event, input) => childResult(spawn(process.execPath, [host, 'hook', '--agent', agent, '--event', event], { env }), input);
  for (const agent of ['claude', 'codex', 'dsh']) {
    for (decision of ['allow', 'deny', 'skip']) {
      const event = agent === 'dsh' ? 'pretool' : 'permission';
      const out = await hook(agent, event, { conversation_title: '实际对话名称：设备验证', cwd: '/tmp/项目', tool_name: agent === 'dsh' ? 'bash' : 'Bash', tool_input: { command: 'echo test审批' } });
      if (decision === 'skip') { assert.equal(out, ''); continue; }
      const result = JSON.parse(out).hookSpecificOutput;
      assert.equal(agent === 'dsh' ? result.permissionDecision : result.decision.behavior, decision);
      assert.equal(received.filter(m => m.t === 'approval').at(-1).detail, 'echo test审批');
      assert.equal(received.filter(m => m.t === 'approval').at(-1).conversation, '实际对话名称：设备验证');
      assert.equal(received.filter(m => m.t === 'approval').at(-1).project, '项目');
      assert.equal(received.filter(m => m.t === 'approval').at(-1).host, relayHost);
    }
    assert.equal(await hook(agent, 'stop', { last_assistant_message: '完成', cwd: '/tmp/项目' }), '');
    assert.equal(received.filter(m => m.t === 'notify').at(-1).detail, '完成');
    assert.equal(received.filter(m => m.t === 'notify').at(-1).project, '项目');
    assert.equal(received.filter(m => m.t === 'notify').at(-1).host, relayHost);
  }

  const beforeReview = received.filter(m => m.t === 'approval').length;
  fs.writeFileSync(path.join(home, 'config.toml'), 'approvals_reviewer = "auto_review"');
  decision = 'allow';
  assert.equal(await hook('codex', 'permission', { tool_name: 'Bash', tool_input: { command: 'echo fixture' } }), '');
  assert.equal(received.filter(m => m.t === 'approval').length, beforeReview);
  assert.equal((await inbox()).approvals.length, 0);
  fs.unlinkSync(path.join(home, 'config.toml'));

  const foreignHostStatus = await new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: httpPort, path: '/inbox', headers: { Host: 'example.test' } }, response => {
      response.resume();
      resolve(response.statusCode);
    }).on('error', reject);
  });
  assert.equal(foreignHostStatus, 403);
  const notifications = await inbox();
  assert.equal(notifications.unread, 3);
  assert.equal(notifications.notifications[0].detail, '完成');
  assert.equal(notifications.devices, 1);
  assert.deepEqual(await markRead([notifications.notifications[0].id]), { ok: true });
  assert.equal((await inbox()).unread, 2);

  const question = { question: '请选择部署环境', options: [{ label: '预览' }, { label: '正式' }] };
  decision = 'deny';
  const answer = await hook('claude', 'question', { tool_input: { questions: [question] } });
  assert.deepEqual(JSON.parse(answer).hookSpecificOutput.updatedInput.answers, { [question.question]: '预览' });
  assert.deepEqual(received.filter(m => m.t === 'approval').at(-1).choices, ['预览', '正式']);
  assert.equal(await hook('claude', 'question', { tool_input: { questions: [{ ...question, multiSelect: true }] } }), '');
  assert.equal(received.filter(m => m.t === 'notify').at(-1).kind, 'input');
  assert.equal(await hook('claude', 'question', { tool_input: { questions: [{ ...question, isOther: true }] } }), '');
  assert.equal(received.filter(m => m.t === 'notify').at(-1).kind, 'input');
  assert.equal(await hook('dsh', 'question', { tool_input: { questions: [question] } }), '');
  assert.equal(received.filter(m => m.t === 'notify').at(-1).kind, 'input');
  decision = 'allow';
  const form = await hook('claude', 'elicitation', { mode: 'form', message: '继续吗？', requested_schema: {
    type: 'object', properties: { proceed: { type: 'boolean' } },
  } });
  assert.deepEqual(JSON.parse(form).hookSpecificOutput.content, { proceed: true });

  // A simulated App Server gives the actual stdio wrapper and device daemon a shared request.
  const appServer = path.join(home, 'app-server-fixture');
  fs.writeFileSync(appServer, `#!${process.execPath}
const readline = require('node:readline');
const send = message => console.log(JSON.stringify(message));
if (process.env.AGENTREMINDER_CODEX_DUAL_APPROVAL !== '1') process.exit(3);
readline.createInterface({ input: process.stdin }).on('line', line => {
  const message = JSON.parse(line);
  if (message.method === 'fixture/trigger') {
    send({ id: message.params.requestId, method: 'item/commandExecution/requestApproval', params: { threadId: 'local', reason: '双端测试' } });
  } else if (message.method === 'fixture/async-question') {
    send({ method: 'item/completed', params: { threadId: 'local', turnId: 'turn', item: {
      type: 'agentMessage', delivery: 'async', id: message.params.id, text: '',
      questions: [{ title: '部署到哪里？', options: ['预览', '正式', '本地'] }, { title: '备注？', options: null }],
    } } });
  } else if (message.method === 'turn/steer') {
    send({ id: message.id, result: { turnId: 'turn' } });
    send({ method: 'fixture/received-question', params: message.params });
  } else if (message.method === 'fixture/trigger-access') {
    send({ id: message.params.requestId, method: 'mcpServer/elicitation/request', params: {
      serverName: 'fixture', threadId: 'local', mode: 'form', message: 'Allow app access?',
      requestedSchema: { type: 'object', properties: {} },
      _meta: { codex_request_type: 'approval_request', codex_approval_kind: 'mcp_tool_call',
        tool_name: 'access_app', tool_params: { app_name: 'Test Calendar' }, persist: ['session', 'always'] },
    } });
  } else if (message.method === 'fixture/trigger-question') {
    send({ id: message.params.requestId, method: 'item/tool/requestUserInput', params: { questions: [{
      id: 'environment', question: '请选择部署环境', isOther: true, options: [{ label: '预览' }, { label: '正式' }],
    }] } });
  } else if (message.result) {
    send({ method: 'serverRequest/resolved', params: { requestId: message.id } });
    send({ method: 'fixture/received', params: { ...message.result, requestId: message.id } });
  }
});`, { mode: 0o700 });
  const proxy = spawn(process.execPath, [path.resolve(__dirname, '../codex-approval-proxy.js'), 'app-server'], {
    env: { ...env, AGENTREMINDER_CODEX_REAL_CLI: appServer },
  });
  t.after(() => proxy.kill());
  const desktop = [];
  readline.createInterface({ input: proxy.stdout }).on('line', line => desktop.push(JSON.parse(line)));
  const send = message => proxy.stdin.write(JSON.stringify(message) + '\n');
  async function until(check) {
    for (let i = 0; i < 150 && !check(); i++) await sleep(20);
    assert(check());
  }

  decision = null;
  const before = received.length;
  send({ method: 'fixture/trigger', params: { requestId: 100 } });
  await until(() => desktop.some(m => m.id === 100) && received.slice(before).some(m => m.t === 'approval'));
  const card = received.slice(before).find(m => m.t === 'approval');
  const [visibleApproval] = (await inbox()).approvals;
  assert.equal(visibleApproval.id, card.id);
  assert.equal(visibleApproval.detail, '双端测试');
  const askAsync = id => send({ method: 'fixture/async-question', params: { id } });
  const questions = () => received.slice(before).filter(m => m.t === 'notify' && m.kind === 'input');
  askAsync('a');
  askAsync('a');
  await until(() => questions().length > 0);
  assert.equal(questions()[0].sessionId, 'local');
  assert.match(questions()[0].reason, /部署到哪里？.*1. 预览.*3. 本地.*备注？/s);
  assert.equal(questions()[0].choices, undefined);
  const concurrent = await inbox();
  assert.deepEqual(concurrent.approvals.map(a => a.id), [card.id]);
  assert(concurrent.notifications.some(n => n.id === questions()[0].id && n.unread));
  send({ id: 100, result: { decision: 'decline' } });
  await until(() => received.some(m => m.t === 'cancel' && m.id === card.id));
  assert.equal((await inbox()).approvals.length, 0);

  askAsync('b');
  await until(() => questions().some(m => m.id !== questions()[0].id));
  assert.equal(questions().length, 2);
  assert.equal(desktop.filter(m => m.method === 'item/completed').length, 3);
  assert.deepEqual(desktop.filter(m => m.method === 'fixture/received').map(m => m.params.requestId), [100]);

  decision = 'allow';
  send({ method: 'fixture/trigger', params: { requestId: 101 } });
  await until(() => desktop.some(m => m.method === 'serverRequest/resolved' && m.params.requestId === 101));
  assert(desktop.some(m => m.method === 'fixture/received' && m.params.decision === 'accept'));

  send({ method: 'fixture/trigger-question', params: { requestId: 102 } });
  await until(() => desktop.some(m => m.method === 'serverRequest/resolved' && m.params.requestId === 102));
  assert.deepEqual(received.filter(m => m.t === 'approval').at(-1).choices, ['预览', '正式']);
  assert(desktop.some(m => m.method === 'fixture/received' && m.params.answers?.environment?.answers[0] === '正式'));

  for (const [requestId, answer] of [[203, 'allow'], [204, 'deny'], [205, 'skip']]) {
    decision = answer;
    const start = received.length;
    send({ method: 'fixture/trigger-access', params: { requestId } });
    await until(() => received.slice(start).some(m => m.t === 'approval'));
    const access = received.slice(start).find(m => m.t === 'approval');
    assert.equal(access.interaction, false);
    assert.match(access.reason, /Test Calendar/);
    assert(!JSON.stringify(access).includes('persist'));
    await until(() => received.some(m => m.t === 'resolved' && m.id === access.id));
    const answerReceived = m => m.method === 'fixture/received' && m.params.requestId === requestId;
    if (answer === 'skip') {
      assert(!desktop.some(answerReceived));
      send({ id: requestId, result: { action: 'cancel', content: null } });
    }
    await until(() => desktop.some(answerReceived));
    assert.deepEqual(desktop.filter(answerReceived).map(m => m.params),
      [{ requestId, action: { allow: 'accept', deny: 'decline', skip: 'cancel' }[answer], content: answer === 'allow' ? {} : null }]);
    assert.equal((await inbox()).approvals.length, 0);
  }
  const sendInbox = (route, data) => fetch(`http://127.0.0.1:${httpPort}${route}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data),
  }).then(r => r.json());
  const clearInbox = (notifications, approvals = []) => sendInbox('/inbox/clear', { notifications, approvals });
  decision = null;
  const waiting = sendInbox('/approval', { info: { title: '清除测试' } });
  await until(() => received.some(message => message.t === 'approval' && message.title === '清除测试'));
  const replacementGroup = { project: '独立项目', conversation: '正在更新的对话', sessionId: 'group-clear-test' };
  await sendInbox('/notify', { info: { ...replacementGroup, title: '打开菜单时的旧通知', kind: 'done' } });
  const snapshot = await inbox();
  assert.equal(snapshot.groupsNotifications, true);
  assert.equal(snapshot.canClear, true);
  assert.equal(snapshot.canUpdateFirmware, true);
  assert.deepEqual(await sendInbox('/firmware/prepare', {}), { error: 'firmware-update-inactive' });
  const updateLock = path.join(home, 'firmware-update.pid');
  fs.writeFileSync(updateLock, String(process.pid));
  assert.deepEqual(await sendInbox('/firmware/prepare', {}), { error: 'approval-pending' });
  const completion = snapshot.notifications.find(note => note.kind === 'done' && note.project === '项目');
  assert(completion);
  assert.equal(completion.host, relayHost);
  const approvalToClear = snapshot.approvals.find(approval => approval.title === '清除测试');
  assert(approvalToClear);

  await sendInbox('/notify', { info: { title: '稍后到达', kind: 'done', conversation: '新对话' } });
  await sendInbox('/notify', { info: { ...replacementGroup, title: '同组的新通知', kind: 'done' } });
  const grouped = await inbox();
  const sameGroup = grouped.notifications.filter(note => note.conversation === replacementGroup.conversation);
  assert.equal(sameGroup.length, 1);
  assert.equal(sameGroup[0].title, '同组的新通知');
  assert.match(sameGroup[0].receivedTime, /^\d{2}-\d{2} \d{2}:\d{2}$/);
  assert.deepEqual(await clearInbox(snapshot.notifications.map(note => note.id)), { ok: true });
  await until(() => received.some(message => message.t === 'dismiss' && message.ids.includes(completion.id)));
  const remaining = await inbox();
  assert.deepEqual(remaining.notifications.map(note => note.conversation), ['正在更新的对话', '新对话']);
  assert(remaining.approvals.some(approval => approval.id === approvalToClear.id));
  assert.deepEqual(await clearInbox(remaining.notifications.map(note => note.id), [approvalToClear.id]), { ok: true });
  assert.deepEqual(await waiting, { decision: null, reason: 'menu-bar' });
  await until(() => received.some(message => message.t === 'resolved' &&
    message.id === approvalToClear.id && message.decision === 'skip'));
  const cleared = await inbox();
  assert.equal(cleared.unread, 0);
  assert.equal(cleared.approvals.length, 0);
  assert.deepEqual(await sendInbox('/firmware/prepare', {}), { ok: true });
  fs.unlinkSync(updateLock);
  assert.equal((await inbox()).notifications.length, 0);

  assert.deepEqual(await sendInbox('/inbox/test', { lang: 'zh' }), { delivered: 1 });
  assert.equal((await inbox()).notifications[0].title, '测试通知');
  await until(() => received.some(message => message.t === 'notify' && message.title === '测试通知'));
  assert.deepEqual(await sendInbox('/inbox/test', { lang: 'en' }), { delivered: 1 });
  const menuTest = await inbox();
  assert.equal(menuTest.canSendTest, true);
  assert.equal(menuTest.unread, 1);
  assert.deepEqual(menuTest.notifications.map(note => note.title), ['Test notification']);
  const id = menuTest.notifications[0].id;
  for (const sock of sockets) sock.write(JSON.stringify({ t: 'dismiss', ids: [id] }) + '\n');
  await until(() => received.some(message => message.t === 'dismiss' && message.ids.includes(id)));
  const dismissed = await inbox();
  assert.equal(dismissed.unread, 0);
  assert.deepEqual(dismissed.notifications, []);

  const menuURL = `http://127.0.0.1:${httpPort}/inbox`;
  const setup = fs.readFileSync(path.join(home, 'menu-setup.token'), 'utf8').trim();
  const presence = { 'x-agentreminder-menu-pid': String(process.pid) };
  const menuHeaders = { ...presence, 'x-agentreminder-setup': setup };
  const menuInbox = () => fetch(menuURL, { headers: menuHeaders }).then(response => response.json());
  const menuDecision = (id, decision, headers = menuHeaders) => fetch(menuURL + '/decision', {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ id, decision }),
  });
  assert.equal((await menuInbox()).canResolveApprovals, true);
  assert.equal((await menuInbox()).serviceVersion, '0.6.20');
  if (process.platform === 'darwin') {
    const from = received.length;
    askAsync('mixed');
    let live;
    for (let i = 0; i < 100; i++) {
      live = (await menuInbox()).approvals;
      if (live.length === 2) break;
      await sleep(20);
    }
    assert.equal(live.length, 2);
    assert(live.every(card => card.canReply && card.actionable));
    const choice = live.find(card => card.question === '部署到哪里？');
    const free = live.find(card => card.question === '备注？');
    assert.deepEqual(choice.questionOptions, ['预览', '正式', '本地']);
    assert.deepEqual(free.questionOptions, []);
    assert.deepEqual((await inbox()).approvals, []);
    await clearInbox([], [free.id]);
    for (const sock of sockets) sock.write(JSON.stringify({ t: 'decision', id: choice.id, decision: 'skip' }) + '\n');
    await until(() => received.slice(from).some(m => m.t === 'notify' && m.kind === 'input'));
    for (const body of [{ id: free.id, text: '本机备注' }, { id: choice.id, index: 2 }]) {
      const result = await fetch(menuURL + '/answer', {
        method: 'POST', headers: { 'content-type': 'application/json', ...menuHeaders }, body: JSON.stringify(body),
      });
      assert.deepEqual(await result.json(), { ok: true });
    }
    const replies = () => desktop.filter(m => m.method === 'fixture/received-question').map(m => m.params);
    await until(() => replies().length === 2);
    assert(replies().every(p => p.threadId === 'local' && p.expectedTurnId === 'turn'));
    const answers = replies().map(p => JSON.parse(p.input[0].text.split('\n')[1])[0]);
    assert.deepEqual(answers.map(a => [JSON.parse(a.questionItemId), a.answer]), [
      [['request_user_input_async', 'mixed', 1], '本机备注'], [['request_user_input_async', 'mixed', 0], '本地'],
    ]);
    assert.deepEqual((await menuInbox()).approvals, []);
    assert.equal(received.slice(from).filter(m => m.t === 'notify' && m.kind === 'input').length, 1);
    assert(!received.slice(from).some(m => live.some(card => card.id === m.id)));
    assert(!JSON.stringify(received).includes('本机备注'));
  }
  const setReview = (enabled, headers = menuHeaders) => fetch(new URL('/antigravity/approvals', menuURL), {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ enabled }),
  });
  const agy = { hookEventName: 'PreToolUse', conversationId: 'agy-chat', cwd: '/tmp/项目',
    toolCall: { id: 'tool-1', name: 'run_command', args: { CommandLine: 'echo test' } } };
  assert.equal((await setReview(true, presence)).status, 403);
  assert.equal((await setReview('no')).status, 400);
  assert.equal((await menuInbox()).antigravityApprovals, false);
  assert.equal(await hook('antigravity', 'pretool', agy), '');
  assert.equal(received.some(m => m.agent === 'antigravity'), false);
  assert.equal((await setReview(true)).status, 200);
  assert.equal((await menuInbox()).antigravityApprovals, true);
  for (decision of ['allow', 'deny', 'skip']) {
    const out = await hook('antigravity', 'pretool', agy);
    if (decision === 'skip') assert.equal(out, '');
    else assert.equal(JSON.parse(out).decision, decision === 'allow' ? 'auto_approve' : 'deny');
    const latest = received.filter(m => m.t === 'approval').at(-1);
    assert.equal(latest.agent, 'antigravity');
    assert.match(latest.reason, /项目\necho test/);
    assert.equal(await hook('antigravity', 'posttool', { ...agy, hookEventName: 'PostToolUse' }), '');
  }
  decision = null;
  assert.equal(await hook('antigravity', 'pretool', { ...agy, toolCall: { name: 'ask_question', id: 'q',
    args: { questions: [{ question: '发布吗？', options: ['继续', '取消'] }] } } }), '');
  await until(() => received.some(m => m.agent === 'antigravity' && m.kind === 'input'));
  const prompt = received.filter(m => m.agent === 'antigravity').at(-1);
  assert.equal(prompt.t, 'notify');
  assert.match(prompt.reason, /发布吗？.*继续.*取消/);
  assert.equal(prompt.voiceReply, undefined);
  assert.equal((await menuInbox()).approvals.length, 0);
  assert.equal((await setReview(false)).status, 200);
  assert.equal(await hook('antigravity', 'stop', { ...agy, hookEventName: 'Stop', terminationReason: 'NO_TOOL_CALL', fullyIdle: true }), '');
  await until(() => received.some(m => m.agent === 'antigravity' && m.kind === 'done'));
  if (process.platform === 'darwin') {
    const history = await fetch(new URL('/inbox/history', menuURL), { headers: menuHeaders });
    assert.equal(history.status, 200);
    const cards = (await history.json()).notifications.filter(n => n.agent === 'antigravity');
    assert.deepEqual(cards.map(n => n.kind), ['done', 'input']);
    assert.equal(cards[1].id, prompt.id);
    assert(cards.every(n => !n.canReply && !n.localImages && !('sessionId' in n)));
    assert.equal((await menuInbox()).approvals.length, 0);
  }
  await clearInbox((await inbox()).notifications.map(note => note.id));
  const setVoice = (enabled, headers, peers) => fetch(new URL('/codex-voice', menuURL), {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ enabled, peers }),
  });
  assert.equal((await setVoice(true, presence)).status, 403);
  if ((await menuInbox()).codexVoiceReplies !== undefined) {
    assert.equal((await menuInbox()).codexVoicePeers, undefined);
    assert.equal((await setVoice(true, menuHeaders, true)).status, 400);
    assert.equal((await menuInbox()).codexVoiceReplies, false);
    assert.equal((await setVoice('yes', menuHeaders)).status, 400);
    for (const enabled of [true, false]) {
      assert.equal((await setVoice(enabled, menuHeaders)).status, 200);
      assert.equal((await menuInbox()).codexVoiceReplies, enabled);
      assert.equal((await menuInbox()).codexVoicePeers, undefined);
      assert.equal(JSON.parse(fs.readFileSync(path.join(home, 'config.json'))).codexVoiceReplies, enabled);
    }
  }
  send({ method: 'fixture/trigger', params: { requestId: 103 } });
  const beforeDisconnect = await approvalInMenu();
  await until(() => received.some(message => message.t === 'approval' && message.id === beforeDisconnect.id));
  assert.equal((await menuDecision(beforeDisconnect.id, 'allow', {})).status, 403);
  assert.equal((await menuDecision(beforeDisconnect.id, 'allow', { ...menuHeaders, Origin: 'https://example.test' })).status, 403);
  assert.equal((await menuDecision(beforeDisconnect.id, 'invalid')).status, 400);

  acceptDevices = false;
  for (const socket of sockets) socket.destroy();
  for (let i = 0; i < 100 && (await inbox()).devices !== 0; i++) await sleep(20);
  const disconnected = await menuInbox();
  assert.equal(disconnected.devices, 0);
  assert.equal(disconnected.approvals[0]?.id, beforeDisconnect.id);
  assert.deepEqual(await (await menuDecision(beforeDisconnect.id, 'allow')).json(), { ok: true });
  await until(() => desktop.some(m => m.method === 'fixture/received' && m.params.requestId === 103 && m.params.decision === 'accept'));
  assert.deepEqual(await (await menuDecision(beforeDisconnect.id, 'deny')).json(), { ok: false });

  send({ method: 'fixture/trigger', params: { requestId: 104 } });
  const nativeApproval = await approvalInMenu();
  assert.equal(nativeApproval.actionable, true);
  assert.equal(nativeApproval.interaction, false);
  send({ id: 104, result: { decision: 'decline' } });
  await until(() => desktop.some(m => m.method === 'fixture/received' && m.params.requestId === 104 && m.params.decision === 'decline'));
  for (let i = 0; i < 100 && (await inbox()).approvals.length; i++) await sleep(20);
  assert.deepEqual((await menuInbox()).approvals, []);

  send({ method: 'fixture/trigger-question', params: { requestId: 105 } });
  const questionFromMenu = await approvalInMenu();
  assert.deepEqual(questionFromMenu.choices, ['预览', '正式']);
  assert.deepEqual(await (await menuDecision(questionFromMenu.id, 'deny')).json(), { ok: true });
  await until(() => desktop.some(m => m.method === 'fixture/received' && m.params.requestId === 105 &&
    m.params.answers?.environment?.answers[0] === '预览'));

  async function approvalInMenu() {
    for (let i = 0; i < 100; i++) {
      const approval = (await menuInbox()).approvals[0];
      if (approval) return approval;
      await sleep(20);
    }
    assert.fail('Approval did not arrive in the menu');
  }

  proxy.stdin.end();
});

test('five agents using the same session ID cannot consume each other’s answers', { timeout: 15000 }, async t => {
  const { fixture } = require('./fixtures/antigravity-daemon');
  const { env, home, start, api } = await fixture(t, { approvalTimeoutSec: 8, antigravityApprovals: true });
  await start();
  await api(); // register this test process as the menu
  const invoke = (agent, kind, data) => childResult(spawn(process.execPath,
    [host, 'hook', '--agent', agent, '--event', kind], {
      env: { ...env, CODEX_HOME: home, AGENTREMINDER_CODEX_DUAL_APPROVAL: '0' }, timeout: 10000,
    }), { session_id: 'shared', conversation_title: 'Test', cwd: '/tmp/demo', ...data });
  const question = { tool_input: { questions: [{ question: 'Which?', options: [{ label: 'A' }, { label: 'B' }] }] } };
  const tool = { tool_name: 'Tool', tool_input: { command: 'echo fixture' } };
  const responses = Promise.all([
    invoke('codex', 'permission', tool),
    invoke('dsh', 'pretool', tool),
    invoke('claude', 'question', question),
    invoke('antigravity', 'pretool', { conversationId: 'shared', hookEventName: 'PreToolUse',
      toolCall: { id: 'command', name: 'run_command', args: { CommandLine: 'echo fixture' } } }),
  ]);
  await invoke('workbuddy', 'stop', { last_assistant_message: 'Finished' });
  const [done] = (await api()).notifications;
  assert.equal(done.kind, 'done');
  assert.equal(done.agent, 'workbuddy');
  await invoke('dsh', 'question', question);
  let pending;
  for (let i = 0; i < 150; i++) {
    pending = (await api('/status')).pending;
    if (pending.length === 4) break;
    await sleep(20);
  }
  const ids = Object.fromEntries(pending.map(({ agent, id }) => [agent, id]));
  assert.equal(new Set(Object.values(ids)).size, 4);
  const { notifications, approvals } = await api();
  assert.equal(approvals.length, 4);
  // The menu groups by host, project and session. A newer notice can replace
  // that one row but neither notice owns any of these pending requests.
  assert.deepEqual(notifications.map(n => [n.agent, n.kind]), [['dsh', 'input']]);
  assert.notEqual(notifications[0].id, done.id);
  assert(!notifications.some(n => n.choices || n.questionOptions || n.voiceReply));
  await api('/inbox/clear', { notifications: notifications.map(n => n.id) });
  for (const [agent, decision] of [['claude', 'deny'], ['antigravity', 'deny'], ['codex', 'skip'], ['dsh', 'allow']]) {
    assert.deepEqual(await api('/inbox/decision', { id: ids[agent], decision }), { ok: true });
    assert.deepEqual(await api('/inbox/decision', { id: ids[agent], decision: 'allow' }), { ok: false });
  }
  const [codex, dsh, claude, gravity] = await responses;
  assert.equal(codex, '');
  assert.equal(JSON.parse(dsh).hookSpecificOutput.permissionDecision, 'allow');
  assert.deepEqual(JSON.parse(claude).hookSpecificOutput.updatedInput.answers, { 'Which?': 'A' });
  assert.equal(JSON.parse(gravity).decision, 'deny');
  assert.deepEqual((await api()).approvals, []);
});

test('a notification starts a cold daemon only after refusal and never replays a lost acknowledgement',
  { timeout: 15000 }, async t => {
    const { fixture } = require('./fixtures/antigravity-daemon');
    const { env, state, api } = await fixture(t);
    const { httpPort } = JSON.parse(fs.readFileSync(path.join(state, 'config.json')));
    const calls = [];
    const recorder = http.createServer(async (req, res) => {
      for await (const chunk of req) { /* consume the complete request */ }
      calls.push(req.url);
      if (req.url === '/notify') res.destroy();
      else res.end('{}');
    });
    recorder.listen(httpPort, '127.0.0.1');
    await require('node:events').once(recorder, 'listening');
    const notify = () => childResult(spawn(process.execPath, [host, 'hook', '--agent', 'claude', '--event', 'stop'],
      { env }), { session_id: 'one', last_assistant_message: 'Example' });
    try {
      assert.equal(await notify(), '');
      assert.deepEqual(calls, ['/notify']);
    } finally { await new Promise(resolve => recorder.close(resolve)); }
    const lock = path.join(state, 'firmware-update.pid');
    fs.writeFileSync(lock, String(process.pid));
    assert.equal(await notify(), '');
    const pid = path.join(state, 'daemon.pid');
    assert(!fs.existsSync(pid));
    fs.unlinkSync(lock);
    try {
      assert.equal(await notify(), '');
      assert(fs.existsSync(pid));
      assert.deepEqual((await api()).notifications.map(n => n.detail), ['Example']);
    } finally {
      if (fs.existsSync(pid)) await childResult(spawn(process.execPath, [host, 'stop'], { env }), {});
    }
  });
