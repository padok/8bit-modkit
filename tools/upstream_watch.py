#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""What's new in the repositories 8bit-modkit takes from, since the commit last looked at (tools/upstream.json).

    python3 tools/upstream_watch.py            # per repository: the new commits, newest first, with subject lines
    python3 tools/upstream_watch.py --mark     # the same, then record each head (and release) as looked at
    python3 tools/upstream_watch.py --release-check   # only "<repo> <tag>" per new release; CI's weekly check

Where a repository lists `release`, its latest release is checked too: a newer one than recorded is reported, with what
to do (rebuild the fork's `modkit` branch on it). The entry marked `pin` is the catalog's source (the fork's `modkit`
branch): --mark never moves it; only tools/fork_sync.py does, with the catalog and goldens remade from it.

Where a repository lists `paths`, only commits touching them count (SDL is busy; only its SInput driver matters here).
Read-only on GitHub's public API; set GITHUB_TOKEN for a higher rate limit. Nothing is sent but the requests themselves.
A repository that can't be read is reported, the others still run, and its record stays as it was; the exit code is 1.
"""
import argparse
import datetime
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

CONFIG = Path(__file__).resolve().parent / "upstream.json"
API = "https://api.github.com"
PAGE = 100


class FetchError(Exception):
    pass


def github(token=None):
    """GET <path> on the GitHub API -> parsed JSON."""
    def get(path):
        req = urllib.request.Request(API + path, headers={
            "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "upstream-watch",
            **({"Authorization": f"Bearer {token}"} if token else {})})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            raise FetchError(f"{e.code} {e.reason} for {path}") from None
        except urllib.error.URLError as e:
            raise FetchError(f"{e.reason} for {path}") from None
    return get


def _commit(c):
    return {"sha": c["sha"], "date": c["commit"]["committer"]["date"], "subject": c["commit"]["message"].splitlines()[0]}


def check(entry, get):
    """The report of one repository: its head, and the commits since `seen` (touching `paths` when given)."""
    repo, branch, seen, paths = entry["repo"], entry["branch"], entry["seen"], entry.get("paths", [])
    rep = {"repo": repo, "branch": branch, "seen": seen, "take": entry.get("take", ""), "paths": paths,
           "status": "identical", "commits": [], "more": 0}
    rep["pin"] = bool(entry.get("pin"))
    rep["release"] = entry.get("release")
    rep["new_release"] = new_release(entry, get)
    rep["head"] = head = get(f"/repos/{repo}/commits/{urllib.parse.quote(branch, safe='')}")["sha"]
    if head == seen:
        return rep
    if not paths:
        cmp = get(f"/repos/{repo}/compare/{seen}...{head}")
        rep["status"] = cmp["status"]
        rep["commits"] = [_commit(c) for c in reversed(cmp["commits"])]
        rep["more"] = max(0, cmp["ahead_by"] - len(cmp["commits"]))
        return rep
    # with paths: the commits since the recorded one's date that touch them (GitHub's `since` includes that second)
    since = get(f"/repos/{repo}/commits/{seen}")["commit"]["committer"]["date"]
    found = {}
    for p in paths:
        page = 1
        while True:
            q = urllib.parse.urlencode({"sha": head, "since": since, "per_page": PAGE, "page": page}, safe=":")
            batch = get(f"/repos/{repo}/commits?path={urllib.parse.quote(p)}&{q}")
            found.update((c["sha"], _commit(c)) for c in batch if c["sha"] != seen)
            if len(batch) < PAGE:
                break
            page += 1
    rep["status"] = "ahead"
    rep["commits"] = sorted(found.values(), key=lambda c: c["date"], reverse=True)
    return rep


def new_release(entry, get):
    """The latest (non-pre-)release's tag when it isn't the recorded `release`; None otherwise or without one.
    The pinned fork's `release` is arithon's release it sits on (moved by fork_sync.py); the fork has no releases."""
    if not entry.get("release") or entry.get("pin"):
        return None
    tag = get(f"/repos/{entry['repo']}/releases/latest")["tag_name"]
    return tag if tag != entry["release"] else None


def render(rep):
    name = f"{rep['repo']} ({rep['branch']})"
    lines = []
    if rep.get("new_release"):
        lines.append(f"{name}: new release {rep['new_release']} (recorded {rep['release']}): rebuild the fork's modkit"
                     f" branch on it with tools/rebuild_modkit_branch.sh, then tools/fork_sync.py (docs/fork-sync.md)")
    if not rep["commits"] and not rep["more"]:
        where = f", in {', '.join(rep['paths'])}" if rep["paths"] and rep["head"] != rep["seen"] else ""
        return lines + [f"{name}: nothing new since {rep['seen'][:7]}{where}"]
    n = len(rep["commits"]) + rep["more"]
    lines.append(f"{name}: {n} new since {rep['seen'][:7]}" + (f" (take: {rep['take']})" if rep["take"] else ""))
    if rep.get("pin"):
        lines.append("  the catalog's pin: --mark leaves it; move it with the fork-sync workflow (docs/fork-sync.md)")
    if rep["status"] not in ("ahead", "identical"):
        lines.append(f"  the branch is {rep['status']} from the recorded commit: it was rewritten; look at it by hand")
    if rep["paths"]:
        lines.append(f"  touching {', '.join(rep['paths'])}")
    lines += [f"  {c['sha'][:7]} {c['date'][:10]} {c['subject']}" for c in rep["commits"]]
    if rep["more"]:
        lines.append(f"  ... and {rep['more']} older ones")
    return lines


def run(cfg, get, mark=False):
    """Print each repository's report; with mark, record each head read. 1 when any repository failed."""
    failed = 0
    for entry in cfg["repos"]:
        try:
            rep = check(entry, get)
        except (FetchError, KeyError, TypeError) as e:
            failed = 1
            print(f"{entry['repo']} ({entry['branch']}): could not read it: {e}")
            continue
        print("\n".join(render(rep)))
        if mark:
            if not entry.get("pin"):
                entry["seen"] = rep["head"]
            if rep["new_release"]:
                entry["release"] = rep["new_release"]
    return failed


def release_check(cfg, get):
    """Print "<repo> <tag>" for each repository with a release newer than recorded; 1 when one can't be read."""
    failed = 0
    for entry in cfg["repos"]:
        try:
            tag = new_release(entry, get)
        except (FetchError, KeyError, TypeError) as e:
            failed = 1
            print(f"{entry['repo']}: could not read its latest release: {e}", file=sys.stderr)
            continue
        if tag:
            print(f"{entry['repo']} {tag}")
    return failed


def main(argv=None, get=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--mark", action="store_true", help="record each repository's head as looked at")
    ap.add_argument("--release-check", action="store_true", help="print only the repositories with a new release")
    ap.add_argument("--config", type=Path, default=CONFIG)
    ap.add_argument("--today", default=None, help=argparse.SUPPRESS)   # tests
    args = ap.parse_args(argv)
    cfg = json.loads(args.config.read_text(encoding="utf-8"))
    get = get or github(os.environ.get("GITHUB_TOKEN"))
    if args.release_check:
        return release_check(cfg, get)
    code = run(cfg, get, mark=args.mark)
    if args.mark:
        cfg["checked"] = args.today or datetime.date.today().isoformat()
        args.config.write_text(json.dumps(cfg, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"recorded in {args.config}")
    return code


if __name__ == "__main__":
    sys.exit(main())
