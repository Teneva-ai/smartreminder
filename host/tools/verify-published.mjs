// Anonymous checks only. No signing key, GitHub token or Cloudflare credentials.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, createPublicKey, verify } from 'node:crypto';

const git = (...args) => execFileSync('git', args, { maxBuffer: 32 * 1024 * 1024 });
const sha = data => createHash('sha256').update(data).digest('hex');
const tag = process.argv[2];
assert.match(tag, /^v\d+\.\d+\.\d+$/);
const revision = git('rev-parse', '--verify', tag + '^{commit}').toString().trim();
const blob = (path, ref = revision) => git('show', ref + ':' + path);
const download = url => execFileSync('curl', ['--proto', '=https', '-fsSL', '--retry', '3',
  '--max-time', '90', url], { maxBuffer: 68 * 1024 * 1024 });
const release = file => download('https://github.com/Teneva-ai/smartreminder/releases/download/' + tag + '/' + file);
const feed = file => download('https://updates.teneva.ai/v1/' + file);

const [digest, archive] = blob('release-package.sha256').toString().trim().split('  ');
assert.equal(archive, 'AgentReminder-' + tag.slice(1) + '-' + digest.slice(0, 12) + '.tar');
const plist = blob('host/menu-bar/Info.plist');
const names = new Set([archive]);
for (const [model, label] of [['folotoy-passport', 'AI-Passport'], ['waveshare-amoled-2.16', 'Waveshare']]) {
  const start = plist.toString().split('<key>' + model + '</key>')[1];
  const version = start.match(/^\s*<string>(\d+\.\d+\.\d+)<\/string>/)[1];
  names.add('AgentReminder-' + label + '-' + version + '.zip');
}
for (const line of release('SHA256SUMS').toString().trim().split('\n')) {
  const [hash, name] = line.split('  ');
  assert(names.delete(name), 'Unexpected release asset');
  if (name === archive) assert.equal(hash, digest);
  assert.equal(sha(release(name)), hash, name);
}
assert.equal(names.size, 0, 'Missing release asset');

const key = createPublicKey({
  key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'),
    Buffer.from('wZgFtcO8HYhdWKbvLR835ISGxnufErnm2eZXpkFx8A0=', 'base64')]),
  format: 'der', type: 'spki'
});
const envelope = JSON.parse(feed('latest.json'));
const payload = Buffer.from(envelope.payload, 'base64');
assert(verify(null, payload, key, Buffer.from(envelope.signature, 'base64')), 'Invalid feed signature');
const manifest = JSON.parse(payload);
assert.equal(manifest.revision, revision);
assert.equal(manifest.supportsChunks, true);
assert.equal(manifest.digest, digest);
assert.equal(manifest.plist, plist.toString('base64'));
assert.equal(manifest.installer, sha(blob('install.sh')));
assert.equal(sha(feed('releases/' + revision + '/install.sh')), manifest.installer);
const combined = createHash('sha256');
for (const hash of manifest.chunks) {
  assert.match(hash, /^[a-f0-9]{64}$/);
  const data = feed('objects/' + hash + '.bin');
  assert.equal(sha(data), hash);
  combined.update(data);
}
assert.equal(combined.digest('hex'), digest);
for (const ref of [revision, '1c9e3037aa976c64ae7c19b8a8ca27e327fed0c1']) {
  const files = git('ls-tree', '-r', '--name-only', ref, 'firmware/release').toString()
    .split('\n').filter(file => file.endsWith('.bin'));
  assert.equal(files.length, 6);
  for (const file of files) assert.equal(sha(feed('releases/' + ref + '/' + file)), sha(blob(file, ref)), file);
}
console.log(tag, revision, 'GitHub assets, signed feed, installer, chunks and both repair sets verified');
