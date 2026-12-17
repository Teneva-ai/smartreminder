'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const first = Buffer.alloc(8388608, 7);
const last = Buffer.from('test-remainder');
const archive = Buffer.concat([first, last]);
const digest = hash(archive);
const primary = 'https://updates.teneva.ai/v1/objects/';
const mirror = 'https://smartreminder-updates.pages.dev/v1/objects/';
const backup = 'https://github.com/Teneva-ai/smartreminder/releases/download/v1.2.3/SmartReminder-1.2.3-' +
  digest.slice(0, 12) + '.tar';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'reminder resume-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = fs.readFileSync(path.resolve(__dirname, '../../install.sh'), 'utf8');
  const start = source.indexOf('  transport=curl'), end = source.indexOf('  source_dir="$stage/package"');
  assert(start > 0 && end > start);
  // Run the self-contained installer's real download and verification block.
  // Only curl is a fixture. Each invocation gets a new staging directory.
  const script = path.join(root, 'test.sh');
  fs.writeFileSync(script, `set -euo pipefail
umask 077
install_dir=$1; stage=$2; update_digest=$3; update_chunks=$4; scenario=$5
platform=Darwin; menu_bar=true; HTTPS_PROXY=http://127.0.0.1:1
ref=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
primary_repo=Teneva-ai/smartreminder; expected_version=1.2.3
say() { echo "$2"; }
sleep() { :; }
curl() {
  local url=\${!#} output='' resume=0
  while (( $# )); do
    case $1 in
      -o) output=$2; shift;;
      --continue-at) resume=1; shift;;
    esac
    shift
  done
  echo "$resume $url" >> "$install_dir/requests"
  case $url in
    https://github.com/*)
      case $scenario in
        corrupt) printf damaged > "$output";;
        redirect) echo 'https://untrusted.invalid/file?secret=true';;
        github) echo 'https://release-assets.githubusercontent.com/test';;
        *) return 35;;
      esac;;
    https://release-assets.githubusercontent.com/test) cp "$install_dir/archive" "$output";;
    ${primary}${hash(first)}.bin) cp "$install_dir/first" "$output";;
    ${primary}${hash(last)}.bin|${mirror}${hash(last)}.bin)
      case $scenario in
        interrupted)
          if (( !resume )); then printf test- > "$output"; fi
          return 18;;
        resume)
          [[ $resume == 1 && $(cat "$output") == test- ]] || return 55
          printf remainder >> "$output";;
        mirror)
          if [[ $url == ${primary}* ]]; then return 35; fi
          cp "$install_dir/last" "$output";;
        noRange)
          if (( resume )); then return 33; fi
          cp "$install_dir/last" "$output";;
        *) return 35;;
      esac;;
    *) return 99;;
  esac
}
` + source.slice(start, end));
  for (const [name, data] of Object.entries({ first, last, archive })) fs.writeFileSync(path.join(root, name), data);
  const cache = path.join(root, '.update-cache');
  const requests = path.join(root, 'requests');
  return {
    cache,
    file: data => path.join(cache, digest + '-' + hash(data)),
    requests: () => fs.readFileSync(requests, 'utf8').trim().split('\n'),
    run(name) {
      const stage = fs.mkdtempSync(path.join(root, 'stage-'));
      fs.writeFileSync(requests, '');
      execFileSync('/bin/bash', [script, root, stage, digest, [hash(first), hash(last)].join(','), name],
        { stdio: 'pipe' });
      assert.equal(hash(fs.readFileSync(path.join(stage, 'package.tar'))), digest);
      assert(!fs.existsSync(cache));
    },
  };
}

test('restart keeps verified objects, resumes a partial object and never contacts a second host on success', t => {
  const f = fixture(t);
  assert.throws(() => f.run('interrupted'), error => {
    const text = error.stderr.toString();
    return ['updates.teneva.ai', 'smartreminder-updates.pages.dev', 'github.com'].every(host => text.includes(host));
  });
  assert.equal(fs.statSync(f.cache).mode & 0o777, 0o700);
  assert.equal(hash(fs.readFileSync(f.file(first))), hash(first));
  assert.equal(fs.readFileSync(f.file(last), 'utf8'), 'test-');
  f.run('resume');
  assert.deepEqual(f.requests(), ['1 ' + primary + hash(last) + '.bin']);
});

test('a rejected Range restarts only the missing object and ignores a cache symlink', t => {
  const f = fixture(t);
  assert.throws(() => f.run('interrupted'));
  const outside = path.join(f.cache, '..', 'unrelated');
  fs.writeFileSync(outside, 'keep');
  fs.unlinkSync(f.file(first));
  fs.symlinkSync(outside, f.file(first));
  f.run('noRange');
  assert.equal(fs.readFileSync(outside, 'utf8'), 'keep');
  assert.deepEqual(f.requests(), ['0 ' + primary + hash(first) + '.bin',
    '1 ' + primary + hash(last) + '.bin', '0 ' + primary + hash(last) + '.bin']);
});

test('the Pages mirror recovers a failed primary without GitHub', t => {
  const f = fixture(t);
  f.run('mirror');
  assert.deepEqual(f.requests(), ['0 ' + primary + hash(first) + '.bin',
    '0 ' + primary + hash(last) + '.bin', '0 ' + primary + hash(last) + '.bin',
    '0 ' + mirror + hash(last) + '.bin']);
});

test('only a pinned GitHub archive from an allowed redirect can complete a dual outage', t => {
  const f = fixture(t);
  assert.throws(() => f.run('redirect'), e => /Unsupported download redirect/.test(e.stderr) && !/secret/.test(e.stderr));
  assert.throws(() => f.run('corrupt'), /SHA-256 mismatch/);
  f.run('github');
  assert.deepEqual(f.requests(), ['0 ' + primary + hash(last) + '.bin', '0 ' + primary + hash(last) + '.bin',
    '0 ' + mirror + hash(last) + '.bin', '0 ' + mirror + hash(last) + '.bin',
    '0 ' + backup, '0 https://release-assets.githubusercontent.com/test']);
});
