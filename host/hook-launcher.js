'use strict';

// Each opt-in launcher has its own executable, private endpoint, token and
// frame validator. Only the process owning the existing HTTP port listens.
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

function privateEntry(file, directory = false) {
  try {
    const stat = fs.lstatSync(file);
    return (directory ? stat.isDirectory() : stat.isFile()) &&
      stat.uid === process.getuid() && !(stat.mode & 0o077);
  } catch { return false; }
}

function digest(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

// SIGKILL cannot run the exit handler. Reclaim only the previous private
// endpoint recorded by this installation, never a live owner's directory.
function reclaim(session, channel) {
  if (!privateEntry(session)) return;
  try {
    if (fs.statSync(session).size > 1024) return;
    const { pid, socket } = JSON.parse(fs.readFileSync(session, 'utf8'));
    if (!Number.isSafeInteger(pid) || pid <= 0 || typeof socket !== 'string' ||
        !socket.startsWith('/tmp/' + channel.prefix) || !socket.endsWith('/' + channel.socket) ||
        !/^[a-zA-Z0-9]{6}$/.test(socket.slice(5 + channel.prefix.length, -channel.socket.length - 1))) return;
    try { process.kill(pid, 0); return; }
    catch (error) { if (error.code !== 'ESRCH') return; }
    const dir = path.dirname(socket);
    if (!privateEntry(dir, true) || !fs.lstatSync(socket).isSocket()) return;
    fs.unlinkSync(socket);
    fs.rmdirSync(dir);
  } catch { /* An unrecognized or expired descriptor can be replaced. */ }
}

function installation(home, channel) {
  const dir = path.resolve(home, channel.directory);
  const launcher = path.join(dir, 'launcher');
  const proof = path.join(dir, 'launcher.sha256');
  const session = path.join(dir, 'session.json');
  const sources = ['HookLauncher.swift', channel.source].map(name => path.join(__dirname, name));

  // A single build can serve all four notice hooks. Keep compatibility with
  // the pilot's installed, single-digest progress launchers.
  const signature = file => [digest(file), ...(channel.shared ? sources.map(digest) : [])].join('\n');

  function prefix(quote) {
    // With no live endpoint (including an older daemon) exec the old command
    // unchanged. The same suffix supplies the fallback argv to the launcher.
    return 'sr_dir=' + quote(dir) + '; if [ ! -L "$sr_dir" ] && [ -x "$sr_dir/launcher" ] && ' +
      '[ ! -L "$sr_dir/launcher" ] && [ -f "$sr_dir/session.json" ] && ' +
      '[ "$sr_dir/launcher" -ot "$sr_dir/session.json" ]; then set -- "$sr_dir/launcher"; ' +
      'else set --; fi; exec "$@" ';
  }

  function valid() {
    try {
      if (!privateEntry(dir, true) || !privateEntry(launcher) || !privateEntry(proof)) return false;
      // A restored binary can have the expected digest and still fail the shell's -x check.
      fs.accessSync(launcher, fs.constants.X_OK);
      return fs.readFileSync(proof, 'utf8') === signature(launcher);
    } catch { return false; }
  }

  function build() {
    if (process.platform !== 'darwin') throw Error('Native hook launchers require macOS');
    if (channel.shared && valid()) return;
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (!privateEntry(dir, true)) throw Error('Unsafe launcher directory');
    const entries = fs.readdirSync(dir);
    if (entries.length && !privateEntry(proof)) throw Error('Launcher directory already in use');
    const work = fs.mkdtempSync(path.join(dir, 'build-'));
    try {
      const output = path.join(work, 'launcher');
      execFileSync('/usr/bin/xcrun', ['swiftc', '-O', '-module-cache-path', path.join(work, 'modules'),
        ...sources, '-o', output], { timeout: 120000 });
      fs.chmodSync(output, 0o700);
      // The first launch of a newly compiled binary can take several seconds.
      // This allowance applies only to opt-in installation, never a hook call.
      execFileSync(output, ['--check'], { timeout: 8000 });
      // macOS /bin/sh compares whole seconds. Require the verified binary
      // to strictly predate the descriptor, even on an immediate first run.
      // Any subsequent rewrite in the descriptor's second must fall back.
      const now = Math.floor(Date.now() / 1000);
      fs.utimesSync(output, now, now - 1);
      fs.writeFileSync(path.join(work, 'proof'), signature(output), { mode: 0o600, flag: 'wx' });
      fs.renameSync(path.join(work, 'proof'), proof);
      fs.renameSync(output, launcher);
      // Invalidate the last session until a daemon verifies the new binary.
      if (privateEntry(session)) fs.unlinkSync(session);
    } finally {
      fs.rmSync(work, { recursive: true, force: true });
    }
  }

  function remove() {
    if (!privateEntry(dir, true) || !privateEntry(proof)) return;
    for (const file of [session, launcher, proof]) {
      if (privateEntry(file)) fs.unlinkSync(file);
    }
    try { fs.rmdirSync(dir); }
    catch (error) { if (!['ENOENT', 'ENOTEMPTY'].includes(error.code)) throw error; }
  }
  return { prefix, build, remove, valid, dir, launcher, session };
}

function listen(channel, home, writePrivateFile, receive, log, localHost) {
  const files = installation(home, channel);
  // Match macOS /bin/sh -ot. A same-second descriptor keeps routing through
  // the original command until we publish a strictly newer one.
  const modifiedSecond = file => Math.floor(fs.statSync(file).mtimeMs / 1000);
  let active;
  function cleanup() {
    if (!active) return;
    const { server, dir, socket, descriptor } = active;
    active = undefined;
    server.close();
    try {
      if (privateEntry(files.dir, true) && privateEntry(files.session) &&
          fs.readFileSync(files.session, 'utf8') === descriptor) fs.unlinkSync(files.session);
    } catch { /* A new owner may already be running. */ }
    try { fs.unlinkSync(socket); } catch { /* Already closed. */ }
    try { fs.rmdirSync(dir); } catch { /* Never remove unrelated contents. */ }
  }
  function refresh() {
    if (process.platform !== 'darwin') return;
    if (active) {
      if (active.starting) return;
      try {
        if (privateEntry(files.launcher) && privateEntry(files.session) &&
            modifiedSecond(files.launcher) < modifiedSecond(files.session)) return;
      } catch { /* Concurrent uninstall or replacement. */ }
      cleanup();
    }
    if (!fs.existsSync(files.dir) || !files.valid()) return;
    try {
      // macOS limits sockaddr_un paths to 103 bytes. The install directory
      // (including spaces, quotes and non-ASCII names) may be much longer.
      reclaim(files.session, channel);
      const dir = fs.mkdtempSync('/tmp/' + channel.prefix);
      const socket = path.join(dir, channel.socket);
      const token = crypto.randomBytes(24).toString('hex');
      const descriptor = JSON.stringify({ v: 1, pid: process.pid, socket, token, localHost });
      const server = net.createServer(stream => {
        stream.on('error', () => {});
        stream.setTimeout(250, () => stream.destroy());
        let line = Buffer.alloc(0);
        stream.on('data', chunk => {
          if (line.length + chunk.length > 4096) return stream.destroy();
          line = Buffer.concat([line, chunk]);
          if (!line.includes(10)) return;
          stream.pause();
          let frame;
          try { frame = JSON.parse(line.toString('utf8')); } catch { /* Reject. */ }
          if (active?.server !== server || frame?.v !== 1 || frame.token !== token || !privateEntry(files.session))
            return stream.end('L');
          try {
            // L means definitely not applied. Never request a retry after
            // uncertain delivery, including an exception in a callback.
            stream.end(receive(frame) ? 'K' : 'L');
          } catch { stream.destroy(); }
        });
      });
      active = { server, dir, socket, descriptor, starting: true };
      server.maxConnections = 64;
      server.on('error', () => {
        if (active?.server === server) cleanup();
        log(channel.directory + ' socket unavailable');
      });
      server.listen(socket, () => {
        if (active?.server !== server) return;
        try {
          fs.chmodSync(socket, 0o600);
          if (!privateEntry(files.dir, true)) return cleanup();
          writePrivateFile(files.session, descriptor);
          active.starting = false;
        } catch { cleanup(); }
      });
      server.unref();
    } catch { cleanup(); }
  }
  process.once('exit', cleanup);
  return refresh;
}

module.exports = function channel(options) {
  return {
    installation: home => installation(home, options),
    listen: (...args) => listen(options, ...args),
  };
};
