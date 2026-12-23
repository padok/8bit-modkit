# SPDX-License-Identifier: GPL-3.0-or-later
"""tools/fork_sync.py: the catalog's pin in tools/upstream.json (the toolkit fork's `modkit` branch), read and moved,
and the pull request's title. No network, no git."""
import importlib.util
import io
import json
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("fork_sync", ROOT / "tools" / "fork_sync.py")
fs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fs)

A, B = "a" * 40, "b" * 40
CFG = {"about": "x", "checked": "2026-12-01", "repos": [
    {"repo": "arithon-f/t", "branch": "main", "seen": B, "release": "v1.3.1", "take": "t"},
    {"repo": "padok/t", "branch": "modkit", "seen": A, "release": "v1.3.1", "pin": True, "take": "catalog"}]}


class ForkSyncTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.path = Path(self.dir.name) / "upstream.json"
        self.path.write_text(json.dumps(CFG))

    def tearDown(self):
        self.dir.cleanup()

    def cli(self, *args):
        out = io.StringIO()
        with redirect_stdout(out):
            code = fs.main(["--config", str(self.path), *args])
        return code, out.getvalue()

    def test_show_prints_the_pin_as_key_value_lines(self):
        self.assertEqual(self.cli("show"), (0, f"repo=padok/t\nbranch=modkit\ncommit={A}\nrelease=v1.3.1\n"))

    def test_pin_moves_only_the_pinned_entry_and_keeps_the_rest(self):
        code, _ = self.cli("pin", B, "v1.4.0", "--today", "2026-12-23")
        saved = json.loads(self.path.read_text())
        self.assertEqual(code, 0)
        self.assertEqual((saved["repos"][1]["seen"], saved["repos"][1]["release"]), (B, "v1.4.0"))
        self.assertEqual(saved["repos"][0], CFG["repos"][0])
        self.assertEqual((saved["about"], saved["checked"]), ("x", "2026-12-23"))

    def test_pin_wants_a_full_commit_and_a_release_tag(self):
        for args in (("pin", "abc1234", "v1.4.0"), ("pin", B, "1.4"), ("pin", B, "v1.4.0-beta.1")):
            with self.assertRaises(SystemExit):
                with redirect_stdout(io.StringIO()):
                    fs.main(["--config", str(self.path), *args])
        self.assertEqual(json.loads(self.path.read_text()), CFG)

    def test_title(self):
        self.assertEqual(self.cli("title", B, "v1.4.0"), (0, "Toolkit bbbbbbb (arithon v1.4.0)\n"))

    def test_exactly_one_pin(self):
        self.path.write_text(json.dumps({"repos": [dict(CFG["repos"][1]), dict(CFG["repos"][1])]}))
        with self.assertRaises(SystemExit):
            self.cli("show")

    def test_the_real_config_has_a_pin(self):
        code, out = fs.main(["show"]), None
        self.assertEqual(code, 0)


if __name__ == "__main__":
    unittest.main()
