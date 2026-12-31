'use strict';

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const release = '51ae42387a9a84a4b54b0876b3451e72649ab8d2';
const inboxRelease = 'ef36a914f6ae78009ebe8d5bd7bc1d4f4b501095';
const baseline = 'b3ca60af73062b27802dd3632a96cbe5cd4d548f';

function checkout(home, revision) {
  const dest = path.join(home, revision);
  fs.mkdirSync(dest);
  const archive = path.join(dest, 'runtime.tar');
  execFileSync('git', ['archive', '--output', archive, revision, 'host/*.js'], { cwd: path.join(__dirname, '../../..') });
  execFileSync('tar', ['-xf', archive, '-C', dest]);
  return path.join(dest, revision === inboxRelease ? 'host/smartreminder.js' : 'host/agentreminder.js');
}

module.exports = { checkout, release, baseline, inboxRelease };
