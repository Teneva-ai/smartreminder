'use strict';
const el = id => document.getElementById(id);
const screenImage = el('screen');
const token = location.hash.slice(1) || sessionStorage.getItem('lab');
if (token) sessionStorage.setItem('lab', token);
history.replaceState(null, '', '/');
let busy = false, live = false, frame = -1, press, updating = false;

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
  const what = e.category === 'wire' ? [e.transport, e.direction, e.t, e.decision, e.history && 'history'].filter(Boolean).join(' ')
    : e.message || e.error || e.op || e.file || e.state || e.category;
  return (e.ms / 1000).toFixed(2) + '  ' + what;
}
async function update() {
  if (updating) return;
  updating = true;
  try {
    const s = await api('state'), host = s.host;
    const wave = s.board === 'wave', links = host.connected || [];
    el('board').textContent = (wave ? 'Waveshare AMOLED 2.16' : 'AI Passport') + ' · ' + (host.fw || 'offline');
    el('mode').textContent = s.backend === 'hci' ? 'ESP-EMU  /  S3 test stack' : 'ESP-EMU  /  Simulated hardware';
    el('ms').textContent = (s.ms / 1000).toFixed(2) + ' s';
    el('size').textContent = s.size.join(' × ');
    el('path').textContent = 'Evidence  /  ' + s.directory;
    el('hint').textContent = wave ? 'Tap, hold or drag on the touch panel. The clock pauses between actions.'
      : 'Click or hold a key label along the edge. This board has no touchscreen.';
    el('link').textContent = links.join(' + ').toUpperCase() + (host.usbVerified || links.includes('ble')
      ? ' · verified' : links.length ? ' · not paired' : 'Disconnected');
    const notes = host.inbox || [];
    el('inbox').textContent = notes.length + ' messages · ' + notes.filter(n => n.unread).length
      + ' unread · ' + (host.pending || []).length + ' pending';
    const last = host.results?.at(-1);
    el('answer').textContent = last ? last.kind + ' → ' + (last.answer || last.decision || 'skipped') : '';
    const disabled = {pair: host.paired || !links.includes('usb'), usb: links.includes('usb'),
      detach: !links.includes('usb'), ble: (wave && s.backend !== 'hci') || !host.paired || links.includes('ble'),
      disconnect: !links.includes('ble')};
    for (const b of document.querySelectorAll('[data-op]')) b.disabled = !!disabled[b.dataset.op] || busy;
    el('events').replaceChildren(...s.events.filter(e => e.category !== 'done').reverse().map(e => {
      const li = document.createElement('li');
      li.textContent = eventText(e);
      return li;
    }));
    if (frame !== s.frame) {
      const img = URL.createObjectURL(await api('screen.png'));
      if (screenImage.src) URL.revokeObjectURL(screenImage.src);
      screenImage.style.setProperty('--width', (wave ? 480 : s.size[0] * 1.5) + 'px');
      screenImage.src = img;
      frame = s.frame;
    }
    if (s.error) status(s.error, true);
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
    const {result} = await api('action', {op, ...fields});
    if (op === 'fresh') frame = -1;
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
  button.onclick = () => act(button.dataset.op);
}
el('live').onclick = () => {
  live = !live;
  el('live').textContent = live ? 'Pause clock' : 'Run clock';
};
function point(e) {
  const bounds = screenImage.getBoundingClientRect();
  return [Math.floor((e.clientX - bounds.left) * screenImage.naturalWidth / bounds.width),
          Math.floor((e.clientY - bounds.top) * screenImage.naturalHeight / bounds.height)];
}
screenImage.onpointerdown = e => {
  if (busy || e.button || !e.isPrimary) return;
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
setInterval(() => { if (live && !busy && !press) act('step'); }, 1000);
update();
