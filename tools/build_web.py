#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Builds the site's WebAssembly: crates/web for wasm32, then wasm-bindgen into web/pkg/ (version pinned in Cargo.toml)."""
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
run = lambda *a: subprocess.run(a, cwd=ROOT, check=True)
run("cargo", "build", "-p", "modkit-web", "--target", "wasm32-unknown-unknown", "--release")
run("wasm-bindgen", "--target", "web", "--no-typescript", "--out-dir", "web/pkg", "target/wasm32-unknown-unknown/release/modkit_web.wasm")
wasm = ROOT / "web/pkg/modkit_web_bg.wasm"
print(f"web/pkg: {wasm.stat().st_size // 1024} KB of WebAssembly", file=sys.stderr)
