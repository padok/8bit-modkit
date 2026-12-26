#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""catalog/u2w.json: the Ultimate 2 Wireless's tweaks (experimental), from sibwase's 8BitDo-Ultimate2-Patcher (MIT, a
fork of ClosetPie107's 8bitdo-u2w-custom-firmware, MIT) and the developer's own 8BitDo files.

    python3 tools/export_u2w_catalog.py <patcher checkout> <8BitDo's u2w 1.10 .dat> catalog/u2w.json [<older .dat> ...]

No 8BitDo bytes go into the catalog: stock is known by SHA-256; every run of 8 or more bytes of a tweak that is also in
stock's app part becomes a copy step from the user's own stock image, and the result is scanned against all of stock.
The patch's bytes are checked to come from the patcher's own dist file, which modkit-32 rebuilt from source with the
tc32 tools and found byte-identical. Writes catalog/u2w-NOTICE.md with both projects' MIT notices.
"""
import json
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import u2w_ref as ref  # noqa: E402

MIN_COPY = 8     # runs at least this long that are also in stock become copy steps
SCAN = 16        # and no hex piece may hold this many bytes in a row of stock (runs of one or two values aside)

SOURCES = [
    {"key": "sibwase", "name": "8BitDo-Ultimate2-Patcher (sibwase)", "url": "https://github.com/sibwase/8BitDo-Ultimate2-Patcher", "license": "MIT"},
    {"key": "closetpie", "name": "8bitdo-u2w-custom-firmware (ClosetPie107)", "url": "https://github.com/ClosetPie107/8bitdo-u2w-custom-firmware", "license": "MIT"},
]

STEAM_BT = {
    "key": "steam_bt",
    "title": "Steam over Bluetooth",
    "help": "Steam on Linux and the Steam Deck then see the controller over Bluetooth as what it is (8BitDo, 2dc8:6012), so gyro and the four extra buttons work there. One byte changes: the Bluetooth device ID says its vendor ID comes from USB-IF, where 8BitDo's firmware gives an invalid source. You may have to pair the controller again on the Deck.",
    "includes": [],
    "source": "closetpie",
}

PACK = {
    "key": "pack",
    "title": "Bluetooth pack",
    "help": "ClosetPie107's custom firmware, in sibwase's version: four Bluetooth devices, each with its own mode, Xbox over Bluetooth for Windows, and more. Your settings for it (which mode each device has, the last one used) are kept in flash next to the firmware and stay when you restore 8BitDo's firmware. You'll have to pair again.",
    "includes": [
        "Four Bluetooth devices (Home + Up, Down, Left or Right while switching on), each with its own pairing and mode: 8BitDo's own, Xbox or Switch 2. D-pad + B, X or Y + Home changes a device's mode.",
        "Xbox over Bluetooth: Windows sees an Xbox controller, with rumble.",
        "Mode memory: Home alone reconnects the last device; by cable, the mode held while plugging in (X, B or Y) is kept.",
        "Home ring brightness, or 8BitDo's own ring.",
        "No Bluetooth advertising when the switched-off controller is plugged in to charge, so it doesn't wake a console.",
        "Steam over Bluetooth (the same one-byte fix as the separate tweak).",
        "Less input lag over Bluetooth: old reports no longer queue up.",
        "Switch 2 over Bluetooth, and wired Switch modes (hold Y while plugging in).",
    ],
    "source": "sibwase",
}

XBOX = {
    "key": "xbox",
    "title": "Xbox over Bluetooth as",
    "help": "Which Xbox controller Windows sees in the Xbox mode. Change it later only with a new pairing.",
    "titles": {
        "series": "Xbox Series X|S (widest support, no separate paddles)",
        "elite": "Xbox Elite Series 2 (paddles P1-P4 in Steam on Windows and Linux)",
        "elite-legacy": "Xbox Elite Series 2, older (paddles on macOS, iOS, Linux with a udev rule)",
    },
}

RING = {
    "key": "ring",
    "title": "Home ring",
    "help": "How bright the ring around Home is.",
    "titles": {"100": "Full (as 8BitDo's)", "50": "Half", "25": "Quarter", "10": "Dim (10 %)", "0": "Off", "stock": "8BitDo's own ring code (the pack's ring code left out)"},
}


# Ours: where 8BitDo's 1.10 keeps the controller's name, for the name tweak (the catalog's "names"). Each one has exactly
# one reference in stock's code, and its length sits in one byte: an instruction's immediate or the attribute's length.
NAME_MAX = 26    # UTF-8 bytes: the room of the scan response and of the GAP Device Name attribute
NAME_SLOTS = [
    # key, the bytes at, their room, the length byte at, the reference to the bytes (a literal pool word)
    ("adv", 0x1B3E4, 32, 0xD5B0, 0xD678),     # ll_set_adv_data(0x1b3e4, 30) at 0xd5ae: tmovs r1, #30
    ("scan", 0x1B404, 28, 0xD5B8, 0xD67C),    # ll_set_scan_rsp(0x1b404, 28) at 0xd5b6: tmovs r1, #28
    ("gap", 0x1B468, 26, 0x1B614, 0x1B61C),   # the GAP Device Name attribute (0x2a00): its attrLen, its value pointer
    ("usb", 0x1BC30, 90, 0x10D48, 0x10D50),   # the USB product string; its getter returns tmovs r3, #90 and the pointer
]
ADV_REST = bytes([2, 1, 6, 3, 0x19, 0xC4, 3, 5, 2, 0x12, 0x18, 0x0F, 0x18])   # flags, appearance (gamepad), HID + Battery


def name_slots(stock: bytes) -> dict:
    """The name slots, checked against stock: the reference, the length byte, the text 8BitDo has there, zeros after."""
    def at(a: int, n: int = 1) -> bytes:
        return stock[a - ref.APP_START:a - ref.APP_START + n]

    slots = []
    for key, addr, size, len_addr, ptr in NAME_SLOTS:
        if int.from_bytes(at(ptr, 4), "little") != addr:
            sys.exit(f"name slot {key}: stock's reference to {addr:#x} isn't at {ptr:#x}")
        b, n = at(addr, size), at(len_addr)[0]
        if key == "adv":
            ok = at(len_addr + 1)[0] == 0xA1 and b[1] == 8 and b[2 + b[0] - 1:1 + b[0] + len(ADV_REST)] == ADV_REST
            text, used = b[2:1 + b[0]].decode("ascii"), 1 + b[0] + len(ADV_REST)
            ok = ok and n == used
        elif key == "scan":
            ok = at(len_addr + 1)[0] == 0xA1 and b[1] == 9 and n == b[0] + 1
            text, used = b[2:1 + b[0]].decode("ascii"), n
        elif key == "gap":
            ok = at(len_addr + 1, 3) == b"\0\0\0" and at(len_addr - 2, 2) == b"\x01\x02"
            text, used = b[:n].decode("ascii"), n
        else:
            ok = at(len_addr + 1)[0] == 0xA3 and b[0] == n and b[1] == 3
            text, used = b[2:n].decode("utf-16-le"), n
        if not ok or any(b[used:]):
            sys.exit(f"name slot {key} at {addr:#x} isn't laid out as in 8BitDo's 1.10")
        slots.append({"key": key, "addr": addr, "size": size, "len_addr": len_addr, "stock": text})
    # The advertising data holds the short form of the scan response's name; the catalog gives each slot the full text.
    full = next(s["stock"] for s in slots if s["key"] == "scan")
    for s in slots:
        if s["key"] == "adv":
            if not full.startswith(s["stock"]):
                sys.exit("the advertised name isn't the start of the full one")
            s["stock"] = full
    return {"max": NAME_MAX, "slots": slots}


def trivial(b: bytes) -> bool:
    return len(set(b)) <= 2


def pieces(blob: bytes, stock: bytes, app_end: int) -> list:
    """The blob as hex and copy steps: each run of MIN_COPY+ bytes also found in stock's app part is a copy."""
    index: dict[bytes, list[int]] = {}
    for o in range(0, app_end - MIN_COPY + 1):
        w = stock[o:o + MIN_COPY]
        if not trivial(w):
            index.setdefault(w, []).append(o)
    out: list = []
    hexbuf = bytearray()
    i = 0
    while i < len(blob):
        best, at = 0, -1
        for o in index.get(bytes(blob[i:i + MIN_COPY]), ()):
            n = 0
            while i + n < len(blob) and o + n < app_end and blob[i + n] == stock[o + n]:
                n += 1
            if n > best:
                best, at = n, o
        if best >= MIN_COPY:
            if hexbuf:
                out.append(hexbuf.hex())
                hexbuf = bytearray()
            out.append({"copy": ref.APP_START + at, "len": best})
            i += best
        else:
            hexbuf.append(blob[i])
            i += 1
    if hexbuf:
        out.append(hexbuf.hex())
    return out


def resolve(ps: list, stock: bytes) -> bytes:
    out = bytearray()
    for p in ps:
        if isinstance(p, str):
            out += bytes.fromhex(p)
        else:
            o = p["copy"] - ref.APP_START
            out += stock[o:o + p["len"]]
    return bytes(out)


def scan(ps: list, stock: bytes, where: str) -> None:
    windows = {stock[o:o + SCAN] for o in range(len(stock) - SCAN + 1)}
    for p in ps:
        if isinstance(p, str):
            b = bytes.fromhex(p)
            for o in range(len(b) - SCAN + 1):
                w = b[o:o + SCAN]
                if not trivial(w) and w in windows:
                    sys.exit(f"{where}: a hex piece holds {SCAN} bytes of stock in a row")


def edit(name: str, addr: int, blob: bytes, stock: bytes, app_end: int) -> dict:
    ps = pieces(blob, stock, app_end)
    if resolve(ps, stock) != blob:
        sys.exit(f"{name}: the pieces don't make the bytes")
    scan(ps, stock, name)
    return {"name": name, "addr": addr, "bytes": ps}


def head(repo: Path) -> str:
    return subprocess.run(["git", "-C", str(repo), "rev-parse", "HEAD"], capture_output=True, text=True, check=True).stdout.strip()


def main() -> None:
    if len(sys.argv) < 4:
        sys.exit(__doc__)
    patcher, out = Path(sys.argv[1]), Path(sys.argv[3])
    dat, stock = ref.stock_image(sys.argv[2])
    ub = ref.boot_module(str(patcher))
    if ref.sha(dat) != ub.STOCK_DAT_SHA256 or ref.sha(stock) != ub.STOCK_IMAGE_SHA256:
        sys.exit("not 8BitDo's Ultimate 2 Wireless 1.10 (.dat with its header, as the patcher pins it)")
    lay = ref.image_layout(stock)
    rs, re_ = lay["riscv"]
    doc = json.loads((patcher / ref.PATCH).read_text())
    if doc["base_image_sha256"] != ref.sha(stock):
        sys.exit("the patch isn't for this stock")

    older = []
    for p in sys.argv[4:]:
        odat, oimg = ref.stock_image(p)
        older.append({"version": int.from_bytes(odat[0:4], "little"), "dat_sha256": ref.sha(odat), "image_sha256": ref.sha(oimg)})

    steam = dict(STEAM_BT)
    if stock[ref.PNP_SOURCE - ref.APP_START] != 0x12:
        sys.exit("stock's PnP vendor source isn't 0x12")
    steam["edits"] = [{"name": "pnp_vendor_source", "addr": ref.PNP_SOURCE, "bytes": ["02"]}]
    steam["choices"] = []

    pack = dict(PACK)
    pack["edits"] = [edit(s["name"], s["flash_addr"], bytes.fromhex(s["data_hex"]), stock, rs) for s in doc["sections"]]
    xo = doc["options"]["xbox"]
    pack_choices = [{
        "key": XBOX["key"], "title": XBOX["title"], "help": XBOX["help"], "default": xo["default"],
        "options": [{"key": k, "title": XBOX["titles"][k],
                     "edits": [edit(s["name"], s["flash_addr"], bytes.fromhex(s["data_hex"]), stock, rs) for s in c["sections"]]}
                    for k, c in xo["choices"].items()],
    }]
    # The ring level: the patcher's own lookup of the PWM word in the default build, then one 4-byte word per level.
    buf, tail, caves = ub._apply_sections(stock, doc["sections"])
    where, duty = ub._find_home_ring_duty_addr(doc, buf, tail, caves)
    ring_options = []
    for k in ref.RING:
        o = {"key": k, "title": RING["titles"][k]}
        if k == "stock":
            o["skip"] = sorted(ub.HOME_RING_HOOK_SECTIONS)
        elif k != ref.RING_DEFAULT:
            mode, ticks, _ = ub.parse_home_ring_option(k)
            word = ((ub.HOME_RING_PWM_PERIOD << 16) | ticks).to_bytes(4, "little")
            o["edits"] = [{"name": "home_ring_duty", "addr": duty, "bytes": [word.hex()]}]
        ring_options.append(o)
    pack_choices.append({"key": RING["key"], "title": RING["title"], "help": RING["help"], "default": ref.RING_DEFAULT, "options": ring_options})
    pack["choices"] = pack_choices

    builds = [{"tweak": b["tweak"], "choices": b["choices"], "region_sha256": ref.sha(b["region"])} for b in ref.builds(str(patcher), stock)]
    srcs = []
    for s in SOURCES:
        s = dict(s)
        s["commit"] = head(patcher) if s["key"] == "sibwase" else doc.get("closetpie_commit", "40e6433867b13c5fbc2b7c1e5da21f6cb3c46231")
        srcs.append(s)
    cat = {
        "format": 1,
        "experimental": True,
        "notice": "u2w-NOTICE.md",
        "stock": {
            "version": int.from_bytes(dat[0:4], "little"),
            "dat_sha256": ref.sha(dat),
            "image_sha256": ref.sha(stock),
            "region_sha256": ref.sha(ref.region(stock, b"")),
            "n": lay["n"],
            "riscv": [rs, re_],
            "riscv_sha256": ref.sha(stock[rs:re_]),
        },
        "older": older,
        "bootloader_sha256": [ub.BOOTLOADER_SHA256],
        "tweaks": [steam, pack],
        "names": name_slots(stock),
        "builds": builds,
        "sources": srcs,
    }
    out.write_text(json.dumps(cat, indent=1) + "\n", newline="\n")
    notice = ["# Third-party notices for catalog/u2w.json", "",
              "The Ultimate 2 Wireless's Bluetooth pack is ClosetPie107's custom firmware in sibwase's version, compiled from",
              "their sources (the catalog holds the compiled bytes, minus every run that is 8BitDo's, which comes from your own",
              "firmware). Both are under the MIT License:", ""]
    for name, repo in (("sibwase/8BitDo-Ultimate2-Patcher", patcher), ("ClosetPie107/8bitdo-u2w-custom-firmware", None)):
        lic = (repo / "LICENSE").read_text() if repo else (patcher.parent / "closetpie" / "LICENSE").read_text()
        notice += [f"## {name}", "", "```", lic.strip(), "```", ""]
    (out.parent / "u2w-NOTICE.md").write_text("\n".join(notice), newline="\n")
    n_hex = sum(len(p) // 2 for t in (steam, pack) for e in t["edits"] for p in e["bytes"] if isinstance(p, str))
    n_copy = sum(p["len"] for t in (steam, pack) for e in t["edits"] for p in e["bytes"] if not isinstance(p, str))
    print(f"wrote {out}: {len(builds)} builds, base edits {len(pack['edits'])}, hex {n_hex} B, copy steps {n_copy} B")


if __name__ == "__main__":
    main()
