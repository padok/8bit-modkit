#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""The catalog's pin: which commit of the toolkit fork's `modkit` branch catalog/ and the goldens are made from.

    python3 tools/fork_sync.py show                     # repo=, branch=, commit=, release= (for the workflow)
    python3 tools/fork_sync.py pin <commit> <release>   # move the pin (after the catalog and goldens are remade)
    python3 tools/fork_sync.py title <commit> <release> # the pull request's title

The pin is the entry marked `pin` in tools/upstream.json; tools/upstream_watch.py --mark never moves it. The
fork-sync workflow (.github/workflows/fork-sync.yml) moves it together with the catalog and goldens, in one pull
request; see docs/fork-sync.md. No network, no git: only the JSON file.
"""
import argparse
import datetime
import json
import re
import sys
from pathlib import Path

CONFIG = Path(__file__).resolve().parent / "upstream.json"


def pinned(cfg):
    pins = [r for r in cfg["repos"] if r.get("pin")]
    if len(pins) != 1:
        sys.exit(f"fork_sync: expected exactly one entry with \"pin\": true in upstream.json, found {len(pins)}")
    return pins[0]


def commit_arg(s):
    if not re.fullmatch(r"[0-9a-f]{40}", s):
        raise argparse.ArgumentTypeError(f"{s!r} is not a full 40-character commit")
    return s


def release_arg(s):
    if not re.fullmatch(r"v\d+\.\d+\.\d+", s):
        raise argparse.ArgumentTypeError(f"{s!r} is not a release tag like v1.3.1 (pre-releases don't count)")
    return s


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--config", type=Path, default=CONFIG)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("show")
    for name in ("pin", "title"):
        p = sub.add_parser(name)
        p.add_argument("commit", type=commit_arg)
        p.add_argument("release", type=release_arg)
    sub.choices["pin"].add_argument("--today", default=None, help=argparse.SUPPRESS)   # tests
    args = ap.parse_args(argv)
    cfg = json.loads(args.config.read_text(encoding="utf-8"))
    pin = pinned(cfg)
    if args.cmd == "show":
        print(f"repo={pin['repo']}\nbranch={pin['branch']}\ncommit={pin['seen']}\nrelease={pin['release']}")
    elif args.cmd == "title":
        print(f"Toolkit {args.commit[:7]} (arithon {args.release})")
    else:
        pin["seen"], pin["release"] = args.commit, args.release
        cfg["checked"] = args.today or datetime.date.today().isoformat()
        args.config.write_text(json.dumps(cfg, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"pinned {pin['repo']} {pin['branch']} at {args.commit[:7]} ({args.release}) in {args.config}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
