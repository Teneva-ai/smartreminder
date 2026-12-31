'use strict';

const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');

const cli = require.resolve('../../agentreminder');

async function fixture(t, options = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "sr agy's-"));
  const state = path.join(home, '.agentreminder');
  const env = { ...process.env, HOME: home, AGENTREMINDER_HOME: state, AGENTREMINDER_LANG: 'en' };
  const file = path.join(home, '.gemini/config/hooks.json');
  const reserve = net.createServer().listen(0, '127.0.0.1');
  await once(reserve, 'listening');
  const httpPort = reserve.address().port;
  await new Promise(resolve => reserve.close(resolve));
  fs.mkdirSync(state, { mode: 0o700 });
  fs.writeFileSync(path.join(state, 'config.json'), JSON.stringify({
    httpPort, preventIdleSleep: false, usb: { enabled: false }, bluetooth: { enabled: false },
    wifi: { enabled: false }, ...options,
  }));
  let daemon;
  const stop = async (signal = 'SIGTERM') => {
    if (daemon && daemon.exitCode === null && daemon.signalCode === null) {
      daemon.kill(signal);
      await once(daemon, 'close');
    }
  };
  t.after(async () => { await stop(); fs.rmSync(home, { recursive: true, force: true }); });

  function install(...args) {
    execFileSync(process.execPath, [cli, 'install', 'antigravity', ...args], { env, stdio: 'pipe' });
    return JSON.parse(fs.readFileSync(file)).smartreminder;
  }
  async function start(host = cli) {
    const token = path.join(state, 'menu-setup.token');
    fs.rmSync(token, { force: true });
    daemon = spawn(process.execPath, [host, 'daemon'], { env, stdio: 'ignore' });
    for (let i = 0; i < 250 && !fs.existsSync(token) && daemon.exitCode === null; i++) await delay(20);
    assert.equal(Number(fs.readFileSync(path.join(state, 'daemon.pid'))), daemon.pid);
    assert(fs.existsSync(token));
  }
  async function api(route = '/inbox', data) {
    const headers = { 'x-agentreminder-setup': fs.readFileSync(path.join(state, 'menu-setup.token'), 'utf8').trim(),
      'x-agentreminder-menu-pid': String(process.pid), 'content-type': 'application/json' };
    const res = await fetch('http://127.0.0.1:' + httpPort + route, {
      method: data ? 'POST' : 'GET', headers, body: JSON.stringify(data),
    });
    assert.equal(res.status, 200);
    return res.json();
  }
  async function run(hooks, event, fields = {}, extra = {}) {
    const handler = hooks[event][0];
    const command = (handler.hooks?.[0] || handler).command;
    const child = spawn('/bin/sh', ['-c', command], { env: { ...env, ...extra }, timeout: 10000 });
    const chunks = [];
    child.stdout.on('data', chunk => chunks.push(chunk));
    child.stdin.end(JSON.stringify({ conversationId: 'chat', cwd: '/tmp/项目', hookEventName: event, ...fields }));
    const [code] = await once(child, 'close');
    assert.equal(code, 0);
    return Buffer.concat(chunks).toString();
  }
  async function pending() {
    for (let i = 0; i < 150; i++) {
      const { approvals } = await api();
      if (approvals.length) return approvals[0];
      await delay(20);
    }
    assert.fail('Expected a live approval');
  }
  return { home, state, file, env, install, start, stop, api, run, pending };
}

module.exports = { fixture };
