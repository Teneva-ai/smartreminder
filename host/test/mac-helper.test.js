'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter, once } = require('node:events');
const { PassThrough } = require('node:stream');
const { available, MacHelper, createSleepPrevention } = require('../mac-helper');
const { startBluetooth, frame, cipherStream } = require('../bluetooth');

function fixture() {
  const children = [];
  const helper = new MacHelper(() => {
    const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(),
      exitCode: null, messages: [], kill() { this.killed = true; } });
    child.stdin.on('data', data => child.messages.push(JSON.parse(data)));
    child.reply = event => child.stdout.write(JSON.stringify(event) + '\n');
    children.push(child);
    return child;
  });
  return { children, helper };
}

test('Passport and Waveshare share one helper with independent BLE links, power and retries', t => {
  const { children, helper } = fixture();
  const devices = new Map();
  const live = new Map();
  const hub = { cfg: { bluetooth: { enabled: true } }, wirelessPairings: () => devices,
    add: link => live.set(link.pairedDeviceId, link) };
  class Link {
    constructor(kind, id, write, close) {
      assert.equal(kind, 'ble');
      this.close = close;
      this.id = id;
    }
    feed(bytes) {
      const hello = JSON.parse(bytes);
      assert.equal(hello.id, this.id);
      this.board = hello.board;
      this.ready = true;
    }
  }
  const ble = startBluetooth(hub, Link, () => {}, helper);
  t.after(() => { devices.clear(); ble.tick(); });
  assert.equal(children.length, 0);
  const passport = { id: '001122334455', key: 'aa'.repeat(32), board: 'folotoy-passport' };
  const waveshare = { id: '66778899AABB', key: 'bb'.repeat(32), board: 'waveshare-amoled-2.16' };
  for (const device of [passport, waveshare]) devices.set(device.id, device);
  ble.tick();
  assert.equal(children.length, 1);
  const child = children[0];
  const [first, second] = child.messages;
  assert.deepEqual([first.id, second.id], [passport.id, waveshare.id]);
  assert.notEqual(first.channel, second.channel);
  const data = (channel, bytes) => child.reply({ channel, data: bytes.toString('base64') });
  function hello({ channel }, { id, key, board }) {
    child.reply({ channel, status: 'ready' });
    const host = Buffer.from(child.messages.at(-1).data, 'base64').subarray(2);
    const device = Buffer.alloc(16, channel);
    const writer = cipherStream(Buffer.from(key, 'hex'), 'd2c', host, device);
    data(channel, frame(device));
    const packet = frame(writer.seal(Buffer.from(JSON.stringify({ t: 'hello', id, board }) + '\n')));
    data(channel, packet.subarray(0, 3));
    data(channel, packet.subarray(3));
    assert.equal(live.get(id).board, board);
  }
  hello(second, waveshare);
  hello(first, passport);
  assert.deepEqual(ble.states().map(x => x.state), ['connected', 'connected']);
  child.reply({ channel: first.channel, status: 'disconnected', closed: true });
  assert.deepEqual(ble.states().map(x => x.state), ['disconnected', 'connected']);
  ble.tick();
  const replacement = child.messages.at(-1);
  assert.equal(replacement.id, passport.id);
  assert.notEqual(replacement.channel, first.channel);
  child.reply({ channel: first.channel, status: 'bluetooth-off', closed: true });
  hello(replacement, passport);
  assert.equal(children.length, 1);
  devices.delete(waveshare.id);
  ble.tick();
  assert.equal(child.messages.at(-1).channel, second.channel);
  assert.deepEqual(ble.states(), [{ id: passport.id, state: 'connected' }]);
  assert(!child.stdin.writableEnded);
  devices.clear();
  ble.tick();
  assert(child.stdin.writableEnded);
});

test('one native failure closes all its channels once and a later operation can recover', async () => {
  const { children, helper } = fixture();
  const events = [];
  const link = helper.connect('001122334455', event => events.push(event));
  helper.connect('66778899AABB', event => events.push(event));
  const awake = helper.setPower(true);
  const child = children[0];
  child.emit('error', Error('fixture failure'));
  child.emit('close', 1);
  assert.equal(await awake, false);
  assert.deepEqual(events.map(x => x.status), ['helper-failed', 'helper-failed']);
  link.close();
  const recovery = helper.setPower(true);
  const next = children[1];
  const { channel } = next.messages[0];
  child.reply({ channel, status: 'awake' });
  assert(!helper.awake);
  next.reply({ channel, status: 'awake' });
  assert.equal(await recovery, true);
  const idle = helper.setPower(false);
  next.reply({ channel: next.messages[1].channel, status: 'idle' });
  assert.equal(await idle, false);
  assert(next.stdin.writableEnded);
});

test('power toggles do not disconnect a live board or start a second helper', async () => {
  const { children, helper } = fixture();
  const enabled = helper.setPower(true);
  const child = children[0];
  const request = child.messages[0];
  const link = helper.connect('001122334455', () => {});
  child.reply({ channel: request.channel, status: 'awake' });
  assert(await enabled);
  const off = helper.setPower(false);
  const stop = child.messages.at(-1);
  const on = helper.setPower(true);
  const start = child.messages.at(-1);
  child.reply({ channel: stop.channel, status: 'idle' });
  child.reply({ channel: start.channel, status: 'awake' });
  assert(!await off);
  assert(await on);
  const idle = helper.setPower(false);
  child.reply({ channel: child.messages.at(-1).channel, status: 'idle' });
  await idle;
  assert(!child.stdin.writableEnded);
  assert.equal(children.length, 1);
  link.close();
  assert(child.stdin.writableEnded);
});

test('the signed Mac helper releases idle sleep and exits without opening a Bluetooth controller',
  { skip: process.platform !== 'darwin', timeout: 8000 }, async t => {
    assert(available());
    const helper = new MacHelper();
    const sleep = createSleepPrevention(helper, () => {});
    t.after(() => sleep.setEnabled(false));
    await sleep.setEnabled(true);
    const child = helper.child;
    assert(child?.pid && helper.awake);
    assert(sleep.status().active);
    const closed = once(child, 'close');
    const event = await new Promise(resolve => helper.connect('invalid', resolve));
    assert.equal(event.status, 'invalid-device');
    assert(event.closed && helper.awake);
    assert.equal(helper.child, child);
    await sleep.setEnabled(false);
    assert(!sleep.status().active);
    assert.equal((await closed)[0], 0);
  });
