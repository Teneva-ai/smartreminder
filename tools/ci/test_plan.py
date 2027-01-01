from contextlib import redirect_stdout
from io import StringIO
import json
import os
from pathlib import Path
import plistlib
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import plan
from impact import Scope

REPO = 'owner/project'


def run(sha, event='push', job_id=1, branch='main', workflow='verify.yml', **other):
    repo = dict(full_name=REPO)
    return dict(dict(id=job_id, path='.github/workflows/' + workflow, head_sha=sha, head_branch=branch,
                     event=event, status='completed', conclusion='success', repository=repo,
                     head_repository=repo), **other)


class History(plan.History):
    def __init__(self, *runs):
        super().__init__(REPO)
        self.records = runs
        self.artifacts = []
        self.jobs = ['Regression gate']
        self.pulls = []
        self.merged = []

    def api(self, path, **params):
        if path.startswith('commits/') and path.endswith('/pulls'):
            return self.merged
        if path == 'pulls':
            return self.pulls
        if path.endswith('/runs'):
            return dict(workflow_runs=self.records)
        if path.endswith('/artifacts'):
            return dict(artifacts=self.artifacts)
        if path.endswith('/jobs'):
            return dict(jobs=[dict(name=j, conclusion='success') for j in self.jobs])
        raise AssertionError(path)


class EvidenceTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        override = patch.object(plan, 'ROOT', self.root)
        override.start()
        self.addCleanup(override.stop)
        env = patch.dict(os.environ, GITHUB_RUN_ID='999', GITHUB_REF='refs/heads/main',
                         GITHUB_REF_NAME='feature', GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM='1')
        env.start()
        self.addCleanup(env.stop)
        plan.git('init', '-q', '-b', 'main')
        plan.git('config', 'user.email', 'test@example.invalid')
        plan.git('config', 'user.name', 'CI test')
        self.main = self.commit('AGENTS.md')
        self.history = History(run(self.main))
        plan.git('switch', '-q', '-c', 'feature')

    def commit(self, path, data=b'example'):
        f = self.root / path
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_bytes(data)
        plan.git('add', '-A')
        plan.git('commit', '-q', '-m', 'change')
        return plan.rev('HEAD')

    def pr(self, tip, repo=REPO):
        return dict(number=8, pull_request=dict(head=dict(sha=tip, ref='feature', repo=dict(full_name=repo))))

    def test_prior_pr_check_follows_the_accepted_tree_across_a_real_merge(self):
        tip = self.commit('host/workbuddy.js')
        self.history.records = (run(tip, 'pull_request', 7, 'feature'), run(self.main))
        self.history.artifacts = [dict(name='impact-8-' + plan.tree(tip), expired=False)]
        plan.git('switch', '-q', 'main')
        plan.git('merge', '--no-ff', '-qm', 'merge', tip)
        merge = plan.rev('HEAD')
        scope, _, refs = plan.github_plan(self.history, 'push', {}, merge)
        self.assertFalse(any(scope.jobs().values()))
        self.assertEqual(refs, [7])
        for change in (dict(expired=True), dict(name='impact-8-' + '0' * 40)):
            with patch.object(self.history, 'artifacts', [{**self.history.artifacts[0], **change}]):
                scoped, _, used = plan.github_plan(self.history, 'push', {}, merge)
                self.assertEqual(used, [1])
                self.assertIn('workbuddy.test.js', scoped.jobs()['mac'])

    def test_squash_merge_reuses_only_a_matching_merged_pr_and_tree(self):
        tip = self.commit('host/workbuddy.js')
        plan.git('switch', '-q', 'main')
        plan.git('merge', '--squash', tip)
        plan.git('commit', '-qm', 'squashed')
        head = plan.rev('HEAD')
        self.assertNotEqual(tip, head)
        history = History(run(tip, 'pull_request', 7, 'feature'), run(self.main))
        history.artifacts = [dict(name='impact-8-' + plan.tree(tip), expired=False)]
        pr = dict(number=8, merged_at='2027-01-01', merge_commit_sha=head,
                  head=self.pr(tip)['pull_request']['head'], base=dict(ref='main'))
        history.merged = [pr]
        result, _, refs = plan.github_plan(history, 'push', {}, head)
        self.assertFalse(any(result.jobs().values()))
        self.assertEqual(refs, [7])
        for change in (dict(number=9), dict(merged_at=None), dict(merge_commit_sha=tip), dict(base=dict(ref='dev'))):
            history.merged = [dict(pr, **change)]
            self.assertTrue(plan.github_plan(history, 'push', {}, head)[0].mac)

    def test_reviewed_pr_cannot_cover_a_different_integration_tree(self):
        tip = self.commit('host/workbuddy.js')
        history = History(run(tip, 'pull_request', 7, 'feature'), run(self.main))
        history.artifacts = [dict(name='impact-8-' + plan.tree(tip), expired=False)]
        plan.git('switch', '-q', 'main')
        self.commit('firmware/src/wave_input.h')
        plan.git('merge', '--no-ff', '-qm', 'merge', tip)
        scope, _, refs = plan.github_plan(history, 'push', {}, plan.rev('HEAD'))
        self.assertEqual(refs, [1])
        self.assertEqual(scope.jobs()['firmware'], 'wave')
        self.assertIn('workbuddy.test.js', scope.jobs()['mac'])

    def test_previous_pr_then_documentation_push(self):
        first = self.commit('host/agent-adapters.js')
        after = self.commit('docs/instructions.md')
        history = History(run(first, 'pull_request', 7, 'feature'), run(self.main))
        history.artifacts = [dict(name='impact-8-' + plan.tree(first), expired=False)]
        scope, _, refs = plan.github_plan(history, 'pull_request', self.pr(after), after)
        self.assertEqual(refs, [7])
        self.assertFalse(any(scope.jobs().values()))
        history.artifacts[0]['name'] = 'impact-9-' + plan.tree(first)
        self.assertTrue(plan.github_plan(history, 'pull_request', self.pr(after), after)[0].mac)

    def test_missing_invalid_or_failed_evidence_expands_checks(self):
        head = self.commit('docs/guide.md')
        for change in (dict(conclusion='failure'), dict(conclusion='cancelled'), dict(status='in_progress'),
                       dict(head_repository=dict(full_name='outsider/fork')), dict(head_repository=None),
                       dict(path='.github/workflows/unrelated.yml'), dict(head_branch='other'),
                       dict(event='workflow_dispatch'), dict(id=999), dict(head_sha='bad')):
            history = History(run(self.main, **change))
            scope, _, used = plan.github_plan(history, 'push', {}, head)
            self.assertEqual((scope.jobs(), used), (Scope().full().jobs(), []), change)
        self.history.jobs = ['Some skipped checks']
        self.assertTrue(plan.github_plan(self.history, 'push', {}, head)[0].installs)
        with patch.object(self.history, 'api', side_effect=subprocess.TimeoutExpired('gh', 1)):
            self.assertEqual(plan.github_plan(self.history, 'push', {}, head)[0].jobs(), Scope().full().jobs())

    def test_cumulative_changes_after_failed_main_push(self):
        broken = self.commit('firmware/src/passport_audio.h')
        after = self.commit('docs/notes.md')
        history = History(run(broken, job_id=3, conclusion='failure'), run(broken, job_id=2), run(self.main))
        scope, _, refs = plan.github_plan(history, 'push', {'before': broken}, after)
        self.assertEqual(refs, [1])
        self.assertEqual(scope.jobs()['firmware'], 'passport')

    def test_branch_preflight_covers_only_its_own_board_and_same_tree(self):
        tip = self.commit('firmware/src/voice_pcm.h')
        firmware = run(tip, 'push', 9, 'feature', 'firmware-push.yml')
        history = History(firmware, run(self.main))
        history.jobs.append('Firmware preflight (wave)')
        result, _, refs = plan.github_plan(history, 'pull_request', self.pr(tip), tip)
        self.assertEqual((result.jobs()['firmware'], refs), ('passport', [1, 9]))
        history.jobs.append('Firmware preflight (both)')
        self.assertEqual(plan.github_plan(history, 'pull_request', self.pr(tip), tip)[0].jobs()['firmware'], '')
        changed = self.commit('docs/addendum.md')
        for event, sha in [(self.pr(tip, 'fork/project'), tip), (self.pr(tip), changed)]:
            self.assertEqual(plan.github_plan(history, 'pull_request', event, sha)[0].jobs()['firmware'], 'both')

    def test_preflight_survives_prose_but_never_a_different_test_input(self):
        tip = self.commit('firmware/src/passport_audio.h')
        passed = run(tip, 'push', 9, 'feature', 'firmware-push.yml')
        history = History(passed, run(self.main))
        history.jobs.append('Firmware preflight (passport)')
        docs = self.commit('docs/memo.md')
        result, _, refs = plan.github_plan(history, 'pull_request', self.pr(docs), docs)
        self.assertFalse(result.boards)
        self.assertEqual(refs, [1, 9])
        changed = self.commit('firmware/src/passport_audio.h', b'changed')
        result, _, refs = plan.github_plan(history, 'pull_request', self.pr(changed), changed)
        self.assertEqual(result.jobs()['firmware'], 'passport')
        self.assertEqual(refs, [1])

    def test_open_pr_owns_checks_and_branch_never_runs_host_suites(self):
        tip = self.commit('host/smartreminder.js')
        event = {'before': self.main}
        self.history.pulls = [dict(number=8)]
        scope, _, _ = plan.github_plan(self.history, 'push', event, tip, branch=True)
        self.assertFalse(any(scope.jobs().values()))
        self.history.pulls = []
        scope, _, _ = plan.github_plan(self.history, 'push', event, tip, branch=True)
        self.assertEqual({k for k, v in scope.jobs().items() if v}, {'firmware'})

    def test_draft_requires_trusted_success_on_same_main_and_explicit_acceptance(self):
        event = dict(inputs=dict(draft_version='0.6.21', acceptance='true'))
        scope, _, refs = plan.github_plan(self.history, 'workflow_dispatch', event, self.main)
        self.assertEqual(scope.jobs(), Scope(package=True).jobs())
        self.assertEqual(refs, [1])
        other = self.commit('docs/test.md')
        with self.assertRaises(SystemExit):
            plan.github_plan(self.history, 'workflow_dispatch', event, other)
        for invalid in (dict(acceptance='false'), dict(draft_version='v0.6.21'), dict(draft_version='../abc')):
            with self.assertRaises(SystemExit):
                plan.github_plan(self.history, 'workflow_dispatch', dict(inputs={**event['inputs'], **invalid}),
                                 self.main, full=True)
        with patch.dict(os.environ, GITHUB_REF='refs/heads/test'):
            with self.assertRaises(SystemExit):
                plan.github_plan(self.history, 'workflow_dispatch', event, self.main)
        full, _, _ = plan.github_plan(self.history, 'workflow_dispatch', event, other, full=True)
        self.assertEqual(full.jobs(), Scope().full().jobs())

    def test_worktree_add_delete_and_rename_even_with_newlines(self):
        base = self.commit('firmware/src/passport_audio.h')
        path = self.root / 'firmware/src/passport_audio.h'
        path.rename(path.with_name('wave_input.h'))
        plan.git('add', '-A')
        self.assertEqual(plan.classify(base, None, plan.diff(base, None)).boards, {'passport', 'wave'})
        (self.root / 'unknown\npath').touch()
        self.assertTrue(plan.classify(base, None, plan.diff(base, None)).unknown)

    def test_actions_outputs_match_the_checkout_and_reference_the_successful_run(self):
        tip = self.commit('host/workbuddy.js')
        event = self.root / 'event.json'
        event.write_text(json.dumps(self.pr(tip)))
        output, summary = self.root / 'output', self.root / 'summary'
        with patch.dict(os.environ, GITHUB_REPOSITORY=REPO, GITHUB_SHA=tip, GITHUB_EVENT_NAME='pull_request',
                        GITHUB_EVENT_PATH=str(event), GITHUB_OUTPUT=str(output),
                        GITHUB_STEP_SUMMARY=str(summary), RUNNER_TEMP=str(self.root)), \
                patch.object(plan, 'History', return_value=self.history), \
                patch('sys.argv', ['plan.py', '--github']), redirect_stdout(StringIO()):
            plan.main()
            fields = dict(line.split('=', 1) for line in output.read_text().splitlines())
            self.assertEqual(fields['tree'], plan.tree(tip))
            self.assertIn('workbuddy.test.js', json.loads(fields['scope'])['mac'])
            self.assertIn('/actions/runs/1)', summary.read_text())
            self.assertEqual(summary.read_bytes(), (self.root / 'impact.md').read_bytes())
            with patch.dict(os.environ, GITHUB_SHA=self.main), self.assertRaises(SystemExit):
                plan.main()

    def test_guide_version_line_is_already_checked_by_packaging(self):
        path = 'host/help.zh.md'
        text = '# SmartReminder 0.6.20 · AI Passport 0.3.67 · Waveshare 0.3.50\n说明'
        base = self.commit(path, text.encode())
        header = self.commit(path, text.replace('0.6.20', '0.6.21').encode())
        self.assertEqual(plan.classify(base, header, [path]).jobs(), Scope(package=True).jobs())
        changed = self.commit(path, (text + '内容变化').encode())
        self.assertTrue(plan.classify(base, changed, [path]).installs)

    def test_release_metadata_alone_does_not_trigger_migration_or_device_tests(self):
        js = 'host/smartreminder.js'
        plist = 'host/menu-bar/Info.plist'
        self.commit(js, b"const VERSION = '0.6.20';\n")
        base = self.commit(plist, plistlib.dumps(dict(CFBundleVersion='67')))
        self.commit(js, b"const VERSION = '0.6.21';\n")
        tip = self.commit(plist, plistlib.dumps(dict(CFBundleVersion='68')))
        scope = plan.classify(base, tip, plan.diff(base, tip))
        self.assertNotIn('migration', scope.mac)
        self.assertTrue(scope.package and not scope.boards)
        extra = self.commit(js, b"const VERSION = '0.6.21';\nchanged()")
        self.assertTrue(plan.classify(base, extra, [js]).boards)
