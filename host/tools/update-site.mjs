// Build a Pages directory from the exact published commit and its verified tar.
// Keep previous objects in this dedicated directory for in-flight updates.
import { execFileSync } from 'node:child_process';
import { createHash, createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname } from 'node:path';
import assert from 'node:assert/strict';

// Isolated migration tests exercise the same publisher without production keys.
const testing = process.argv[2] === '--test-site';
const revision = testing ? 'b'.repeat(40) : process.argv[2];
assert.match(revision, /^[0-9a-f]{40}$/);
const directory = testing ? process.argv[3] : 'dist/update-site';
const blob = (commit, file) =>
  execFileSync('git', ['show', commit + ':' + file], {maxBuffer: 25 * 1024 * 1024});
const show = file => testing ? readFileSync(file) : blob(revision, file);
const sha = data => createHash('sha256').update(data).digest('hex');
const [digest, filename] = show('release-package.sha256').toString().trim().split('  ');
assert.match(filename, /^AgentReminder-\d+\.\d+\.\d+-[a-f0-9]{12}\.tar$/);
const publicName = filename.replace(/^AgentReminder-/, 'SmartReminder-');
const archive = testing ? process.argv[4] : 'dist/' + publicName;
const bytes = readFileSync(archive);
assert.equal(sha(bytes), digest);
assert(bytes.length > 0 && bytes.length <= 64 * 1024 * 1024);
const extract = file => execFileSync('tar', ['-xOf', archive, file], {maxBuffer: 25 * 1024 * 1024});
const files = new Map();
for (const file of execFileSync('tar', ['-tf', archive], {encoding:'utf8'}).trim().split('\n')) {
  assert.match(file, /^(?:[\w.-]+\/)*[\w.-]+$/);
  assert(!file.split('/').includes('..') && !files.has(file));
  const data = extract(file);
  assert(data.equals(show(file)), 'Archive differs from source: ' + file);
  files.set(file, data);
}
const plist = files.get('host/menu-bar/Info.plist');
const script = files.get('install.sh');
assert(plist && script && script.includes('--update-chunks') && script.includes('--update-digest'),
  'An archive-only installer cannot be promoted to the update feed');
const key = testing ? generateKeyPairSync('ed25519').privateKey :
  readFileSync(homedir() + '/.config/teneva/smartreminder-update.pem');
const publicKey = createPublicKey(key).export({format:'der', type:'spki'}).subarray(-32);
if (testing) {
  mkdirSync(directory);
  writeFileSync(directory + '/test-public-key', publicKey);
} else {
  assert.equal(publicKey.toString('base64'), 'wZgFtcO8HYhdWKbvLR835ISGxnufErnm2eZXpkFx8A0=');
}
function write(path, data) {
  const target = directory + '/' + path;
  mkdirSync(dirname(target), {recursive:true});
  writeFileSync(target, data);
}
const chunks = [];
const size = 8 * 1024 * 1024;
for (let i = 0; i < bytes.length; i += size) {
  const chunk = bytes.subarray(i, i + size);
  chunks.push(sha(chunk));
  write('v1/objects/' + sha(chunk) + '.bin', chunk);
}
// AgentReminder 0.5.46 pins its repair requests to SmartReminder 0.6.1.
// Restore those six immutable files even when preparing Pages on a fresh Mac.
const bridge = '1c9e3037aa976c64ae7c19b8a8ca27e327fed0c1';
const firmware = /^firmware\/release\/[\w.-]+\/[\w.-]+\.bin$/;
const legacy = execFileSync('git', ['ls-tree', '-r', '--name-only', bridge, 'firmware/release'],
  {encoding:'utf8'}).split('\n').filter(file => firmware.test(file));
assert.equal(legacy.length, 6);
for (const file of legacy) write('v1/releases/' + bridge + '/' + file, blob(bridge, file));
for (const [file, data] of files) {
  if (firmware.test(file)) {
    write('v1/releases/' + revision + '/' + file, data);
    write('v1/objects/' + sha(data) + '.bin', data);
  }
}
write('v1/releases/' + revision + '/install.sh', script);
const payload = Buffer.from(JSON.stringify({
  revision, plist: plist.toString('base64'), digest, chunks, installer: sha(script),
  supportsChunks: true, firmwareObjects: true
}));
write('_headers', '/v1/latest.json\n  Cache-Control: no-store\n/v1/objects/*\n  Cache-Control: public, max-age=31536000, immutable\n/v1/releases/*\n  Cache-Control: public, max-age=31536000, immutable\n');
write('404.html', 'Not found\n');
write('v1/latest.json', JSON.stringify({
  payload: payload.toString('base64'), signature: sign(null, payload, key).toString('base64')
}) + '\n');
console.log(publicName, chunks.length, 'chunks');
