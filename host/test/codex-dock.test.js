'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

function fixture(t, settings) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'agentreminder-dock-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const state = path.join(home, '.agentreminder');
  const stateFile = path.join(home, 'simulated-launchd.json');
  const preload = path.join(home, 'launchctl.cjs');
  const cli = path.join(home, 'codex');
  const plist = path.join(home, 'Library/LaunchAgents/com.agentreminder.codex-dock.plist');
  const shim = path.join(state, 'dock-codex-cli');
  const enabled = path.join(state, 'codex-dock-enabled');
  fs.mkdirSync(state);
  fs.mkdirSync(path.dirname(plist), { recursive: true });
  fs.writeFileSync(cli, '#!/bin/sh\n', { mode: 0o700 });
  fs.writeFileSync(stateFile, JSON.stringify(settings));
  fs.writeFileSync(preload, `
    const fs = require('node:fs');
    const childProcess = require('node:child_process');
    const launchd = process.env.DOCK_TEST_STATE;
    childProcess.spawnSync = (program, args) => {
      const [command, target] = args;
      const state = JSON.parse(fs.readFileSync(launchd));
      const success = stdout => ({ status: 0, stdout: stdout || '', stderr: '' });
      if (program === '/bin/ps') {
        if (state.psFailed) return { status: 1 };
        if (args.includes('args=')) {
          if (args[2] !== '201' || !state.command) throw new Error('unrelated process arguments');
          return success(state.command);
        }
        return success(' 201 101 ' + process.env.AGENTREMINDER_CODEX_REAL_CLI + '\\n 101 1 ' + (state.parent || '/usr/bin/node'));
      }
      if (program !== '/bin/launchctl') throw new Error('unexpected executable');
      if (command === 'print' && target.includes('codex-dock')) {
        return state.loaded ? success() : { status: 1 };
      }
      if (command === 'print') {
        return success('environment = {\\n' + (state.override ? 'CODEX_CLI_PATH => ' + state.override + '\\n' : '') + '}\\n');
      }
      if (command === 'print-disabled') {
        return success(state.disabled ? '"com.agentreminder.codex-dock" => disabled\\n' : '');
      }
      if (command === 'bootout') state.loaded = false;
      else if (command === 'asuser' && args[3] === 'setenv') state.override = args[5];
      else if (command === 'asuser' && args[3] === 'unsetenv') delete state.override;
      else throw new Error('unexpected launchctl command: ' + args.join(' '));
      fs.writeFileSync(launchd, JSON.stringify(state));
      return success();
    };
  `);
  const existing = '# Managed by AgentReminder Dock integration\n';
  const status = () => JSON.parse(fs.readFileSync(stateFile));
  const resetEnvironment = (override = '') => fs.writeFileSync(stateFile, JSON.stringify({ ...status(), override }));
  const legacy = () => [plist, shim].forEach(file => fs.writeFileSync(file, existing, { mode: 0o700 }));
  const run = (command, overrideEnv = {}) => execFileSync(process.execPath, ['--require', preload, path.resolve(__dirname, '../configure-codex-dock.js'), command], {
    env: { ...process.env, HOME: home, AGENTREMINDER_CODEX_REAL_CLI: cli, DOCK_TEST_STATE: stateFile, ...overrideEnv }, encoding: 'utf8',
  });
  return { plist, enabled, shim, status, resetEnvironment, legacy, run,
    update: changes => fs.writeFileSync(stateFile, JSON.stringify({ ...status(), ...changes })) };
}

test('GUI login can prepare sync before the bell starts, without rewriting the installation', { skip: process.platform !== 'darwin' }, t => {
  const { run, shim, enabled, plist, status, resetEnvironment } = fixture(t, {});
  run('prepare-login');
  assert.deepEqual(status(), {});
  run('install');
  const original = fs.statSync(shim);
  resetEnvironment();
  run('prepare-login');
  const inherited = status().override;
  assert.equal(inherited, shim);
  run('restore');
  assert.equal(status().override, inherited);
  assert.equal(fs.statSync(shim).ino, original.ino);
  assert(!fs.existsSync(plist));
  assert(fs.existsSync(enabled));
  resetEnvironment('/another/cli');
  run('prepare-login');
  assert.equal(status().override, '/another/cli');
  run('uninstall');
  resetEnvironment();
  run('prepare-login');
  assert.equal(status().override, '');
});

test('early preparation leaves missing, foreign or unusable shims alone', { skip: process.platform !== 'darwin' }, t => {
  const { shim, run, resetEnvironment, status } = fixture(t, {});
  run('install');
  resetEnvironment();
  fs.chmodSync(shim, 0o600);
  assert.throws(() => run('prepare-login'), /EACCES/);
  fs.unlinkSync(shim);
  run('prepare-login');
  fs.symlinkSync(process.execPath, shim);
  assert.throws(() => run('prepare-login'), /Existing configuration|已存在其他配置/);
  assert.equal(status().override, '');
  assert.equal(fs.readlinkSync(shim), process.execPath);
});

test('late bell restore distinguishes a direct desktop server from CLI, probes and a live bridge', { skip: process.platform !== 'darwin' }, t => {
  const app = '/Custom Apps/ChatGPT.app';
  const parent = app + '/Contents/Frameworks/Codex Helper.app/Contents/MacOS/Codex Helper';
  const { shim, run, update, resetEnvironment } = fixture(t, { parent, command: 'codex app-server' });
  const read = () => JSON.parse(run('status', { AGENTREMINDER_CODEX_APP: app }));
  assert.equal(read().directDesktop, false);
  run('install');
  resetEnvironment();
  run('restore');
  assert.equal(read().dockOverrideActive, true);
  assert.equal(read().directDesktop, true);
  assert.equal(read().bridgeRunning, false);
  update({ command: 'codex app-server --listen stdio://' });
  assert.equal(read().directDesktop, true);
  for (const command of ['codex --version', 'codex app-server daemon', 'codex app-server --print-startup-config',
    'codex app-server --listen=unix://']) {
    update({ command });
    assert.equal(read().directDesktop, false);
  }
  for (const parent of ['/usr/bin/node', '/usr/bin/zsh', '/Other/ChatGPT.app/Contents/MacOS/ChatGPT']) {
    update({ parent, command: null });
    assert.equal(read().directDesktop, false);
  }
  update({ psFailed: true });
  assert.equal(read().bridgeRunning, null);
  update({ psFailed: false, parent, command: 'codex app-server' });
  fs.writeFileSync(path.join(path.dirname(shim), 'codex-bridge-101.pid'), '201');
  assert.equal(read().bridgeRunning, true);
  assert.equal(read().directDesktop, false);
});

test('restoring an enabled Codex bridge uses the desktop app at its new location', { skip: process.platform !== 'darwin' }, t => {
  const { shim, run, status, resetEnvironment } = fixture(t, { loaded: false });
  run('install');
  const app = path.join(path.dirname(shim), 'Nonstandard apps/Codex.app');
  const executable = path.join(app, 'Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex');
  fs.mkdirSync(path.dirname(executable), { recursive: true });
  fs.writeFileSync(executable, '#!/bin/sh\n', { mode: 0o700 });
  resetEnvironment();
  run('restore', { AGENTREMINDER_CODEX_APP: app, AGENTREMINDER_CODEX_REAL_CLI: '' });
  assert(fs.readFileSync(shim, 'utf8').includes(executable));
  assert.equal(status().override, shim);
});

test('the menu takes over the enabled legacy Codex login configuration and restores it after a login', { skip: process.platform !== 'darwin' }, t => {
  const { plist, enabled, shim, status, resetEnvironment, legacy, run } = fixture(t, { loaded: true });
  legacy();
  run('restore');
  assert(!fs.existsSync(plist));
  assert(fs.existsSync(enabled));
  assert.deepEqual(status(), { loaded: false, override: shim });
  resetEnvironment();
  run('restore');
  assert.equal(status().override, shim);
  resetEnvironment('/path/to/another-cli');
  run('restore');
  assert.equal(status().override, '/path/to/another-cli');
  run('uninstall');
  assert(!fs.existsSync(enabled));
  assert.equal(status().override, '/path/to/another-cli');
});

test('migration respects a disabled legacy item and a fresh opt-in creates no LaunchAgent', { skip: process.platform !== 'darwin' }, t => {
  const { plist, enabled, shim, status, legacy, run } = fixture(t, { loaded: false, disabled: true });
  legacy();
  run('restore');
  assert(!fs.existsSync(plist));
  assert(!fs.existsSync(enabled));
  assert.equal(status().override, undefined);
  run('install');
  assert(fs.existsSync(enabled));
  assert(!fs.existsSync(plist));
  assert.equal(status().override, shim);
  run('uninstall');
  assert(!fs.existsSync(enabled));
  assert.equal(status().override, undefined);
});

test('a saved Dock override alone or a stale process marker cannot report a connection', { skip: process.platform !== 'darwin' }, t => {
  const { shim, run } = fixture(t, { loaded: false });
  run('install');
  const marker = path.join(path.dirname(shim), 'codex-bridge-101.pid');
  assert.equal(JSON.parse(run('status')).dockOverrideActive, true);
  assert.equal(JSON.parse(run('status')).bridgeRunning, false);
  fs.writeFileSync(marker, '200');
  assert.equal(JSON.parse(run('status')).bridgeRunning, false);
  fs.writeFileSync(marker, '201');
  assert.equal(JSON.parse(run('status')).bridgeRunning, true);
  assert(!JSON.parse(run('status')).bridgeNeedsRestart);
  fs.utimesSync(marker, 1, 1);
  assert.equal(JSON.parse(run('status')).bridgeNeedsRestart, true);
});
