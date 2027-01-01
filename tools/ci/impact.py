"""Map changed inputs to regression suites. No network or hardware access."""
from dataclasses import dataclass, field
import re

BOARDS = {'passport', 'wave'}
# Several passport_* files (keys, history, font, radio and BLE) also compile on S3.
# Only list inputs with a genuinely exclusive consumer here.
EXCLUSIVE = {
    'passport': {
        'build-passport.sh', 'partitions-passport.csv', 'scripts/passport_cell.py',
        'src/board_passport.h', 'src/passport_audio.h', 'src/passport_gauge.h',
        'src/passport_wire.h', 'test/passport_audio.cpp', 'test/passport_sizes.c',
        'test/passport_sizes.sh',
    },
    'wave': {
        'partitions.csv', 'src/board_config.h', 'src/wave_input.h', 'src/wave_power.h',
        'src/waveshare_key.h', 'test/wave_input.cpp', 'test/waveshare_key.cpp',
        'test/waveshare_font.c', 'test/waveshare_font.sh',
    },
}
BUNDLES = {'folotoy-ai-passport': 'passport', 'waveshare-amoled-2.16': 'wave'}
LINUX = set('''linux-service launchers mac-helper smartreminder flow bluetooth device-pairing
    passport-pairing codex-hooks wifi wifi-setup workbuddy antigravity antigravity-contract
    event-model agent-adapters agent-notices antigravity-progress'''.split())
HOOKS = set('event-model agent-adapters agent-notices flow smartreminder install'.split())
ANTIGRAVITY = HOOKS | {'antigravity', 'antigravity-contract', 'antigravity-progress'}
CODEX = HOOKS | {'codex-hooks', 'codex-approval-proxy', 'codex-dock'}
AGENTS = ANTIGRAVITY | CODEX | {'workbuddy'}
DEVICE = set('''flow bluetooth mac-helper device-pairing passport-pairing wifi wifi-setup
    wifi-usb-setup board-tailnet tailnet'''.split())
VOICE = set('codex-voice voice-desktop codex-approval-proxy codex-dock'.split())
INSTALL = {'install', 'update-download'}
MAC_ALL = {'node', 'upgrades', 'menu', 'keys', 'wifi', 'setup', 'migration', 'reconnect'}
LINUX_ALL = {'node', 'install'}


@dataclass
class Scope:
    mac: set = field(default_factory=set)
    linux: set = field(default_factory=set)
    boards: set = field(default_factory=set)
    native: set = field(default_factory=set)
    lab: bool = False
    package: bool = False
    installs: bool = False
    ci: bool = False
    unknown: bool = False

    def full(self):
        self.mac.update(MAC_ALL)
        self.linux.update(LINUX_ALL)
        self.boards.update(BOARDS)
        self.ci = self.package = self.installs = True
        return self

    def tests(self, names):
        self.mac.update(name + '.test.js' for name in names)
        self.linux.update(name + '.test.js' for name in names & LINUX)

    def installation(self, *, linux=False):
        self.tests(INSTALL)
        if linux:
            self.tests({'launchers', 'linux-service'})
            self.linux.add('install')
        self.mac.add('migration')
        self.installs = True

    def uncovered_native(self, boards):
        # The simulator runner already runs shared C++ tests and the selected models' own tests.
        return {name for name in self.native
                if not boards or any('test/' + name + '.cpp' in EXCLUSIVE[b] for b in BOARDS - boards)}

    def jobs(self):
        def selected(tokens):
            if 'upgrades' in tokens:
                tokens = tokens - {'agent-upgrade', 'antigravity-upgrade'}
            return ','.join(sorted(t for t in tokens if 'node' not in tokens or not t.endswith('.test.js')))

        return dict(mac=selected(self.mac), linux=selected(self.linux), ci=self.ci,
                    native=','.join(sorted(self.uncovered_native(self.boards))),
                    firmware='both' if self.boards == BOARDS else next(iter(self.boards), ''),
                    lab=self.lab and not self.boards, installs=self.installs,
                    package=self.package or self.installs)

    def add(self, path, *, removed=False, version_only=False):
        if path in {'README.md', 'README.zh.md', 'release-package.sha256'} or re.fullmatch(
                r'docs/release-\d+\.\d+\.\d+\.md', path):
            self.package = True
        elif (path.startswith(('docs/', '.ai/')) and path.endswith(('.md', '.gif', '.jsonl'))
              or path.startswith('.github/ISSUE_TEMPLATE/') or path in {
                  'AGENTS.md', 'CONTRIBUTING.md', 'SECURITY.md', 'README.en.md', 'LICENSE',
                  '.github/pull_request_template.md', 'src/.gitkeep', 'tests/.gitkeep'}):
            return
        elif path.startswith('tools/ci/') or path in {
                '.github/workflows/verify.yml', '.github/workflows/firmware-push.yml',
                'host/tools/verify.sh'}:
            self.ci = True
        elif path in {'.github/workflows/published.yml', 'host/tools/verify-published.mjs'}:
            self.ci = self.package = True
        elif path.startswith('firmware/'):
            name = path.removeprefix('firmware/')
            test = re.fullmatch(r'test/([a-z0-9_]+)\.cpp', name)
            if test and not removed:
                self.native.add(test[1])
            elif name.startswith('release/'):
                self.package = True
                if not name.endswith(('/README.md', '/SHA256SUMS')):
                    self.installation()
                    board = BUNDLES.get(name.split('/')[1])
                    self.boards.update({board} if board else BOARDS)
            elif not name.endswith(('.md', '/LICENSE', 'license.txt', 'OFL.txt')):
                self.boards.update(next(({b} for b, paths in EXCLUSIVE.items() if name in paths), BOARDS))
        elif path.startswith('tools/device-lab/'):
            name = path.removeprefix('tools/device-lab/')
            if name == 'reconnect.c':
                self.mac.add('reconnect')
            elif name.startswith('test_') or name.endswith('.test.js') or name in {
                    'view.js', 'view.css', 'index.html', 'trial.py', 'live_codex.py',
                    'codex_io.py', 'codex-screens.json', 'native-ble.js'}:
                self.lab = True
            else:
                self.boards.update(BOARDS)
        elif path.startswith('.github/actions/firmware/'):
            self.boards.update(BOARDS)
            self.ci = True
        elif path.startswith('host/test/'):
            name = path.removeprefix('host/test/')
            if re.fullmatch(r'[a-z0-9-]+\.test\.js', name) and not removed:
                self.tests({name.removesuffix('.test.js')})
            elif name == 'install-parity.py':
                self.installs = True
            elif name in {'migration.sh', 'update-site.swift'}:
                self.mac.add('migration')
            elif name in {'agent-upgrade.js', 'antigravity-upgrade.js'}:
                self.mac.add(name.removesuffix('.js'))
            elif name in {'menu-bar.sh', 'menu-bar.swift', 'desktop-inbox.swift', 'wifi-summary.swift', 'hub-session.js'}:
                self.mac.add('menu')
            elif name in {'device-setup.swift', 'update-check.swift'}:
                self.mac.add('setup')
            elif name == 'portable-key.swift':
                self.mac.add('keys')
            elif name.startswith('wifi-'):
                self.mac.add('wifi')
            else:
                self.mac.update({'node', 'upgrades'})
                self.linux.add('node')
        elif path.startswith(('hooks/', '.codex-plugin/', '.claude-plugin/', 'integrations/')):
            self.tests(AGENTS)
            self.mac.add('upgrades')
            self.package |= path.startswith('integrations/')
        elif path in {'install.sh', 'uninstall.sh'}:
            self.installation(linux=True)
            self.mac.update({'setup', 'menu', 'upgrades'})
        elif path == 'flash.sh':
            self.installation()
            self.mac.update({'setup', 'menu'})
            self.boards.update(BOARDS)
        elif path.startswith('host/'):
            self.host(path.removeprefix('host/'), version_only)
        else:
            self.unknown = True
            self.full()

    def host(self, name, version_only):
        if name.startswith('tools/benchmark-'):
            self.tests(AGENTS)
            return
        if name == 'tools/fake-device.js':
            self.tests(DEVICE)
            return
        self.package = True
        if name.startswith('menu-bar/'):
            self.mac.add('menu')
            if name.endswith(('Info.plist', 'Main.swift', 'UpdateCheck.swift', 'DeviceSetup.swift')):
                self.mac.add('setup')
                if not version_only:
                    self.installation()
            if name.endswith(('Main.swift', 'WiFiSettings.swift')):
                self.mac.add('wifi')
            if name.endswith(('Main.swift', 'PortableKey.swift')):
                self.mac.add('keys')
            if name.endswith(('CodexLogin.swift', 'CodexSettings.swift')):
                self.tests({'codex-dock', 'codex-hooks'})
        elif name in {'help.en.md', 'help.zh.md'}:
            if not version_only:
                self.mac.add('menu')
                self.tests({'smartreminder'})
                self.installs = True
        elif name in {'tools/release-assets.py', 'tools/release-package.py', 'tools/update-site.mjs'}:
            self.installation()
            self.mac.add('setup')
        elif name == 'smartreminder.js' and version_only:
            self.mac.add('setup')
            self.tests({'smartreminder'})
        elif name in {'smartreminder.js', 'agentreminder.js'}:
            self.mac.update(MAC_ALL - {'reconnect'})
            self.linux.update(LINUX_ALL)
            self.boards.update(BOARDS)
            self.installs = True
        elif name == 'linux-service.js':
            self.tests({'linux-service', 'launchers'})
            self.linux.add('install')
        elif name in {'launchers.js', 'uninstall.js'}:
            self.installation(linux=True)
            if name == 'launchers.js':
                self.tests({'wifi', 'wifi-setup', 'wifi-usb-setup'})
        elif name in {'codex-voice.js', 'voice-history.js', 'voice-desktop.js'}:
            self.tests(VOICE)
            if name == 'voice-history.js':
                self.tests({'desktop-inbox', 'tailnet'})
            if name == 'voice-desktop.js':
                self.tests({'agent-adapters'})
            self.mac.add('menu')
        elif name == 'desktop-inbox.js':
            self.tests({'desktop-inbox', 'flow', 'smartreminder'})
            self.mac.add('menu')
        elif name in {'mac-helper.js', 'bluetooth.js', 'device-pairing.js', 'wifi.js',
                      'tailnet.js', 'tools/hardware-check.js'} or name.startswith('bluetooth/'):
            self.tests(DEVICE)
            if name == 'tailnet.js':
                self.tests({'codex-voice'})
            self.boards.update(BOARDS)
            self.mac.update({'menu', 'setup', 'wifi'})
            if name.startswith('bluetooth/'):
                self.installs = True
        elif name.startswith('tsnet/'):
            self.tests({'tailnet', 'board-tailnet'})
            self.mac.update({'keys', 'menu'})
            self.installs = True
        elif name in {'antigravity.js', 'antigravity-progress.js', 'AntigravityProgress.swift'}:
            self.tests(ANTIGRAVITY)
            self.mac.add('upgrades')
        elif name == 'workbuddy.js':
            self.tests(HOOKS | {'workbuddy'})
            self.mac.add('agent-upgrade')
        elif name in {'codex-hooks.js', 'codex-approval-cli', 'codex-approval-proxy.js',
                      'configure-codex-dock.js', 'open-codex.sh'}:
            self.tests(CODEX | VOICE)
            self.mac.update({'menu', 'agent-upgrade'})
        elif name in {'HookLauncher.swift', 'AgentNotices.swift', 'agent-notices.js',
                      'hook-launcher.js', 'agent-adapters.js', 'command-hooks.js', 'event-model.js'}:
            self.tests(AGENTS)
            if name in {'agent-adapters.js', 'event-model.js'}:
                self.tests({'codex-voice', 'voice-desktop'})
            self.mac.add('upgrades')
        else:
            self.unknown = True
            self.full()
