import json
import re
import runpy
import subprocess
import unittest

from impact import BOARDS, EXCLUSIVE, LINUX, Scope
from plan import ROOT


def select(*paths):
    scope = Scope()
    for path in paths:
        scope.add(path)
    return scope.jobs()


def required(*paths):
    return {job for job, value in select(*paths).items() if value}


class ImpactTests(unittest.TestCase):
    def test_prose_and_policy_do_not_start_product_jobs(self):
        self.assertFalse(required('AGENTS.md', 'docs/release-checklist.md', '.ai/context.md',
                                  '.github/pull_request_template.md', 'firmware/src/fonts/README.md'))
        self.assertEqual(required('.github/workflows/verify.yml', 'tools/ci/plan.py'), {'ci'})
        self.assertEqual(required('README.zh.md', 'docs/release-0.6.20.md', 'release-package.sha256'), {'package'})
        self.assertEqual(required('firmware/release/folotoy-ai-passport/README.md'), {'package'})

    def test_independent_host_suites(self):
        self.assertEqual(required('host/menu-bar/InboxKeyboard.swift'), {'mac', 'package'})
        self.assertEqual(select('host/menu-bar/InboxKeyboard.swift')['mac'], 'menu')
        self.assertEqual(select('host/test/agent-adapters.test.js')['mac'], 'agent-adapters.test.js')
        self.assertEqual(required('host/test/install-parity.py'), {'package', 'installs'})
        self.assertEqual(required('host/test/migration.sh'), {'mac'})
        self.assertEqual(required('host/codex-voice.js'), {'mac', 'package'})
        self.assertEqual(required('host/agent-adapters.js'), {'mac', 'linux', 'package'})
        buddy = select('host/workbuddy.js')
        self.assertIn('workbuddy.test.js', buddy['linux'])
        self.assertNotIn('antigravity.test.js', buddy['mac'])
        self.assertNotIn('migration', buddy['mac'])
        self.assertNotIn('install', buddy['linux'].split(','))
        self.assertIn('install', select('host/linux-service.js')['linux'].split(','))

    def test_installs_always_consume_a_package(self):
        for path in ['host/tools/release-package.py', 'host/menu-bar/UpdateCheck.swift',
                     'install.sh', 'host/test/install-parity.py', 'host/help.zh.md', 'uninstall.sh']:
            with self.subTest(path=path):
                jobs = select(path)
                self.assertTrue(jobs['installs'] and jobs['package'])
                self.assertFalse(jobs['firmware'])
        self.assertFalse(select('host/menu-bar/UpdateCheck.swift')['linux'])
        self.assertFalse(select('host/tools/update-site.mjs')['linux'])
        self.assertIn('migration', select('install.sh')['mac'])
        self.assertIn('install', select('install.sh')['linux'].split(','))

    def test_board_dependents_not_name_prefixes(self):
        for name in ('passport_history.h', 'passport_font.c', 'passport_keys.h', 'voice_pcm.h',
                     'voice_controls.h', 'notification_sound.cpp', 'mac_pairing.cpp'):
            self.assertEqual(select('firmware/src/' + name)['firmware'], 'both')
        for path in ('firmware/platformio.ini', 'flash.sh', 'tools/device-lab/accept.py',
                     'tools/device-lab/probe_usb.py', 'host/bluetooth.js', 'host/device-pairing.js',
                     'host/smartreminder.js'):
            self.assertEqual(select(path)['firmware'], 'both')
        self.assertEqual(required('firmware/src/voice_pcm.h'), {'firmware'})
        for board, names in EXCLUSIVE.items():
            for name in names:
                self.assertTrue((ROOT / 'firmware' / name).is_file(), name)
                if name.endswith('.cpp'):
                    self.assertEqual(required('firmware/' + name), {'native'})
                else:
                    self.assertEqual(select('firmware/' + name)['firmware'], board)
        self.assertEqual(required('firmware/release/folotoy-ai-passport/SHA256SUMS'), {'package'})
        self.assertEqual(select('firmware/release/folotoy-ai-passport/AgentReminder-AI-Passport-app.bin')['firmware'],
                         'passport')
        self.assertEqual(select('firmware/release/waveshare-amoled-2.16/firmware.bin')['firmware'], 'wave')
        self.assertEqual(select('firmware/src/wave_input.h', 'firmware/src/passport_audio.h')['firmware'], 'both')
        self.assertEqual(required('tools/device-lab/test_lab.py', 'tools/device-lab/view.js'), {'lab'})
        self.assertEqual(required('tools/device-lab/test_lab.py', 'firmware/src/main.cpp'), {'firmware'})

    def test_cpp_test_only_and_mixed_changes(self):
        test = 'firmware/test/voice_pcm.cpp'
        self.assertEqual(select(test)['native'], 'voice_pcm')
        self.assertEqual(required(test), {'native'})
        self.assertEqual(required(test, 'firmware/src/voice_pcm.h'), {'firmware'})
        self.assertEqual(required(test, 'firmware/src/wave_input.h'), {'firmware'})
        mixed = select('firmware/test/passport_audio.cpp', 'firmware/src/wave_input.h')
        self.assertEqual((mixed['firmware'], mixed['native']), ('wave', 'passport_audio'))
        scope = Scope()
        scope.add(test, removed=True)
        self.assertEqual(scope.jobs()['firmware'], 'both')

    def test_no_unmapped_shipping_input_or_stale_test_name(self):
        # Read the real manifest without building, uploading or signing anything.
        manifest = runpy.run_path(str(ROOT / 'host/tools/release-package.py'))
        scope = Scope()
        for path in manifest['FILES']:
            with self.subTest(path=path):
                one = Scope()
                one.add(path)
                self.assertFalse(one.unknown)
                self.assertTrue(one.jobs()['package'])
                scope.add(path)
                for key in ('mac', 'linux'):
                    for name in one.jobs()[key].split(','):
                        if name.endswith('.test.js'):
                            self.assertTrue((ROOT / 'host/test' / name).is_file(), name)
        self.assertEqual(scope.boards, BOARDS)
        runner = (ROOT / 'host/tools/verify.sh').read_text()
        self.assertEqual(set(re.search(r'host/test/\{([^}]+)\}\.test\.js', runner)[1].split(',')), LINUX)

    def test_direct_host_test_consumers_and_shared_voice_paths(self):
        for test in (ROOT / 'host/test').glob('*.test.js'):
            for dependency in re.findall(r"""require\(['"]\.\./([a-z0-9-]+)['"]\)""", test.read_text()):
                jobs = select('host/' + dependency + '.js')
                for platform in ('mac', 'linux') if test.name.removesuffix('.test.js') in LINUX else ('mac',):
                    tokens = jobs[platform].split(',')
                    self.assertTrue('node' in tokens or test.name in tokens, (dependency, platform, test.name))
        self.assertIn('tailnet.test.js', select('host/voice-history.js')['mac'])
        self.assertIn('desktop-inbox.test.js', select('host/voice-history.js')['mac'])
        self.assertIn('agent-adapters.test.js', select('host/voice-desktop.js')['linux'])
        self.assertIn('agent-upgrade', select('host/workbuddy.js')['mac'].split(','))
        self.assertEqual(select('host/test/antigravity-upgrade.js')['mac'], 'antigravity-upgrade')

    def test_unknown_files_and_deleted_tests_do_not_vanish(self):
        for path in ('build.toml', 'docs/script.py', 'host/unclassified.js', '.github/workflows/other.yml'):
            self.assertEqual(select(path), Scope().full().jobs())
        scope = Scope()
        scope.add('host/test/foo.test.js', removed=True)
        self.assertIn('node', scope.mac)
        self.assertIn('node', scope.linux)
        self.assertNotIn('foo', scope.jobs()['mac'])

    def test_local_full_override_keeps_every_original_suite(self):
        out = subprocess.check_output(['bash', 'host/tools/verify.sh', 'plan', '--json', '--full'], cwd=ROOT)
        self.assertEqual(json.loads(out), Scope().full().jobs())
        self.assertIn('migration', json.loads(out)['mac'])
