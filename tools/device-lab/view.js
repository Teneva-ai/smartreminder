'use strict';
const el = id => document.getElementById(id);
const screenImage = el('screen');
const token = location.hash.slice(1) || sessionStorage.getItem('lab');
if (token) sessionStorage.setItem('lab', token);
history.replaceState(null, '', '/');
let busy = false, live = false, frame, press, ticking, updating = false, synced = false;
let controls, rendered;
const modes = {
  emu: 'ESP-EMU  /  Simulated hardware', hci: 'ESP-EMU  /  S3 test stack',
  release: 'ESP-EMU  /  Bundled release · USB',
  'sim-hci': 'ESP-EMU  /  S3 virtual idle stacks · direct app boot',
  'stock-hci': 'ESP-EMU  /  Stock S3 HCI probe',
  stream: 'ESP-EMU  /  USB test stream', serial: 'Dedicated USB bench  /  Physical hardware',
  'stream-ble': 'ESP-EMU  /  USB stream + simulated BLE',
  'serial-ble': 'Physical hardware  /  USB stream + CoreBluetooth'
};

function status(text, error = false) {
  el('status').textContent = text;
  el('status').className = error ? 'error' : '';
}
async function api(path, data) {
  const response = await fetch('/' + path, {
    method: data ? 'POST' : 'GET', body: data ? JSON.stringify(data) : undefined,
    headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'}
  });
  if (!response.ok) throw new Error((await response.json()).error);
  return path === 'screen.png' ? response.blob() : response.json();
}
function eventText(e) {
  if (e.category === 'usb-frame') return 'USB frame ' + e.frame + ' · ' + e.encoded + ' B';
  const what = e.category === 'wire' ? [e.transport, e.direction, e.t, e.decision, e.history && 'history'].filter(Boolean).join(' ')
    : e.message || e.error || e.op || e.file || e.state || e.category;
  return (e.ms / 1000).toFixed(2) + '  ' + what;
}
async function update() {
  if (updating) return;
  updating = true;
  try {
    const s = await api('state'), host = s.host;
    if (s.restarting) { frame = press = undefined; synced = false; return; }
    const wave = s.board === 'wave', links = host.connected || [];
    el('board').textContent = (wave ? 'Waveshare AMOLED 2.16' : 'AI Passport') + ' · ' + (host.fw || 'offline');
    const physical = ['serial', 'serial-ble'].includes(s.backend);
    const stream = physical || ['stream', 'stream-ble'].includes(s.backend);
    el('mode').textContent = modes[s.backend] + (wave && s.backend === 'stream-ble' ? ' · S3 stack assist' : '');
    el('rotate').hidden = !wave;
    el('ble-restart').hidden = !s.ble;
    el('rotate').disabled = busy;
    el('timeline').hidden = physical;
    el('live').textContent = live ? 'Pause clock' : 'Run clock';
    document.querySelector('[data-op="fresh"]').hidden = physical;
    document.querySelector('[data-op="sync"]').hidden = !stream;
    document.querySelector('[data-op="ble"]').textContent = s.backend === 'serial-ble' ? 'Use physical BLE' : 'Use virtual BLE';
    synced = s.synced && !s.error;
    screenImage.style.visibility = synced ? 'visible' : 'hidden';
    el('ms').textContent = (s.ms / 1000).toFixed(2) + ' s';
    el('size').textContent = s.size.join(' × ');
    el('path').textContent = 'Evidence  /  ' + s.directory;
    el('hint').textContent = wave ? 'Tap, hold or drag on the touch panel.' + (physical ? '' : ' The clock pauses between actions.')
      : 'Click or hold a key label along the edge. This board has no touchscreen.';
    el('link').textContent = links.join(' + ').toUpperCase() + (host.usbVerified || host.links?.includes('ble')
      ? ' · verified' : links.length ? ' · not paired' : 'Disconnected');
    const notes = host.inbox || [];
    el('inbox').textContent = notes.length + (notes.length === 1 ? ' message · ' : ' messages · ') + notes.filter(n => n.unread).length
      + ' unread · ' + (host.pending || []).length + ' pending';
    const last = host.results?.at(-1);
    el('answer').textContent = last ? last.kind + ' → ' + (last.answer || last.decision || 'skipped') : '';
    const disabled = {pair: host.paired || !links.includes('usb'), usb: s.bleOnly || links.includes('usb'),
      detach: !links.includes('usb'), ble: !s.ble || !host.paired || links.includes('ble'),
      disconnect: !links.includes('ble')};
    for (const b of document.querySelectorAll('[data-op]')) {
      const op = b.dataset.op;
      b.disabled = (b.id === 'ble-restart' && !host.paired) || !!disabled[op] || busy || (!synced && !['fresh', 'sync'].includes(op));
    }
    el('events').replaceChildren(...s.events.filter(e => !['done', 'panel-match'].includes(e.category) && e.op !== 'tick').reverse().map(e => {
      const li = document.createElement('li');
      li.textContent = eventText(e);
      return li;
    }));
    if (synced && (frame !== s.view || (rendered !== s.frame && !press))) {
      if (frame !== s.view) frame = undefined;
      const img = URL.createObjectURL(await api('screen.png'));
      if (screenImage.src) URL.revokeObjectURL(screenImage.src);
      screenImage.style.setProperty('--width', (wave ? 480 : s.size[0] * 1.5) + 'px');
      screenImage.src = img;
      await screenImage.decode();
      controls = s.controls;
      rendered = s.frame;
      frame = s.view;
    }
    if (!busy && (s.error || !synced)) {
      live = false;
      status(s.error || 'Waiting for a complete USB screen. Use Refresh USB to recover.', true);
    }
  } catch (error) {
    synced = false;
    frame = press = undefined;
    status(error.message, true);
    live = false;
  } finally { updating = false; }
}
async function act(op, fields = {}) {
  if (busy) return;
  busy = true;
  status('Running ' + op + '…');
  try {
    if (ticking) await ticking;
    const {result} = await api('action', {op, ...fields});
    if (op === 'fresh') {
      frame = undefined;
      if (screenImage.classList.contains('rotated')) el('rotate').onclick();
    }
    status(result.file ? 'Saved ' + result.file : 'Sent ' + op);
  } catch (error) {
    status(error.message, true);
    live = false;
  } finally {
    busy = false;
    await update();
  }
}
for (const button of document.querySelectorAll('[data-op]')) {
  button.onclick = () => act(button.dataset.op, button.dataset.link ? {link: button.dataset.link} : {});
}
el('live').onclick = () => {
  live = !live;
  el('live').textContent = live ? 'Pause clock' : 'Run clock';
};
el('rotate').onclick = () => {
  const rotated = screenImage.classList.toggle('rotated');
  el('rotate').setAttribute('aria-pressed', String(rotated));
  el('rotate').textContent = rotated ? 'Panel view' : 'Rotate view';
};
function point(e) {
  const bounds = screenImage.getBoundingClientRect();
  const x = Math.floor((e.clientX - bounds.left) * screenImage.naturalWidth / bounds.width);
  const y = Math.floor((e.clientY - bounds.top) * screenImage.naturalHeight / bounds.height);
  return screenImage.classList.contains('rotated') ? [y, screenImage.naturalHeight - 1 - x] : [x, y];
}
screenImage.onpointerdown = e => {
  if (busy || ticking || !synced || !frame || e.button || !e.isPrimary) return;
  screenImage.setPointerCapture(e.pointerId);
  const [x, y] = point(e);
  const control = controls.find(([l, t, r, b]) => x >= l && x < r && y >= t && y < b);
  press = {x, y, control, view: frame, start: e.timeStamp, id: e.pointerId};
};
screenImage.onpointercancel = screenImage.onlostpointercapture = e => {
  if (press?.id === e.pointerId) press = undefined;
};
screenImage.onpointermove = e => {
  if (!press?.control || press.id !== e.pointerId) return;
  // A straight swipe cannot represent leaving a key and moving back to it.
  // Cancel on the first exit, including movements inside the tap tolerance.
  const [l, t, r, b] = press.control;
  for (const sample of [...(e.getCoalescedEvents?.() || []), e]) {
    const [x, y] = point(sample);
    if (x < l || x >= r || y < t || y >= b) {
      press = undefined;
      status('Left the control. No input sent.');
      break;
    }
  }
};
screenImage.onpointerup = e => {
  screenImage.onpointermove(e);
  if (!press || press.id !== e.pointerId) return;
  const {x, y, view, control} = press, [x2, y2] = point(e);
  const elapsed = Math.min(3000, Math.round(e.timeStamp - press.start));
  press = undefined;
  if (view !== frame || !synced) return status('Screen changed. No input sent.', true);
  if (!control && Math.hypot(x - x2, y - y2) > 8) act('swipe', {x, y, x2, y2, view, ms: Math.max(350, elapsed)});
  else if (elapsed >= 500) act('hold', {x, y, view, ms: Math.max(650, elapsed)});
  else act('tap', {x, y, view});
};
screenImage.oncontextmenu = e => e.preventDefault();
setInterval(update, 250);
setInterval(() => {
  if (live && synced && !busy && !press && !ticking) {
    ticking = api('action', {op: 'tick'}).catch(error => {
      live = false;
      status(error.message, true);
    }).finally(() => { ticking = undefined; });
  }
}, 250);
update();
