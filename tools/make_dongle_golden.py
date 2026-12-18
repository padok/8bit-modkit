#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Golden results from the toolkit's dongle code, for modkit-core's dongle parity test: the SHA-256 of each bank A that
target() makes, what the analysis says about it, and the refusals' wording. Hashes only, no firmware bytes.

    python3 tools/make_dongle_golden.py <toolkit checkout> <the dongle's 1.03: a 128 KB backup or bank A> crates/core/tests/dongle_golden.json
"""
import hashlib
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(sys.argv[1]).resolve()))
from u2c_customfw.ops import dongle as dng  # noqa: E402
from u2c_customfw.ops.plan import OpError  # noqa: E402

raw = Path(sys.argv[2]).read_bytes()
stock = raw[dng.BASE:dng.END] if len(raw) == dng.FLASH else raw
if hashlib.sha256(stock).hexdigest() != dng.STOCK_SHA256:
    sys.exit("not 8BitDo's dongle firmware 1.03 bank A")


def analysed(bank: bytes) -> dict:
    known, on, names = dng._analyse(bank)
    return {"known": known, "tweaks": list(on), "names": names}


# (base: None for the stock bank, else the index of an earlier case whose result is the base), tweaks, chosen names
CASES = [
    (None, [], {}),
    (None, ["dongle_360"], {}),
    (None, ["dongle_dinput"], {}),
    (None, ["dongle_360", "dongle_dinput"], {}),
    (None, ["dongle_360"], {"dongle_360": "My Pad (2.4G)"}),
    (None, ["dongle_dinput"], {"dongle_dinput": "My Pad (D)"}),
    (None, ["dongle_360", "dongle_dinput"], {"dongle_360": "Jürgen’s 2C (2.4G)", "dongle_dinput": "Jürgen’s 2C (D)"}),
    (None, ["dongle_360", "dongle_dinput"], {"dongle_360": "ä" * 38, "dongle_dinput": "x" * 36}),
    (None, ["dongle_360", "dongle_dinput"], {"dongle_360": "", "dongle_dinput": ""}),
    (None, ["dongle_360", "dongle_dinput"], {"dongle_360": dng.NAMES["dongle_360"].suggestion, "dongle_dinput": dng.NAMES["dongle_dinput"].suggestion}),
    (6, [], {}),                                   # back to 8BitDo's from a named bank
    (6, ["dongle_dinput"], {}),                    # the D-input name dropped, X-input's tweak removed
    (7, ["dongle_360"], {"dongle_360": "Other"}),  # a new name over an old one
]
out, banks = [], []
for base, tweaks, chosen in CASES:
    new = dng.target(stock if base is None else banks[base], tweaks, chosen)
    banks.append(new)
    out.append({"base": base, "tweaks": tweaks, "chosen": chosen, "sha256": hashlib.sha256(new).hexdigest(), "analyse": analysed(new)})

ERRORS = [
    (["dongle_wifi"], {}),
    (["dongle_360"], {"dongle_dinput": "My Pad"}),
    ([], {"dongle_360": "My Pad"}),
    (["dongle_360"], {"dongle_360": "ä" * 39}),
    (["dongle_dinput"], {"dongle_dinput": "x" * 37}),
    (["dongle_dinput"], {"dongle_dinput": " x"}),
    (["dongle_360"], {"dongle_360": "tab\there"}),
    (["dongle_360"], {"dongle_360": "emoji \U0001F600"}),
]
errors = []
for tweaks, chosen in ERRORS:
    try:
        dng.target(stock, tweaks, chosen)
        errors.append({"tweaks": tweaks, "chosen": chosen, "error": None})
    except OpError as e:
        errors.append({"tweaks": tweaks, "chosen": chosen, "error": str(e)})

# a tweak found only in part makes the bank unknown, and target() refuses to build on it
partial = []
for key, (_, edits) in dng.TWEAKS.items():
    a, _, new = edits[0]
    bank = bytearray(stock)
    bank[a - dng.BASE:a - dng.BASE + len(new)] = new
    bank = bytes(bank)
    try:
        dng.target(bank, [], {})
        err = None
    except OpError as e:
        err = str(e)
    partial.append({"tweak": key, "edit": 0, "analyse": analysed(bank), "error": err})

Path(sys.argv[3]).write_text(json.dumps({"builds": out, "errors": errors, "partial": partial}, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
print(len(out), "builds,", len(errors), "error cases,", len(partial), "partial")
