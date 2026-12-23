# SPDX-License-Identifier: GPL-3.0-or-later
"""tools/rebuild_modkit_branch.sh on throwaway git repositories made here (no network, no toolkit, no firmware):
a release tag plus stacked PR branches -> `modkit`; merged PRs drop out; a conflict stops it and leaves `modkit`."""
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "tools" / "rebuild_modkit_branch.sh"
BASH = shutil.which("bash")
GIT = shutil.which("git")
ENV = {**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t",
       "GIT_COMMITTER_EMAIL": "t@t", "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1"}


@unittest.skipUnless(BASH and GIT, "needs bash and git")
class Rebuild(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.up, self.fork = self.tmp / "arithon", self.tmp / "fork"
        self.up.mkdir()
        self.g(self.up, "init", "-q", "-b", "main")
        self.commit(self.up, "a.txt", "one\n", "start")
        self.commit(self.up, "a.txt", "two\n", "release")
        self.g(self.up, "tag", "v1.0.0")
        self.commit(self.up, "README", "readme\n", "readme after the release")
        self.g(self.up, "tag", "v1.1.0-beta.1")
        self.g(self.tmp, "clone", "-q", "-o", "upstream", str(self.up), str(self.fork))
        # stacked PR branches off arithon's main, as ours are
        self.g(self.fork, "switch", "-q", "-c", "pr/one", "upstream/main")
        self.commit(self.fork, "one.txt", "1\n", "pr one")
        self.g(self.fork, "switch", "-q", "-c", "pr/two")
        self.commit(self.fork, "two.txt", "2\n", "pr two")
        self.g(self.fork, "switch", "-q", "main")

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def g(self, cwd, *args):
        return subprocess.run([GIT, *args], cwd=cwd, env=ENV, check=True, capture_output=True, text=True).stdout.strip()

    def commit(self, repo, name, text, msg):
        (repo / name).write_text(text, encoding="utf-8")
        self.g(repo, "add", name)
        self.g(repo, "commit", "-q", "-m", msg)

    def run_script(self, *args):
        return subprocess.run([BASH, SCRIPT.as_posix(), self.fork.as_posix(), *args], env=ENV, capture_output=True,
                              text=True)

    def subjects(self, ref="modkit"):
        return self.g(self.fork, "log", "--format=%s", ref).splitlines()

    def test_latest_release_plus_each_pr_commit_once(self):
        r = self.run_script("pr/one", "pr/two")
        self.assertEqual(r.returncode, 0, r.stderr)
        # the pre-release tag and main's README commit are not taken; pr/one's commit is picked once
        self.assertEqual(self.subjects(), ["pr two", "pr one", "release", "start"])
        self.assertIn("modkit = v1.0.0 + 2 commit(s)", r.stdout)
        self.assertEqual(self.g(self.fork, "symbolic-ref", "--short", "HEAD"), "main")   # back where it was

    def test_a_pr_merged_in_a_release_drops_out(self):
        self.g(self.up, "fetch", "-q", str(self.fork), "pr/one:pr-one")
        self.g(self.up, "merge", "-q", "--no-ff", "-m", "merge pr one", "pr-one")
        self.g(self.up, "tag", "v1.1.0")
        r = self.run_script("pr/one", "pr/two")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("pr/one: nothing left to apply", r.stdout)
        self.assertEqual(self.subjects()[0], "pr two")
        self.assertIn("pr one", self.subjects())
        self.assertEqual(self.g(self.fork, "merge-base", "modkit", "v1.1.0"), self.g(self.fork, "rev-parse", "v1.1.0"))

    def test_merged_but_unreleased_warns(self):
        self.g(self.up, "fetch", "-q", str(self.fork), "pr/one:pr-one")
        self.g(self.up, "merge", "-q", "--ff-only", "pr-one")
        r = self.run_script("pr/one")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("WARNING merged into arithon's main after v1.0.0", r.stdout)

    def test_a_conflict_stops_and_leaves_modkit(self):
        self.assertEqual(self.run_script("pr/one").returncode, 0)
        before = self.g(self.fork, "rev-parse", "modkit")
        self.g(self.fork, "switch", "-q", "-c", "pr/bad", "upstream/main")
        self.commit(self.fork, "a.txt", "mine\n", "pr bad")
        self.g(self.up, "switch", "-q", "-c", "hotfix", "v1.0.0")
        self.commit(self.up, "a.txt", "theirs\n", "hotfix")
        self.g(self.up, "tag", "v1.0.1")
        self.g(self.fork, "switch", "-q", "main")
        r = self.run_script("pr/one", "pr/bad")
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("pr/bad:", r.stderr)
        self.assertIn("does not apply on v1.0.1", r.stderr)
        self.assertIn("a.txt", r.stderr)
        self.assertEqual(self.g(self.fork, "rev-parse", "modkit"), before)
        self.assertEqual(self.g(self.fork, "status", "--porcelain"), "")
        self.assertNotIn("modkit-rebuild", self.g(self.fork, "branch"))

    def test_an_explicit_tag_and_unknown_branch(self):
        r = self.run_script("--tag", "v1.0.0", "pr/missing")
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("no branch pr/missing", r.stderr)


if __name__ == "__main__":
    unittest.main()
