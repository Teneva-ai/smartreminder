'use strict';

// Exercise the actual page handlers without a browser, a session token or an ESP.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

async function page(rotated = false) {
  let draws = 0;
  const calls = [], nodes = {};
  const get = id => nodes[id] ||= {style: {setProperty() {}}, replaceChildren() {}};
  const screen = Object.assign(get('screen'), {
    naturalWidth: 480, naturalHeight: 480, decode: async () => { draws++; }, setPointerCapture() {},
    classList: {contains: () => rotated}, getBoundingClientRect: () => ({left: 0, top: 0, width: 480, height: 480})
  });
  const state = {board: 'wave', backend: 'sim-hci', synced: true, view: '1/1/id', frame: 1,
    host: {}, events: [], size: [480, 480], controls: [[20,16,160,102], [170,16,310,102], [320,16,460,102]]};
  const context = vm.createContext({
    document: {getElementById: get, querySelector: get, querySelectorAll: () => []},
    location: {hash: '#fixture'}, history: {replaceState() {}}, sessionStorage: {setItem() {}},
    URL: {createObjectURL() {return 'blob:fixture';}, revokeObjectURL() {}}, setInterval() {},
    performance: {now: () => 0},
    fetch: async (path, options) => {
      if (path === '/action') calls.push(JSON.parse(options.body));
      return {ok: true, blob: () => ({}), json: () => path === '/state' ? state : {result: {}}};
    }
  });
  await vm.runInContext(fs.readFileSync(__dirname + '/view.js', 'utf8'), context);
  function pointer(type, x, y, timeStamp = 0, extra = {}) {
    screen['onpointer' + type]({isPrimary: true, pointerId: 1, button: 0, clientX: x, clientY: y, timeStamp, ...extra});
  }
  return {calls, pointer, state, get, draws: () => draws, update: () => vm.runInContext('update()', context)};
}

test('the streaming viewer distinguishes physical BLE and simulator controls', async () => {
  const {state, get, update} = await page();
  for (const physical of [true, false]) {
    state.backend = physical ? 'serial-ble' : 'stream-ble';
    state.ble = true;
    await update();
    assert.equal(get('[data-op="ble"]').textContent, physical ? 'Use physical BLE' : 'Use virtual BLE');
    assert.equal(get('timeline').hidden, physical);
    assert.equal(get('[data-op="fresh"]').hidden, physical);
    assert.equal(get('[data-op="sync"]').hidden, false);
    assert.match(get('mode').textContent, physical ? /CoreBluetooth/ : /S3 stack assist/);
  }
});

test('leaving Allow by seven pixels cancels, including a return to the same key', async () => {
  const {pointer, calls} = await page();
  pointer('down', 306, 56);
  pointer('up', 313, 56, 180);
  pointer('down', 240, 56);
  pointer('move', 240, 56, 100, {getCoalescedEvents: () => [{clientX: 90, clientY: 56}]});
  pointer('up', 240, 56, 180);
  pointer('down', 240, 56);
  pointer('move', 240, 102, 100);
  pointer('up', 240, 56, 180);
  assert.deepEqual(calls, []);
});

test('a cancelled pointer or a changed request cannot approve a new card', async () => {
  const {pointer, calls, state, update} = await page();
  pointer('down', 240, 56);
  pointer('cancel', 240, 56);
  pointer('up', 240, 56, 180);
  pointer('down', 240, 56);
  state.view = '1/2/other';
  await update();
  pointer('up', 240, 56, 180);
  assert.deepEqual(calls, []);
});

test('a moving idle title redraws without dropping a held control', async () => {
  const {pointer, calls, state, draws, update} = await page();
  state.backend = 'serial';
  assert.equal(draws(), 1);
  state.frame++;
  await update();
  assert.equal(draws(), 2);
  pointer('down', 240, 56);
  state.frame++;
  await update();
  assert.equal(draws(), 2);
  pointer('up', 240, 56, 900);
  assert.deepEqual(calls, [{op: 'hold', x: 240, y: 56, view: '1/1/id', ms: 900}]);
});

test('rotated tap, 500 ms hold and body swipe use native coordinates', async () => {
  for (const [from, to, ms, expected] of [
    [[423, 240], [423, 240], 180, {op: 'tap', x: 240, y: 56}],
    [[423, 240], [423, 250], 500, {op: 'hold', x: 240, y: 56, ms: 650}],
    [[100, 200], [300, 200], 440, {op: 'swipe', x: 200, y: 379, x2: 200, y2: 179, ms: 440}]
  ]) {
    const {pointer, calls} = await page(true);
    pointer('down', ...from);
    pointer('up', ...to, ms);
    assert.deepEqual(calls, [{...expected, view: '1/1/id'}]);
  }
});
