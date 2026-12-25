#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Makes the folder GitHub Pages publishes, from web/ (build web/pkg first: tools/build_web.py), and checks it.

    python3 tools/build_site.py [out folder, default _site] [--u2w]
    python3 tools/build_site.py --scan <files or folders>      (the release's check; needs the stock)

Only the page's own files are copied (an allowlist: HTML, JS, CSS, the WebAssembly); never web/dev/ (the simulator,
your local stock), web/upstream/ (the toolkit's page this one is made from), *.local, firmware or backups. With your own
stock in MODKIT_STOCK_PAYLOAD (controller 1.09 bank A), MODKIT_DONGLE_STOCK (dongle backup) or MODKIT_U2W_STOCK
(8BitDo's Ultimate 2 Wireless 1.10 .dat), every file is also
scanned for any 64 bytes in a row of it, raw or as hex; a hit fails the build. CI runs the same script.

The site takes web/pkg/, the normal build, with the Ultimate 2 Wireless switched off. --u2w takes web/pkg-u2w/ in its
place (tools/build_web.py --u2w), for a test version only; never for Pages or a release.
"""
import binascii
import os
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
KEEP = {".html", ".js", ".css", ".wasm", ".svg", ".png", ".ico", ".webmanifest", ".txt"}
NEVER_DIRS = {"dev", "upstream", "pkg-u2w", "pkg-sim"}
WINDOW = 64


def files():
    for p in sorted(WEB.rglob("*")):
        rel = p.relative_to(WEB)
        if p.is_dir() or rel.parts[0] in NEVER_DIRS:
            continue
        if p.suffix.lower() not in KEEP or ".local" in p.name:
            continue
        yield p, rel


def windows(path):
    data = Path(path).read_bytes()
    if len(data) == 0x12400 + 0x1C:   # a .dat: its bank A follows a 28-byte header
        data = data[0x1C:]
    if len(data) == 0x20000:   # a dongle backup: its bank A
        data = data[0x6000:0x10000]
    if len(data) == 0x23800 + 0x1C:   # the Ultimate 2 Wireless's .dat: its image follows the same header
        data = data[0x1C:]
    return {data[i:i + WINDOW] for i in range(len(data) - WINDOW + 1) if len(set(data[i:i + WINDOW])) > 2}


def hits(data, stock):
    if any(data[i:i + WINDOW] in stock for i in range(len(data) - WINDOW + 1)):
        return True
    for run in re.findall(rb"[0-9a-fA-F]{%d,}" % (2 * WINDOW), data):   # hex in text, as a catalog holds bytes
        for odd in (0, 1):
            b = binascii.unhexlify(run[odd:len(run) - (len(run) - odd) % 2])
            if any(b[i:i + WINDOW] in stock for i in range(len(b) - WINDOW + 1)):
                return True
    return False


def stocks():
    keys = ("MODKIT_STOCK_PAYLOAD", "MODKIT_DONGLE_STOCK", "MODKIT_U2W_STOCK")
    return [(k, windows(os.environ[k])) for k in keys if os.environ.get(k)]


def scan(paths):
    """--scan <files or folders>: the release's check of every file it ships (the stock is required there)."""
    ss = stocks()
    if not ss:
        sys.exit("--scan needs your own stock in MODKIT_STOCK_PAYLOAD (and MODKIT_DONGLE_STOCK)")
    every = [f for p in map(Path, paths) for f in ([p] if p.is_file() else sorted(x for x in p.rglob("*") if x.is_file()))]
    for key, w in ss:
        found = [str(f) for f in every if hits(f.read_bytes(), w)]
        if found:
            sys.exit(f"8BitDo bytes ({key}) in {found}")
    print(f"{len(every)} files scanned against {', '.join(k for k, _ in ss)}: no 8BitDo bytes")


def main():
    if sys.argv[1:2] == ["--scan"]:
        return scan(sys.argv[2:])
    args = sys.argv[1:]
    u2w = "--u2w" in args
    args = [a for a in args if a != "--u2w"]
    out = Path(args[0]) if args else ROOT / "_site"
    pkg = WEB / ("pkg-u2w" if u2w else "pkg")
    if not (pkg / "modkit_web_bg.wasm").exists():
        sys.exit(f"web/{pkg.name} is missing: run tools/build_web.py{' --u2w' if u2w else ''} first")
    if out.exists():
        shutil.rmtree(out)
    for p, rel in files():
        if u2w and rel.parts[0] == "pkg":
            continue
        (out / rel).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(p, out / rel)
    if u2w:
        for p in sorted(pkg.rglob("*")):
            if p.is_file() and p.suffix.lower() in KEEP:
                (out / "pkg" / p.relative_to(pkg)).parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(p, out / "pkg" / p.relative_to(pkg))
    # the switch is in the WebAssembly: the normal site must carry the build without the Ultimate 2 Wireless
    wasm = (out / "pkg" / "modkit_web_bg.wasm").read_bytes()
    if b"sim-boot" in wasm:
        sys.exit("pkg/ is the simulator's build (tools/build_web.py --sim): never for a site")
    if (b"u2w-on" in wasm) != u2w:
        sys.exit(f"pkg/ is {'not ' if u2w else ''}the build with the Ultimate 2 Wireless: run tools/build_web.py{' --u2w' if u2w else ''}")
    listed = sorted(str(p.relative_to(out)).replace(os.sep, "/") for p in out.rglob("*") if p.is_file())
    bad = [n for n in listed if n.split("/")[0] in NEVER_DIRS or n.endswith((".local", ".bin", ".dat"))]
    if bad:
        sys.exit(f"not for the site: {bad}")
    ss = stocks()
    for key, w in ss:
        found = [n for n in listed if hits((out / n).read_bytes(), w)]
        if found:
            sys.exit(f"8BitDo bytes ({key}) in {found}")
    size = sum((out / n).stat().st_size for n in listed)
    print("\n".join(listed))
    print(f"{out}: {len(listed)} files, {size // 1024} KB; scanned against {', '.join(k for k, _ in ss) or 'no stock (none given)'}")


if __name__ == "__main__":
    main()
