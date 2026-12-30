'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { spawn } = require('node:child_process');
const { randomUUID, randomBytes } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { DesktopInbox, validDays, removeDesktopInbox } = require('../desktop-inbox');

process.env.AGENTREMINDER_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'inbox-fixtures-'));
test.after(() => fs.rmSync(process.env.AGENTREMINDER_HOME, { recursive: true, force: true }));
const { Hub } = require('../agentreminder');
const day = 86400000;
const periods = [1, 2, 3, 4, 5, 6, 7, 14, 30, 60, 90];
const completion = { agent: 'codex', kind: 'done', title: 'Complete', conversation: 'Project update' };
const attempt = () => randomBytes(16).toString('hex');

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sr-inbox-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const warnings = [];
  const open = days => new DesktopInbox(home, days, (file, data) => {
    fs.writeFileSync(file, data, { mode: 0o600 });
  }, message => warnings.push(message));
  const hub = new Hub({ codexVoiceReplies: false }, undefined, () => true);
  hub.desktop = open();
  return { home, dir: path.join(home, 'desktop-inbox'), hub, open, warnings };
}

test('each turn survives the bell and board limits, reads and restarts independently', t => {
  const { hub, open, warnings, dir } = fixture(t);
  const sessionId = randomUUID();
  const sameChat = [];
  for (let i = 0; i < 125; i++) {
    const card = hub.notificationCard({ ...completion, sessionId, detail: 'turn ' + i });
    sameChat.push(card);
    hub.notify(card, card, false, undefined, { local: true });
  }
  assert.equal(hub.notifications.size, 1);
  assert.equal(hub.deviceMessages.size, 10);
  assert.equal(hub.desktop.status.days, 30);
  assert.deepEqual(hub.desktop.status.retentionOptions, periods);
  assert.equal(hub.desktop.notes.size, 125);
  assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
  const id = sameChat[3].id;
  const latest = sameChat.at(-1).id;
  assert.equal(fs.statSync(path.join(dir, id + '.json')).mode & 0o777, 0o600);
  const base = hub.desktop.revision;
  hub.markNotificationsRead([id], true);
  hub.markNotificationsRead([sameChat[120].id]);
  const delta = hub.desktop.snapshot(base);
  assert.equal(delta.base, base);
  assert.equal(delta.order.length, 125);
  assert.deepEqual(delta.notifications.map(card => card.id), [sameChat[120].id, id]);
  assert.equal(hub.notifications.get(latest).unread, true);
  const restored = open();
  assert.equal(restored.snapshot(base).notifications.length, 125);
  assert.equal(restored.notes.get(id).unread, false);
  assert.equal(restored.notes.get(sameChat[120].id).unread, false);
  assert.equal(restored.notes.get(id).canReply, true);
  const list = restored.snapshot().notifications;
  assert.deepEqual(list.map(n => n.id), sameChat.map(n => n.id).reverse());
  assert(!list.some(n => 'sessionId' in n));
  const stale = hub.desktop.revision;
  hub.notify({ ...completion, sessionId });
  assert(!hub.clearDesktop(stale));
  assert.equal(hub.desktop.notes.size, 126);
  hub.clearInboxNotifications([latest, id]);
  assert(hub.desktop.notes.has(id));
  assert(!hub.desktop.notes.has(latest));
  assert(!hub.desktop.snapshot(stale).order.includes(latest));
  hub.clearInboxNotifications([...hub.notifications.keys()], true);
  assert.equal(open().notes.size, 0);
  assert.deepEqual(warnings, []);
});

test('row actions affect one UUID, survive restarts and never re-alert a board or clear a conversation', t => {
  const { hub, open, dir } = fixture(t);
  const sessionId = randomUUID();
  const ids = Array.from({ length: 14 }, (_, i) => {
    const card = hub.notificationCard({ ...completion, sessionId, detail: 'turn ' + i });
    hub.notify(card, card, false, undefined, { local: true });
    return card.id;
  });
  const first = ids[0], previous = ids.at(-2), last = ids.at(-1);
  const boards = ['waveshare-amoled-2.16', 'folotoy-passport'].map((board, i) => {
    const id = '00000000000' + i;
    const sent = [];
    return { kind: 'wifi', pairedDeviceId: id, info: { board, id, notificationHistory: 10,
      notificationHistoryById: true, notificationDismissals: true }, sent, send: event => sent.push(event) };
  });
  hub.readyLinks = () => boards;
  hub.relayDismissals = () => assert.fail('must not broadcast local edits to peers');
  const before = hub.desktop.revision;
  assert(hub.editDesktopItems([last], 'read'));
  assert(!hub.inboxNotifications()[0].unread);
  assert(hub.editDesktopItems([last], 'unread'));
  assert(hub.inboxNotifications()[0].unread);
  assert(!hub.deviceMessages.get(last).unread);
  assert(!hub.recentNotifications(false).some(n => n.id === last));
  for (const board of boards) assert.deepEqual(board.sent, [{ t: 'read', ids: [last] }]);
  const delta = hub.desktop.snapshot(before);
  assert.deepEqual(delta.order, [...ids].reverse());
  assert.equal(delta.notifications.length, 1);
  assert.equal(delta.notifications[0].id, last);
  assert(delta.notifications[0].unread && open().notes.get(last).unread);
  const revision = hub.desktop.revision;
  assert(hub.editDesktopItems([last], 'unread'));
  assert.equal(hub.desktop.revision, revision);
  assert(hub.editDesktopItems([first], 'read'));
  assert(!open().notes.get(first).unread);
  assert(hub.editDesktopItems([first], 'unread'));
  assert(open().notes.get(first).unread);
  assert(hub.editDesktopItems([first], 'delete'));
  assert(hub.editDesktopItems([previous], 'delete'));
  assert(!hub.editDesktopItems([previous], 'delete'));
  assert.equal(hub.notifications.size, 1);
  assert(hub.notifications.has(last));
  assert(hub.editDesktopItems([last], 'delete'));
  assert(!hub.notifications.has(last) && !hub.deviceMessages.has(last));
  assert(!fs.existsSync(path.join(dir, last + '.json')));
  const remaining = ids.slice(1, -2).reverse();
  assert.deepEqual(open().snapshot().notifications.map(n => n.id), remaining);
  assert.deepEqual(hub.desktop.snapshot(revision).order, remaining);
  for (const board of boards) assert.deepEqual(board.sent.slice(1),
    [{ t: 'dismiss', ids: [previous] }, { t: 'dismiss', ids: [last] }]);
});

test('a selection is checked before editing, batches board receipts and preserves newer turns', t => {
  const { hub, open } = fixture(t);
  const sessionId = randomUUID();
  const add = () => {
    const card = hub.notificationCard({ ...completion, sessionId });
    hub.notify(card, card, false, undefined, { local: true });
    return card.id;
  };
  const [a, b, c, d] = Array.from({ length: 4 }, add);
  const selected = [a, c];
  const newer = add();
  const events = [];
  const id = '000000000001';
  hub.readyLinks = () => [{ kind: 'wifi', pairedDeviceId: id, info: { board: 'folotoy-passport', id,
    notificationHistory: 10, notificationDismissals: true }, send: e => events.push(e) }];
  hub.relayDismissals = () => assert.fail('local batch left this Mac');
  const original = hub.desktop.revision;
  assert(!hub.editDesktopItems([a, randomUUID()], 'delete'));
  hub.pending.set(c, {});
  assert(!hub.editDesktopItems(selected, 'read'));
  hub.pending.delete(c);
  assert.equal(hub.desktop.revision, original);
  assert(hub.editDesktopItems(selected, 'read'));
  assert.deepEqual(open().snapshot().notifications.filter(n => !n.unread).map(n => n.id), [c, a]);
  assert(hub.editDesktopItems(selected, 'unread'));
  assert(open().snapshot().notifications.every(n => n.unread));
  assert(hub.editDesktopItems(selected, 'delete'));
  assert.deepEqual(events, [{ t: 'read', ids: selected }, { t: 'dismiss', ids: selected }]);
  assert.deepEqual(open().snapshot().notifications.map(n => n.id), [newer, d, b]);
  assert.deepEqual(hub.inboxNotifications().map(n => n.id), [newer]);
});

test('a batch storage failure only syncs edits already persisted', t => {
  const { hub, dir, open } = fixture(t);
  const ids = [0, 1, 2].map(() => {
    const card = hub.notificationCard({ ...completion, sessionId: randomUUID() });
    hub.notify(card, card);
    return card.id;
  });
  const file = path.join(dir, ids[1] + '.json');
  fs.renameSync(file, file + '.saved');
  fs.mkdirSync(file);
  assert.throws(() => hub.editDesktopItems(ids, 'delete'));
  assert.deepEqual([...hub.dismissedNotifications], [ids[0]]);
  assert.deepEqual([...hub.desktop.notes.keys()], ids.slice(1));
  assert.deepEqual([...hub.deviceMessages.keys()], ids.slice(1));
  fs.rmdirSync(file);
  fs.renameSync(file + '.saved', file);
  assert.deepEqual(open().snapshot().notifications.map(n => n.id), ids.slice(1).reverse());
});

test('a failed single-row write or removal does not claim success or change other state', t => {
  const { hub, dir, open } = fixture(t);
  const note = hub.notificationCard(completion);
  hub.notify(note, note);
  const before = hub.desktop.revision;
  hub.desktop.write = () => { throw Error('disk unavailable'); };
  assert.throws(() => hub.editDesktopItems([note.id], 'read'), /disk unavailable/);
  assert(hub.desktop.notes.get(note.id).unread && hub.notifications.get(note.id).unread);
  assert(open().notes.get(note.id).unread);
  const file = path.join(dir, note.id + '.json');
  fs.renameSync(file, file + '.saved');
  fs.mkdirSync(file);
  assert.throws(() => hub.editDesktopItems([note.id], 'delete'));
  assert(hub.desktop.notes.has(note.id) && hub.notifications.has(note.id));
  assert.equal(hub.desktop.revision, before);
  assert(!hub.dismissedNotifications.has(note.id));
});

test('short retention preferences still use rolling days and expire on startup', t => {
  const { hub, open, dir } = fixture(t);
  const now = Date.now();
  for (const value of [0, 8, 29, 91, -1, 1.5, '3', '90', null, true, [7]]) {
    assert(!validDays(value));
    assert.equal(open(value).days, 30);
  }
  for (const days of periods) {
    assert(validDays(days));
    assert.equal(open(days).days, days);
  }
  hub.pruneDesktop(7);
  for (let age = 0; age < 8; age++) {
    const card = hub.notificationCard({ ...completion, sessionId: randomUUID() });
    card.ts = now - age * day;
    hub.notify(card, card);
  }
  assert.equal(hub.desktop.notes.size, 7);
  assert.equal(hub.desktop.prune(undefined, now + day - 1).length, 0);
  assert.equal(hub.desktop.prune(undefined, now + day).length, 1);
  assert.equal(open(3).notes.size, 3);
  assert.equal(fs.readdirSync(dir).length, 3);
  hub.desktop = open(7);
  hub.pruneDesktop(1);
  assert.equal(hub.desktop.notes.size, 1);
  assert.equal(open(7).notes.size, 1);
  assert.equal(hub.deviceMessages.size, 8);
});

test('long retention keeps individual turns across restart and never extends device replay', t => {
  const { hub, open, dir, warnings } = fixture(t);
  const now = Date.now();
  const sessionId = randomUUID();
  const ids = [];
  hub.pruneDesktop(90);
  for (let age = 90; age >= 0; age--) {
    const card = hub.notificationCard({ ...completion, sessionId, detail: 'age ' + age });
    card.ts = now - age * day;
    ids[age] = card.id;
    hub.notify(card, card);
  }
  assert.equal(hub.desktop.notes.size, 90);
  assert(!hub.desktop.notes.has(ids[90]));
  assert.equal(hub.notifications.size, 1);
  assert.equal(hub.deviceMessages.size, 10);
  hub.desktop.setUnread(ids[29], false);
  const restored = open(90);
  assert.deepEqual(restored.snapshot().notifications.map(n => n.id), ids.slice(0, 90));
  assert.deepEqual(restored.prune(undefined, now + day - 1), []);
  assert.deepEqual(restored.prune(undefined, now + day), [ids[89]]);
  const standard = open();
  assert.equal(standard.days, 30);
  assert.equal(standard.notes.size, 30);
  assert.equal(standard.notes.get(ids[29]).unread, false);
  assert.equal(standard.prune(14, now).length, 16);
  standard.prune(90, now);
  assert.equal(open(90).notes.size, 14);
  assert.equal(fs.readdirSync(dir).length, 14);
  assert.deepEqual(warnings, []);
});

test('untrusted handoff, peer and non-Codex cards have no text destination, even after restart', async t => {
  const { hub, open } = fixture(t);
  const info = { ...completion, sessionId: randomUUID(), canReply: true, local: true, audio: 'private' };
  hub.desktop.add(hub.notificationCard(info));
  hub.notify(info);
  hub.notify(info, hub.notificationCard(info), true, { offered: true });
  for (const change of [{ host: 'different-host' }, { sessionId: 'latest' }, { agent: 'test' },
    { agent: 'claude' }, { kind: 'input' }]) {
    hub.notify(info, hub.notificationCard({ ...info, ...change }), false, undefined, { local: true });
  }
  hub.desktop = open();
  assert.equal(hub.desktop.notes.size, 8);
  for (const card of hub.desktop.notes.values()) {
    assert(!card.canReply);
    assert(!card.audio);
    assert.equal(await hub.replyFromDesktop(card.id, 'no', attempt(), () => true), 'expired');
  }
});

test('only local hooks can enable file previews, separately from the ability to reply', t => {
  const { hub, open } = fixture(t);
  const info = { ...completion, agent: 'claude', localImages: true, detail: '![Example](/tmp/example.png)' };
  const local = hub.notificationCard(info);
  hub.notify(info, local, false, undefined, { local: true, detail: info.detail });
  hub.notify(info);
  hub.notify(info, hub.notificationCard(info), true, {}, { local: true });
  hub.desktop.add(hub.notificationCard(info));
  const cards = open().snapshot().notifications;
  assert.equal(cards.length, 4);
  assert.deepEqual(cards.filter(c => c.localImages).map(c => c.id), [local.id]);
  assert(!cards.some(c => c.canReply));
  assert(![...hub.deviceMessages.values()].some(c => c.localImages));
});

test('legacy completions require an independent private local reply record with the same identity', async t => {
  const { hub, open, home } = fixture(t);
  const info = { ...completion, project: 'build', sessionId: randomUUID() };
  const note = hub.notificationCard(info);
  const saved = { ...note, origin: 'local' };
  hub.storeNotification(note);
  hub.desktop.add({ ...note, localImages: true, canReply: true });
  const file = path.join(home, 'codex-voice-history.json');
  const restore = (record, mode = 0o600) => {
    fs.writeFileSync(file, JSON.stringify({ version: 1, cards: [record], attempts: [] }));
    fs.chmodSync(file, mode);
    hub.voice.open(file, () => {}, () => {}, 'Complete', local => hub.desktop.restoreLocalCompletion(local));
    return open().notes.get(note.id);
  };
  hub.cfg.codexVoiceReplies = true;
  for (const mismatch of [{ id: randomUUID() }, { sessionId: randomUUID() }, { agent: 'fake' },
    { ts: saved.ts - 1 }, { sequence: saved.sequence + 1 }, { host: 'elsewhere' }, { origin: '127.0.0.1' },
    { conversation: 'another chat' }, { project: 'project' }, { kind: 'input' }, { receivedTime: 'later' }]) {
    const rejected = restore({ ...saved, ...mismatch });
    assert(!rejected.canReply && !rejected.localImages);
  }
  assert(!restore(saved, 0o644).canReply);
  const original = restore(saved);
  assert(original.canReply && original.localImages);
  hub.voice.deliver = async (session, text, valid, accept) => {
    assert.equal(session, info.sessionId);
    assert.equal(text, 'Follow up');
    assert(valid());
    accept('turn');
  };
  assert.equal(await hub.replyFromDesktop(note.id, 'Follow up', attempt(), () => true), 'sent');
});

test('typed replies bind to the original saved UUID across newer arrivals, reject duplicates and recheck deletion', async t => {
  const { hub, open } = fixture(t);
  const info = { ...completion, sessionId: randomUUID() };
  const card = hub.notificationCard(info);
  hub.notify(info, card, false, undefined, { local: true });
  for (let i = 0; i < 120; i++) hub.notify({ ...info, sessionId: randomUUID() });
  hub.desktop = open();
  assert(!hub.notifications.has(card.id) && !hub.deviceMessages.has(card.id));
  const calls = [];
  let finish;
  hub.voice.deliver = (thread, content, valid, accepted) => new Promise((resolve, reject) => {
    finish = () => {
      if (!valid()) return reject(Error('changed'));
      calls.push({ thread, content });
      accepted('turn');
      resolve();
    };
  });
  const send = (text, id = attempt()) => hub.replyFromDesktop(card.id, text, id, () => true);
  for (const text of [' ', '\0', 'x'.repeat(4001), {}, false]) assert.equal(await send(text), 'invalid');
  const first = attempt();
  const pending = send('继续\n下一步', first);
  assert.equal(await send('duplicate', first), 'unknown');
  assert.equal(await send('race'), 'busy');
  finish();
  assert.equal(await pending, 'sent');
  await delay(0);
  const second = send('never submit');
  hub.dismissNotifications([card.id]);
  finish();
  assert.equal(await second, 'changed');
  assert.deepEqual(calls, [{ thread: info.sessionId, content: '继续\n下一步' }]);
});

test('invalid files are ignored, uninstallation keeps unrelated data, and storage failure leaves live delivery working', t => {
  const { home, hub, dir, open, warnings } = fixture(t);
  const note = hub.notificationCard({ ...completion, sessionId: randomUUID() });
  const file = path.join(dir, note.id + '.json');
  fs.writeFileSync(file, JSON.stringify({ ...note, canReply: true }), { mode: 0o644 });
  fs.chmodSync(file, 0o644);
  assert.equal(open().notes.size, 0);
  const unrelated = path.join(dir, 'readme.txt');
  fs.writeFileSync(unrelated, 'keep');
  const symlink = path.join(dir, randomUUID() + '.json');
  fs.symlinkSync(unrelated, symlink);
  hub.notify(completion);
  assert.equal(open().notes.size, 1);
  removeDesktopInbox(home);
  assert.deepEqual(fs.readdirSync(dir).sort(), [path.basename(symlink), 'readme.txt'].sort());
  fs.chmodSync(dir, 0o755);
  hub.desktop = open();
  hub.notify(completion);
  assert(hub.desktop.warning);
  assert.equal(hub.desktop.notes.size, 1);
  assert(warnings.length > 0);
  assert(!JSON.stringify(warnings).includes(note.sessionId));
});

test('a live question accepts only a supported answer once, before its original deadline', async t => {
  const { hub } = fixture(t);
  const info = { agent: 'codex', interaction: true, title: 'A question' };
  const ask = text => hub.requestApproval(info, 10000, null, null, null, { options: ['a', 'b', 'c'], text });
  const question = ask(false);
  const pending = hub.pending.get(question.id);
  for (const answer of [{ index: 3 }, { index: -1 }, { index: '2' }, { text: 'other' }])
    assert(!hub.finishQuestion(pending, answer));
  assert(hub.finishQuestion(pending, { index: 2 }));
  assert(!hub.resolveFromMenu(question.id, 'skip'));
  assert.deepEqual(await question.promise, { index: 2 });
  const typed = ask(true);
  const current = hub.pending.get(typed.id);
  current.deadline = Date.now() - 1;
  assert(!hub.finishQuestion(current, { text: 'late' }));
  assert(!hub.resolveFromMenu(typed.id, 'skip'));
  hub.cancel(typed.id, 'timeout');
  const approval = hub.requestApproval({ agent: 'codex' }, 10000);
  assert(!hub.finishQuestion(hub.pending.get(approval.id), { text: 'yes' }));
  assert(hub.resolveFromMenu(approval.id, 'deny'));
  assert.equal((await approval.promise).decision, 'deny');
  assert.equal(hub.desktop.notes.size, 0);
});

test('the Mac daemon keeps full local details private, reloads history, and delivers only to the recorded Codex thread',
  { skip: process.platform !== 'darwin', timeout: 20000 }, async t => {
  const { home } = fixture(t);
  const server = net.createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const httpPort = server.address().port;
  server.close();
  await once(server, 'close');
  const config = path.join(home, 'config.json');
  fs.writeFileSync(config, JSON.stringify({ httpPort, usb: { enabled: false }, bluetooth: { enabled: false },
    preventIdleSleep: false, unrelatedSetting: 'preserved' }));
  const host = require.resolve('../agentreminder');
  const env = { ...process.env, AGENTREMINDER_HOME: home, HOME: home, CODEX_HOME: home };
  const fixtureCli = path.join(home, 'fixture-cli');
  const preload = path.join(home, 'fixture.cjs');
  const trace = path.join(home, 'fixture-turns');
  const thread = { id: randomUUID(), model: 'text-only', turns: [{ id: randomUUID(), status: 'completed' }] };
  // Select a fake executable only inside the isolated test daemon. No real chat or model is contacted.
  fs.writeFileSync(fixtureCli, [
    '#!' + process.execPath,
    'const thread = ' + JSON.stringify(thread) + ';',
    'const emit = obj => console.log(JSON.stringify(obj));',
    "require('node:readline').createInterface({input:process.stdin}).on('line', line => {",
    '  const {id,method,params} = JSON.parse(line);',
    '  require("node:fs").appendFileSync(' + JSON.stringify(trace) + ',line+"\\n");',
    '  if (!id) return;',
    '  if (method === "initialize") return emit({id,result:{}});',
    '  if (method === "thread/read" || method === "thread/resume") return emit({id,result:{thread,model:thread.model}});',
    '  if (method !== "turn/start") process.exit(2);',
    '  emit({id,result:{turn:{id:"sent"}}});',
    '  emit({method:"turn/completed",params:{threadId:thread.id,turn:{id:"sent",status:"completed"}}});',
    '});',
  ].join('\n'), { mode: 0o700 });
  fs.writeFileSync(preload, [
    'const voice = require(' + JSON.stringify(require.resolve('../codex-voice')) + ');',
    'voice.VoiceReplies = class extends voice.VoiceReplies {',
    '  constructor(hub) { super(hub, (id, data, valid, ack) => voice.submit(id, data, valid, ack, ' + JSON.stringify(fixtureCli) + ')); }',
    '};',
  ].join('\n'));
  let child, headers;
  t.after(() => child?.kill());
  const request = (route, data, auth = headers) => fetch('http://127.0.0.1:' + httpPort + route, {
    headers: auth, signal: AbortSignal.timeout(5000),
    ...(data === undefined ? {} : { method: 'POST', body: JSON.stringify(data) }),
  });
  const get = async (route = '/inbox/history') => (await request(route)).json();
  async function start() {
    child = spawn(process.execPath, ['--require', preload, host, 'daemon'], { env, stdio: 'ignore' });
    for (let i = 0; i < 100; i++) {
      if ((await get('/status').catch(() => null))?.pid === child.pid) {
        headers = { 'X-AgentReminder-Setup': fs.readFileSync(path.join(home, 'menu-setup.token'), 'utf8').trim(),
          'X-AgentReminder-Menu-Pid': String(process.pid) };
        return;
      }
      await delay(20);
    }
    assert.fail('daemon unavailable');
  }
  const legacy = { ...completion, ts: Date.now() - 2 * day, id: randomUUID(), sessionId: randomUUID(),
    unread: true, canReply: true, detail: 'legacy' };
  fs.writeFileSync(path.join(home, 'inbox-upgrade.json'), JSON.stringify([legacy]));
  await start();
  assert.equal((await get('/status')).desktopInboxVersion, 5);
  assert((await get('/inbox')).desktopInbox.batchActions);
  assert((await get('/inbox')).desktopInbox.itemActions);
  assert.equal((await get('/inbox')).desktopInbox.days, 30);
  assert.deepEqual((await get('/inbox')).desktopInbox.retentionOptions, periods);
  assert.equal((await get()).notifications[0].canReply, false);
  for (const route of ['/inbox/history', '/inbox/history/item', '/inbox/history/clear', '/inbox/retention', '/inbox/answer', '/inbox/reply', '/inbox/question']) {
    const data = route === '/inbox/history' ? undefined : {};
    assert.equal((await request(route, data, {})).status, 403);
    assert.equal((await request(route, data, { ...headers, Origin: 'https://example.test' })).status, 403);
  }
  assert.equal((await request('/inbox/question', { info: { agent: 'codex', questionText: true,
    questionVoice: true, question: 'No recordings', questionOptions: [] } })).status, 400);
  const edit = async (id, action) => (await request('/inbox/history/item', { id, action })).json();
  for (const invalid of [{ id: [legacy.id], action: 'delete' }, { id: legacy.id, action: 'clear' },
                         { id: '../config', action: 'delete' }, { action: 'read' },
                         { id: legacy.id, ids: [legacy.id], action: 'delete' },
                         { ids: [], action: 'delete' }, { ids: [legacy.id, null], action: 'read' },
                         { ids: [legacy.id, legacy.id], action: 'delete' },
                         { ids: Array.from({length: 501}, () => randomUUID()), action: 'unread' }]) {
    assert.equal((await request('/inbox/history/item', invalid)).status, 400);
  }
  assert.deepEqual(await edit(randomUUID(), 'delete'), { ok: false });
  assert.deepEqual(await edit(legacy.id, 'read'), { ok: true });
  assert.equal((await get('/inbox')).unread, 0);
  assert.deepEqual(await edit(legacy.id, 'unread'), { ok: true });
  assert.equal((await get('/inbox')).unread, 1);
  assert((await get()).notifications[0].unread);
  await request('/inbox/test', { lang: 'en' });
  const prior = (await get()).notifications[0];
  await request('/inbox/test', { lang: 'en' });
  const latest = (await get()).notifications[0];
  const batch = async (ids, action) => (await request('/inbox/history/item', { ids, action })).json();
  assert.deepEqual(await batch([prior.id, randomUUID()], 'delete'), { ok: false });
  assert.deepEqual(await batch([prior.id, latest.id], 'read'), { ok: true });
  assert.deepEqual((await get()).notifications.filter(n => n.unread).map(n => n.id), [legacy.id]);
  assert.deepEqual(await batch([prior.id, latest.id], 'unread'), { ok: true });
  assert((await get()).notifications.every(n => n.unread));
  assert.deepEqual(await edit(prior.id, 'delete'), { ok: true });
  assert.deepEqual((await get()).notifications.map(n => n.id), [latest.id, legacy.id]);
  await request('/inbox/test', { lang: 'en' });
  const newest = (await get()).notifications[0];
  assert.deepEqual(await batch([latest.id, newest.id], 'delete'), { ok: true });
  assert.deepEqual(await edit(latest.id, 'delete'), { ok: false });
  assert.deepEqual((await get()).notifications.map(n => n.id), [legacy.id]);
  for (const days of [2.5, -1, 8, 91, '2', '30']) assert.equal((await request('/inbox/retention', { days })).status, 400);
  assert.equal((await request('/inbox/retention', { days: 1 })).status, 200);
  assert.equal((await get()).notifications.length, 0);
  for (const days of [7, 14, 30, 60, 90]) {
    assert.equal((await request('/inbox/retention', { days })).status, 200);
    assert.equal((await get('/inbox')).desktopInbox.days, days);
    assert.equal(JSON.parse(fs.readFileSync(config)).notificationRetentionDays, days);
  }
  assert.equal(JSON.parse(fs.readFileSync(config)).unrelatedSetting, 'preserved');
  async function sendHook(event, input) {
    const hook = spawn(process.execPath, [host, 'hook', '--agent', 'codex', '--event', event], { env, stdio: ['pipe','ignore','inherit'] });
    const bytes = Buffer.from(JSON.stringify({ thread_id: thread.id, conversation_title: 'Inbox', cwd: '/project', ...input }));
    // Hand a multibyte character to the host in separate writes.
    const split = bytes.indexOf('🔔');
    if (split >= 0) {
      hook.stdin.write(bytes.subarray(0, split + 1));
      await delay(120);
    }
    hook.stdin.end(bytes.subarray(split + 1));
    assert.equal((await once(hook, 'close'))[0], 0);
  }
  const full = '记录'.repeat(450) + ' 🔔 local detail';
  await sendHook('stop', { last_assistant_message: full });
  const card = (await get()).notifications[0];
  assert.equal(card.detail, full);
  assert(card.canReply);
  assert(!card.sessionId);
  const unauthenticated = await (await request('/inbox', undefined, {})).json();
  assert(!unauthenticated.desktopInbox);
  assert.equal(unauthenticated.notifications[0].detail.length, 400);
  assert(!JSON.stringify(unauthenticated).includes('local detail'));
  await request('/notify', { info: { ...completion, sessionId: randomUUID(), canReply: true }, desktopDetail: full }, {});
  assert.equal((await get()).notifications[0].canReply, false);
  const pending = request('/interaction', { info: { agent: 'codex', questionText: true,
    title: 'Question', question: 'Select one', questionOptions: ['A', 'B', 'C'] } });
  let question;
  for (let i = 0; i < 50 && !question; i++) {
    question = (await get('/inbox')).approvals[0];
    if (!question) await delay(10);
  }
  assert.deepEqual(question.questionOptions, ['A', 'B', 'C']);
  assert(question.canReply);
  assert.deepEqual(await edit(question.id, 'delete'), { ok: false });
  assert.deepEqual(await edit(question.id, 'unread'), { ok: false });
  assert.equal((await request('/inbox/answer', { id: question.id, index: 0, text: 'ambiguous' })).status, 400);
  assert.equal((await request('/inbox/answer', { id: question.id, text: ' ' })).status, 400);
  const answer = { id: question.id, text: '我的回答' };
  assert.deepEqual(await (await request('/inbox/answer', answer)).json(), { ok: true });
  assert.deepEqual(await (await pending).json(), { text: answer.text });
  assert.deepEqual(await (await request('/inbox/answer', answer)).json(), { ok: false });
  await request('/inbox/read', { ids: [card.id] });
  const exit = once(child, 'exit');
  child.kill();
  await exit;
  await start();
  assert.equal((await get('/inbox')).desktopInbox.days, 90);
  await request('/inbox/clear', { notifications: [card.id] }, {});
  assert.equal((await get()).notifications.find(n => n.id === card.id).unread, false);
  const reply = { id: card.id, threadId: randomUUID(), attempt: attempt(), text: 'only this reply\n只发这一条' };
  assert.deepEqual(await (await request('/inbox/reply', reply)).json(), { status: 'sent' });
  assert.deepEqual(await (await request('/inbox/reply', reply)).json(), { status: 'unknown' });
  const log = fs.readFileSync(trace, 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(log.map(m => m.method), ['initialize', 'initialized', 'thread/read', 'thread/resume', 'turn/start']);
  assert(log.slice(2).every(m => m.params.threadId === thread.id));
  assert.equal(log[3].params.sandbox, 'read-only');
  assert.equal(log[3].params.approvalPolicy, 'never');
  assert.deepEqual(log[4].params.input, [{ type: 'text', text: reply.text, text_elements: [] }]);
  assert(!fs.readFileSync(path.join(home, 'daemon.log'), 'utf8').includes('only this reply'));
  const archive = await get();
  assert.equal(archive.notifications.length, 2);
  assert(!JSON.stringify(archive).includes('only this reply'));
  assert.deepEqual(await (await request('/inbox/history/clear', { revision: archive.revision })).json(), { ok: true });
  assert.equal((await get()).notifications.length, 0);
  await sendHook('notification', { notification_type: 'idle_prompt', message: full });
  const idle = (await get()).notifications[0];
  assert.equal(idle.detail, full);
  assert.equal(idle.canReply, false);
  assert.equal((await get('/inbox')).notifications[0].detail.length, 400);
  await sendHook('notification', { notification_type: 'elicitation_url_dialog', message: 'private verification URL'.repeat(50) });
  assert(!JSON.stringify(await get()).includes('private verification'));
  await sendHook('stop', { last_assistant_message: 'x'.repeat(15998) + '🔔' + 'tail' });
  assert.equal((await get()).notifications[0].detail, 'x'.repeat(15998) + '…');
  // A long operation is visible in the authenticated view and never archived.
  const operation = 'sample command '.repeat(70);
  const approval = request('/approval', { info: { agent: 'codex', title: 'Confirm', reason: 'Check operation', detail: operation } });
  let action;
  for (let i = 0; i < 50 && !action; i++) {
    action = (await get('/inbox')).approvals[0];
    if (!action) await delay(10);
  }
  assert.equal(action.operation, operation);
  assert.equal((await (await request('/inbox', undefined, {})).json()).approvals[0].operation.length, 500);
  await request('/inbox/decision', { id: action.id, decision: 'skip' });
  assert.equal((await (await approval).json()).decision, null);
  assert(!JSON.stringify(await get()).includes('sample command'));
});
