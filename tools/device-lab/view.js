'use strict';
const el = id => document.getElementById(id);
const screenImage = el('screen');
const token = location.hash.slice(1) || sessionStorage.getItem('lab');
if (token) sessionStorage.setItem('lab', token);
history.replaceState(null, '', '/');
let busy = false, live = false, frame = -1, press, ticking, updating = false, synced = false;
const modes = {
  emu: 'ESP-EMU  /  Simulated hardware', hci: 'ESP-EMU  /  S3 test stack',
  release: 'ESP-EMU  /  Bundled release · USB',
  'sim-hci': 'ESP-EMU  /  S3 virtual idle stacks · direct app boot',
  'stock-hci': 'ESP-EMU  /  Stock S3 HCI probe',
  stream: 'ESP-EMU  /  USB test stream', serial: 'Dedicated USB bench  /  Physical hardware'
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
    if (s.restarting) { frame = -1; return; }
    const wave = s.board === 'wave', links = host.connected || [];
    el('board').textContent = (wave ? 'Waveshare AMOLED 2.16' : 'AI Passport') + ' · ' + (host.fw || 'offline');
    const physical = s.backend === 'serial', stream = physical || s.backend === 'stream';
    el('mode').textContent = modes[s.backend];
    el('rotate').hidden = !wave;
    el('ble-restart').hidden = !s.ble;
    el('rotate').disabled = busy;
    el('timeline').hidden = physical;
    el('live').textContent = live ? 'Pause clock' : 'Run clock';
    document.querySelector('[data-op="fresh"]').hidden = physical;
    document.querySelector('[data-op="sync"]').hidden = !stream;
    synced = s.synced;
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
    const disabled = {pair: host.paired || !links.includes('usb'), usb: links.includes('usb'),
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
    if (synced && frame !== s.frame) {
      const img = URL.createObjectURL(await api('screen.png'));
      if (screenImage.src) URL.revokeObjectURL(screenImage.src);
      screenImage.style.setProperty('--width', (wave ? 480 : s.size[0] * 1.5) + 'px');
      screenImage.src = img;
      frame = s.frame;
    }
    if (!busy && (s.error || !synced)) {
      live = false;
      status(s.error || 'Waiting for a complete USB screen. Use Refresh USB to recover.', true);
    }
  } catch (error) {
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
      frame = -1;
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
  if (busy || !synced || e.button || !e.isPrimary) return;
  screenImage.setPointerCapture(e.pointerId);
  press = {xy: point(e), start: performance.now(), id: e.pointerId};
};
screenImage.onpointercancel = () => { press = undefined; };
screenImage.onpointerup = e => {
  if (!press || press.id !== e.pointerId) return;
  const [x, y] = press.xy, [x2, y2] = point(e);
  const elapsed = Math.min(3000, Math.round(performance.now() - press.start));
  press = undefined;
  if (Math.hypot(x - x2, y - y2) > 8) act('swipe', {x, y, x2, y2, ms: Math.max(350, elapsed)});
  else if (elapsed >= 500) act('hold', {x, y, ms: Math.max(650, elapsed)});
  else act('tap', {x, y});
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
