#!/usr/bin/env python3
"""Plan local checks or read completed GitHub checks. Never fetch code or assets from a PR."""
import argparse
import json
import os
from pathlib import Path
import plistlib
import re
import subprocess
import sys
from urllib.parse import urlencode

from impact import BOARDS, Scope

ROOT = Path(__file__).resolve().parents[2]
SHA = re.compile('[0-9a-f]{40}')
UNAVAILABLE = (OSError, subprocess.SubprocessError, ValueError, TypeError, KeyError, AttributeError)
VERSION = re.compile(rb"^const VERSION = '[0-9]+\.[0-9]+\.[0-9]+';$", re.M)
GUIDE = re.compile(r'^# SmartReminder \d+\.\d+\.\d+ · AI Passport \d+\.\d+\.\d+ · Waveshare \d+\.\d+\.\d+\n')


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT, stderr=subprocess.DEVNULL)


def rev(ref):
    return git('rev-parse', '--verify', '--end-of-options', ref).decode().strip()


def tree(ref):
    return rev(ref + '^{tree}')


def ancestor(commit, head):
    return subprocess.run(['git', 'merge-base', '--is-ancestor', commit, head],
                          cwd=ROOT, stderr=subprocess.DEVNULL).returncode == 0


def diff(base, head):
    """Diff complete trees, including both names of a rename. Local runs include unsaved-to-Git files."""
    target = [head] if head else []
    paths = git('diff', '--name-only', '--no-renames', '--no-ext-diff', '-z', base, *target, '--')
    if not head:
        paths += git('ls-files', '-z', '--others', '--exclude-standard')
    return sorted({os.fsdecode(path) for path in paths.split(b'\0') if path})


def classify(base, head, paths):
    scope = Scope()
    for path in paths:
        version_only = False
        removed = not (ROOT / path).is_file()
        if head and path.startswith(('host/test/', 'firmware/test/')):
            removed = not git('ls-tree', '-z', head, '--', path)
        if path in {'host/smartreminder.js', 'host/menu-bar/Info.plist', 'host/help.en.md', 'host/help.zh.md'}:
            try:
                old = git('show', base + ':' + path)
                new = git('show', head + ':' + path) if head else (ROOT / path).read_bytes()
                if path.endswith('.md'):
                    before, after = old.decode(), new.decode()
                    version_only = bool(GUIDE.match(before) and GUIDE.match(after)
                                        and GUIDE.sub('', before) == GUIDE.sub('', after))
                elif path.endswith('.plist'):
                    metadata = {'CFBundleVersion', 'CFBundleShortVersionString', 'SmartReminderChanges'}
                    before, after = plistlib.loads(old), plistlib.loads(new)
                    version_only = all(before.get(k) == after.get(k) for k in (before.keys() | after.keys()) - metadata)
                else:
                    version_only = (old != new and len(VERSION.findall(old)) == len(VERSION.findall(new)) == 1
                                    and VERSION.sub(b'', old) == VERSION.sub(b'', new))
            except (subprocess.CalledProcessError, FileNotFoundError, UnicodeError, plistlib.InvalidFileException):
                pass
        scope.add(path, removed=removed, version_only=version_only)
    return scope


class History:
    """Only successful runs of our workflows. Job status and tree labels come from Actions."""
    def __init__(self, repo):
        self.repo = repo

    def api(self, path, **params):
        endpoint = f'repos/{self.repo}/{path}?' + urlencode(params)
        return json.loads(subprocess.check_output(['gh', 'api', endpoint], timeout=25))

    def runs(self, event, workflow='verify.yml', **params):
        data = self.api(f'actions/workflows/{workflow}/runs', event=event, per_page=30, **params)
        seen = set()
        for run in data['workflow_runs']:
            sha = run['head_sha']
            if (not SHA.fullmatch(sha) or run['event'] != event
                    or run['path'] != '.github/workflows/' + workflow
                    or run['repository']['full_name'] != self.repo
                    or (run.get('head_repository') or {}).get('full_name') != self.repo
                    or ('branch' in params and run['head_branch'] != params['branch'])
                    or ('head_sha' in params and sha != params['head_sha'])
                    or str(run['id']) == os.getenv('GITHUB_RUN_ID') or sha in seen):
                continue
            seen.add(sha)
            if run['status'] == 'completed' and run['conclusion'] == 'success':
                yield run

    def passed(self, run):
        jobs = self.api(f"actions/runs/{int(run['id'])}/jobs", filter='latest', per_page=100)
        return {job['name'] for job in jobs['jobs'] if job['conclusion'] == 'success'}

    def main(self, head, exact=False):
        for run in self.runs('push', branch='main', **({'head_sha': head} if exact else {})):
            commit = run['head_sha']
            if not ancestor(commit, head):
                continue
            passed = self.passed(run)
            # Bootstrap from the last pre-planner workflow only when all seven jobs really ran.
            legacy = {'macOS service, menu and upgrade paths', 'Both ESP32 builds, controls and fonts',
                      'Validate and package both languages', 'Compare source and release installs on macOS',
                      'Linux host (ubuntu-22.04, Node 18)', 'Linux host (ubuntu-24.04, Node 22)',
                      'Linux host (ubuntu-24.04-arm, Node 24)'}
            if 'Regression gate' in passed or legacy <= passed:
                return commit, run['id']
        return None

    def reviewed(self, event, payload, head):
        """Compare the tree actually checked on a PR, not just the contributor's tip."""
        if event == 'pull_request':
            source = payload['pull_request']['head']
            if not source.get('repo') or source['repo']['full_name'] != self.repo:
                return None
            params = {'branch': source['ref']}
            number = str(int(payload['number']))
        elif event == 'push':
            parents = git('show', '-s', '--format=%P', head).decode().split()
            if len(parents) == 2:
                params = {'head_sha': parents[1]}
                number = '[0-9]+'
            else:
                # Squash and rebase merges no longer have the PR tip as a parent.
                prs = self.api(f'commits/{head}/pulls')
                pr = next((p for p in prs if p.get('merged_at') and p['merge_commit_sha'] == head
                           and p['base']['ref'] == 'main'
                           and (p['head'].get('repo') or {}).get('full_name') == self.repo), None)
                if not pr:
                    return None
                params = {'head_sha': pr['head']['sha']}
                number = str(int(pr['number']))
        else:
            return None
        for run in self.runs('pull_request', **params):
            tip = run['head_sha']
            if event == 'pull_request' and not ancestor(tip, head):
                continue
            # Only read metadata. Even a passing PR can never supply release files.
            label = re.compile(f"impact-{number}-" + tree(head if event == 'push' else tip))
            artifacts = self.api(f"actions/runs/{int(run['id'])}/artifacts")['artifacts']
            if (any(label.fullmatch(a['name']) and not a['expired'] for a in artifacts)
                    and 'Regression gate' in self.passed(run)):
                return (head if event == 'push' else tip), run['id']
        return None

    def firmware(self, head, source):
        tip = source['sha']
        if tree(head) != tree(tip):
            return None
        for run in self.runs('push', 'firmware-push.yml', branch=source['ref']):
            prior = run['head_sha']
            if prior != tip:
                if not ancestor(prior, tip):
                    continue
                # A docs-only follow-up does not start another firmware push workflow.
                if any(classify(prior, tip, diff(prior, tip)).jobs().values()):
                    return None
            jobs = self.passed(run)
            for target in ('both', 'passport', 'wave'):
                if f'Firmware preflight ({target})' in jobs:
                    return (BOARDS if target == 'both' else {target}), run['id']
        return None


def optional_proof(lookup, *args):
    # An unavailable optimization must not discard a separately verified main baseline.
    try:
        return lookup(*args)
    except UNAVAILABLE as error:
        print('Optional evidence unavailable:', type(error).__name__, file=sys.stderr)
        return None


def github_plan(history, event, payload, head, *, branch=False, full=False):
    refs = []
    inputs = payload.get('inputs') or {}
    draft = event == 'workflow_dispatch' and inputs.get('draft_version')
    if draft:
        if (os.environ['GITHUB_REF'] != 'refs/heads/main' or inputs.get('acceptance') not in (True, 'true')
                or not re.fullmatch(r'[0-9]{1,9}\.[0-9]{1,9}\.[0-9]{1,9}', draft)):
            raise SystemExit('A draft requires a version, main and documented acceptance.')
        if not full:
            proof = history.main(head, exact=True)
            if not proof:
                raise SystemExit('Wait for the successful main check at this commit. Use full verification if evidence is lost.')
            return Scope(package=True), 'Build fresh release assets from accepted main', [proof[1]]
    if full or event not in {'push', 'pull_request', 'workflow_dispatch'}:
        return Scope().full(), 'Full verification', refs
    try:
        if branch:
            owner = history.repo.split('/')[0]
            if history.api('pulls', state='open', head=owner + ':' + os.environ['GITHUB_REF_NAME']):
                return Scope(), 'The open PR owns verification', refs
            before = payload.get('before', '')
            if SHA.fullmatch(before) and before != '0' * 40:
                base = before
            else:
                base = git('merge-base', 'origin/main', head).decode().strip()
        else:
            proof = optional_proof(history.reviewed, event, payload, head) or history.main(head)
            if not proof:
                return Scope().full(), 'No successful ancestor with verified coverage', refs
            base, run_id = proof
            refs.append(run_id)
        paths = diff(base, head)
        scope = classify(base, head, paths)
        why = f'{len(paths)} changed paths from {base[:12]}'
        if scope.unknown:
            why += ' (unclassified input, expanded coverage)'
        if event == 'pull_request' and scope.boards:
            source = payload['pull_request']['head']
            previous = (optional_proof(history.firmware, head, source)
                        if (source.get('repo') or {}).get('full_name') == history.repo else None)
            if previous:
                scope.native = scope.uncovered_native(previous[0])
                scope.boards -= previous[0]
                scope.lab = False
                refs.append(previous[1])
        if branch:
            scope = Scope(boards=scope.boards)
        return scope, why, refs
    except UNAVAILABLE as error:
        print('Unavailable evidence:', type(error).__name__, file=sys.stderr)
        return (Scope(boards=set(BOARDS)) if branch else Scope().full()), 'Cannot establish impact safely', []


def summary(result, why, refs, repo, commit):
    lines = ['## Regression plan', '', f'{why}. Target `{commit}`.', '']
    for run in refs:
        lines.append(f'- Reused [run {run}](https://github.com/{repo}/actions/runs/{run})')
    for key, tests in result.items():
        if tests:
            lines.append(f'- {key} · {tests if isinstance(tests, str) else "required"}')
    if not any(result.values()):
        lines.append('No additional suites needed.')
    lines.extend(['', 'Record affected physical checks and links to previous results in the PR.'])
    return '\n'.join(lines) + '\n'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base', default='origin/main')
    parser.add_argument('--head', help='Committed target. Defaults to the working tree.')
    parser.add_argument('--full', action='store_true')
    parser.add_argument('--json', action='store_true')
    parser.add_argument('--github', action='store_true')
    parser.add_argument('--branch', action='store_true', help='Firmware push preflight only')
    args = parser.parse_args()
    head = rev('HEAD')
    repo = os.getenv('GITHUB_REPOSITORY', '')
    refs = []
    if args.github:
        if head != os.environ['GITHUB_SHA']:
            raise SystemExit('Checkout differs from the triggering revision')
        event = os.environ['GITHUB_EVENT_NAME']
        payload = json.loads(Path(os.environ['GITHUB_EVENT_PATH']).read_text())
        full = args.full or (event == 'workflow_dispatch' and (payload.get('inputs') or {}).get('full') in (True, 'true'))
        scope, why, refs = github_plan(History(repo), event, payload, head, branch=args.branch, full=full)
    elif args.full:
        scope, why = Scope().full(), 'Full verification'
    else:
        target = rev(args.head + '^{commit}') if args.head else None
        head = target or head
        base = git('merge-base', rev(args.base + '^{commit}'), head).decode().strip()
        paths = diff(base, target)
        scope = classify(base, target, paths)
        why = f'{len(paths)} changed paths from {base[:12]}' + (' including local edits' if not target else '')
    result = scope.jobs()
    record = summary(result, why, refs, repo, head)
    print(json.dumps(result, sort_keys=True) if args.json else record)
    if args.github:
        with open(os.environ['GITHUB_OUTPUT'], 'a') as out:
            print('scope=' + json.dumps(result, separators=(',', ':')), file=out)
            print('tree=' + tree(head), file=out)
        with open(os.environ['GITHUB_STEP_SUMMARY'], 'a') as out:
            out.write(record)
        (Path(os.environ['RUNNER_TEMP']) / 'impact.md').write_text(record)


if __name__ == '__main__':
    main()
