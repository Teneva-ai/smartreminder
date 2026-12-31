'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createSource, createActivityMonitor } = require('../event-model');
const { eventFor, normalize, createMonitor } = require('../antigravity');

test('one input can close a timer and display a card without turning hints into decisions', () => {
  const source = createSource('antigravity', 'hook', 'installation');
  const context = { host: 'local', sessionId: 'chat', toolId: 'a' };
  const info = { agent: 'antigravity', ...context, kind: 'input', title: 'Review at origin' };
  const [end, notice] = normalize(source, { event: 'posttool', ...context, info, delay: 0 });
  assert.equal(end.v, 1);
  assert.equal(end.type, 'activity');
  assert.equal(end.payload.phase, 'tool.end');
  assert.equal(notice.type, 'notice');
  assert.deepEqual(notice.payload, info);
  assert.notEqual(end.eventId, notice.eventId);
  assert.equal(notice.sequence, end.sequence + 1);
  assert.deepEqual(normalize(source, { event: 'constructor', ...context }), []);
  assert.deepEqual(normalize(source, { event: 'stop', ...context, sessionId: '../chat' }), []);
  const [stop] = normalize(source, { event: 'stop', ...context, info: { ...info, host: 'other' } });
  assert.equal(stop.type, 'activity');
  assert.equal(stop.payload.reminder, undefined);
  const seen = [];
  const monitor = createActivityMonitor(source, e => seen.push(e));
  monitor.receive({ ...notice, v: 2 });
  monitor.receive(source.request(context, 'approval', ['allow', 'deny'], info, 300).request);
  assert.deepEqual(seen, []);
});

test('same session and tool ID can have separate one-shot responders, unknown actions hand off', () => {
  const source = createSource('antigravity', 'hook', 'local');
  const request = () => source.request({ sessionId: 's', toolId: 'cmd' }, 'approval', ['allow', 'deny'], {}, 300);
  const first = request(), second = request();
  assert.notEqual(first.request.eventId, second.request.eventId);
  const closed = second.close('allow', 'verified');
  assert.equal(closed.type, 'close');
  assert.equal(closed.payload.action, 'allow');
  assert.equal(closed.payload.requestRef, second.request.eventId);
  assert.equal(second.close('deny', 'late'), undefined);
  assert.equal(first.close('choose', 'wrong-intent').payload.action, 'handoff');
  assert.equal(first.close('allow', 'late'), undefined);
  for (const intent of ['choice', 'form', 'nativeOnly', 'unknown']) {
    const wrong = source.request({}, intent, ['allow', 'handoff'], {}, 30);
    assert.equal(wrong.close('allow', 'invalid').payload.action, 'handoff');
  }
});

test('an obsolete timer callback cannot erase a newer timer or ring after disable', () => {
  const sent = [], callbacks = [];
  const monitor = createMonitor(note => sent.push(note), run => {
    callbacks.push(run);
    return { unref() {} };
  }, () => {});
  const session = { sessionId: 's', host: 'local' };
  const data = eventFor({ hookEventName: 'PreInvocation', conversationId: 's' }, 'beforemodel',
    session, { notify: { idle: true } }, en => en);
  monitor.receive(data);
  monitor.receive(data);
  callbacks[0]();
  assert.equal(sent.length, 0);
  callbacks[1]();
  callbacks[1]();
  assert.deepEqual(sent, [data.info]);
  monitor.receive(data);
  monitor.clear();
  callbacks[2]();
  assert.equal(sent.length, 1);
});

test('native invocation IDs reject late and repeated starts, expire, and never deduplicate legacy names', () => {
  const source = createSource('antigravity', 'hook', 'installation');
  const timers = new Set(), notices = [];
  const monitor = createActivityMonitor(source, note => notices.push(note.payload), run => {
    const timer = { run, unref() {} };
    timers.add(timer);
    return timer;
  }, timer => timers.delete(timer));
  const send = (phase, id, time, stableToolId = true, host = 'local') => {
    const context = { host, sessionId: 'chat', toolId: id, stableToolId };
    const event = source.activity(context, phase, phase === 'tool.start' && { card: { id }, delay: 15000 });
    monitor.receive({ ...event, receivedAt: time });
  };
  send('tool.end', 'a', 1);
  send('tool.start', 'a', 2);
  assert.equal(timers.size, 0);
  send('tool.start', 'a', 3, true, 'other');
  const [first] = timers;
  send('tool.start', 'a', 4, true, 'other');
  assert.deepEqual([...timers], [first]);
  timers.delete(first);
  first.run();
  send('tool.start', 'a', 5, true, 'other');
  assert.equal(timers.size, 0);
  assert.deepEqual(notices, [{ id: 'a' }]);
  send('tool.start', 'a', 6, false);
  assert.equal(timers.size, 1);
  send('tool.end', 'a', 7);
  assert.equal(timers.size, 0);
  send('tool.start', 'a', 60007);
  assert.equal(timers.size, 1);
  monitor.clear();
  for (let i = 0; i < 4097; i++) send('tool.end', 't' + i, 70000);
  send('tool.start', 't4096', 70001);
  send('tool.start', 't0', 70002);
  assert.equal(timers.size, 1, 'the 4097th edge evicts the oldest entry');
  for (let i = 0; i < 513; i++) send('tool.start', 'new' + i, 70003);
  assert.equal(timers.size, 512);
  send('tool.end', 't0', 70004);
  assert.equal(timers.size, 511, 'capacity drops new speculative work, never an end edge');
  monitor.clear();
  send('tool.start', 't0', 70005);
  assert.equal(timers.size, 1, 'disable clears timers and invocation history');
  send('tool.end', 't0', 70006);
  send('model.start', undefined, 70007);
  send('tool.start', 't0', 70008);
  assert.equal(timers.size, 1, 'a new model invocation may reuse the previous ID');
});
