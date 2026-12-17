'use strict';

// Send a synthetic session through the actual Swift client and Node listener.
// No Keychain, Hub or network helper is involved.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { setTimeout: sleep } = require('node:timers/promises');
const { watchAccount } = require('../tailnet');

async function check(root, state, length) {
  const dir = path.join(state, 'teneva');
  const socket = path.join(dir, 'session.sock');
  assert.equal(Buffer.byteLength(socket), length);
  const issues = [];
  const stop = watchAccount(state, {}, () => {}, (_, issue) => issues.push(issue), path.join(root, 'missing'));
  try {
    assert.equal(fs.existsSync(socket), length < 104);
    fs.writeFileSync(path.join(dir, 'account.json'), 'ready:' + randomUUID().toUpperCase());
    execFileSync(process.argv[2], ['--hub-session', dir]);
    // Only a correctly authenticated, current session attempts to launch the helper.
    for (let n = 0; n < 100 && !issues.length; ++n) await sleep(20);
    assert.deepEqual(issues, ['mesh-missing'], 'Swift to Node handoff at ' + length + ' bytes');
  } finally { stop(); }
}

async function run() {
  const root = fs.mkdtempSync('/tmp/sr-');
  try {
    for (const [length, name] of [[103, 'ascii'], [104, 'ascii'], [103, '测试 é'], [104, '测试 é'],
                                  [114, '测试 é'], [220, '测试 é']]) {
      const prefix = path.join(root, name + length + '-');
      const fill = length - Buffer.byteLength(path.join(prefix, 'teneva/session.sock'));
      await check(root, prefix + 'x'.repeat(fill), length);
    }
    console.log('Swift to Node Hub session handoff passed at 103, 104, 114 and 220 bytes');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
