'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const names = ['SmartReminder.app', 'AgentReminder.app'];

// Do not open, probe or remove another installation that happens to have the
// same name. Both generations have the same identity and state directory.
function inspect(bundle, state) {
  try {
    if (!fs.lstatSync(bundle).isDirectory()) return;
    const contents = path.join(bundle, 'Contents');
    const config = JSON.parse(fs.readFileSync(path.join(contents, 'Resources/Installation.json'), 'utf8'));
    if (config.statePath !== fs.realpathSync(state)) return;
    const info = JSON.parse(execFileSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', path.join(contents, 'Info.plist')],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
    if (info.CFBundleIdentifier !== 'io.github.popomars.agentreminder.menu' ||
        !['SmartReminder', 'AgentReminder'].includes(info.CFBundleExecutable)) return;
    return { bundle, info, executable: path.join(contents, 'MacOS', info.CFBundleExecutable) };
  } catch { /* Absent, unreadable or unrelated. */ }
}

function installed(state) {
  if (process.platform !== 'darwin') return;
  for (const name of names) {
    for (const dir of [path.join(state, 'app'), path.join(os.homedir(), 'Applications')]) {
      const app = inspect(path.join(dir, name), state);
      if (app) return app;
    }
  }
}

// A private installation must never redirect the user's default command.
const home = os.homedir();
const standard = path.join(home, '.agentreminder');

function commandPaths(state) {
  const root = path.resolve(state);
  const directory = root === standard ? path.join(home, '.local') : root;
  return { shortcut: path.join(directory, 'bin', 'smartreminder'),
    target: root === standard ? path.join(root, 'app', 'host', 'smartreminder.js') : '../app/host/smartreminder.js' };
}

// An installed private command must continue to use its own state even
// when opened from Finder or a new shell without AGENTREMINDER_HOME.
function stateDirectory() {
  if (process.env.AGENTREMINDER_HOME) return path.resolve(process.env.AGENTREMINDER_HOME);
  const app = path.dirname(__dirname);
  const root = path.dirname(app);
  if (path.basename(app) !== 'app' || !fs.existsSync(path.join(app, 'language')) ||
      !fs.existsSync(path.join(app, 'uninstall.sh'))) return standard;
  return fs.existsSync(standard) && fs.realpathSync(standard) === root ? standard : root;
}

function ownsShortcut({ shortcut, target }) {
  return fs.lstatSync(shortcut, { throwIfNoEntry: false })?.isSymbolicLink() &&
    fs.readlinkSync(shortcut) === target;
}

function installShortcut(state) {
  const paths = commandPaths(state);
  fs.mkdirSync(path.dirname(paths.shortcut), { recursive: true, mode: 0o700 });
  try { fs.symlinkSync(paths.target, paths.shortcut); }
  catch (error) { if (error.code !== 'EEXIST' || !ownsShortcut(paths)) throw error; }
  return paths.shortcut;
}

function removeShortcut(state) {
  const paths = commandPaths(state);
  if (ownsShortcut(paths)) fs.unlinkSync(paths.shortcut);
}

// Activation can fail after a manual install has changed hook paths. Keep
// the prior contents in the installer's private staging directory only.
function snapshot(file) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile()) throw Error('Expected a regular settings file');
  return { mode: stat.mode & 0o777, data: fs.readFileSync(file, 'base64') };
}

function trackInstall(receipt, files) {
  const before = files.map(file => {
    const target = fs.existsSync(file) ? fs.realpathSync(file) : file;
    return { target, previous: snapshot(target) };
  });
  return () => {
    for (const item of before) {
      const next = snapshot(item.target);
      if (next?.data === item.previous?.data) continue;
      fs.appendFileSync(receipt, JSON.stringify({ ...item, next }) + '\n', { mode: 0o600 });
    }
  };
}

function restoreInstall(receipt) {
  for (const line of fs.readFileSync(receipt, 'utf8').trim().split('\n').reverse()) {
    const { target, previous, next } = JSON.parse(line);
    // Never roll back a subsequent edit by the agent or user.
    if (snapshot(target)?.data !== next?.data) continue;
    if (!previous) fs.unlinkSync(target);
    else {
      fs.writeFileSync(target, previous.data, { encoding: 'base64', mode: previous.mode });
      fs.chmodSync(target, previous.mode);
    }
  }
}

module.exports = { names, inspect, installed, stateDirectory, installShortcut, removeShortcut, trackInstall, restoreInstall };
