"""Exercise the workflow gate and the actual shell routing without launching a device or installer."""
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import textwrap
import unittest

from impact import Scope
from plan import ROOT

WORKFLOW = (ROOT / '.github/workflows/verify.yml').read_text()


class GateTests(unittest.TestCase):
    def test_official_action_pins_use_node24_releases(self):
        # Check the release labels offline. Verify runs.using in the pinned manifests when updating.
        first_node24 = {'checkout': 5, 'setup-node': 5, 'setup-python': 6,
                        'upload-artifact': 6, 'download-artifact': 7}
        pins = {}
        for path in [*ROOT.glob('.github/workflows/*.y*ml'), *ROOT.glob('.github/actions/**/action.y*ml')]:
            source = path.read_text()
            for override in ('ACTIONS_ALLOW_USE_UNSECURE_NODE_VERSION', 'FORCE_JAVASCRIPT_ACTIONS_TO_NODE24'):
                self.assertNotRegex(source, rf'{override}\s*:')
            for name, pin in re.findall(r'uses:\s*actions/([\w-]+)@([^\n]+)', source):
                if name not in first_node24:
                    continue
                match = re.fullmatch(r'[0-9a-f]{40} # v(\d+)\.\d+\.\d+', pin)
                self.assertIsNotNone(match, f'{path}: {name} needs a full SHA and release label')
                self.assertGreaterEqual(int(match[1]), first_node24[name], f'{path}: {name}')
                self.assertEqual(pins.setdefault(name, pin), pin, f'Inconsistent pins for {name}')
        self.assertEqual(pins.keys(), first_node24.keys())

    def gate(self, scope, **overrides):
        snippet = WORKFLOW.split('  gate:\n', 1)[1].split('        run: |\n', 1)[1].split('\n  draft:', 1)[0]
        dependencies = re.search(r'needs: \[([^\]]+)\]', WORKFLOW.split('  gate:\n', 1)[1])[1].split(', ')
        jobs = {name: dict(result='success' if scope.get(name) else 'skipped') for name in dependencies}
        outputs = dict(scope=json.dumps(scope))
        jobs['plan'] = dict(result='success', outputs=outputs)
        for name in ('ci', 'native'):
            outputs[name] = 'success' if scope.get(name) else 'skipped'
        for name, result in overrides.items():
            if name in outputs:
                outputs[name] = result
            else:
                jobs[name]['result'] = result
        return subprocess.run(['bash', '-ec', textwrap.dedent(snippet)],
                              env=dict(os.environ, JOBS=json.dumps(jobs)), capture_output=True).returncode

    def test_only_expected_skips_pass(self):
        for scope in (Scope(), Scope(package=True), Scope(boards={'wave'}), Scope(lab=True), Scope().full()):
            self.assertEqual(self.gate(scope.jobs()), 0)
        for bad in ('cancelled', 'failure', 'skipped'):
            self.assertNotEqual(self.gate(Scope().full().jobs(), linux=bad), 0)
            self.assertNotEqual(self.gate(Scope(package=True).jobs(), package=bad), 0)
            self.assertNotEqual(self.gate(Scope().jobs(), plan=bad), 0)
            self.assertNotEqual(self.gate(Scope(ci=True).jobs(), ci=bad), 0)
            self.assertNotEqual(self.gate(Scope(native={'voice_pcm'}).jobs(), native=bad), 0)
        empty = Scope().jobs()
        del empty['installs']
        self.assertNotEqual(self.gate(empty), 0)

    def test_draft_keeps_the_write_boundary_and_separate_public_check(self):
        checks, draft = WORKFLOW.split('\n  draft:\n')
        self.assertNotIn('contents: write', checks)
        self.assertNotIn('pull_request_target', WORKFLOW)
        for marker in ("github.event_name == 'workflow_dispatch'", "needs.gate.result == 'success'",
                       "needs.package.result == 'success'", '"$GITHUB_REF" == refs/heads/main',
                       '"$ACCEPTED" == true', 'gh release create "v$VERSION" --draft',
                       'commits/main', 'sha256sum -c SHA256SUMS', '.assets | length == 5', '.digest == $digest'):
            self.assertIn(marker, draft)
        self.assertNotIn('actions/checkout', draft)
        self.assertIn('verify-published.mjs', (ROOT / '.github/workflows/published.yml').read_text())
        self.assertIn('impact-${{ github.event.pull_request.number }}-${{ steps.plan.outputs.tree }}', WORKFLOW)

    def test_shell_in_workflow_files_parses(self):
        for path in [*ROOT.glob('.github/workflows/*.yml'), ROOT / '.github/actions/firmware/action.yml']:
            for block in re.findall(r'^        run: \|\n((?:          .*\n)+)', path.read_text(), re.M):
                subprocess.run(['bash', '-n'], input=textwrap.dedent(block), text=True, check=True)


class RunnerTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.trace = self.root / 'trace'
        self.trace.touch()
        for path in ['host/tools', 'host/test', 'bin', '.runtime/device-lab/venv/bin',
                     'firmware/test', 'firmware/.pio/build/folotoy-passport/generated']:
            (self.root / path).mkdir(parents=True)
        shutil.copy(ROOT / 'host/tools/verify.sh', self.root / 'host/tools/verify.sh')
        (self.root / 'host/test/workbuddy.test.js').touch()
        for name in ('voice_pcm', 'wave_input', 'waveshare_key', 'passport_audio'):
            (self.root / f'firmware/test/{name}.cpp').touch()
        (self.root / 'firmware/.pio/build/folotoy-passport/generated/passport_cell.inc').write_text(
            'static constexpr const uint8_t *passportCell = nullptr;\n')
        for program in ('git', 'python3', 'node', 'compiler', 'sh'):
            (self.root / 'bin' / program).write_text(
                '#!/bin/bash\nprintf "%s %s\\n" "${0##*/}" "$*" >> "$TRACE"\n'
                'if [[ "$1" == tools/device-lab/lab.py && "$2" == test && "$*" == *"--backend stream "*'
                ' && "${FAIL_STREAM:-}" == 1 ]]; then exit 1; fi\n'
                'if [[ "${0##*/}" == compiler ]]; then cp /usr/bin/true "${!#}"; fi\n')
            (self.root / 'bin' / program).chmod(0o700)
        (self.root / '.runtime/device-lab/venv/bin/python').symlink_to(self.root / 'bin/python3')

    def invoke(self, *args, success=True, **env):
        self.trace.write_text('')
        variables = dict(PATH=f'{self.root}/bin:/bin:/usr/bin', CXX='compiler', TRACE=str(self.trace), **env)
        result = subprocess.run(['bash', 'host/tools/verify.sh', *args], cwd=self.root, env=variables,
                                text=True, capture_output=True)
        self.assertEqual(result.returncode == 0, success, result.stderr)
        return self.trace.read_text()

    def test_exact_host_selection_and_invalid_inputs(self):
        self.assertEqual(self.invoke('mac', 'workbuddy.test.js').strip(),
                         'node --test --test-concurrency=2 host/test/workbuddy.test.js')
        for bad in ['', 'missing', '../a.test.js', 'menu,', 'node\nall', '*,install']:
            self.assertFalse(self.invoke('mac', bad, success=False))
        self.assertFalse(self.invoke('firmware', 'other', success=False))
        self.assertEqual(self.invoke('mac', 'agent-upgrade').strip(), 'node --test host/test/agent-upgrade.js')
        self.assertEqual(self.invoke('mac', 'antigravity-upgrade').strip(),
                         'node --test host/test/antigravity-upgrade.js')

    def test_only_changed_native_test_uses_no_simulator(self):
        trace = self.invoke('native', 'voice_pcm,passport_audio')
        self.assertIn('firmware/test/voice_pcm.cpp', trace)
        self.assertIn('firmware/test/passport_audio.cpp', trace)
        self.assertNotIn('wave_input', trace)
        self.assertNotIn('lab.py', trace)
        for bad in ('', '../voice_pcm', 'voice_pcm,', 'missing'):
            self.assertFalse(self.invoke('native', bad, success=False))

    def test_default_and_scoped_simulators_never_select_hardware(self):
        for board, backend in [('passport', 'emu'), ('wave', 'sim-hci')]:
            trace = self.invoke('firmware', board)
            self.assertEqual(trace.count('lab.py test '), 3)
            self.assertEqual(trace.count('lab.py verify '), 3)
            for group, mode in [('boards', backend), ('streams', 'stream'), ('radios', 'stream-ble')]:
                self.assertIn(f'lab.py test {board} --backend {mode} --output ', trace)
                self.assertIn(f'lab.py verify --require-{group} --only {board} ', trace)
            self.assertIn('probe_power.py --board ' + board, trace)
            self.assertNotIn('--port', trace)
            self.assertNotIn('serial', trace)
            self.assertNotIn('waveshare_font.sh' if board == 'passport' else 'passport_sizes.sh', trace)
            self.assertIn('voice_pcm.cpp', trace)
            self.assertEqual('wave_input.cpp' in trace, board == 'wave')
            self.assertEqual('waveshare_key.cpp' in trace, board == 'wave')
            self.assertEqual('passport_audio.cpp' in trace, board == 'passport')
        normal = self.invoke('firmware')
        self.assertNotIn('--only', normal)
        for group in ['boards', 'streams', 'radios']:
            self.assertIn('lab.py test ' + group, normal)
            self.assertIn('lab.py verify --require-' + group, normal)
        self.assertNotIn('lab.py test', self.invoke('lab'))

    def test_one_failure_cannot_be_hidden_by_later_passes(self):
        trace = self.invoke('firmware', 'wave', success=False, FAIL_STREAM='1')
        self.assertIn('lab.py test wave --backend stream-ble', trace)
        self.assertNotIn('probe_power.py', trace)
