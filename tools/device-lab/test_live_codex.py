"""Offline guards. None of these tests launches an agent or contacts a device."""
import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch

from live_codex import APPROVE, QUESTION, check_image, validate_request, validate_turn


class LiveGuards(unittest.TestCase):
    def test_stale_firmware(self):
        with TemporaryDirectory() as root, patch('live_codex.source_digest', return_value='now'), \
                patch('live_codex.current_stream', return_value={'app': 'current'}):
            lab = SimpleNamespace(dest=Path(root), build='build', firmware='current')
            path = lab.dest / 'manifest.json'
            m = dict(sources='now', firmware='current', artifacts=dict(app='current'))
            path.write_text(json.dumps(m))
            check_image(lab)
            for changes in (dict(sources='before'), dict(firmware='old'), dict(artifacts=dict(app='old'))):
                path.write_text(json.dumps(dict(m, **changes)))
                with self.assertRaises(RuntimeError):
                    check_image(lab)

    def setUp(self):
        self.p = dict(threadId='t', turnId='r', itemId='i', cwd='/work', command='/bin/zsh -c ./receipt',
                      availableDecisions=['accept', {'acceptWithExecpolicyAmendment': {}}, 'decline'])
        self.msg = dict(id=0, method=APPROVE, params=self.p)

    def check(self, task='allow', **changes):
        validate_request(dict(self.msg, params={**self.p, **changes}), 't', 'r', Path('/work'), task)

    def test_strict_command(self):
        self.check()
        self.check(availableDecisions=['accept', 'cancel'])
        for values in (dict(threadId='other'), dict(turnId='other'), dict(cwd='/other'), dict(itemId=''),
                       dict(command='/bin/zsh -c ./receipt && echo other'), dict(command='/bin/zsh -c ./decline'),
                       dict(availableDecisions=['acceptForSession', 'decline']), dict(availableDecisions=['accept']),
                       dict(availableDecisions='accept decline'), dict(command='/bin/zsh -lc ./receipt'),
                       dict(additionalPermissions={'network': True}), dict(networkApprovalContext={'host': 'x'})):
            with self.subTest(values=values), self.assertRaises(RuntimeError):
                self.check(**values)
        with self.assertRaises(RuntimeError):
            self.check('completion')

    def test_question(self):
        self.msg['method'] = QUESTION
        q = dict(id='color', question='Which color?', options=[{'label': c} for c in ['Amber', 'Cobalt', 'Jade']])
        self.p.update(questions=[q], isBlocking=True)
        self.check('question')
        for changes in (dict(questions=[q, q]), dict(isBlocking=False), dict(autoResolutionMs=1000),
                        dict(questions=[dict(q, isSecret=True)]), dict(questions=[dict(q, options=q['options'][::-1])])):
            with self.subTest(changes=changes), self.assertRaises(RuntimeError):
                self.check('question', **changes)

    def test_original_turn(self):
        last = dict(id='new', status='completed', items=[
            dict(type='userMessage', content=[dict(type='text', text='question')]),
            dict(type='agentMessage', text='Cobalt')])
        t = dict(id='t', turns=[dict(id='old'), last], status=dict(type='idle'))
        validate_turn(t, 't', ['old'], 'new', 'question', 'Cobalt')
        with self.assertRaises(RuntimeError):
            validate_turn(t, 't', ['old'], 'new', 'question', 'Cobalt', cancelled=True)
        for changes in (dict(id='elsewhere'), dict(forkedFromId='t'), dict(status=dict(type='active')),
                        dict(turns=[last]), dict(turns=[dict(id='old'), dict(last, status='interrupted')])):
            with self.subTest(changes=changes), self.assertRaises(RuntimeError):
                validate_turn(dict(t, **changes), 't', ['old'], 'new', 'question', 'Cobalt')
        with self.assertRaises(RuntimeError):
            validate_turn(t, 't', ['old'], 'new', 'question', 'Amber')
