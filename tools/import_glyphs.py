# SPDX-License-Identifier: GPL-3.0-or-later
"""Copies the button glyphs Tuning's Live View uses from Kenney's Input Prompts (CC0, www.kenney.nl) into web/glyphs/.

    python3 tools/import_glyphs.py <Input Prompts folder, as downloaded from kenney.nl>

Only the glyphs web/live-buttons.js names; the Generic, Steam Deck and Steam Controller sets' plain lettered ones, and
the plain −, + and house symbols, never another brand's logo. The D-pad's four directions are the red arm of Kenney's
steamdeck_dpad_<direction>, on its own, so each lights by itself on the cross. star.svg and square.svg are ours.
"""
import re
import sys
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "web" / "glyphs"

FROM = {   # ours: theirs
    "a.svg": "Steam Deck/Vector/steamdeck_button_a.svg",
    "b.svg": "Steam Deck/Vector/steamdeck_button_b.svg",
    "x.svg": "Steam Deck/Vector/steamdeck_button_x.svg",
    "y.svg": "Steam Deck/Vector/steamdeck_button_y.svg",
    "l3.svg": "Steam Deck/Vector/steamdeck_stick_l_press.svg",
    "r3.svg": "Steam Deck/Vector/steamdeck_stick_r_press.svg",
    "l4.svg": "Steam Deck/Vector/steamdeck_button_l4.svg",
    "r4.svg": "Steam Deck/Vector/steamdeck_button_r4.svg",
    "dpad.svg": "Steam Deck/Vector/steamdeck_dpad_none.svg",
    "lb.svg": "Steam Controller/Vector/steam_lb.svg",
    "rb.svg": "Steam Controller/Vector/steam_rb.svg",
    "lt.svg": "Steam Controller/Vector/steam_lt.svg",
    "rt.svg": "Steam Controller/Vector/steam_rt.svg",
    "select.svg": "Nintendo Switch/Vector/switch_button_minus.svg",
    "start.svg": "Nintendo Switch/Vector/switch_button_plus.svg",
    "home.svg": "Nintendo Switch/Vector/switch_button_home.svg",
}
ARMS = {f"dpad-{d}.svg": f"Steam Deck/Vector/steamdeck_dpad_{d}.svg" for d in ("up", "down", "left", "right")}
ARM_FILL = 'fill="#E73246"'


def clean(svg, theirs, only_arm=False):
    svg = svg.replace(' xmlns:xlink="http://www.w3.org/1999/xlink"', "")
    if only_arm:
        paths = re.findall(r"^\s*<path [^>]*/>\n", svg, re.M)
        arm = [p for p in paths if ARM_FILL in p]
        if len(paths) != 2 or len(arm) != 1:
            sys.exit(f"{theirs}: expected the cross and one red arm")
        svg = svg.replace(next(p for p in paths if p not in arm), "").replace(ARM_FILL, 'fill="#FFFFFF"')
    if re.search(r"<script|<image|<use|href=|<foreignObject|url\(", svg, re.I):
        sys.exit(f"{theirs}: loads or runs something; not copied")
    if svg.count('<svg width="64" height="64" ') != 1:
        sys.exit(f"{theirs}: not a 64 x 64 glyph")
    svg = svg.replace('<svg width="64" height="64" ', '<svg width="64" height="64" viewBox="0 0 64 64" ')   # so it scales
    return f"<!-- SPDX-License-Identifier: CC0-1.0 -->\n<!-- Input Prompts by Kenney (www.kenney.nl): {Path(theirs).name} -->\n" + svg


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    src = Path(sys.argv[1])
    licence = (src / "License.txt").read_text(encoding="utf-8")
    if "Creative Commons Zero, CC0" not in licence:
        sys.exit("License.txt doesn't say CC0: not this pack")
    OUT.mkdir(parents=True, exist_ok=True)
    for ours, theirs in {**FROM, **ARMS}.items():
        text = clean((src / theirs).read_text(encoding="utf-8"), theirs, ours in ARMS)
        (OUT / ours).write_text(text, encoding="utf-8", newline="\n")
    (OUT / "LICENSE-kenney.txt").write_text(licence.replace("\r\n", "\n"), encoding="utf-8", newline="\n")
    print(f"{len(FROM) + len(ARMS)} glyphs and the licence in {OUT}")


if __name__ == "__main__":
    main()
