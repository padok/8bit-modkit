#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Golden results from the toolkit, for modkit-core's parity tests: the SHA-256 of each built image and what identify
says about it. Hashes only, no firmware bytes.

    python3 tools/make_golden.py <toolkit checkout> <8BitDo v1.09 .dat or bank A> crates/core/tests/golden.json
"""
import hashlib
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(sys.argv[1]).resolve()))
from u2c_customfw.firmware import recipes  # noqa: E402
from u2c_customfw.ops import with_hidden  # noqa: E402

raw = Path(sys.argv[2]).read_bytes()
stock = raw[0x1C:] if len(raw) == 0x12400 + 0x1C else raw
CASES = [
    ([], {}),
    (["cable_360"], {}),
    (["bt_xbox", "cable_360"], {"bt_xbox": "My Pad", "cable_360": "My Pad (USB)"}),
    (["bt_xbox", "bt_rumble", "bt_rumble_long", "dim_leds", "ring_25"], {}),
    (["bt_sinput", "stick_precision", "ring_normal"], {}),
    (["bt_sinput", "stick_precision", "ring_normal", "settings", "home_hold", "fixes", "battery_alerts"], {"home_hold": "6.0 s, restart", "bt_sinput": "Steam's 2C"}),
    (["ring_off", "settings", "home_hold", "idle_sticks", "cpu_rest"], {}),
    (["ring_1", "idle_reconnect", "multi_host", "fast_scan", "ble_fast"], {}),
    (["bt_xbox", "ring_5", "cpu_rest", "multi_host"], {}),
    (["ring_0_1", "idle_sticks", "idle_reconnect", "cpu_rest"], {}),
    # one name for every slot, as the page makes them (names.rs name_for_slot): apostrophes, letters beyond ASCII
    (["bt_xbox", "cable_360"], {"bt_xbox": "Mariah's 2C (X/S)", "cable_360": "Mariah's 2C (XUSB)"}),
    (["bt_sinput", "cable_360", "ring_normal"], {"bt_sinput": "J\u00fcrgen\u2019s 2C (SInput)", "cable_360": "J\u00fcrgen\u2019s 2C (XUSB)"}),
    (["bt_xbox"], {"bt_xbox": "Abcdefghijklmnopqrstuvwxyz"}),
    # the name by cable without the Xbox 360 identity (cable_name: no ending), and 8BitDo's there (changes nothing)
    (["bt_xbox", "cable_name"], {"bt_xbox": "Mariah's 2C (X/S)", "cable_name": "Mariah's 2C"}),
    (["bt_sinput", "cable_name", "ring_normal", "settings"], {"bt_sinput": "J\u00fcrgen\u2019s 2C (SInput)", "cable_name": "J\u00fcrgen\u2019s 2C"}),
    (["cable_name", "dim_leds"], {}),
    # Charge only (experimental), with the SteamOS preset and with Several Bluetooth devices and the fixes it meets
    (["bt_sinput", "stick_precision", "ring_normal", "settings", "home_hold", "idle_reconnect", "battery_alerts", "charge_only"], {"home_hold": "6.0 s, restart"}),
    (["bt_xbox", "ring_1", "multi_host", "idle_sticks", "idle_reconnect", "charge_only"], {}),
    # 1.4's Unfiltered stick movement (no ring needed), alone and with SInput
    (["stick_raw"], {}),
    (["bt_sinput", "stick_raw", "ring_normal", "settings", "home_hold"], {}),
    # the Xbox mode as an Elite Series 2 (bt_elite): alone, with rumble and a name, and with the Windows preset's tweaks
    (["bt_xbox", "bt_elite"], {}),
    (["bt_xbox", "bt_elite", "bt_rumble", "bt_rumble_long", "cable_360"], {"bt_xbox": "Mariah's 2C (Elite)"}),
    (["bt_xbox", "bt_elite", "bt_rumble", "stick_precision", "ring_normal", "settings", "home_hold", "fixes", "battery_alerts", "multi_host"], {}),
    # the Ultimate 2 Wireless identity over Bluetooth (bt_u2): alone, with a name, and with the SteamOS preset's tweaks
    (["bt_u2"], {}),
    (["bt_u2", "cable_360", "ring_normal"], {"bt_u2": "Mariah's 2C (U2)", "cable_360": "Mariah's 2C (XUSB)"}),
    (["bt_u2", "stick_precision", "ring_normal", "settings", "home_hold", "fixes", "battery_alerts"], {"home_hold": "6.0 s, restart"}),
    # Star and square as paddles turned off: they keep their turbo and mapping jobs, in each mode with paddles
    (["bt_u2", "bt_u2_jobs", "stick_precision", "ring_normal", "settings", "home_hold", "fixes", "battery_alerts"], {"home_hold": "6.0 s, restart"}),
    (["bt_sinput", "bt_sinput_jobs", "ring_normal"], {}),
    (["bt_xbox", "bt_elite", "bt_elite_jobs", "bt_rumble", "cable_360"], {}),
]
out = []
for keys, names in CASES:
    full = with_hidden(keys)
    img = recipes.build(stock, full, names=names)
    st = recipes.identify(img)
    out.append({"chosen": keys, "keys": full, "names": names, "sha256": hashlib.sha256(img).hexdigest(),
                "identify": {"known": st.known, "recipes": list(st.recipes), "outdated": st.outdated, "older": st.older, "names": dict(sorted(st.names.items()))}})
errors = []
for keys, names in ([["ring_normal", "home_hold"], {}], [["bt_xbox", "bt_sinput"], {}], [["ring_1", "ring_5"], {}],
                    [["ring_1", "fixes", "idle_sticks"], {}], [["cable_360"], {"cable_360": " x"}], [["charge_only"], {}],
                    [["ring_normal", "stick_precision", "stick_raw"], {}],
                    [["ring_1", "settings", "home_hold"], {"home_hold": "9.9 s"}], [["bt_rumble"], {}],
                    [["bt_xbox"], {"bt_xbox": "\u00e4" * 14}], [["bt_xbox"], {"bt_xbox": "pad \U0001f3ae"}],
                    [["cable_360"], {"cable_360": "\u00e4" * 38}], [["cable_360"], {"cable_360": "\u00e4" * 39}],
                    [["cable_360", "cable_name"], {}], [["cable_name"], {"cable_name": "\u00e4" * 39}],
                    [["bt_u2_jobs"], {}], [["bt_sinput", "bt_u2_jobs"], {}], [["bt_xbox", "bt_elite_jobs"], {}]):
    try:
        recipes.build(stock, keys, names=names)
        errors.append({"keys": keys, "names": names, "error": None})
    except recipes.RecipeError as e:
        errors.append({"keys": keys, "names": names, "error": str(e)})
# images with the ring code as earlier releases installed it (upstream 1.3.1's; the blinking battery alerts 8bit-modkit
# 0.1.0 shipped): still known, marked older. "accepted" is the form's place among the ring edit's accepted contents.
older = []
ring_edit = next(e for e in recipes.RECIPES["ring_normal"].edits if e.addr == recipes.RING_CODE[0])
for blob in ("ringtail131.bin", "ringtailblink.bin"):
    keys = ["ring_normal", "settings"]
    img = bytearray(recipes.build(stock, keys))
    old = (Path(recipes.BLOBS) / blob).read_bytes().ljust(recipes.RING_CODE[1] - recipes.RING_CODE[0], b"\xff")
    img[recipes.RING_CODE[0] - 0x6000:recipes.RING_CODE[0] - 0x6000 + len(old)] = old
    st = recipes.identify(bytes(img))
    older.append({"from": blob, "keys": keys, "at": recipes.RING_CODE[0], "accepted": ring_edit.accepts.index(old),
                  "sha256": hashlib.sha256(img).hexdigest(),
                  "identify": {"known": st.known, "recipes": list(st.recipes), "outdated": st.outdated, "older": st.older, "names": dict(sorted(st.names.items()))}})
# a controller named before the advertised short name followed the name: 8BitDo's advertising data, still named, older
img = bytearray(recipes.build(stock, ["bt_xbox"], names={"bt_xbox": "Mariah's 2C"}))
default = recipes.build(stock, ["bt_xbox"])
for a, n in ((0x17274, 32), (0xA20C, 2)):
    img[a - 0x6000:a - 0x6000 + n] = default[a - 0x6000:a - 0x6000 + n]
st = recipes.identify(bytes(img))
older_name = {"keys": ["bt_xbox"], "names": {"bt_xbox": "Mariah's 2C"}, "copy_default": [[0x17274, 32], [0xA20C, 2]],
              "sha256": hashlib.sha256(img).hexdigest(),
              "identify": {"known": st.known, "recipes": list(st.recipes), "outdated": st.outdated, "older": st.older, "names": dict(sorted(st.names.items()))}}
# SInput as the sinput branch installed it before modkit-16 (no Vibration strength, no paddle check): known, older
keys = with_hidden(["bt_sinput", "ring_normal"])
img = bytearray(recipes.build(stock, keys))
for e in [e for k in keys for e in recipes.RECIPES[k].edits if e.accepts]:   # each changed region's accepted form, its last
    if e.addr in (recipes.PACKER_SLOT[0], 0x18274, recipes.RING_CODE[0]):
        img[e.addr - 0x6000:e.addr - 0x6000 + e.size] = e.accepts[-1]
a, z = recipes.LONG_RUMBLE_CODE   # sinput_rumble's region: 8BitDo's Report Map there before (an added edit)
img[a - 0x6000:z - 0x6000] = stock[a - 0x6000:z - 0x6000]
st = recipes.identify(bytes(img))
older_sinput = {"keys": keys, "accepted_at": [recipes.PACKER_SLOT[0], 0x18274, recipes.RING_CODE[0]], "stock_at": [a, z - a],
                "sha256": hashlib.sha256(img).hexdigest(),
                "identify": {"known": st.known, "recipes": list(st.recipes), "outdated": st.outdated, "older": st.older, "names": dict(sorted(st.names.items()))}}
# Finer stick movement as 1.3.1 and 8bit-modkit 0.1.0-0.1.2 installed it (stock's filter, threshold 14): known as
# Finer, older (installing again updates it to 1.4's filter)
keys = with_hidden(["bt_sinput", "stick_precision", "ring_normal", "settings", "home_hold"])
img = bytearray(recipes.build(stock, keys))
f = recipes.STICK_FILTER - 0x6000
n = len((Path(recipes.BLOBS) / "sticks.bin").read_bytes())
img[f:f + n] = stock[f:f + n]
for t in recipes.STICK_THRESHOLDS:
    img[t - 0x6000] = 14
st = recipes.identify(bytes(img))
older_sticks = {"keys": keys, "stock_at": [recipes.STICK_FILTER, n], "byte_at": [[t, 14] for t in recipes.STICK_THRESHOLDS],
                "sha256": hashlib.sha256(img).hexdigest(),
                "identify": {"known": st.known, "recipes": list(st.recipes), "outdated": st.outdated, "older": st.older}}

Path(sys.argv[3]).write_text(json.dumps({"builds": out, "errors": errors, "older_ring": older, "older_name": older_name, "older_sinput": older_sinput, "older_sticks": older_sticks}, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
print(len(out), "builds,", len(errors), "error cases")
