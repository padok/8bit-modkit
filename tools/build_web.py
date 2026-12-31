#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Builds the site's WebAssembly: crates/web for wasm32, then wasm-bindgen into web/pkg/ (version pinned in Cargo.toml).

--u2w builds it with the Ultimate 2 Wireless (experimental) turned on, into web/pkg-u2w/, for a test version only
(tools/build_site.py --u2w). The normal build (CI, Pages, a release) leaves it off: that page refuses the Ultimate 2
Wireless in every mode, and nothing at run time turns it on.

--sim builds web/pkg-sim/: --u2w, and it also accepts the simulator's made-up bootloader (web/dev/u2w-sim.js), so the
node tests and a local check can run the write flows end to end. tools/build_site.py never takes it."""
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
args = sys.argv[1:]
if args not in ([], ["--u2w"], ["--sim"]):
    sys.exit("usage: build_web.py [--u2w | --sim]")
u2w = bool(args)
features = ["--features", args[0][2:]] if u2w else []
out = f"web/pkg-{args[0][2:]}" if u2w else "web/pkg"
run = lambda *a: subprocess.run(a, cwd=ROOT, check=True)
run("cargo", "build", "-p", "modkit-web", "--target", "wasm32-unknown-unknown", "--release", *features)
run("wasm-bindgen", "--target", "web", "--no-typescript", "--out-dir", out, "target/wasm32-unknown-unknown/release/modkit_web.wasm")
wasm = ROOT / out / "modkit_web_bg.wasm"
print(f"{out}: {wasm.stat().st_size // 1024} KB of WebAssembly{f', with the Ultimate 2 Wireless ({args[0][2:]})' if u2w else ''}", file=sys.stderr)
