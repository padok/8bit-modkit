#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""The Ultimate 2 Wireless's reference builds, from sibwase's 8BitDo-Ultimate2-Patcher (MIT, a fork of ClosetPie107's
8bitdo-u2w-custom-firmware): its own code (tools/u2w_boot.py) applied to its own dist patch, on the developer's own stock
1.10. Used by tools/export_u2w_catalog.py and tools/make_u2w_golden.py. Prints and writes hashes only, never bytes.
"""
import hashlib
import json
import struct
import sys
from pathlib import Path

APP_START = 0x5000
IMAGE_SIZE = 0x23800
REGION_END = 0x29000
REGION_SIZE = REGION_END - APP_START
DAT_HEADER = 0x1C
PNP_SOURCE = 0x1B54C          # the PnP ID record's vendor-ID source (0x12 in 8BitDo's 1.10; 0x02 = USB-IF)
PATCH = "dist/u2w-v1.10-switch2.patch.json"
# Home ring levels offered: 8BitDo's own ring code ("stock": the pack's ring hooks left out), or the pack's PWM level.
RING = ["100", "50", "25", "10", "0", "stock"]
RING_DEFAULT = "100"


def sha(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def stock_image(path: str) -> tuple[bytes, bytes]:
    """The .dat (or the bare image) and the image."""
    raw = Path(path).read_bytes()
    if len(raw) == DAT_HEADER + IMAGE_SIZE:
        return raw, raw[DAT_HEADER:]
    if len(raw) == IMAGE_SIZE:
        return b"", raw
    sys.exit(f"{path}: not 8BitDo's Ultimate 2 Wireless .dat or its image")


def boot_module(patcher: str):
    sys.path.insert(0, str(Path(patcher).resolve() / "tools"))
    import u2w_boot  # noqa: E402  sibwase's own module: constants and pure functions; hid is optional and unused here

    return u2w_boot


def region(img: bytes, tail: bytes) -> bytes:
    r = img + tail
    return r + b"\xff" * (REGION_SIZE - len(r))


def builds(patcher: str, stock: bytes) -> list[dict]:
    """Every build the catalog offers, made by the patcher's own code: [{tweak, choices, region}]."""
    ub = boot_module(patcher)
    if sha(stock) != ub.STOCK_IMAGE_SHA256:
        sys.exit("stock isn't the image of 8BitDo's 1.10 that the patcher pins")
    out = []
    one = bytearray(stock)
    if one[PNP_SOURCE - APP_START] != 0x12:
        sys.exit("stock's PnP vendor source isn't 0x12")
    one[PNP_SOURCE - APP_START] = 0x02
    img = ub.validate_and_fix_image(one, stock, fix_sums=True)
    out.append({"tweak": "steam_bt", "choices": {}, "region": region(bytes(img), b"")})
    path = Path(patcher) / PATCH
    doc = json.loads(path.read_text())
    for xbox in doc["options"]["xbox"]["choices"]:
        for ring in RING:
            img, tail = ub.apply_patch_file(stock, path, {"xbox": xbox}, home_ring=None if ring == RING_DEFAULT else ring)
            out.append({"tweak": "pack", "choices": {"ring": ring, "xbox": xbox}, "region": region(bytes(img), bytes(tail))})
    return out


def image_layout(img: bytes) -> dict:
    n = struct.unpack_from("<I", img, 0x18)[0]
    r = n + 4
    m = struct.unpack_from("<I", img, r + 0x14)[0]
    return {"n": n, "riscv": [r, r + m + 4]}
