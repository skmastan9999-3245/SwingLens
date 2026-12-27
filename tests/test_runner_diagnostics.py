import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "local_engine"))
from bootstrap import safe_error
from update_feed import ReleaseHTTPError


class RunnerDiagnosticsTests(unittest.TestCase):
    def test_http_status(self):
        for code in (401, 403, 404, 500):
            self.assertIn(f"HTTP {code}", safe_error(ReleaseHTTPError(code)))

    def test_no_secret_leak(self):
        self.assertNotIn("secret-token", safe_error(OSError(5, "secret-token")))
        self.assertNotIn("secret-token", safe_error(ValueError("secret-token")))
