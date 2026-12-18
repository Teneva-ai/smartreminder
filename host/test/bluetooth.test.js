'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: pause } = require('node:timers/promises');
const { Session, cipherStream, frame, retryDelay } = require('../bluetooth');
process.env.AGENTREMINDER_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'agentreminder-ble-'));
const { Hub, Link } = require('../agentreminder');

const id = 'A0123456789F';
const key = 'aa'.repeat(32);

test('BLE retries a lost session on the next tick but backs off failed launches and handshakes', () => {
  for (const state of ['disconnected', 'helper-failed', 'bluetooth-off', 'write-failed', 'read-failed']) {
    assert.equal(retryDelay(state, true), 0);
  }
  assert.equal(retryDelay('helper-failed', undefined), 15000);
  assert.equal(retryDelay('disconnected', false, true), 12000);
  assert.equal(retryDelay('disconnected', true, true), 0);
  assert.equal(retryDelay('helper-failed', false), 15000);
  for (const state of ['authentication-failed', 'authentication-timeout', 'gatt-timeout', 'disconnected']) {
    assert.equal(retryDelay(state, false), 1000);
  }
  for (const state of ['bluetooth-permission', 'bluetooth-unavailable']) {
    assert.equal(retryDelay(state, true), 15000);
    assert.equal(retryDelay(state, false), 15000);
  }
});

test('BLE framing handles split messages; fresh directional keys reject replay and tampering', () => {
  const written = [], received = [];
  const session = new Session(key, bytes => written.push(bytes), () => session.send('{"t":"hello"}\n'),
    bytes => received.push(bytes.toString()));
  session.start();
  const hostNonce = written[0].subarray(2);
  const deviceNonce = Buffer.alloc(16, 1);
  const outgoing = cipherStream(Buffer.from(key, 'hex'), 'c2d', hostNonce, deviceNonce);
  const incoming = cipherStream(Buffer.from(key, 'hex'), 'd2c', hostNonce, deviceNonce);
  const answer = '{"title":"蓝牙审批"}\n';
  const ciphertext = incoming.seal(Buffer.from(answer));
  for (const byte of Buffer.concat([frame(deviceNonce), frame(ciphertext)])) session.feed(Buffer.from([byte]));
  assert.deepEqual(received, [answer]);
  assert.equal(outgoing.open(written[1].subarray(2)).toString(), '{"t":"hello"}\n');
  assert.throws(() => session.feed(frame(ciphertext)));
  const otherSession = cipherStream(Buffer.from(key, 'hex'), 'd2c', hostNonce, Buffer.alloc(16, 2));
  assert.throws(() => otherSession.open(ciphertext));
  const wrongHost = cipherStream(Buffer.alloc(32, 0), 'd2c', hostNonce, deviceNonce);
  assert.throws(() => wrongHost.open(ciphertext));
  const tampered = Buffer.from(ciphertext);
  tampered[0] ^= 1;
  const matchingSession = cipherStream(Buffer.from(key, 'hex'), 'd2c', hostNonce, deviceNonce);
  assert.throws(() => matchingSession.open(tampered));
});

test('USB confirmation enrolls only the selected board; its BLE link owns pending approvals after unplug', async t => {
  const cfg = { usb: { pairedDeviceId: id } };
  const hub = new Hub(cfg);
  const make = (kind, deviceId, pairedId) => {
    const sent = [];
    const link = new Link(kind, deviceId, line => sent.push(JSON.parse(line)), () => {}, hub);
    link.pairedDeviceId = pairedId;
    hub.add(link);
    t.after(() => link.close());
    hub.onMessage(link, { t: 'hello', app: 'agentreminder', id: deviceId });
    return { link, sent };
  };
  const usb = make('usb', id);
  const ble = make('ble', id, id);
  const impostor = make('ble', 'AABBCCDDEEFF', id);
  const pairing = hub.requestApproval({ title: '配对这台电脑' }, 1000, usb.link, key);
  assert.equal(usb.sent.at(-1).key, key);
  assert(ble.sent.every(message => !('key' in message)));
  hub.onMessage(ble.link, { t: 'decision', id: pairing.id, decision: 'allow', ble_paired: true });
  assert(hub.pending.has(pairing.id));
  hub.onMessage(usb.link, { t: 'decision', id: pairing.id, decision: 'allow', ble_paired: true });
  assert.equal((await pairing.promise).bluetoothPaired, true);
  assert(impostor.link.closed);

  const request = hub.requestApproval({ title: '确认审批' }, 1000);
  assert.equal(usb.sent.at(-1).id, request.id);
  assert.equal(ble.sent.at(-1).id, request.id);
  usb.link.close();
  assert(hub.pending.has(request.id));
  hub.onMessage(ble.link, { t: 'decision', id: request.id, decision: 'deny' });
  assert.equal((await request.promise).decision, 'deny');
  assert.equal(hub.notify({ title: '任务完成', kind: 'done' }), 1);
  assert.equal(ble.sent.at(-1).t, 'notify');
});

test('card times survive approval replay and notifications in the same millisecond have a stable order', async t => {
  const hub = new Hub({ usb: { pairedDeviceId: id } });
  const connect = kind => {
    const sent = [];
    const link = new Link(kind, id, line => sent.push(JSON.parse(line)), () => {}, hub);
    link.pairedDeviceId = kind === 'ble' ? id : undefined;
    t.after(() => link.close());
    hub.add(link);
    hub.onMessage(link, { t: 'hello', app: 'agentreminder', id, interaction: true });
    return sent;
  };
  const start = new Date(2026, 0, 2, 3, 4).getTime();
  let now = start;
  t.mock.method(Date, 'now', () => now);
  const usb = connect('usb');
  const question = hub.requestApproval({ title: '等待回答', interaction: true, choices: ['一', '二'] }, 300000);
  t.after(() => hub.cancel(question.id, 'test cleanup'));
  assert.equal(usb.at(-1).receivedTime, '01-02 03:04');
  now += 60000;
  const ble = connect('ble');
  assert.equal(ble.at(-1).id, question.id);
  assert.equal(ble.at(-1).ts, start);
  assert.equal(ble.at(-1).receivedTime, usb.at(-1).receivedTime);

  hub.notify({ kind: 'done', title: '第一次完成' });
  hub.notify({ kind: 'done', title: '第二次完成' });
  const [first, second] = ble.slice(-2);
  assert.deepEqual(usb.slice(-2), [first, second]);
  assert.equal(first.ts, second.ts);
  assert.equal(second.receivedTime, '01-02 03:05');
  assert(second.sequence > first.sequence);
});

test('a reconnecting BLE board receives outstanding approvals and the latest unread notifications', async t => {
  const hub = new Hub({ pairedDevices: [{ id, key }] }, undefined, () => true);
  const hello = { t: 'hello', app: 'agentreminder', id, interaction: true, notificationDismissals: true };
  const connect = (deviceId = id) => {
    const messages = [];
    const link = new Link('ble', deviceId, line => messages.push(JSON.parse(line)), () => {}, hub);
    link.pairedDeviceId = id;
    hub.add(link);
    t.after(() => link.close());
    hub.onMessage(link, { ...hello, id: deviceId });
    return { link, messages };
  };
  connect().link.close();
  const pending = hub.requestApproval({ title: '待审批' }, 10000);
  t.after(() => hub.cancel(pending.id, 'test cleanup'));
  const resolved = hub.requestApproval({ title: '已处理' }, 10000);
  hub.resolveFromMenu(resolved.id, 'allow');
  const finished = hub.notificationCard({ kind: 'done', title: '旧进展', sessionId: 'chat' });
  const updated = hub.notificationCard({ kind: 'done', title: '最新进展', sessionId: 'chat' });
  const read = hub.notificationCard({ kind: 'done', title: '已读', sessionId: 'read' });
  const cleared = hub.notificationCard({ kind: 'done', title: '已清除', sessionId: 'cleared' });
  const boardCleared = hub.notificationCard({ kind: 'done', title: '设备断线时清除', sessionId: 'offline-clear' });
  const input = hub.notificationCard({ kind: 'input', title: '等待回答', detail: '输入', reason: '请回到原 Agent 完成' });
  for (const note of [finished, updated, read, cleared, boardCleared, input]) {
    assert.equal(hub.notify(note, note), 0);
  }
  hub.notifications.get(read.id).unread = false;
  hub.dismissNotifications([cleared.id]);

  const outsider = connect('F01102030405');
  assert(outsider.link.closed);
  assert(!outsider.messages.some(message => ['notify', 'approval'].includes(message.t)));
  const reconnected = connect();
  hub.onMessage(reconnected.link, hello);
  hub.onMessage(reconnected.link, { t: 'dismiss', ids: [boardCleared.id] });
  assert.deepEqual(reconnected.messages.filter(message => message.t === 'approval').map(message => message.id), [pending.id]);
  assert(reconnected.messages.some(message => message.t === 'dismiss' && message.ids.includes(cleared.id)));
  for (let i = 0; i < 40 && !reconnected.messages.some(message => message.id === input.id); i++) await pause(25);
  const notes = reconnected.messages.filter(message => message.t === 'notify');
  assert.deepEqual(notes.map(message => message.id), [updated.id, input.id]);
  assert.equal(notes[0].receivedTime, updated.receivedTime);
  assert.equal(notes[0].sequence, updated.sequence);
  assert.equal(notes[1].reason, input.reason);
});

test('a legacy USB enrollment and a second BLE enrollment share cards and settle an approval once', async t => {
  const secondId = 'B0123456789F';
  const outsiderId = 'C0123456789F';
  const hub = new Hub({
    usb: { pairedDeviceId: id },
    bluetooth: { key },
    pairedDevices: [{ id: secondId, key: 'bb'.repeat(32) }],
  });
  const connect = (kind, deviceId) => {
    const messages = [];
    const link = new Link(kind, deviceId, json => messages.push(JSON.parse(json)), () => {}, hub);
    if (kind === 'ble') link.pairedDeviceId = deviceId;
    hub.add(link);
    t.after(() => link.close());
    hub.onMessage(link, { t: 'hello', app: 'agentreminder', id: deviceId, interaction: true });
    return { link, messages };
  };
  const first = connect('usb', id);
  const second = connect('ble', secondId);
  const outsider = connect('usb', outsiderId);
  const request = hub.requestApproval({ title: '确认操作', interaction: true, choices: ['一', '二'] }, 1000);
  assert.equal(first.messages.at(-1).id, request.id);
  assert.deepEqual(first.messages.at(-1), second.messages.at(-1));
  assert(!outsider.messages.some(m => m.id === request.id));
  hub.onMessage(outsider.link, { t: 'decision', id: request.id, decision: 'allow' });
  assert(hub.pending.has(request.id));
  hub.onMessage(second.link, { t: 'decision', id: request.id, decision: 'deny' });
  hub.onMessage(first.link, { t: 'decision', id: request.id, decision: 'allow' });
  assert.equal((await request.promise).decision, 'deny');
  for (const { messages } of [first, second]) {
    assert.equal(messages.filter(m => m.t === 'resolved' && m.id === request.id).length, 1);
  }
  assert.equal(hub.notify({ title: '完成', kind: 'done' }), 2);
  assert.deepEqual(first.messages.at(-1), second.messages.at(-1));
  assert(!outsider.messages.some(m => m.t === 'notify'));
});

test('paired Passport restores the ten latest groups silently and syncs reads without dismissing cards', async t => {
  const hub = new Hub({ pairedDevices: [{ id, key }] });
  const cards = [];
  for (let i = 0; i < 12; i++) {
    const card = hub.notificationCard({ sessionId: 'thread-' + i, kind: 'done', title: 'item-' + i });
    card.ts = 500;
    cards.push(card);
    hub.notify(card, card);
  }
  const connect = (kind, history) => {
    const messages = [];
    const link = new Link(kind, id, line => messages.push(JSON.parse(line)), () => {}, hub);
    if (kind === 'ble') link.pairedDeviceId = id;
    hub.add(link);
    t.after(() => link.close());
    hub.onMessage(link, { t: 'hello', app: 'agentreminder', id, board: 'folotoy-passport',
      wifi: 1, notificationHistory: history });
    return { link, messages };
  };
  const read = { t: 'read', ids: [cards[4].id, cards[4].id, 'invalid'] };
  const usb = connect('usb', 10);
  hub.onMessage(usb.link, read);
  assert.equal(hub.notifications.get(cards[4].id).unread, true);
  assert(!usb.messages.some(m => m.t === 'notify'));
  usb.link.close();
  const old = connect('ble', undefined);
  hub.onMessage(old.link, read);
  assert.equal(hub.notifications.get(cards[4].id).unread, true);
  old.link.close();
  hub.markNotificationsRead([cards[3].id]);
  const board = connect('ble', 10);
  hub.onMessage(board.link, read);
  hub.onMessage(board.link, read);
  assert.equal(hub.notifications.size, 12);
  assert.equal(hub.dismissedNotifications.size, 0);
  assert.equal(hub.notifications.get(cards[4].id).unread, false);
  assert.deepEqual(board.messages.filter(m => m.t === 'read'), [{ t: 'read', ids: [cards[4].id] }]);
  for (let i = 0; i < 100 && !board.messages.some(m => m.id === cards[2].id); ++i) await pause(25);
  const notices = board.messages.filter(m => m.t === 'notify');
  assert.deepEqual(notices.map(m => m.id), cards.slice(-10).reverse().map(m => m.id));
  assert(notices.every(m => m.history === true));
  assert.deepEqual(notices.filter(m => !m.unread).map(m => m.id), [cards[4].id, cards[3].id]);
  const replacement = hub.notificationCard({ sessionId: 'thread-4', kind: 'done', title: 'new' });
  hub.notify(replacement, replacement);
  hub.onMessage(board.link, read);
  assert.equal(hub.notifications.get(replacement.id).unread, true);
  assert.equal(board.messages.at(-1).history, undefined);
  assert(!hub.notifications.has(cards[4].id));
  hub.markNotificationsRead([replacement.id]);
  assert.deepEqual(board.messages.at(-1), { t: 'read', ids: [replacement.id] });
});

for (const model of ['folotoy-passport', 'waveshare-amoled-2.16'])
test(model + ' replays ten message IDs in one conversation and reads each independently', async t => {
  const hub = new Hub({ pairedDevices: [{ id, key }] });
  const cards = Array.from({ length: 12 }, (_, i) => ({
    ...hub.notificationCard({ sessionId: 'thread', kind: 'done', title: 'turn-' + i }), ts: 500,
  }));
  // Same timestamp, with a delayed turn and a duplicate delivery.
  for (const card of [...cards.slice(1), cards[0], cards[5]]) hub.notify(card, card);
  assert.deepEqual([...hub.notifications.keys()], [cards[11].id]);
  assert.equal(hub.deviceMessages.size, 10);
  assert.deepEqual(hub.recentNotifications(true).map(n => n.id), [cards[11].id]);
  assert(!hub.deviceMessages.has(cards[0].id));
  assert(!hub.deviceMessages.has(cards[1].id));
  const messages = [];
  const link = new Link('ble', id, line => messages.push(JSON.parse(line)), () => {}, hub);
  link.pairedDeviceId = id;
  hub.add(link);
  t.after(() => link.close());
  hub.onMessage(link, { t: 'hello', app: 'agentreminder', id, board: model,
    notificationDismissals: true, notificationHistory: 10, notificationHistoryById: true });
  for (let i = 0; i < 2; i++) hub.onMessage(link, { t: 'read', ids: [cards[9].id] });
  assert(hub.notifications.get(cards[11].id).unread);
  assert.deepEqual(messages.filter(m => m.t === 'read'), [{ t: 'read', ids: [cards[9].id] }]);
  for (let i = 0; i < 120 && !messages.some(m => m.id === cards[2].id); i++) await pause(25);
  const replay = messages.filter(m => m.t === 'notify');
  assert.deepEqual(replay.map(m => m.id), cards.slice(-10).reverse().map(n => n.id));
  assert(replay.every(m => m.history && m.sessionId === 'thread'));
  assert.deepEqual(replay.filter(m => !m.unread).map(m => m.id), [cards[9].id]);
  hub.markNotificationsRead([cards[11].id]);
  assert.equal(hub.deviceMessages.get(cards[11].id).unread, false);
  hub.dismissNotifications([cards[4].id]);
  assert.equal(hub.deviceMessages.size, 9);
  assert(hub.notifications.has(cards[11].id));
  hub.clearInboxNotifications([cards[11].id]);
  assert.equal(hub.deviceMessages.size, 0);
  assert.equal(hub.notifications.size, 0);
});
