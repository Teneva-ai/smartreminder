"""Offline checks. No credentials or network access required."""
import contextlib
import io
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import urllib.error

with patch.dict(os.environ, MLROOT=tempfile.gettempdir()):
    import check


class LabTests(unittest.TestCase):
    def test_no_redirect(self):
        self.assertIsNone(check.NoRedirect().redirect_request(None, None, 302, '', {}, 'https://other.invalid'))

    def test_enrollment_not_repeated_on_ambiguous_response(self):
        with patch.object(check, 'call', side_effect=TimeoutError) as call:
            with self.assertRaises(TimeoutError):
                check.api('network', 'test')
            call.assert_called_once()

    def test_cleanup_survives_partial_failure(self):
        expired = urllib.error.HTTPError('https://example.invalid', 401, '', {}, None)
        with tempfile.TemporaryDirectory() as root, patch.object(check.time, 'sleep'), \
                patch.object(check, 'RECOVERY', Path(root) / 'pending.json'), \
                contextlib.redirect_stdout(io.StringIO()):
            check.RECOVERY.write_text('["a","b"]')
            with patch.object(check, 'api', side_effect=[{'ok': True}] + [TimeoutError()] * 4):
                with self.assertRaises(RuntimeError):
                    check.revoke()
            self.assertTrue(check.RECOVERY.exists())
            with patch.object(check, 'api', side_effect=[expired, {'ok': True}]) as api:
                check.revoke()
                self.assertEqual(api.call_count, 2)
            self.assertFalse(check.RECOVERY.exists())

    def test_echo_rejects_cards_and_wrong_nonce(self):
        class Handler(check.Echo):
            def __init__(self, path, body):
                self.server = self
                self.challenge = b'x' * 32
                self.sender = None
                self.headers = {'Content-Length': '32', 'X-Teneva-From': '100.64.0.2'}
                self.path = path
                self.rfile = io.BytesIO(body)
                self.wfile = io.BytesIO()
                self.do_POST()

            def send_response(self, code):
                self.code = code

            send_error = send_response
            def send_header(self, *args):
                pass
            def end_headers(self):
                pass

        self.assertEqual(Handler('/v1/card', b'x' * 32).code, 400)
        self.assertEqual(Handler('/v1/peer', b'y' * 32).code, 403)
        success = Handler('/v1/peer', b'x' * 32)
        self.assertEqual(success.sender, '100.64.0.2')
        self.assertEqual(success.wfile.getvalue(), b'x' * 32)


if __name__ == '__main__':
    unittest.main()
