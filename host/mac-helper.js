'use strict';

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');

const executable = path.join(__dirname, 'bluetooth', 'smartreminder-helper');
function available() {
  if (process.platform !== 'darwin') return false;
  try { fs.accessSync(executable, fs.constants.X_OK); return true; } catch { return false; }
}

// One native process per local daemon. A monotonically increasing channel
// distinguishes a reconnect from late callbacks for the previous connection.
class MacHelper {
  constructor(launch) {
    this.available = launch ? () => true : available;
    this.launch = launch || (() => spawn(executable, ['--shared'], { stdio: ['pipe', 'pipe', 'ignore'] }));
    this.channels = new Map();
    this.sequence = 0;
    this.awake = false;
  }

  start() {
    const child = this.child = this.launch();
    const failed = () => {
      if (child !== this.child) return;
      this.child = undefined;
      this.failed = undefined;
      if (child.exitCode === null && !child.killed) child.kill();
      this.awake = false;
      this.powerRequest?.finish(false);
      const clients = [...this.channels.values()];
      this.channels.clear();
      for (const receive of clients) receive({ status: 'helper-failed', closed: true });
    };
    this.failed = failed;
    child.once('error', failed);
    child.once('close', failed);
    child.stdin.on('error', failed);
    child.stdout.on('error', failed);
    const lines = readline.createInterface({ input: child.stdout });
    lines.on('error', failed);
    lines.on('line', line => {
      if (child !== this.child) return;
      let event;
      try { event = JSON.parse(line); } catch { return failed(); }
      if (!Number.isSafeInteger(event?.channel)) return failed();
      if (this.powerRequest?.channel === event.channel) {
        this.awake = event.status === 'awake';
        this.powerRequest.finish(this.awake);
      } else {
        const receive = this.channels.get(event.channel);
        if (event.closed) this.channels.delete(event.channel);
        if (receive) receive(event);
      }
      this.stopIfIdle();
    });
  }

  send(message) {
    try {
      if (!this.child) this.start();
      this.child.stdin.write(JSON.stringify(message) + '\n');
    } catch {
      // A synchronous launch error must not escape a Bluetooth retry timer.
      const receive = this.channels.get(message.channel);
      if (receive) {
        this.channels.delete(message.channel);
        queueMicrotask(() => receive({ status: 'helper-failed', closed: true }));
      }
      if (this.powerRequest?.channel === message.channel) this.powerRequest.finish(false);
    }
  }

  stopIfIdle() {
    if (!this.child || this.channels.size || this.awake || this.powerRequest) return;
    const child = this.child;
    this.child = undefined;
    this.failed = undefined;
    child.stdin.end();
  }

  connect(id, receive) {
    const channel = ++this.sequence;
    this.channels.set(channel, receive);
    this.send({ op: 'open', channel, id });
    return {
      write: bytes => {
        if (this.channels.has(channel)) this.send({ op: 'write', channel, data: bytes.toString('base64') });
      },
      close: () => {
        if (!this.channels.delete(channel)) return;
        this.send({ op: 'close', channel });
        this.stopIfIdle();
      },
    };
  }

  setPower(enabled) {
    if (this.powerRequest?.enabled === enabled) return this.powerRequest.promise;
    if (!this.powerRequest && this.awake === enabled) return enabled;
    this.powerRequest?.finish(false);
    const channel = ++this.sequence;
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    const timer = setTimeout(() => this.failed(), 2000);
    const finish = active => {
      clearTimeout(timer);
      this.powerRequest = undefined;
      resolve(active);
    };
    this.powerRequest = { enabled, channel, promise, finish };
    this.send({ op: 'power', channel, enabled });
    return promise;
  }
}

function createSleepPrevention(helper, log) {
  const supported = process.platform === 'darwin';
  let enabled = false, fallback;
  const active = () => helper.awake || Boolean(fallback?.pid && !fallback.killed &&
    fallback.exitCode === null && fallback.signalCode === null);

  async function ensureActive() {
    if (!enabled || (helper.awake && !helper.powerRequest) || (fallback && !helper.child)) return;
    if (helper.available() && await helper.setPower(true)) {
      if (fallback && !fallback.killed) fallback.kill();
      return;
    }
    if (!enabled || helper.powerRequest || helper.awake || fallback) return;
    // Preserve the existing protection if the signed helper cannot start.
    const child = fallback = spawn('/usr/bin/caffeinate', ['-i', '-w', String(process.pid)], { stdio: 'ignore' });
    child.unref();
    const stopped = reason => {
      if (fallback !== child) return;
      fallback = undefined;
      if (!enabled || helper.awake) return;
      if (child.killed) void ensureActive();
      else log('sleep prevention stopped', reason);
    };
    child.once('error', error => stopped(error.code || error.message));
    child.once('exit', (code, signal) => stopped(signal || code));
  }

  return {
    supported, ensureActive,
    status: () => ({ supported, enabled, active: enabled && active() }),
    setEnabled(value) {
      enabled = supported && value === true;
      if (enabled) return ensureActive();
      if (fallback && !fallback.killed) fallback.kill();
      return helper.setPower(false);
    },
  };
}

module.exports = { available, MacHelper, createSleepPrevention };
