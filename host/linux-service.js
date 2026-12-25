'use strict';

// Opt-in service for the default installation. Never replace a user's own unit.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');

const name = 'smartreminder.service';
const marker = '# Managed by SmartReminder install.sh --systemd\n';
const home = os.homedir();
const state = path.join(home, '.agentreminder');
const config = process.env.XDG_CONFIG_HOME;
const unit = path.join(config && path.isAbsolute(config) ? config : path.join(home, '.config'), 'systemd/user', name);

function quote(value) {
  if (/[\x00-\x1f\x7f]/.test(value)) throw Error('Unsupported control character in service path');
  return '"' + value.replace(/["\\]/g, '\\$&').replaceAll('%', '%%').replaceAll('$', '$$$$') + '"';
}

function render(node, script) {
  return marker + `[Unit]
Description=SmartReminder host

[Service]
Type=exec
ExecStart=${quote(node)} ${quote(script)} daemon
Restart=on-failure
RestartSec=5
UMask=0077
NoNewPrivileges=true

[Install]
WantedBy=default.target
`;
}

function systemctl(...args) {
  return execFileSync('systemctl', ['--user', ...args], { encoding: 'utf8', timeout: 15000 }).trim();
}

function owned(dir) {
  if (path.resolve(dir) !== state) return false;
  const entry = fs.lstatSync(unit, { throwIfNoEntry: false });
  return !!entry?.isFile() && fs.readFileSync(unit, 'utf8').startsWith(marker);
}

function start(dir) {
  if (!owned(dir)) return false;
  systemctl('start', name);
  return true;
}

function remove(dir) {
  if (!owned(dir)) return;
  systemctl('disable', '--now', name);
  fs.unlinkSync(unit);
  systemctl('daemon-reload');
}

function restore({ active, enabled, previous }) {
  if (!active) try { systemctl('stop', name); } catch { /* might not have started */ }
  if (!enabled) try { systemctl('disable', name); } catch { /* might not be enabled */ }
  if (previous) fs.writeFileSync(unit, previous);
  else fs.rmSync(unit, { force: true });
  systemctl('daemon-reload');
}

async function install({ HOME_DIR, call, localize }, receipt) {
  if (path.resolve(HOME_DIR) !== state) throw Error('--systemd requires ~/.agentreminder');
  const existing = fs.lstatSync(unit, { throwIfNoEntry: false });
  // Some systemctl versions return a non-zero status for an unloaded unit.
  let fragment;
  try { fragment = systemctl('show', '--property=FragmentPath', '--value', name); }
  catch (error) {
    if (error.status !== 4) throw error;
  }
  if ((existing && !owned(state)) || (fragment && fragment !== unit)) {
    throw Error(localize('Another smartreminder.service already exists.', '已有其他 smartreminder.service 服务。'));
  }
  const previous = existing && fs.readFileSync(unit, 'utf8');
  const content = render(process.execPath, path.join(__dirname, 'agentreminder.js'));
  fs.mkdirSync(path.dirname(unit), { recursive: true, mode: 0o700 });
  const temporary = unit + '.' + process.pid;
  const enabled = existing && systemctl('show', '--property=UnitFileState', '--value', name) === 'enabled';
  const active = existing && systemctl('show', '--property=ActiveState', '--value', name) === 'active';
  const original = { active, enabled, previous };
  fs.writeFileSync(temporary, content, { flag: 'wx', mode: 0o600 });
  try { fs.renameSync(temporary, unit); }
  finally { fs.rmSync(temporary, { force: true }); }
  try {
    systemctl('daemon-reload');
    systemctl('enable', '--now', name);
    // A forwarded port or a detached daemon is not the unit we just started.
    for (let n = 0; n < 40; n++) {
      const status = await call('GET', '/status', null, 500).catch(() => null);
      if (status?.pid > 1 && status.pid === Number(systemctl('show', '--property=MainPID', '--value', name))) {
        fs.writeFileSync(receipt, JSON.stringify(original), { flag: 'wx', mode: 0o600 });
        if (active) console.log(localize('Already running. After pending work finishes, run systemctl --user restart smartreminder.',
          '服务正在运行。处理完待办后，请执行 systemctl --user restart smartreminder。'));
        return;
      }
      await delay(100);
    }
    throw Error(localize('Check the local port and journalctl --user -u smartreminder.',
      '请检查本地端口及 journalctl --user -u smartreminder。'));
  } catch (error) {
    restore(original);
    throw error;
  }
}

async function main() {
  const [action, receipt] = process.argv.slice(2);
  if (action === 'install') return install(require('./agentreminder'), receipt);
  if (action === 'restore' && owned(state)) restore(JSON.parse(fs.readFileSync(receipt, 'utf8')));
}

if (require.main === module) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
module.exports = { render, start, remove, install };
