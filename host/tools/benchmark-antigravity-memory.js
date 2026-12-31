'use strict';

// Measure only the adapter and its retained timer/ID state. Run with
// node --expose-gc host/tools/benchmark-antigravity-memory.js
const { createMonitor, progressFor } = require('../antigravity');
const { setImmediate } = require('node:timers/promises');
const assert = require('node:assert/strict');

async function main() {
  if (!global.gc) throw Error('Run with node --expose-gc');
  const monitor = createMonitor(() => assert.fail('Unexpected notice'));
  const cfg = { notify: { idle: true } };
  const session = (sessionId, project) => ({ sessionId, project, host: 'test', conversation: 'Chat' });
  const readings = [];
  const sample = async (pairs, cleared = false) => {
    await setImmediate();
    global.gc();
    global.gc();
    const { heapUsed, rss } = process.memoryUsage();
    readings.push({ pairs, cleared, heapUsed, rss });
  };
  await sample(0);
  const send = frame => monitor.receive(progressFor(frame, session, cfg, en => en), true);
  for (let i = 1; i <= 100000; ++i) {
    const frame = { v: 1, project: 'demo', tool: 'read_file', sessionId: 'chat-' + i, toolId: 'tool-' + i };
    send({ ...frame, event: 'PreToolUse' });
    send({ ...frame, event: 'PostToolUse' });
    if ([5000, 20000, 50000, 100000].includes(i)) await sample(i);
  }
  monitor.clear();
  await sample(100000, true);
  console.log(JSON.stringify({ node: process.version, readings }));
}

main().catch(error => { console.error(error); process.exitCode = 1; });
