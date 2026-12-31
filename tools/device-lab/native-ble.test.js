'use strict';

// Exercise retry and filtering without loading a physical radio or real configuration.
const assert = require('node:assert/strict');
const test = require('node:test');
const {bench} = require('./native-ble');

function fixture(t) {
  const callbacks = [], events = [], writes = [];
  const id = '000000007E02';
  const pairs = new Map([[id, {id, key: 'ab'.repeat(32)}]]);
  const hub = {
    cfg: {bluetooth: {enabled: true}}, connectedLinks: () => [], wirelessPairings: () => pairs,
  };
  const helper = {
    available: () => true,
    connect(target, receive) {
      assert.equal(target, id);
      callbacks.push(receive);
      return {close() {}, write(data) { writes.push(data.length); }};
    },
  };
  const timers = [];
  t.mock.method(global, 'setInterval', callback => { timers.push(callback); return {unref() {}}; });
  const control = bench(hub, null, () => {}, event => events.push(event), () => {}, helper);
  t.after(() => control.stop());
  return {hub, helper, control, id, pairs, callbacks, timers, events, writes};
}

test('CoreBluetooth selection requires a single enrolled device and detached USB', t => {
  const {hub, helper, control, pairs, id, callbacks} = fixture(t);
  assert.throws(() => control.start('000000000000'));
  pairs.set('other', {});
  assert.throws(() => control.start(id));
  pairs.delete('other');
  helper.available = () => false;
  assert.throws(() => control.start(id));
  helper.available = () => true;
  hub.connectedLinks = () => ['usb'];
  assert.throws(() => control.start(id));
  assert.equal(callbacks.length, 0);
});

test('the production retry timer owns rescan, and an old controller stays dormant', t => {
  const {control, id, timers, callbacks, events, writes} = fixture(t);
  t.mock.method(Date, 'now', () => 10000);
  control.start(id);
  callbacks[0]({status: 'scanning'});
  callbacks[0]({status: 'connecting'});
  callbacks[0]({status: 'ready'});
  assert.deepEqual(writes, [18]); // Length plus the real Session challenge.
  callbacks[0]({status: 'disconnected', closed: true});
  Date.now.mock.mockImplementation(() => 12000);
  control.start(id);
  assert.equal(callbacks.length, 1);
  assert.equal(timers.length, 1);
  timers[0]();
  assert.equal(callbacks.length, 2);
  assert.equal(events.filter(event => event.controller === 'start').length, 1);
  assert.deepEqual(events.find(event => event.direction === 'out'), {channel: 1, direction: 'out', bytes: 18});
  assert.ok(!JSON.stringify(events).includes(id));
  control.stop();
  timers[0]();
  assert.equal(callbacks.length, 2);
});
