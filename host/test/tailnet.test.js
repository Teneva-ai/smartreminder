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

test('local onboarding creates and joins a group without restarting either daemon', { timeout: 15000 }, async t => {
  const fakeBin = fs.mkdtempSync(path.join(home, 'mock-tailscale-'));
  fs.writeFileSync(path.join(fakeBin, 'tailscale'), `#!/bin/sh
echo '{"BackendState":"Stopped"}'
`, { mode: 0o700 });
  const daemons = [];
  t.after(async () => {
    await Promise.all(daemons.map(async child => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }));
  });

  async function startLocal(label) {
    const state = fs.mkdtempSync(path.join(home, label));
    const probe = http.createServer();
    await once(probe.listen(0, listen), 'listening');
    const httpPort = probe.address().port;
    await new Promise(resolve => probe.close(resolve));
    const configPath = path.join(state, 'config.json');
    const config = { httpPort, usb: { enabled: false }, bluetooth: { enabled: false }, custom: label };
    fs.writeFileSync(configPath, JSON.stringify(config));
    const child = spawn(process.execPath, [path.resolve(__dirname, '../agentreminder.js'), 'daemon'], {
      env: { ...process.env, AGENTREMINDER_HOME: state, PATH: `${fakeBin}:${process.env.PATH}` }, stdio: 'ignore',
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

  const [first, second] = await Promise.all([startLocal('create-'), startLocal('join-')]);
  await first.post('/inbox/test', { lang: 'en' });
  const noteId = (await first.get('/inbox')).notifications[0].id;

  assert.equal((await first.setup({ mode: 'create' }, {})).status, 403);
  assert.equal((await first.setup({ mode: 'create' }, {
    'x-agentreminder-setup': first.token, Origin: 'https://example.test',
  })).status, 403);
  assert.equal((await second.setup({ mode: 'join', key: 'bad key' })).status, 400);
  assert.deepEqual(JSON.parse(fs.readFileSync(second.configPath, 'utf8')), second.config);

  const created = await first.setup({ mode: 'create' });
  assert.equal(created.status, 200);
  assert.deepEqual(await created.json(), { ok: true });
  const configA = JSON.parse(fs.readFileSync(first.configPath, 'utf8'));
  assert.match(configA.tailnet.key, /^[0-9a-f]{64}$/);
  assert.equal(fs.statSync(first.configPath).mode & 0o777, 0o600);
  assert.deepEqual(configA, { ...first.config, tailnet: { enabled: true, key: configA.tailnet.key } });
  assert.equal((await first.setup({ mode: 'create' })).status, 409);
  assert.deepEqual(JSON.parse(fs.readFileSync(first.configPath, 'utf8')), configA);

  const joined = await second.setup({ mode: 'join', key: ` ${configA.tailnet.key.toUpperCase()}\n` });
  assert.equal(joined.status, 200);
  assert.deepEqual(await joined.json(), { ok: true });
  assert.deepEqual(JSON.parse(fs.readFileSync(second.configPath, 'utf8')),
    { ...second.config, tailnet: configA.tailnet });
  assert.equal((await second.setup({ mode: 'join', key })).status, 409);
  assert.deepEqual(JSON.parse(fs.readFileSync(second.configPath, 'utf8')),
    { ...second.config, tailnet: configA.tailnet });

  for (const local of [first, second]) {
    const status = await local.get('/status');
    const inbox = await local.get('/inbox');
    assert.equal(status.pid, local.pid);
    assert.equal(status.tailnet.automatic, true);
    assert.equal(inbox.tailnetConfigured, true);
    assert.equal(inbox.tailnetListening, false);
    assert.equal(inbox.tailnetNodeCount, undefined);
    const menu = await local.menu();
    assert.equal(menu.tailnetNodeCount, null);
    assert.equal(menu.tailnetError, false);
    assert(!JSON.stringify({ status, inbox }).includes(configA.tailnet.key));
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
  assert.equal(await meshes[0].notify({ ...info, kind:'done' }), 3);
  assert.deepEqual(a.last('notify'), b.last('notify'));
  assert.deepEqual(b.last('notify'), c.last('notify'));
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

  a.link.close();
  const request = meshes[0].approval({ ...info, interaction:true, choices:['A','B'] }, 3000, new EventEmitter());
  await until(() => b.last('approval').id !== first.id && c.last('approval').id !== first.id);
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
