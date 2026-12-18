#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Export the toolkit's catalog (recipes, stock hashes, dongle tweaks) as JSON for modkit-core.

    python3 tools/export_catalog.py <toolkit checkout> catalog/ <your own 1.09 bank A, e.g. web/dev/stock.bin.local> \
        <your own dongle 1.03: a 128 KB backup or its bank A, e.g. web/dev/dongle-stock.bin.local>

The toolkit (arithon-f/8bitdo-ultimate-2c-toolkit, or a fork) is the source of truth for every edit; this translates
its Python objects to data. The stock file (checked by hash, never copied) is only read to find runs of 8BitDo's bytes
in the recipes: those are exported as steps that copy them from the person's own firmware, or as the name they encode
(see `field`), so the controller catalog holds none. The same for the dongle (its own 1.03, also only read): an edit
whose original bytes hold such a run (its USB device descriptor) carries their hash instead, and the core takes them
from the owner's own dongle firmware (Dongle::learn).
"""
import hashlib
import json
import subprocess
import sys
from pathlib import Path

if len(sys.argv) != 5:
    sys.exit(__doc__)
toolkit = Path(sys.argv[1]).resolve()
out = Path(sys.argv[2])
sys.path.insert(0, str(toolkit))
from u2c_customfw.firmware import image, recipes, stock_hashes  # noqa: E402
from u2c_customfw.ops import dongle  # noqa: E402

SAMPLES = ("Ab \u00fc", "Abcdefgh ijklmnop qr")   # UTF-8 lengths differ from character counts; a name too long to advertise whole
ENCODERS = {   # how a name edit turns text into bytes; checked against the toolkit's own function on a sample
    "bt_name": lambda n, size: n.encode().ljust(27, b"\0"),
    "u32_len": lambda n, size: len(n.encode()).to_bytes(4, "little"),
    "scan_name": lambda n, size: bytes([len(n.encode()) + 1, 9]) + n.encode().ljust(27, b"\0"),
    "scan_len": lambda n, size: bytes([len(n.encode()) + 2, 0xA1]),
    "adv_data": lambda n, size: recipes.adv_data(n),     # the short name (core names.rs short_name), then ADV_REST
    "adv_len": lambda n, size: bytes([len(recipes.short_name(n).encode()) + 2 + len(recipes.ADV_REST), 0xA1]),
    "usb_string": lambda n, size: (bytes([2 + 2 * len(n), 3]) + n.encode("utf-16-le")).ljust(size, b"\0"),
    "usb_len": lambda n, size: bytes([2 + 2 * len(n)]),
    "home_hold": None,   # text like "6.0 s, restart"
}


def encoder(e):
    if e.text is recipes.home_hold_byte:
        return "home_hold"
    hits = [k for k, f in ENCODERS.items() if f and all(f(s, e.size) == e.text(s) for s in SAMPLES)]
    assert len(hits) == 1, (hex(e.addr), hits)
    return hits[0]


READERS = {recipes._read_bt_name: "bt_name", recipes._read_usb_string: "usb_string", recipes._read_home_hold: "home_hold"}


# ---- no 8BitDo bytes in the catalog (Louis 2026-12-16): a run of stock 1.09 in a recipe's bytes becomes a step ----
# {"copy": addr, "len": n}: n bytes from addr of the person's own firmware, outside every edit region, so the same in
# stock and in every firmware the app recognises (the core checks the rest by hash first). A name slot's bytes that
# hold a name become {"text": name}, encoded by the core. Zero/0xFF padding is not 8BitDo's and stays as hex.
MIN_RUN = 16
STOCK = None
EDIT_REGIONS = [(a, n) for (a, n) in stock_hashes.REGION_SHA256]
DECODERS = {
    "bt_name": lambda b: b.split(b"\0")[0].decode(),
    "scan_name": lambda b: b[2:1 + b[0]].decode(),
    "usb_string": lambda b: b[2:b[0]].decode("utf-16-le"),
}


def load_stock(path):
    global STOCK, GRAMS
    data = Path(path).read_bytes()
    assert len(data) == image.BANK_A_SIZE and __import__("hashlib").sha256(data).hexdigest() == image.STOCK_SHA256, \
        "the stock file isn't 8BitDo's 1.09 bank A"
    STOCK = data
    GRAMS = {}
    for i in range(len(data) - MIN_RUN + 1):
        GRAMS.setdefault(data[i:i + MIN_RUN], []).append(i)


def outside_edits(a, n):
    return not any(a < r + s and r < a + n for r, s in EDIT_REGIONS)


def stock_runs(b):
    """(offset, length, source address) of each run of >= MIN_RUN bytes equal to stock that isn't padding."""
    i, out = 0, []
    while i + MIN_RUN <= len(b):
        w = b[i:i + MIN_RUN]
        if w in GRAMS and len(set(w)) > 2:
            best = None
            for s in GRAMS[w]:
                n = MIN_RUN
                while i + n < len(b) and s + n < len(STOCK) and b[i + n] == STOCK[s + n]:
                    n += 1
                ok = outside_edits(s + image.BASE, n)
                if best is None or (ok, n) > (best[2], best[1]):
                    best = (s, n, ok)
            out.append((i, best[1], best[0] + image.BASE, best[2]))
            i += best[1]
        else:
            i += 1
    return out


def field(b, e, texts):
    runs = stock_runs(b)
    if not runs:
        return b.hex()
    if e.text:
        kind = encoder(e)
        guesses = list(texts)
        if kind in DECODERS:
            try:
                guesses.insert(0, DECODERS[kind](b))
            except (UnicodeDecodeError, IndexError):
                pass
        for t in guesses:
            if e.text is not recipes.home_hold_byte and e.text(t) == b:
                return [{"text": t}]
    parts, at = [], 0
    for off, n, src, ok in runs:
        assert ok, f"{hex(e.addr)}: a run of stock bytes whose source is inside an edit region"
        if off > at:
            parts.append(b[at:off].hex())
        parts.append({"copy": src, "len": n})
        at = off + n
    if at < len(b):
        parts.append(b[at:].hex())
    return parts


def edit(e, texts=()):
    new = field(e.new, e, texts)
    d = {"addr": e.addr, "new": new}
    if not isinstance(new, str):
        d["size"] = len(e.new)
    if e.superseded_by:
        d["superseded_by"] = e.superseded_by
    if e.accepts:
        d["accepts"] = [field(a, e, texts) for a in e.accepts]
    if e.unnamed:
        d["unnamed"] = [field(a, e, texts) for a in e.unnamed]
    if getattr(e, "added", False):
        d["added"] = True
    if e.text:
        d["text"] = encoder(e)
    return d


def recipe(r):
    texts = [t for t in (r.name.default, r.name.suggestion) if t] if r.name else []
    for e in r.edits:   # the names a slot's other edits hold, for the adv data, which has no decoder of its own
        if e.text and encoder(e) in DECODERS:
            for b in (e.new, *e.accepts, *e.unnamed):
                try:
                    texts.append(DECODERS[encoder(e)](b))
                except (UnicodeDecodeError, IndexError):
                    pass
    d = {"key": r.key, "title": r.title, "requires": list(r.requires), "edits": [edit(e, texts) for e in r.edits]}
    for k in ("group", "requires_group", "earlier_form_of"):
        if getattr(r, k):
            d[k] = getattr(r, k)
    if r.experimental:
        d["experimental"] = True
    if r.name:
        n = r.name
        d["name"] = {"label": n.label, "default": n.default, "max_len": n.max_len, "at": list(n.at),
                     "read": READERS[n.read], **({"suggestion": n.suggestion} if n.suggestion else {}),
                     **({"utf8": True} if n.utf8 else {})}
    return d


load_stock(sys.argv[3])
rev = subprocess.run(["git", "-C", str(toolkit), "rev-parse", "--short", "HEAD"], capture_output=True, text=True).stdout.strip()
controller = {
    "source": {"repo": "padok/8bitdo-ultimate-2c-toolkit", "commit": rev},
    "layout": {k: getattr(image, k) for k in ("FLASH_SIZE", "BOOT_END", "BASE", "BANK_A_SIZE", "BANK_A_END", "BANK_A_ERASE_END",
                                              "APP_END", "APP_SIZE", "BANK_B", "CONFIG_START", "MAC_SECTOR", "SECTOR",
                                              "UPDATE_RECORD", "NEW_ADDRESSES")},
    "supported_version": image.SUPPORTED_VERSION,
    "stock_sha256": image.STOCK_SHA256,
    "stock_dat_sha256": image.STOCK_DAT_SHA256,
    "remainder_sha256": stock_hashes.REMAINDER_SHA256,
    "regions": [{"addr": a, "size": n, "sha256": h} for (a, n), h in sorted(stock_hashes.REGION_SHA256.items())],
    "ring_order": list(recipes.RING_ORDER),
    "recipes": [recipe(r) for r in recipes.RECIPES.values()],
}
# ---- the dongle: an edit whose original bytes hold a run of 1.03 carries their hash; the core finds them in the
# owner's own dongle firmware. base_sha256: stock bank A with those edits zeroed, what a recognised bank undoes to.
DONGLE_BANK_B = 0x13000   # ours: the second copy of bank A in a 1.03 dongle's flash (the same bytes in a 1.03 backup)


def load_dongle_stock(path):
    data = Path(path).read_bytes()
    if len(data) == dongle.FLASH:
        data = data[dongle.BASE:dongle.BASE + dongle.SIZE]
    assert len(data) == dongle.SIZE and hashlib.sha256(data).hexdigest() == dongle.STOCK_SHA256, \
        "the dongle file isn't 8BitDo's dongle 1.03 (a 128 KB backup or its bank A)"
    return data


DSTOCK = load_dongle_stock(sys.argv[4])
DGRAMS = {DSTOCK[i:i + MIN_RUN] for i in range(len(DSTOCK) - MIN_RUN + 1)}
WITHHELD = []


def dongle_edit(a, s, n):
    assert DSTOCK[a - dongle.BASE:a - dongle.BASE + len(s)] == s and len(s) == len(n), hex(a)
    if any(s[i:i + MIN_RUN] in DGRAMS and len(set(s[i:i + MIN_RUN])) > 2 for i in range(len(s) - MIN_RUN + 1)):
        WITHHELD.append((a, len(s)))
        return {"addr": a, "stock_sha256": hashlib.sha256(s).hexdigest(), "new": n.hex()}
    return {"addr": a, "stock": s.hex(), "new": n.hex()}


dongle_cat = {
    "source": {"repo": "padok/8bitdo-ultimate-2c-toolkit", "commit": rev},
    "layout": {"BASE": dongle.BASE, "SIZE": dongle.SIZE, "FLASH": dongle.FLASH, "BOOT_END": dongle.BOOT_END,
               "BANK_B": DONGLE_BANK_B, "RECORD": dongle.RECORD, "CHUNK": dongle.CHUNK,
               "UNIT": [list(u) for u in dongle.UNIT]},
    "version": dongle.VERSION,
    "stock_sha256": dongle.STOCK_SHA256,
    "tweaks": [{"key": k, "title": t, "edits": [dongle_edit(a, s, n) for a, s, n in edits]}
               for k, (t, edits) in dongle.TWEAKS.items()],
    "names": {k: {"label": n.label, "default": n.default, "stock": n.stock, "at": n.at, "size": n.size,
                  "length_at": n.length_at, "code": [dongle_edit(a, s, b) for a, s, b in n.code],
                  **({"suggestion": n.suggestion} if n.suggestion else {})} for k, n in dongle.NAMES.items()},
}
masked = bytearray(DSTOCK)
for a, n in WITHHELD:
    masked[a - dongle.BASE:a - dongle.BASE + n] = bytes(n)
dongle_cat = {**dongle_cat, "base_sha256": hashlib.sha256(masked).hexdigest()}
out.mkdir(parents=True, exist_ok=True)
(out / "u2c.json").write_text(json.dumps(controller, indent=1) + "\n")
(out / "u2c-dongle.json").write_text(json.dumps(dongle_cat, indent=1) + "\n")
print(f"{len(controller['recipes'])} recipes, {len(controller['regions'])} regions, {len(dongle_cat['tweaks'])} dongle tweaks from {rev}")
