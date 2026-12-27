'use strict';

const assert = require('node:assert/strict');
const { once, EventEmitter } = require('node:events');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { setTimeout: sleep } = require('node:timers/promises');
const { createMesh, validateConfig, discoverySnapshot } = require('../tailnet');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'agentreminder-tailnet-'));
process.env.AGENTREMINDER_HOME = home;
const { Hub, Link } = require('../agentreminder');
const key = 'a1'.repeat(32);
const listen = '127.0.0.1';

test.after(() => fs.rmSync(home, { recursive: true, force: true }));

test('Tailnet configuration uses explicit IPv4 membership and a separate key', () => {
  const config = { listen: '100.85.2.1', peers: ['100.66.2.2', '100.66.2.2'], key };
  assert.deepEqual(validateConfig(config).peers, [{ address:'100.66.2.2', port:47323 }]);
  for (const override of [{ listen }, { peers: ['192.168.1.1'] }, { peers: [config.listen] }, { key: 'short' }]) {
    assert.throws(() => validateConfig({ ...config, ...override }), /invalid Tailnet configuration/);
  }
});

test('local mode works without Tailscale on fresh installs and legacy upgrades', { timeout: 15000 }, async t => {
  const daemons = [];
  t.after(async () => {
    await Promise.all(daemons.map(async child => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }));
  });

  async function startLocal(label, legacy) {
    const state = fs.mkdtempSync(path.join(home, label));
    const probe = http.createServer();
    await once(probe.listen(0, listen), 'listening');
    const httpPort = probe.address().port;
    await new Promise(resolve => probe.close(resolve));
    const configPath = path.join(state, 'config.json');
    const config = { httpPort, preventIdleSleep: false, usb: { enabled: false }, bluetooth: { enabled: false }, custom: label };
    if (legacy) config.tailnet = { enabled: true, key };
    fs.writeFileSync(configPath, JSON.stringify(config));
    const child = spawn(process.execPath, [path.resolve(__dirname, '../agentreminder.js'), 'daemon'], {
      env: { ...process.env, HOME: state, AGENTREMINDER_HOME: state, PATH: '/usr/bin:/bin' }, stdio: 'ignore',
    });
    daemons.push(child);
    const address = `http://${listen}:${httpPort}`;
    const get = route => fetch(address + route).then(r => r.json());
    let inbox;
    for (let i = 0; i < 70; i++) {
      inbox = await get('/inbox').catch(() => null);
      if (inbox?.canInitializeTailnet) break;
      await sleep(40);
    }
    assert.equal(inbox?.canInitializeTailnet, true);
    const tokenPath = path.join(state, 'menu-setup.token');
    assert.equal(fs.statSync(tokenPath).mode & 0o777, 0o600);
    const token = fs.readFileSync(tokenPath, 'utf8').trim();
    const post = (route, data, headers) => fetch(address + route, {
      method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(data),
    });
    const setup = (data, headers = { 'x-agentreminder-setup': token }) => post('/tailnet/setup', data, headers);
    const menu = () => fetch(address + '/inbox', {
      headers: { 'x-agentreminder-setup': token, 'x-agentreminder-menu-open': '1' },
    }).then(r => r.json());
    return { config, configPath, get, post, setup, token, menu, pid: child.pid };
  }

  const [first, second] = await Promise.all([startLocal('legacy-', true), startLocal('fresh-', false)]);
  await first.post('/inbox/test', { lang: 'en' });
  const noteId = (await first.get('/inbox')).notifications[0].id;

  assert.equal((await first.setup({ mode: 'create' }, {})).status, 403);
  assert.equal((await first.setup({ mode: 'create' }, {
    'x-agentreminder-setup': first.token, Origin: 'https://example.test',
  })).status, 403);
  for (const local of [first, second]) {
    for (const body of [{ mode: 'create' }, { mode: 'join', key }]) {
      const denied = await local.setup(body);
      assert.equal(denied.status, 403);
      assert.equal((await denied.json()).error, 'hub-registration-required');
    }
    assert.deepEqual(JSON.parse(fs.readFileSync(local.configPath, 'utf8')), local.config);
    const menu = await local.menu();
    assert.equal(menu.tailnetListening, false);
    assert.equal(menu.tailnetConfigured, false);
    assert.equal(menu.tailnetError, false);
    assert.equal(menu.canResolveApprovals, true);
    assert.ok(Array.isArray(menu.notifications));
    assert.equal((await local.get('/status')).tailnet, undefined);
  }
  assert.equal((await first.get('/inbox')).notifications[0].id, noteId);
  const accepted = await first.post('/notify', { background: true, info: { title: 'Background card' } });
  assert.equal(accepted.status, 202);
  assert.deepEqual(await accepted.json(), { accepted: true });
  assert((await first.get('/inbox')).notifications.some(note => note.title === 'Background card'));
});

function attach(hub, name) {
  const messages = [];
  const link = new Link('usb', name, line => messages.push(JSON.parse(line)), () => {}, hub);
  hub.add(link);
  hub.onMessage(link, { t:'hello', app:'agentreminder', id:name, interaction:true, notificationDismissals:true });
  const last = type => messages.findLast(m => m.t === type);
  return { messages, link, last,
    decide: decision => hub.onMessage(link, { t:'decision', id:last('approval').id, decision }),
    dismiss: ids => hub.onMessage(link, { t:'dismiss', ids }) };
}

async function until(check, attempts = 120) {
  for (let i = 0; i < attempts; i++) {
    if (check()) return;
    await sleep(10);
  }
  assert.fail('Timed out waiting for the mirrored card');
}

test('a Tailnet peer that missed a dismissal receives it after reconnecting', { timeout: 15000 }, async t => {
  const offline = http.createServer((_, res) => res.writeHead(503).end('{}'));
  const reserve = http.createServer();
  await Promise.all([once(offline.listen(0, listen), 'listening'), once(reserve.listen(0, listen), 'listening')]);
  t.after(() => offline.close());
  const originPort = reserve.address().port;
  const peerPort = offline.address().port;
  await new Promise(resolve => reserve.close(resolve));
  const hub = new Hub({}, ids => origin.broadcastDismissals(ids));
  const peerHub = new Hub({});
  const origin = createMesh({ listen, port: originPort, key, peers: [{ address: listen, port: peerPort }] }, hub, () => {});
  const peer = createMesh({ listen, port: peerPort, key, peers: [{ address: listen, port: originPort }] }, peerHub, () => {});
  t.after(() => Promise.all([origin.close(), peer.close()]));
  await once(origin.start(), 'listening');
  const user = attach(hub, 'dismissal-source');
  const device = attach(peerHub, 'reconnecting-device');
  t.after(() => { user.link.close(); device.link.close(); });
  const info = { kind: 'done', title: 'Earlier notification' };
  const card = hub.notificationCard(info);
  hub.notify(info, card);
  peerHub.notify(info, card);
  const attempted = once(offline, 'request');
  user.dismiss([card.id]);
  await attempted;
  assert(peerHub.notifications.has(card.id));
  await new Promise(resolve => offline.close(resolve));
  await once(peer.start(), 'listening');
  await until(() => device.last('dismiss')?.ids.includes(card.id), 1200);
  assert(!peerHub.notifications.has(card.id));
});

test('slow relay supports discovery, delivery and dismissal without holding up local decisions', { timeout: 15000 }, async t => {
  const local = new Hub({}, ids => origin.broadcastDismissals(ids));
  const remote = new Hub({});
  const a = attach(local, 'local');
  const b = attach(remote, 'remote');
  const peer = createMesh({ listen, port: 0, key, peers: [{ address: listen }] }, remote, () => {});
  const server = peer.start();
  await once(server, 'listening');
  const origin = createMesh({ listen, port: 0, key, peers: [{ address: listen, port: server.address().port }] }, local, () => {});
  t.after(async () => {
    a.link.close();
    b.link.close();
    await Promise.all([origin.close(), peer.close()]);
  });
  await once(origin.start(), 'listening');
  server.prependListener('request', (req, res) => {
    if (req.url !== '/v1/peer') return;
    const end = res.end.bind(res);
    res.end = (...args) => {
      const timer = setTimeout(() => end(...args), 2150);
      res.once('close', () => clearTimeout(timer));
      return res;
    };
  });
  const checking = origin.checkNodes();
  const sending = origin.notify({ title: 'Slow relay', kind: 'done' });
  const note = a.last('notify');
  assert(note);
  const approval = origin.approval({ title: 'Local decision' }, 10000, new EventEmitter());
  a.decide('deny');
  assert.equal((await approval).decision, 'deny');
  assert.equal(await sending, 2);
  await checking;
  assert.equal(origin.status().nodeCount, 2);
  assert.equal(b.last('notify').id, note.id);
  a.dismiss([note.id]);
  await until(() => b.last('dismiss')?.ids.includes(note.id), 600);
  assert(!b.last('approval'));
});

test('three identical meshes share cards, accept one decision, and clear mirrors when the origin disappears', { timeout:10000 }, async t => {
  const sockets = Array.from({ length:3 }, () => http.createServer());
  await Promise.all(sockets.map(socket => once(socket.listen(0, listen), 'listening')));
  const ports = sockets.map(socket => socket.address().port);
  await Promise.all(sockets.map(socket => new Promise(resolve => socket.close(resolve))));
  const hubs = ports.map((_, i) => new Hub({}, ids => meshes[i].broadcastDismissals(ids)));
  let remoteMenu = false;
  hubs[2].menuAvailable = () => remoteMenu;
  const [a, b, c] = hubs.map(hub => attach(hub, 'physical-device'));
  t.after(() => [a, b, c].forEach(d => d.link.close()));
  const meshes = ports.map((port, i) => createMesh({
    listen, port, key, peers:ports.filter(p => p !== port).map(p => ({ address:listen, port:p })),
  }, hubs[i], () => {}));
  t.after(() => Promise.all(meshes.map(mesh => mesh.close())));
  await Promise.all(meshes.map(mesh => once(mesh.start(), 'listening')));

  await meshes[0].checkNodes();
  assert.equal(meshes[0].status().nodeCount, 3);
  assert([a, b, c].every(device => !device.last('notify')));

  const unauth = await fetch(`http://${listen}:${ports[0]}/v1/card`, { method:'POST', body:'{}' });
  assert.equal(unauth.status, 403);
  const inaccessible = await fetch(`http://${listen}:${ports[0]}/shutdown`, { method:'POST' });
  assert.equal(inaccessible.status, 404);

  const info = { agent:'codex', title:'确认部署', host:'source', project:'repo', sessionId:'chat' };
  assert.equal(await meshes[0].notify({ ...info, kind:'done' }, { local: true, detail:'private desktop detail' }), 3);
  assert.deepEqual(a.last('notify'), b.last('notify'));
  assert.deepEqual(b.last('notify'), c.last('notify'));
  assert(!JSON.stringify(b.last('notify')).includes('private desktop detail'));
  for (const device of [a, b, c]) assert.equal(device.messages.filter(m => m.t === 'notify').length, 1);
  const note = b.last('notify');
  b.dismiss([note.id]);
  await until(() => [a, b, c].every(device => device.last('dismiss')?.ids.includes(note.id)));
  assert(hubs.every(hub => !hub.notifications.has(note.id)));
  assert.equal(await meshes[0].notify({ ...info, kind:'done' }), 3);
  const replacement = a.last('notify');
  assert.notEqual(replacement.id, note.id);
  b.dismiss([note.id]);
  assert(hubs.every(hub => hub.notifications.get(replacement.id)?.unread === true));

  const approval = meshes[0].approval(info, 3000, new EventEmitter());
  await until(() => b.last('approval') && c.last('approval'));
  const first = a.last('approval');
  for (const device of [b, c]) {
    assert.equal(device.last('approval').id, first.id);
    assert.equal(device.last('approval').receivedTime, first.receivedTime);
  }
  b.decide('deny');
  assert.equal((await approval).decision, 'deny');
  await until(() => c.last('cancel')?.id === first.id);
  assert.equal(a.last('cancel').id, first.id);
  c.decide('allow');
  assert.equal(hubs[2].pending.size, 0);

  const text = meshes[0].approval({ ...info, interaction:true, choices:['A','B'] }, 3000,
    new EventEmitter(), { title:'Which?', options:['A','B'], text:true });
  const local = a.last('approval');
  await until(() => b.last('approval').id === local.id && c.last('approval').id === local.id);
  assert.equal(hubs[1].pending.get(local.id).question, null);
  assert(hubs[0].finishQuestion(hubs[0].pending.get(local.id), { text:'local custom answer' }));
  assert.deepEqual(await text, { text:'local custom answer' });
  await until(() => c.last('cancel')?.id === local.id && b.last('cancel')?.id === local.id);
  for (const device of [a,b,c]) assert(!JSON.stringify(device.messages).includes('local custom answer'));

  a.link.close();
  const request = meshes[0].approval({ ...info, interaction:true, choices:['A','B'] }, 3000, new EventEmitter());
  await until(() => b.last('approval').id !== local.id && c.last('approval').id !== local.id);
  const question = c.last('approval');
  assert.deepEqual(question.choices, ['A','B']);
  c.decide('skip');
  assert.equal((await request).decision, null);
  await until(() => b.last('cancel')?.id === question.id);

  const connection = new EventEmitter();
  const cancel = meshes[0].approval(info, 3000, connection);
  await until(() => c.last('approval').id !== question.id);
  const third = c.last('approval');
  connection.emit('close');
  assert.equal((await cancel).decision, null);
  await until(() => c.last('cancel')?.id === third.id);

  const menuHandoff = meshes[0].approval(info, 3000, new EventEmitter());
  await until(() => c.last('approval').id !== third.id);
  const handedOff = c.last('approval').id;
  meshes[0].outgoing.get(handedOff).handoff();
  assert.deepEqual(await menuHandoff, { decision: null, reason: 'menu-bar' });
  await until(() => [b, c].every(device => device.last('cancel')?.id === handedOff));

  remoteMenu = true;
  c.link.close();
  const remoteMenuDecision = meshes[0].approval(info, 3000, new EventEmitter());
  await until(() => b.last('approval').id !== handedOff && hubs[2].pending.has(b.last('approval').id));
  const remoteMenuId = b.last('approval').id;
  assert.equal(hubs[2].resolveFromMenu(remoteMenuId, 'deny'), true);
  assert.equal((await remoteMenuDecision).decision, 'deny');
  await until(() => b.last('cancel')?.id === remoteMenuId);
  assert.equal(meshes[0].outgoing.has(remoteMenuId), false);

  await meshes[2].close();
  const remoteOnly = meshes[0].approval(info, 3000, new EventEmitter());
  await until(() => b.last('approval').id !== remoteMenuId);
  b.decide('allow');
  assert.equal((await remoteOnly).decision, 'allow');
  assert.equal(await meshes[0].notify({ ...info, kind:'done' }), 1);
});


test('automatic discovery picks IPv4 peers and refreshes after a computer joins', async t => {
  assert.equal(validateConfig({ key }).peers, null);
  assert.deepEqual(discoverySnapshot({
    BackendState: 'Running', TailscaleIPs: ['fd7a::1', '100.80.1.1'],
    Peer: {
      a: { Online: true, TailscaleIPs: ['100.80.1.2', 'fd7a::2'] },
      b: { Online: false, TailscaleIPs: ['100.80.1.3'] },
      c: { TailscaleIPs: ['192.168.0.2'] },
    },
  }), { listen: '100.80.1.1', peers: ['100.80.1.2'] });
  assert.deepEqual(discoverySnapshot({ BackendState: 'Stopped', TailscaleIPs: ['100.80.1.1'] }),
    { listen: null, peers: [] });
  let addresses = [];
  const mesh = createMesh({ port: 0, key, peers: null }, new Hub({}), () => {}, async () => ({ listen, peers: addresses }));
  t.after(() => mesh.close());
  await mesh.start();
  await until(() => mesh.status().listening);
  assert.deepEqual(mesh.status().peers, []);
  assert.equal(mesh.status().nodeCount, 1);
  addresses = ['100.80.1.2'];
  await mesh.refresh();
  assert.deepEqual(mesh.status().peers, addresses);
  assert.equal(mesh.status().nodeCount, null);
  addresses = [];
  await mesh.refresh();
  assert.equal(mesh.status().nodeCount, 1);
});

test('node count excludes other groups, shares checks, expires and never sends a card', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const sockets = [http.createServer(), http.createServer(), http.createServer()];
  await Promise.all(sockets.map(socket => once(socket.listen(0, listen), 'listening')));
  const ports = sockets.map(socket => socket.address().port);
  await Promise.all(sockets.map(socket => new Promise(resolve => socket.close(resolve))));
  const groups = ports.map((port, i) => createMesh({
    listen, port, key: i === 2 ? 'b2'.repeat(32) : key,
    peers: ports.filter(p => p !== port).map(p => ({ address: listen, port: p })),
  }, new Hub({}), () => {}));
  const [local, sibling, other] = groups;
  t.after(() => Promise.all(groups.map(group => group.close())));
  const servers = groups.map(group => group.start());
  await Promise.all(servers.map(server => once(server, 'listening')));
  const requests = [];
  for (const server of servers) server.on('request', req => requests.push(req.url));
  assert.equal(local.status().nodeCount, null);
  const checking = local.checkNodes();
  assert.equal(local.checkNodes(), checking);
  await checking;
  assert.equal(local.status().nodeCount, 2);
  assert.equal(other.status().nodeCount, null);
  await local.checkNodes();
  assert.deepEqual(requests, ['/v1/peer', '/v1/peer']);
  await sibling.close();
  now += 31000;
  assert.equal(local.status().nodeCount, null);
  await local.checkNodes();
  assert.equal(local.status().nodeCount, 1);
  assert(requests.every(route => route === '/v1/peer'));
  await local.close();
  assert.equal(local.status().nodeCount, null);
});

test('embedded discovery retries missing proofs only and cancels a stale group on reconnect', async t => {
  const bridge = fs.mkdtempSync('/tmp/teneva-probe-');
  const local = '100.64.1.1', ready = '100.64.1.2', joining = '100.64.1.3', stale = '100.64.1.4';
  let peers = [ready, joining];
  const calls = [];
  const proxy = http.createServer((req, res) => {
    const address = req.headers['x-teneva-to'];
    calls.push([address, req.url]);
    const challenge = 'b'.repeat(64);
    const probe = req.headers['x-agentreminder-probe'];
    const proof = require('node:crypto').createHmac('sha256', Buffer.from(key, 'hex'))
      .update('peer:' + local + ':' + address + ':' + probe + challenge).digest('hex');
    if (address === stale) return; // Hang until the old check is aborted.
    const valid = address === ready || calls.filter(([a]) => a === address).length > 1;
    res.end(JSON.stringify({ challenge, proof: valid ? proof : 'c'.repeat(64) }));
  });
  const mesh = createMesh({ key, port: 47323, peers: null, bridge }, new Hub({}), () => {},
    () => ({ listen: local, peers }));
  t.after(async () => {
    await mesh.close();
    proxy.closeAllConnections();
    await new Promise(resolve => proxy.close(resolve));
    fs.rmSync(bridge, { recursive: true, force: true });
  });
  await once(proxy.listen(bridge + '/out'), 'listening');
  await mesh.start();
  await until(() => mesh.status().nodeCount === 2);
  assert.equal(mesh.checkNodes(), mesh.checkNodes());
  await until(() => mesh.status().nodeCount === 3, 300);
  assert.equal(calls.filter(([a]) => a === ready).length, 1);
  assert.equal(calls.filter(([a]) => a === joining).length, 2);
  await mesh.refresh();
  await mesh.checkNodes();
  assert.equal(calls.length, 3);
  peers = [stale];
  await mesh.refresh();
  await until(() => calls.some(([a]) => a === stale));
  peers = [ready];
  await mesh.refresh();
  await until(() => mesh.status().nodeCount === 2);
  assert.equal(calls.length, 5);
  assert(calls.every(([, route]) => route === '/v1/peer'));
});

test('an unrecognized peer receives neither the card nor the shared key', async t => {
  const observed = [];
  const intruder = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    observed.push({ path: req.url, headers: req.headers, body });
    res.end(JSON.stringify({ challenge: 'b'.repeat(64), proof: 'c'.repeat(64) }));
  });
  await once(intruder.listen(0, listen), 'listening');
  t.after(() => new Promise(resolve => intruder.close(resolve)));
  const mesh = createMesh({ listen, key, peers: [{ address: listen, port: intruder.address().port }] }, new Hub({}), () => {});
  assert.equal(await mesh.notify({ title: 'private card', kind: 'done' }), 0);
  assert.equal(observed.length, 1);
  assert.equal(observed[0].path, '/v1/peer');
  assert.equal(observed[0].body, '');
  assert(!JSON.stringify(observed[0].headers).includes(key));
});

test('embedded node reports safe diagnostics only after a confirmed session', async () => {
  const { watchAccount } = require('../tailnet');
  for (const [command, expected] of [
    [null, 'mesh-missing'], ['not executable', 'mesh-start'],
    ['echo "hub unavailable" >&2', 'hub-unavailable'],
    ['echo "hub status 401" >&2', 'hub-session'],
    ['echo "hub status 403" >&2', 'hub-session'],
    ['echo "invalid session" >&2', 'hub-session'],
    ['echo "hub status 429" >&2', 'hub-limit'],
    ['echo "hub status 503" >&2', 'hub-response'],
    ['echo "invalid grant" >&2', 'hub-response'],
    ['echo "network join failed" >&2', 'mesh-join'],
    ['echo "node disconnected" >&2', 'mesh-disconnected'],
    ['echo "$value" >&2', 'mesh-failed'], ['echo invalid', 'mesh-invalid'],
    ['echo \'{"listen":"100.64.0.1","peers":[]}\'; read more', 'ready'],
  ]) {
    const root = fs.mkdtempSync('/tmp/teneva-diagnostics-');
    const executable = path.join(root, 'helper');
    if (command) fs.writeFileSync(executable, '#!/bin/sh\nread value\n' + command + '\nexit 1\n',
      { mode: command === 'not executable' ? 0o600 : 0o700 });
    const events = [];
    const stop = watchAccount(root, new Hub({}), () => {}, (node, issue) => {
      events.push(node ? 'ready' : issue);
    }, executable);
    try {
      assert.deepEqual(events, []);
      const generation = 'ready:' + require('node:crypto').randomUUID().toUpperCase();
      fs.writeFileSync(path.join(root, 'teneva/account.json'), generation);
      const channel = require('node:net').connect(path.join(root, 'teneva/session.sock'));
      channel.end(JSON.stringify({ generation, key, deviceToken: 'cd'.repeat(32) }));
      await once(channel, 'close');
      for (let n = 0; n < 500 && !events.length; n++) await sleep(20);
      assert.deepEqual(events, [expected], command || 'missing executable');
    } finally {
      stop();
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
});

function shortSessionDirectory(state) {
  const { dev, ino } = fs.statSync(path.join(state, 'teneva'), { bigint: true });
  return '/tmp/sr-hub-' + process.getuid() + '-' + BigInt.asUintN(32, dev) + '-' + ino;
}

test('long Hub paths use separate private sockets and recover after restart', async t => {
  const root = fs.mkdtempSync('/tmp/teneva-session-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const states = ['one', 'two'].map(name => path.join(root, '目录'.repeat(24), name));
  const { watchAccount } = require('../tailnet');
  const dirs = [];
  const start = state => {
    const stop = watchAccount(state, {}, () => {}, () => {});
    const dir = shortSessionDirectory(state);
    assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
    assert.deepEqual(fs.readdirSync(dir), ['session.sock']);
    assert.ok(fs.lstatSync(path.join(dir, 'session.sock')).isSocket());
    return { stop, dir };
  };
  for (const state of states) {
    const { stop, dir } = start(state);
    dirs.push(dir);
    stop();
    assert.equal(fs.existsSync(dir), false);
  }
  assert.notEqual(dirs[0], dirs[1]);
  const [a, b] = states.map(start);
  try {
    assert.equal(a.dir, dirs[0]);
    assert.equal(b.dir, dirs[1]);
    a.stop();
    assert.equal(fs.existsSync(a.dir), false);
    assert.ok(fs.existsSync(path.join(b.dir, 'session.sock')));
  } finally { b.stop(); }
});

test('unsafe short socket directories report a local issue only while signed in', async () => {
  const root = fs.mkdtempSync('/tmp/teneva-diagnostics-');
  const state = path.join(root, 'a'.repeat(100));
  const file = path.join(state, 'teneva/account.json');
  const events = [];
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const short = shortSessionDirectory(state);
  fs.symlinkSync(root, short);
  const stop = require('../tailnet').watchAccount(state, {}, () => {}, (_, issue) => events.push(issue));
  try {
    assert.deepEqual(events, []);
    fs.writeFileSync(file, 'ready:' + require('node:crypto').randomUUID().toUpperCase());
    for (let i = 0; i < 100 && !events.length; i++) await sleep(50);
    assert.deepEqual(events, ['session-socket']);
    fs.unlinkSync(file);
    for (let i = 0; i < 100 && events.length < 2; i++) await sleep(50);
    assert.deepEqual(events, ['session-socket', undefined]);
    assert.ok(fs.lstatSync(short).isSymbolicLink());
    assert.equal(fs.existsSync(path.join(root, 'session.sock')), false);
  } finally {
    stop();
    fs.unlinkSync(short);
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a short socket path must never replace a file or follow a symlink', () => {
  const state = fs.mkdtempSync('/tmp/teneva-session-');
  const dir = path.join(state, 'teneva');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'account.json'), 'ready:' + require('node:crypto').randomUUID().toUpperCase());
  const socket = path.join(dir, 'session.sock');
  const keep = path.join(dir, 'keep');
  fs.writeFileSync(keep, 'unchanged');
  try {
    for (const make of [() => fs.writeFileSync(socket, 'unchanged'), () => fs.symlinkSync(keep, socket)]) {
      make();
      const issues = [];
      const stop = require('../tailnet').watchAccount(state, {}, () => {}, (_, issue) => issues.push(issue));
      stop();
      assert.deepEqual(issues, ['session-socket']);
      assert.equal(fs.readFileSync(socket, 'utf8'), 'unchanged');
      fs.unlinkSync(socket);
    }
  } finally { fs.rmSync(state, { recursive: true, force: true }); }
});

test('Keychain handoff accepts only the active generation and stops on logout', async t => {
  const root = fs.mkdtempSync('/tmp/teneva-session-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const executable = path.join(root, 'helper');
  const file = path.join(root, 'teneva/account.json');
  const socket = path.join(root, 'teneva/session.sock');
  fs.writeFileSync(executable, '#!/bin/sh\nread line\necho started > ' + root + '/started\nread more\necho stopped > ' + root + '/stopped\n', { mode: 0o700 });
  const stop = require('../tailnet').watchAccount(root, {}, () => {}, () => {}, executable);
  t.after(stop);
  const generation = 'ready:' + require('node:crypto').randomUUID().toUpperCase();
  fs.writeFileSync(file, generation);
  async function send(value) {
    const channel = require('node:net').connect(socket);
    channel.end(JSON.stringify({ generation: value, key, deviceToken: 'cd'.repeat(32) }));
    await once(channel, 'close');
  }
  await send('pending');
  assert.equal(fs.existsSync(root + '/started'), false);
  await send(generation);
  for (let i = 0; i < 50 && !fs.existsSync(root + '/started'); i++) await sleep(20);
  assert.ok(fs.existsSync(root + '/started'));
  fs.unlinkSync(file);
  for (let i = 0; i < 100 && !fs.existsSync(root + '/stopped'); i++) await sleep(30);
  assert.ok(fs.existsSync(root + '/stopped'));
});

test('remote approval requires permission at delivery and decision time, while notifications remain available', async t => {
  const ports = await Promise.all([0, 1].map(async () => {
    const s = http.createServer();
    await once(s.listen(0, listen), 'listening');
    const port = s.address().port;
    await new Promise(resolve => s.close(resolve));
    return port;
  }));
  let allowed = false, checks = 0;
  const hubs = [new Hub({}), new Hub({})];
  const [a, b] = hubs.map(h => attach(h, 'physical-device'));
  const meshes = hubs.map((h, i) => createMesh({
    listen, port: ports[i], key, peers: [{ address: listen, port: ports[1-i] }],
    approvers: async () => {
      checks++;
      if (!allowed) throw Error('policy unavailable');
      return new Set([listen]);
    },
  }, h, () => {}));
  t.after(async () => { a.link.close(); b.link.close(); await Promise.all(meshes.map(m => m.close())); });
  await Promise.all(meshes.map(m => once(m.start(), 'listening')));
  const info = { title: 'Confirm', host: 'origin', agent: 'codex' };
  assert.equal(await meshes[0].notify(info), 2);
  const local = meshes[0].approval(info, 3000, new EventEmitter());
  await until(() => a.last('approval') && checks > 0);
  assert.ok(!b.last('approval'));
  a.decide('deny');
  assert.equal((await local).decision, 'deny');
  allowed = true;
  const pending = meshes[0].approval(info, 3000, new EventEmitter());
  await until(() => b.last('approval'));
  allowed = false;
  b.decide('allow');
  await until(() => checks >= 3);
  a.decide('deny');
  assert.equal((await pending).decision, 'deny');
});

test('a local paired picker returns the exact native answer index when the mesh is enabled', async t => {
  const id = '112233445566';
  const hub = new Hub({ pairedDevices: [{ id, key: '1'.repeat(64) }] });
  const sent = [];
  const link = new Link('ble', id, line => sent.push(JSON.parse(line)), () => {}, hub);
  link.pairedDeviceId = id;
  hub.add(link);
  hub.onMessage(link, { t: 'hello', id, app: 'agentreminder', board: 'folotoy-passport',
    interaction: true, notificationHistory: 10, questionPicker: 1 });
  const mesh = createMesh({ listen, port: 0, key, peers: [] }, hub, () => {});
  t.after(() => { link.close(); return mesh.close(); });
  await once(mesh.start(), 'listening');
  const q = { title: 'Choose', options: ['A','B','C'] };
  const pending = mesh.approval({ agent: 'codex', interaction: true }, 2000, new EventEmitter(), q);
  assert.deepEqual(sent.at(-1).questionOptions, q.options);
  hub.onMessage(link, { t: 'decision', id: sent.at(-1).id, decision: 'choice', index: 0 });
  assert.deepEqual(await pending, { index: 0 });
  assert.equal(hub.pending.size, 0);
});
