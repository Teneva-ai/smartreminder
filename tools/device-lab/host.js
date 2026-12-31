'use strict';

// An isolated instance of the real inbox. Only the parent process gets raw wire data.
const {randomBytes} = require('node:crypto');
const readline = require('node:readline');
const path = require('node:path');
if (process.env.AGENTREMINDER_HOME !== path.join(process.cwd(), 'private-host')) {
  throw new Error('Start the host via lab.py');
}
const {Hub, Link, loadConfig, passportPairing, questionCard} = require('../../host/agentreminder');
const {Session} = require('../../host/bluetooth');
const isolatedHub = () => new Hub(loadConfig(), () => {}, () => true);
let hub = isolatedHub();
const fixture = {agent: 'codex', project: 'Device lab', host: 'Lab', conversation: 'Smoke test',
  sessionId: 'lab-turn-1'};
const results = [];
let usb, ble, session, native;
let questionNumber = 0;

function emit(event) { process.stdout.write(JSON.stringify(event) + '\n'); }
function state() {
  const info = hub.connectedLinks()[0]?.info || {};
  emit({state: {
    fw: info.fw, board: info.board, font: info.font_ok, orientation: info.orientation, macCount: info.macCount,
    batteryPercent: info.batteryPercent, batteryPower: info.batteryPower,
    bluetooth: info.bluetooth_enabled, wifi: info.wifiStatus?.enabled,
    volume: info.soundLevel, picker: info.questionPicker, history: info.notificationHistory,
    paired: hub.pairings().size === 1, usbVerified: !!usb && !usb.closed && hub.usbPaired(usb),
    links: hub.readyLinks().map(l => l.kind), connected: hub.connectedLinks().map(l => l.kind),
    pending: [...hub.pending.keys()], results: results.slice(-20),
    inbox: [...hub.deviceMessages.values()].map(({id, unread, title}) => ({id, unread, title}))
  }});
}
function record(direction, transport, line) {
  const {t, id, ids, kind, decision, index, history, unread, fw, board, font_ok, questionOptions, link,
    batteryPercent, batteryPower, macCount, bluetooth_enabled, wifiStatus} = JSON.parse(line);
  const safe = value => typeof value === 'string' && /^[0-9a-f-]{36}$/.test(value);
  emit({event: {direction, transport, t, kind, id: safe(id) ? id : undefined,
    ids: Array.isArray(ids) ? ids.filter(safe) : undefined, decision, index, history, unread,
    fw, board, font_ok, link, batteryPercent, batteryPower, macCount, bluetooth: bluetooth_enabled,
    wifi: wifiStatus?.enabled, choices: questionOptions?.length}});
}
function attachUsb() {
  usb?.close();
  usb = new Link('usb', 'virtual', line => {
    record('out', 'usb', line);
    const msg = JSON.parse(line);
    if (msg.t === 'hello') msg.host = 'Lab';
    emit({usb: msg});
  }, () => {}, hub);
  hub.add(usb);
}
function attachBle() {
  const [pair] = hub.pairings().values();
  if (!pair || session) throw new Error('BLE needs one enrolled device and no open session');
  session = new Session(pair.key, bytes => emit({ble: bytes.toString('base64')}), () => {
    ble = new Link('ble', pair.id, line => {
      record('out', 'ble', line);
      const msg = JSON.parse(line);
      if (msg.t === 'hello') msg.host = 'Lab';
      session.send(JSON.stringify(msg) + '\n');
    }, () => { session = undefined; }, hub);
    ble.pairedDeviceId = pair.id;
    ble.verifiedKey = pair.key;
    hub.add(ble);
  }, line => {
    record('in', 'ble', line.toString());
    ble.feed(line);
  });
  session.start();
}
function request(msg) {
  const kind = msg.op;
  const pair = kind === 'pair';
  if (pair && (!usb?.ready || usb.closed || hub.pairings().size || hub.pending.size)) {
    throw new Error('Pairing requires an unpaired USB device');
  }
  const key = pair ? randomBytes(32).toString('hex') : null;
  let info = {...fixture, title: msg.title || 'Run unit tests?', reason: msg.reason || 'Run npm test in the sandbox'};
  let question;
  if (pair) info = {agent: 'setup', conversation: 'Lab', title: 'Pair this Mac?'};
  if (kind === 'question') {
    const options = msg.options || ['Quick check', 'Full suite', 'Skip tests'];
    const title = msg.prompt || 'Which tests should I run?';
    const {card} = questionCard([{question: title, options: options.map(label => ({label}))}]);
    info = {...fixture, ...card, sessionId: 'lab-turn-' + ++questionNumber};
    question = {title, options, voice: false};
  }
  const target = pair ? usb : null;
  const {id, promise} = hub.requestApproval(info, 300000, target, key, null, question);
  promise.then(answer => {
    results.push({id, kind, session: info.sessionId, decision: answer.decision, index: answer.index,
      answer: question?.options[answer.index], saved: answer.bluetoothPaired});
    emit({outcome: results.at(-1)});
    if (pair && answer.decision === 'allow' && answer.bluetoothPaired && !target.closed) {
      delete target.pairCode;
      hub.cfg.pairedDevices = [passportPairing({id: target.info.id, key}, target.info)];
      // Authenticate a fresh connection, including the board's challenge, before testing delivery.
      attachUsb();
    }
    state();
  });
  return {id, session: info.sessionId};
}
function dispatch(msg) {
  switch (msg.op) {
    case 'codex-read-owner': {
      const note = hub.deviceMessages.get(msg.id);
      if (note?.agent !== 'codex' || note.kind !== 'done' || note.unread !== false || !note.sessionId) {
        throw new Error('No read completion with a Codex owner');
      }
      return {thread: note.sessionId};
    }
    // Private controller only. Unlike the viewer fixtures these cards come
    // from the running Codex proxy or the repository's completion hook.
    case 'codex-card': {
      if (hub.pending.size || hub.readyLinks().length !== 1 || hub.readyLinks()[0].kind !== 'ble' ||
          !usb?.closed || msg.info?.agent !== 'codex' || !msg.thread || msg.info.sessionId !== msg.thread) {
        throw new Error('Expected one isolated BLE link and the original Codex session');
      }
      const info = {...msg.info};
      if (msg.route === '/notify' && info.kind === 'done') {
        const payload = hub.notificationCard(info);
        return {id: payload.id, delivered: hub.notify(info, payload)};
      }
      if (!['/approval', '/interaction'].includes(msg.route)) throw new Error('Unexpected Codex route');
      info.interaction = msg.route === '/interaction';
      const {question: title, questionOptions: options, questionText: text} = info;
      if (info.interaction !== Array.isArray(options) || info.questionVoice) throw new Error('Unexpected picker');
      const question = options && {title, options, text: text === true, voice: false};
      for (const key of ['question', 'questionOptions', 'questionText']) delete info[key];
      const {id, promise} = hub.requestApproval(info, 90000, null, null, null, question);
      promise.then(({decision, index}) => {
        const outcome = {id, kind: 'codex', decision, index};
        results.push(outcome);
        emit({outcome});
        state();
      });
      return {id};
    }
    case 'usb': attachUsb(); break;
    case 'detach': usb?.close(); break;
    case 'new-usb-host':
      if (session || native?.active || hub.pending.size || hub.connectedLinks().length) throw new Error('Host still busy');
      native = undefined;
      usb = undefined;
      hub = isolatedHub();
      results.length = questionNumber = 0;
      break;
    case 'radio-target': {
      const pairs = hub.pairings();
      if (pairs.size !== 1) throw new Error('BLE needs one enrolled device');
      return {id: pairs.values().next().value.id};
    }
    case 'native':
      if (process.env.SR_LAB_NATIVE !== '1' || session || !usb?.closed || !/^[a-f0-9]{12}$/i.test(msg.id)) {
        throw new Error('CoreBluetooth requires an enrolled and detached physical bench');
      }
      if (!native) {
        native = require('./native-ble').bench(hub, Link, record, event => emit({native: event}), state);
      }
      native.start(msg.id);
      break;
    case 'native-stop':
      native?.stop();
      break;
    case 'radio':
      if (process.env.SR_LAB_NATIVE === '1') throw new Error('No virtual radio on the physical bench');
      attachBle(); break;
    case 'lost': ble?.close(); session = undefined; break;
    case 'heartbeat': hub.heartbeat(); break;
    case 'barrier': break;
    case 'serial':
      if (usb && !usb.closed) {
        record('in', 'usb', msg.line);
        usb.feed(msg.line + '\n');
      }
      break;
    case 'packet': session?.feed(Buffer.from(msg.data, 'base64')); break;
    case 'notify': {
      const info = {...fixture, kind: 'done', title: msg.title || 'Build complete',
        detail: msg.detail || 'All 17 checks passed. Ready for review.'};
      const payload = hub.notificationCard(info);
      return {id: payload.id, delivered: hub.notify(info, payload)};
    }
    case 'pair': case 'approval': case 'question': return request(msg);
    default: throw new Error('Unknown host command');
  }
}
readline.createInterface({input: process.stdin}).on('line', line => {
  const msg = JSON.parse(line);
  try {
    const value = dispatch(msg);
    state();
    if (msg.seq) emit({seq: msg.seq, value});
  } catch (error) {
    emit({seq: msg.seq, error: error.message});
  }
}).on('close', () => process.exit(0));
