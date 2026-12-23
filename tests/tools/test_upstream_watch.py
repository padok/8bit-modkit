# SPDX-License-Identifier: GPL-3.0-or-later
"""tools/upstream_watch.py on canned GitHub answers: what's new since the recorded commit, per repo, and --mark.
No network: every request goes to a fake that answers from the tables below and fails on anything else."""
import importlib.util
import io
import json
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("upstream_watch", ROOT / "tools" / "upstream_watch.py")
uw = importlib.util.module_from_spec(spec)
spec.loader.exec_module(uw)

A, B, C, D = "a" * 40, "b" * 40, "c" * 40, "d" * 40


def commit(sha, subject, date="2026-12-17T10:00:00Z", body=""):
    return {"sha": sha, "commit": {"message": subject + body, "committer": {"date": date}}}


class Fake:
    """GET path -> JSON; records what was asked; anything unknown is a 404, as GitHub answers."""

    def __init__(self, answers):
        self.answers, self.asked = answers, []

    def __call__(self, path):
        self.asked.append(path)
        if path not in self.answers:
            raise uw.FetchError(f"404 for {path}")
        return self.answers[path]


class NewCommitsTest(unittest.TestCase):
    def test_nothing_new_when_the_head_is_the_recorded_commit(self):
        get = Fake({"/repos/o/r/commits/main": commit(A, "x")})
        rep = uw.check({"repo": "o/r", "branch": "main", "seen": A}, get)
        self.assertEqual((rep["head"], rep["commits"], rep["more"]), (A, [], 0))
        self.assertEqual(get.asked, ["/repos/o/r/commits/main"])   # no compare when nothing moved

    def test_a_whole_repo_lists_the_compare_newest_first_with_subject_lines(self):
        get = Fake({
            "/repos/o/r/commits/main": commit(C, "head"),
            f"/repos/o/r/compare/{A}...{C}": {"status": "ahead", "ahead_by": 2, "commits": [
                commit(B, "Older one", "2026-12-17T09:00:00Z", "\n\nbody text"),
                commit(C, "Newer one", "2026-12-18T09:00:00Z")]},
        })
        rep = uw.check({"repo": "o/r", "branch": "main", "seen": A}, get)
        self.assertEqual(rep["status"], "ahead")
        self.assertEqual([(c["sha"], c["subject"]) for c in rep["commits"]], [(C, "Newer one"), (B, "Older one")])
        self.assertEqual(rep["more"], 0)

    def test_more_than_the_compare_returns_is_counted(self):
        get = Fake({
            "/repos/o/r/commits/main": commit(C, "head"),
            f"/repos/o/r/compare/{A}...{C}": {"status": "ahead", "ahead_by": 300, "commits": [commit(C, "one")]},
        })
        self.assertEqual(uw.check({"repo": "o/r", "branch": "main", "seen": A}, get)["more"], 299)

    def test_a_rewritten_branch_says_so(self):
        get = Fake({
            "/repos/o/r/commits/main": commit(C, "head"),
            f"/repos/o/r/compare/{A}...{C}": {"status": "diverged", "ahead_by": 1, "commits": [commit(C, "one")]},
        })
        lines = uw.render(uw.check({"repo": "o/r", "branch": "main", "seen": A}, get))
        self.assertTrue(any("diverged" in l for l in lines), lines)

    def test_watched_paths_list_only_the_commits_that_touch_them_once_each(self):
        since = "2026-12-14T22:05:07Z"
        q = f"sha={D}&since={since}&per_page=100&page=1"
        get = Fake({
            "/repos/o/r/commits/main": commit(D, "head"),
            f"/repos/o/r/commits/{A}": commit(A, "seen", since),
            f"/repos/o/r/commits?path=src/x.c&{q}": [commit(C, "x and y", "2026-12-16T00:00:00Z"),
                                                       commit(A, "seen", since)],   # since is inclusive: dropped
            f"/repos/o/r/commits?path=src/y.h&{q}": [commit(C, "x and y", "2026-12-16T00:00:00Z"),
                                                       commit(B, "only y", "2026-12-15T00:00:00Z")],
        })
        rep = uw.check({"repo": "o/r", "branch": "main", "seen": A, "paths": ["src/x.c", "src/y.h"]}, get)
        self.assertEqual([c["sha"] for c in rep["commits"]], [C, B])
        self.assertNotIn(f"/repos/o/r/compare/{A}...{D}", get.asked)   # a busy repo: no compare of everything

    def test_a_full_page_asks_for_the_next(self):
        since = "2026-12-14T22:05:07Z"
        page = [commit(f"{i:040x}", f"c{i}", "2026-12-16T00:00:00Z") for i in range(1, 101)]
        q = f"sha={D}&since={since}&per_page=100"
        get = Fake({
            "/repos/o/r/commits/main": commit(D, "head"),
            f"/repos/o/r/commits/{A}": commit(A, "seen", since),
            f"/repos/o/r/commits?path=p&{q}&page=1": page,
            f"/repos/o/r/commits?path=p&{q}&page=2": [commit(B, "last", "2026-12-15T00:00:00Z")],
        })
        rep = uw.check({"repo": "o/r", "branch": "main", "seen": A, "paths": ["p"]}, get)
        self.assertEqual(len(rep["commits"]), 101)

    def test_a_failing_repo_is_reported_and_the_others_still_run(self):
        cfg = {"repos": [{"repo": "o/gone", "branch": "main", "seen": A},
                         {"repo": "o/r", "branch": "main", "seen": A}]}
        get = Fake({"/repos/o/r/commits/main": commit(A, "x")})
        out = io.StringIO()
        with redirect_stdout(out):
            code = uw.run(cfg, get)
        self.assertEqual(code, 1)
        self.assertIn("o/gone", out.getvalue())
        self.assertIn("404", out.getvalue())
        self.assertIn("o/r (main): nothing new", out.getvalue())


class RenderTest(unittest.TestCase):
    def test_a_line_per_commit_with_short_sha_date_and_subject_under_what_we_take(self):
        rep = {"repo": "o/r", "branch": "main", "seen": A, "head": C, "status": "ahead", "more": 0, "paths": [],
               "take": "new tweaks", "commits": [{"sha": C, "date": "2026-12-18T09:00:00Z", "subject": "Newer one"}]}
        lines = uw.render(rep)
        self.assertEqual(lines[0], "o/r (main): 1 new since aaaaaaa (take: new tweaks)")
        self.assertEqual(lines[1], "  ccccccc 2026-12-18 Newer one")


class MarkTest(unittest.TestCase):
    def test_mark_records_each_head_and_keeps_the_rest(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "upstream.json"
            cfg = {"about": "x", "checked": "2026-12-01", "repos": [
                {"repo": "o/r", "branch": "main", "seen": A, "take": "t"},
                {"repo": "o/gone", "branch": "main", "seen": B, "take": "u"}]}
            path.write_text(json.dumps(cfg))
            get = Fake({"/repos/o/r/commits/main": commit(C, "head"),
                        f"/repos/o/r/compare/{A}...{C}": {"status": "ahead", "ahead_by": 1, "commits": [commit(C, "x")]}})
            with redirect_stdout(io.StringIO()):
                code = uw.main(["--config", str(path), "--mark", "--today", "2026-12-18"], get)
            saved = json.loads(path.read_text())
        self.assertEqual(code, 1)   # o/gone failed: its record stays as it was
        self.assertEqual([r["seen"] for r in saved["repos"]], [C, B])
        self.assertEqual(saved["repos"][0]["take"], "t")
        self.assertEqual((saved["about"], saved["checked"]), ("x", "2026-12-18"))

    def test_without_mark_nothing_is_written(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "upstream.json"
            text = json.dumps({"repos": [{"repo": "o/r", "branch": "main", "seen": A}]})
            path.write_text(text)
            get = Fake({"/repos/o/r/commits/main": commit(C, "head"),
                        f"/repos/o/r/compare/{A}...{C}": {"status": "ahead", "ahead_by": 1, "commits": [commit(C, "x")]}})
            with redirect_stdout(io.StringIO()):
                uw.main(["--config", str(path)], get)
            self.assertEqual(path.read_text(), text)


class ReleaseTest(unittest.TestCase):
    ENTRY = {"repo": "o/r", "branch": "main", "seen": A, "release": "v1.3.1"}

    def test_a_new_release_is_reported_with_what_to_do(self):
        get = Fake({"/repos/o/r/commits/main": commit(A, "x"), "/repos/o/r/releases/latest": {"tag_name": "v1.4.0"}})
        rep = uw.check(dict(self.ENTRY), get)
        self.assertEqual(rep["new_release"], "v1.4.0")
        lines = uw.render(rep)
        self.assertTrue(any("new release v1.4.0" in l and "rebuild_modkit_branch.sh" in l for l in lines), lines)

    def test_the_recorded_release_is_not_news(self):
        get = Fake({"/repos/o/r/commits/main": commit(A, "x"), "/repos/o/r/releases/latest": {"tag_name": "v1.3.1"}})
        rep = uw.check(dict(self.ENTRY), get)
        self.assertIsNone(rep["new_release"])
        self.assertEqual(uw.render(rep), ["o/r (main): nothing new since aaaaaaa"])

    def test_entries_without_a_release_never_ask_for_one(self):
        get = Fake({"/repos/o/r/commits/main": commit(A, "x")})
        uw.check({"repo": "o/r", "branch": "main", "seen": A}, get)
        self.assertNotIn("/repos/o/r/releases/latest", get.asked)

    def test_the_pinned_fork_never_asks_for_its_own_releases(self):
        # Its `release` is arithon's release it sits on; the fork itself has none (404 broke fork-sync 2026-12-23).
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "upstream.json"
            fork = {"repo": "p/r", "branch": "modkit", "seen": B, "release": "v1.3.1", "pin": True}
            path.write_text(json.dumps({"repos": [dict(self.ENTRY), fork]}))
            get = Fake({"/repos/o/r/releases/latest": {"tag_name": "v1.3.1"}})
            out = io.StringIO()
            with redirect_stdout(out):
                code = uw.main(["--config", str(path), "--release-check"], get)
        self.assertEqual((code, out.getvalue()), (0, ""))
        self.assertNotIn("/repos/p/r/releases/latest", get.asked)

    def test_release_check_prints_only_new_releases(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "upstream.json"
            path.write_text(json.dumps({"repos": [dict(self.ENTRY), {"repo": "o/s", "branch": "main", "seen": B}]}))
            get = Fake({"/repos/o/r/releases/latest": {"tag_name": "v1.4.0"}})
            out = io.StringIO()
            with redirect_stdout(out):
                code = uw.main(["--config", str(path), "--release-check"], get)
        self.assertEqual((code, out.getvalue()), (0, "o/r v1.4.0\n"))

    def test_mark_records_the_release_too(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "upstream.json"
            path.write_text(json.dumps({"repos": [dict(self.ENTRY)]}))
            get = Fake({"/repos/o/r/commits/main": commit(A, "x"), "/repos/o/r/releases/latest": {"tag_name": "v1.4.0"}})
            with redirect_stdout(io.StringIO()):
                uw.main(["--config", str(path), "--mark", "--today", "2026-12-23"], get)
            self.assertEqual(json.loads(path.read_text())["repos"][0]["release"], "v1.4.0")


class PinTest(unittest.TestCase):
    def test_mark_never_moves_the_catalog_pin(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "upstream.json"
            path.write_text(json.dumps({"repos": [{"repo": "o/r", "branch": "modkit", "seen": A, "pin": True}]}))
            get = Fake({"/repos/o/r/commits/modkit": commit(C, "head"),
                        f"/repos/o/r/compare/{A}...{C}": {"status": "ahead", "ahead_by": 1, "commits": [commit(C, "x")]}})
            out = io.StringIO()
            with redirect_stdout(out):
                uw.main(["--config", str(path), "--mark", "--today", "2026-12-23"], get)
            self.assertEqual(json.loads(path.read_text())["repos"][0]["seen"], A)
        self.assertIn("fork-sync", out.getvalue())


class ConfigTest(unittest.TestCase):
    def test_the_repository_list_is_complete_and_pinned_by_full_commit(self):
        cfg = json.loads((ROOT / "tools" / "upstream.json").read_text())
        repos = {r["repo"]: r for r in cfg["repos"]}
        self.assertEqual(set(repos), {"arithon-f/8bitdo-ultimate-2c-toolkit", "padok/8bitdo-ultimate-2c-toolkit",
                                      "libsdl-org/SDL", "JehuAlv/Pad8Lab"})
        for r in repos.values():
            self.assertRegex(r["seen"], r"^[0-9a-f]{40}$")
            self.assertTrue(r["branch"] and r["take"])
        fork = repos["padok/8bitdo-ultimate-2c-toolkit"]
        self.assertEqual((fork["branch"], fork.get("pin")), ("modkit", True))
        self.assertRegex(fork["release"], r"^v\d+\.\d+\.\d+$")
        self.assertRegex(repos["arithon-f/8bitdo-ultimate-2c-toolkit"]["release"], r"^v\d+\.\d+\.\d+$")
        self.assertEqual([r["repo"] for r in cfg["repos"] if r.get("pin")], ["padok/8bitdo-ultimate-2c-toolkit"])
        self.assertIn("src/joystick/hidapi/SDL_hidapi_sinput.c", repos["libsdl-org/SDL"]["paths"])


if __name__ == "__main__":
    unittest.main()
