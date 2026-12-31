'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { stopLocalDaemon, HOME_DIR, hookSettings, shellQuote, managedHookAgent } = require('./smartreminder');
const { uninstallIfInstalled } = require('./configure-codex-dock');
const { removeDesktopInbox } = require('./desktop-inbox');
const antigravity = require('./antigravity');
const defaultState = path.join(os.homedir(), '.agentreminder');
const customInstallation = path.resolve(HOME_DIR) !== defaultState;
const launchers = require('./launchers');
const runtime = path.resolve(HOME_DIR, 'app');
const roots = new Set([runtime]);
if (fs.existsSync(runtime)) roots.add(fs.realpathSync(runtime));
if (!customInstallation) roots.add(path.dirname(__dirname));
const installedCommandPaths = [...roots].flatMap(root => ['smartreminder.js', 'agentreminder.js']
  .map(file => ' ' + shellQuote(path.join(root, 'host', file)) + ' hook --agent '));
const matchesHost = hook => installedCommandPaths.some(cmd => hook.command.includes(cmd));

let english = require('./smartreminder').serviceLanguage() === 'en';
function say(chinese, translation) { console.log(english ? translation : chinese); }

function hookEdits(agent, file) {
  if (!fs.existsSync(file)) return null;
  const target = fs.realpathSync(file);
  const mode = fs.statSync(target).mode & 0o777;
  let settings;
  try { settings = JSON.parse(fs.readFileSync(target, 'utf8')); }
  catch (error) { throw new Error(`无法读取 hook 配置 ${file}`, { cause: error }); }
  if (agent === 'antigravity') {
    const removed = antigravity.removeHooks(settings, hook => managedHookAgent(hook) === agent && matchesHost(hook));
    return removed ? { target, mode, settings, removed } : null;
  }
  const hooks = settings?.hooks;
  if (!hooks || typeof hooks !== 'object' || Array.isArray(hooks)) return null;

  let removed = 0;
  for (const [event, groups] of Object.entries(hooks)) {
    if (!Array.isArray(groups)) continue;
    const remaining = [];
    for (const group of groups) {
      if (!Array.isArray(group?.hooks)) { remaining.push(group); continue; }
      const kept = group.hooks.filter(hook => hook?.type !== 'command' ||
        typeof hook.command !== 'string' || managedHookAgent(hook) !== agent ||
        !matchesHost(hook));
      const count = group.hooks.length - kept.length;
      removed += count;
      if (kept.length || !count) remaining.push(count ? { ...group, hooks: kept } : group);
    }
    if (remaining.length) hooks[event] = remaining;
    else if (groups.length) delete hooks[event];
  }
  return removed ? { target, mode, settings, removed } : null;
}

function writeHooks({ target, mode, settings, removed }) {
  const temp = `${target}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temp, JSON.stringify(settings, null, 2) + '\n', { mode, flag: 'wx' });
    fs.renameSync(temp, target);
  } finally { fs.rmSync(temp, { force: true }); }
  say(`已移除 ${removed} 个 SmartReminder hooks · ${target}`, `Removed ${removed} SmartReminder hooks from ${target}`);
}

const privateApps = launchers.names.filter(name => launchers.inspect(path.join(runtime, name), HOME_DIR));
const installedFiles = [
  'language', 'device-guide-shown', 'host/help.zh.md', 'host/help.en.md',
  'host/smartreminder.js', 'host/agentreminder.js', 'host/launchers.js', 'host/mac-helper.js', 'host/linux-service.js',
  'host/device-pairing.js', 'host/tailnet.js', 'host/smartreminder-mesh', 'host/smart-mesh', 'host/workbuddy.js', 'host/antigravity.js', 'host/desktop-inbox.js',
  'host/bluetooth.js', 'host/wifi.js', 'host/bluetooth/smartreminder-helper', 'host/bluetooth/agentreminder-bluetooth', 'host/event-model.js',
  'host/agent-adapters.js', 'host/command-hooks.js',
  'host/antigravity-progress.js', 'host/AntigravityProgress.swift',
  'host/hook-launcher.js', 'host/HookLauncher.swift', 'host/agent-notices.js', 'host/AgentNotices.swift',
  'host/codex-hooks.js', 'host/codex-voice.js', 'host/voice-history.js', 'host/voice-desktop.js', 'host/codex-approval-proxy.js', 'host/codex-approval-cli', 'host/open-codex.sh', 'host/configure-codex-dock.js',
  'host/tools/hardware-check.js', 'integrations/dsh/cordis.patch.yml', 'flash.sh',
  ...['bootloader.bin', 'partitions.bin', 'boot_app0.bin', 'firmware.bin', 'SHA256SUMS', 'THIRD-PARTY-NOTICES.txt']
    .map(file => `firmware/release/waveshare-amoled-2.16/${file}`),
  ...['AgentReminder-AI-Passport-app.bin', 'AgentReminder-AI-Passport-full.bin', 'SHA256SUMS']
    .map(file => `firmware/release/folotoy-ai-passport/${file}`),
  ...privateApps.flatMap(name => [
    'Info.plist', 'MacOS/SmartReminder', 'MacOS/AgentReminder', 'Resources/Installation.json', '_CodeSignature/CodeResources',
    'Library/LaunchAgents/io.github.popomars.agentreminder.codex-login.plist',
    'Resources/SmartReminder.icns', 'Resources/help.zh.md', 'Resources/help.en.md', 'Resources/waveshare-amoled-2.16.sha256',
    'Resources/folotoy-ai-passport.sha256', 'Resources/en.lproj/InfoPlist.strings', 'Resources/zh-Hans.lproj/InfoPlist.strings',
  ].map(file => `${name}/Contents/${file}`)),
  'host/uninstall.js', 'uninstall.sh',
];
const installedDirs = ['', 'host', 'host/bluetooth', 'host/tools', 'integrations', 'integrations/dsh',
  ...privateApps.flatMap(name => ['', 'Contents', 'Contents/MacOS', 'Contents/Library', 'Contents/Library/LaunchAgents',
    'Contents/Resources', 'Contents/_CodeSignature', 'Contents/Resources/en.lproj', 'Contents/Resources/zh-Hans.lproj']
    .map(dir => path.join(name, dir))),
  'firmware', 'firmware/release', 'firmware/release/waveshare-amoled-2.16', 'firmware/release/folotoy-ai-passport']
  .map(dir => path.resolve(HOME_DIR, 'app', dir));

function checkInstalledDirectories() {
  for (const dir of installedDirs) {
    const info = fs.lstatSync(dir, { throwIfNoEntry: false });
    if (info && !info.isDirectory()) throw new Error(`安装路径不是普通目录：${dir}`);
  }
}

function unlinkAlias(dir, expected) {
  const alias = path.join(dir, 'AgentReminder.app');
  if (fs.lstatSync(alias, { throwIfNoEntry: false })?.isSymbolicLink() && fs.readlinkSync(alias) === expected) {
    fs.unlinkSync(alias);
  }
}

function removeRuntime() {
  launchers.removeShortcut(HOME_DIR);
  if (privateApps.includes('SmartReminder.app')) unlinkAlias(runtime, 'SmartReminder.app');
  const applications = path.join(os.homedir(), 'Applications');
  unlinkAlias(applications, path.join(runtime, 'AgentReminder.app'));
  if (!customInstallation && process.platform === 'darwin') {
    for (const name of launchers.names) {
      const app = launchers.inspect(path.join(applications, name), HOME_DIR);
      if (!app) continue;
      if (app.info.AgentReminderSupportsLoginItem && fs.existsSync(path.join(HOME_DIR, 'login-item-registered'))) {
        try {
          execFileSync(app.executable, ['--unregister-login'], { timeout: 5000, stdio: 'ignore' });
        } catch (_) { say('未能注销登录项。可在系统设置中移除。', 'Could not unregister the login item. Remove it in System Settings.'); }
      }
      if (name === 'SmartReminder.app') unlinkAlias(applications, name);
      fs.rmSync(app.bundle, { recursive: true, force: true });
    }
  }
  for (const file of installedFiles) fs.rmSync(path.join(installedDirs[0], file), { force: true });
  for (const dir of installedDirs.slice().reverse()) {
    try { fs.rmdirSync(dir); }
    catch (error) { if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error; }
  }
}

async function main(args = process.argv.slice(2)) {
  if (args[0] === '--lang' && ['zh', 'en'].includes(args[1])) {
    english = args[1] === 'en';
    args.splice(0, 2);
  }
  if (args.length) {
    if (args.length !== 1 || !['-h', '--help'].includes(args[0])) process.exitCode = 2;
    say('用法：smartreminder uninstall [--lang zh|en]\n卸载这台电脑上的 SmartReminder，保留配对记录和日志。',
      'Usage: smartreminder uninstall [--lang zh|en]\nRemove SmartReminder from this computer and retain pairing data and logs.');
    return;
  }

  checkInstalledDirectories();
  const edits = Object.entries(hookSettings).map(([agent, file]) => hookEdits(agent, file)).filter(Boolean);
  if (process.platform === 'linux') require('./linux-service').remove(HOME_DIR);
  if (!customInstallation && uninstallIfInstalled()) say('已撤销 SmartReminder 的 Dock 启动配置。', 'Removed the SmartReminder Dock configuration.');
  for (const edit of edits) writeHooks(edit);
  if (await stopLocalDaemon()) say('已停止本机 SmartReminder 服务。', 'Stopped the local SmartReminder daemon.');
  fs.rmSync(path.join(HOME_DIR, 'codex-voice-history.json'), { force: true });
  removeDesktopInbox(HOME_DIR);
  fs.rmSync(path.join(HOME_DIR, 'menu-setup.token'), { force: true });
  require('./antigravity-progress').installation(HOME_DIR).remove();
  require('./agent-notices').installation(HOME_DIR).remove();
  removeRuntime();
  say('SmartReminder 主机服务已卸载。配对记录和日志已保留，请重开正在运行的 agent。',
    'SmartReminder host software was removed. Pairing data and logs were retained. Restart any running agent apps.');
}

module.exports = { main };
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
