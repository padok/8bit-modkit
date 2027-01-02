#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Makes the site's page from arithon's (web/upstream/, copied from the toolkit's u2c_customfw/web/static/): the same page,
with WebHID and this browser in place of the local server and the Mac. Run again after updating web/upstream/."""
import re
import sys
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"
UP = WEB / "upstream"


def sub(text, old, new, count=1, name=""):
    n = text.count(old)
    if n < count or (count == 1 and n != 1):
        sys.exit(f"{name}: expected {count} of {old[:70]!r}, found {n}")
    return text.replace(old, new)


def cable_360_note():
    """The Xbox 360 cable mode's warning, as web/options-model.js has it for the review (one text, two places)."""
    m = re.search(r'^export const CABLE_360_NOTE = "([^"]+)";$', (WEB / "options-model.js").read_text(encoding="utf-8"), re.M)
    if not m:
        sys.exit("CABLE_360_NOTE not found in web/options-model.js")
    return m.group(1)


CSP = ("default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data: blob:; "
       "connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'")


def page():
    t = (UP / "index.html").read_text(encoding="utf-8")
    # ours (audit N-4): GitHub Pages can't send headers, so the policy is a meta tag, before every file it governs. Same-origin
    # files only; WebAssembly needs 'wasm-unsafe-eval'; backups are saved through blob: links
    t = sub(t, '<meta charset="utf-8">\n', '<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="' + CSP + '">\n', name="csp")
    t = sub(t, "<title>U2C Firmware Toolkit</title>", "<title>8bit-modkit</title>\n<meta name=\"description\" content=\"Unofficial firmware mods for the 8BitDo Ultimate 2C, in the browser.\">", name="title")
    t = sub(t, '<link rel="stylesheet" href="/static/style.css">', '<link rel="stylesheet" href="style.css">\n<link rel="stylesheet" href="modkit.css">', name="css")
    t = sub(t, "<div><b>U2C Firmware Toolkit</b><small id=\"version\"></small></div>",
            "<div><b>8bit-modkit</b><small id=\"version\"></small></div>", name="brand")
    t = sub(t, '<span class="only">8BitDo Ultimate 2C Wireless · firmware 1.09 only</span>',
            '<span class="only">Unofficial · for the 8BitDo Ultimate 2C Wireless, firmware 1.09</span>', name="only")
    # no WebHID: say so first
    t = sub(t, '<main><div class="wrap">', '<main><div class="wrap">\n  <section class="danger-zone hot hint" id="nohid" hidden><div><h2>This browser can\'t reach USB devices</h2><p>8bit-modkit needs WebHID, which Chrome, Edge, Opera and other Chromium browsers have on Windows, macOS, Linux, ChromeOS and Android. Firefox and Safari don\'t.</p></div></section>', name="nohid")
    t = sub(t, '<button id="refresh" class="sec small">Read Again</button>',
            '<span class="hbtns"><button id="connect" class="small">Connect…</button><button id="refresh" class="sec small">Read Again</button></span>', name="connect")
    # ours (Louis 2026-12-17): how the breathing looks, and why it differs from the pairing blink; upstream 1.4 says less
    t = sub(t, "The ring breathes slowly while charging, and quickly at 6 % or less, when about 2 hours are left.",
            "The ring breathes (dims and brightens, never fully off) slowly while charging, and quickly at 6 % or less, when about 2 hours are left, so it doesn't look like the blink of pairing or connecting.", name="battery alerts breathe")
    # backups live in the browser
    t = sub(t, "Saves a full copy of the dongle's memory on this Mac so you can restore it later.",
            "Saves a full copy of the dongle's memory in this browser so you can restore it later. Download a copy to keep it safe.", name="dongle backup")
    t = sub(t, "Saves a full copy of the controller's memory on this Mac so you can restore it later.",
            "Saves a full copy of the controller's memory in this browser so you can restore it later. Download a copy to keep it safe.", name="backup")
    t = sub(t, '<div class="btns"><button id="backup" class="job">Back Up</button><span class="hint" id="last-backup"></span></div>',
            '<div class="btns"><button id="backup" class="job">Back Up</button><button id="backups-open" class="sec">Your Backups…</button><span class="hint" id="last-backup"></span></div>', name="backups button")
    # the stock firmware: a backup, or 8BitDo's file the person chose
    t = sub(t, '<button data-base="download">8BitDo\'s Server</button>',
            '<button data-base="file">8BitDo\'s File…</button><input type="file" id="stock-file" accept=".dat,.bin" hidden>', name="base")
    t = sub(t, "<span>The tweaks are added to 8BitDo's original firmware 1.09. Take it from:</span>",
            "<span>The tweaks are added to 8BitDo's original firmware 1.09. Take it from:</span><span class=\"hint\" id=\"stock-state\"></span>", name="base note")
    # OS presets
    t = sub(t, '<div class="twgrid" id="ctrl-tweaks">',
            '<div class="presets" id="presets"><span>Start from:</span></div>\n      <div class="twgrid" id="ctrl-tweaks">', name="presets")
    # one name for every mode (ours): the per-tweak name boxes go; the name is chosen in Settings (card 3)
    for cls, n in (("tname", 2), ("dname", 2)):
        t, found = re.subn(r'<input type="text" class="' + cls + r'" [^>]*>', "", t)
        if found != n:
            sys.exit(f"{cls}: expected {n} name boxes, found {found}")
    # upstream 1.4 has its own one-name field; ours is in Settings (main.js): theirs goes, an empty hidden input and
    # its preview (hidden) stay for app.js, which writes to both after each read of a controller with tweaks
    t, found = re.subn(r'<label class="tw cname">.*?</label>', '<input type="hidden" id="cname" value=""><span id="cname-preview" hidden></span>', t, count=1, flags=re.S)
    if found != 1:
        sys.exit("cname field not found")
    t = cards(t)
    # ours (Louis 2026-12-17): with the Xbox 360 cable mode the cable is an XUSB pad, not HID, so the Tuning tab can't
    # reach the controller by cable: off on a fresh page. Since 2027-01-02 the USB mode choice (web/btmode.js, drawn in
    # #usb-mode) takes the switch's place, as the Bluetooth mode does for its four; the switch stays, hidden
    t, found = re.subn(r'<label class="tw">(<input type="checkbox" class="tweak" value="cable_360") checked>',
                       r'<div class="btmode" id="usb-mode"></div>\n        <label class="tw" hidden>\1>', t, count=1)
    if found != 1:
        sys.exit("cable_360 switch not found (the USB mode choice takes its place)")
    t = sub(t, "Windows may show the old name until you remove the controller in Device Manager.</li>",
            "Windows may show the old name until you remove the controller in Device Manager. " + cable_360_note() + " No preset turns it on.</li>", name="360 help")
    t = sub(t, "    <li><b>Xbox 360 controller over cable.</b>", usb_mode_help() + "    <li><b>USB mode: Xbox 360.</b>", name="usb help")
    # SInput is offered here; before it, ours (modkit-35): the Xbox mode as an Elite Series 2, named as on the Ultimate 2 Wireless
    t = sub(t, '<label class="tw" id="sinput-tw" hidden>', ELITE_ROW + '\n        <label class="tw" id="sinput-tw">', name="sinput")
    # ours (modkit-42): right after SInput, the 2C as an 8BitDo Ultimate 2 Wireless, off, in no preset
    t, found = re.subn(r'(<label class="tw" id="sinput-tw">.*?</label>)', lambda m: m.group(1) + "\n        " + U2_ROW + JOBS_ROWS, t, count=1, flags=re.S)
    if found != 1:
        sys.exit("SInput row not found")
    # ours (one feature list, Louis 2026-12-25): named for what it gives, as on the Ultimate 2 Wireless; the help names SInput
    t = sub(t, '<span>SInput gamepad over Bluetooth (experimental)<small>', '<span>Steam over Bluetooth (experimental)<small>', name="sinput title")
    # ours (audit F1): the page always offers SInput, so the toolkit's "installed by name from the command line" is wrong here
    t = sub(t, "Steam's SInput driver reads the controller over Bluetooth, with rumble. Installed by name from the command line; shown here when installed, so an install from this page keeps it.",
            "Steam's SInput driver reads the controller over Bluetooth, with rumble and the four paddles (R4 P1, star P2, L4 P3, square P4). "
            "Needs Steam (or another SDL 3 program): without it, Windows sees a generic gamepad that Xbox-only games don't see. "
            "Steam doesn't tell two of them apart, so their layouts can swap, and after a reconnect Steam sometimes uses a generic mapping; "
            "8BitDo Ultimate 2 over Bluetooth has neither problem. "
            "Star and square keep turbo and mappings instead of being paddles with Star and square as paddles, in Settings.", name="sinput help")
    t = bt_mode_choice(t)
    # ours (audit modkit-46): the two stick filters replace each other as the Bluetooth modes do (STICKS in app.js, the
    # catalog's group "sticks"), so they say it the same way, in the note
    t = sub(t, "<span>Finer stick movement<small>Slow stick movements are smooth instead of advancing in small jumps.</small>",
            "<span>Finer stick movement<small>Slow stick movements are smooth instead of advancing in small jumps.</small>"
            '<em class="note">Instead of Unfiltered stick movement.</em>', name="finer note")
    t = sub(t, "<small>Sends every stick reading as it is, like firmware 1.06. Turns off Finer stick movement.</small>",
            '<small>Sends every stick reading as it is, like firmware 1.06.</small><em class="note">Instead of Finer stick movement.</em>', name="raw note")
    t = sub(t, "for example with the right stick to move the mouse in Steam. It needs the Controller settings tweak.</li>",
            "for example with the right stick to move the mouse in Steam. Chosen in Settings and installed with the firmware, so it works in every mode. "
            "It needs the Controller settings tweak. The controller still turns off after about 10 seconds of Home, whatever is chosen.</li>", name="hold help")
    # ours (Louis 2026-12-24, modkit-31): Charge only, experimental in the toolkit and not on its page, is a switch here,
    # off and in no preset until it has been tried on a controller. Its help follows the toolkit's docs/tweaks.md
    multi = '<label class="tw"><input type="checkbox" class="tweak" value="multi_host">'
    t, found = re.subn("(" + re.escape(multi) + r".*?</label>)", lambda m: m.group(1) + "\n        " + CHARGE_ROW, t, count=1, flags=re.S)
    if found != 1:
        sys.exit("multi_host switch not found")
    t, found = re.subn(r"(    <li><b>Several Bluetooth devices\.</b>[^\n]*</li>\n)", lambda m: m.group(1) + CHARGE_HELP + PADDLES_HELP, t, count=1)
    # ours (modkit-47): the Bluetooth mode in Help, before its Xbox choice, and Rumble named by it
    if found == 1:
        t = sub(t, "    <li><b>Xbox Series X|S controller over Bluetooth.</b>", bt_mode_help() + "    <li><b>Bluetooth mode: Xbox.</b>", name="bt help")
        t = sub(t, "It needs the Xbox Series X|S tweak.", "It needs the Bluetooth mode Xbox or Xbox Elite.", name="rumble help")
    if found != 1:
        sys.exit("Several Bluetooth devices' help not found")
    # OS-neutral wording
    for old, new in [
        ("macOS and its games recognise the controller over Bluetooth.", "Windows, macOS, Android and their games recognise the controller over Bluetooth."),
        ("macOS recognises the controller when connected by cable.", "Windows, macOS and SteamOS recognise the controller when connected by cable."),
        ("The dongle identifies itself as a wired Xbox 360 controller, which macOS and its games recognise.", "The dongle identifies itself as a wired Xbox 360 controller, which most systems and games recognise."),
    ]:
        t = sub(t, old, new, name=old[:20])
    t = re.sub(r'<p class="upd" id="update" hidden>.*?</p>', '<p class="upd" id="update" hidden></p>', t, flags=re.S)
    t = tuning(t)
    # dialogs: choosing a device, the backups, the credits
    t = sub(t, '<dialog id="disclaimer">', DIALOGS + '\n<dialog id="disclaimer">', name="dialogs")
    t = sub(t, '<button type="button" data-help="start">Getting Started</button>', '<button type="button" data-help="start">Getting Started</button><button type="button" data-help="presets">Presets</button>', name="help nav")
    t = re.sub(r'(<nav class="hside">.*?)(</nav>)', lambda m: m.group(1) + '<button type="button" data-help="credits">Credits</button>' + m.group(2), t, count=1, flags=re.S)
    t = sub(t, '    <section data-hsec="start">', HELP_PRESETS + HELP_CREDITS + '    <section data-hsec="start">', name="help sections")
    for old, new in [
        ("Out of the box, macOS and most Mac games don't recognise the 8BitDo Ultimate 2C Wireless as a standard controller. This app changes the controller's firmware (the software inside it) so that they do.",
         "8bit-modkit changes the firmware (the software inside) of the 8BitDo Ultimate 2C Wireless, so that systems and games recognise it better and it does more: an Xbox or SInput controller over Bluetooth, an Xbox 360 controller by cable, its own name, finer sticks, longer battery and more. It runs in this browser, with nothing to install, on any system with a Chromium browser."),
        ("Saves a full copy of the controller's memory on this Mac.", "Saves a full copy of the controller's memory in this browser."),
        ("Saves a full copy of the dongle's memory on this Mac.", "Saves a full copy of the dongle's memory in this browser."),
        ("the dongle's whole memory on this Mac.", "the dongle's whole memory in this browser."),
        ("presents itself to the Mac as a wired Xbox 360 controller, which macOS and its games recognise.", "presents itself as a wired Xbox 360 controller, which most systems and games recognise."),
        ("because macOS remembers how a device introduced itself the first time", "because systems remember how a device introduced itself the first time"),
        ("This tab helps you check how macOS sees the controller, and gather information if something goes wrong.", "This tab helps you check how this browser sees the controller, and gather information if something goes wrong."),
    ]:
        if old in t:
            t = t.replace(old, new)
    t = re.sub(r"Backups are kep[^<]*</p>", "After every backup the page asks you to save it to disk (Save to Disk): keep that file, it is the copy that matters. Nothing downloads on its own. The copy kept in this browser is for this site only, and is lost when the site's data is cleared or on another computer; to restore there, choose the file when Restore asks for it.</p>", t, count=1)
    t = re.sub(r"<p><b>Controller Test</b>.*?</p>", "<p><b>Controller Test</b> shows what this browser's Gamepad API reports, as a browser game gets it, over any connection. Press each control to see it light up, and use the buttons to make the controller vibrate where the browser allows it.</p>", t, count=1, flags=re.S)
    # scripts: the backend first, then arithon's scripts
    t = re.sub(r'<script>if \(new URLSearchParams.*?</script>\n<script src="/static/diagnostics.js"></script>\n<script src="/static/settings.js"></script>\n<script src="/static/app.js"></script>',
               '<script type="module" src="main.js"></script>', t, flags=re.S)
    if "main.js" not in t:
        sys.exit("scripts not replaced")
    t = sub(t, "</main>", "</main>\n" + FOOTER + '\n<div class="reminders" id="reminders" aria-live="polite"></div>', name="footer")
    (WEB / "index.html").write_text(t, encoding="utf-8", newline="")


# ours (modkit-47, Louis 2026-12-31): one Bluetooth mode choice in place of the switches Xbox, Elite, SInput and Ultimate 2,
# a known departure from the toolkit's page (AGENTS.md, The clean way). The switches stay, hidden, without their notes:
# the choice (web/btmode.js, drawn in #bt-mode where they were) ticks them, and the install reads them as before.
BT_ROWS = ("bt_xbox", "bt_elite", "bt_sinput", "bt_u2")


def bt_mode_choice(t):
    for i, key in enumerate(BT_ROWS):
        row = re.compile(r'<label class="tw"( id="sinput-tw")?>(<input type="checkbox" class="tweak" value="' + key
                         + r'"[^>]*><span class="sw"></span><span>[^<]*<small>[^<]*</small>)(<em class="note">[^<]*</em>)?(</span></label>)')
        t, found = row.subn(lambda m: ('<div class="btmode" id="bt-mode"></div>\n        ' if i == 0 else "")
                            + f'<label class="tw"{m.group(1) or ""} hidden>{m.group(2)}{m.group(4)}', t, count=1)
        if found != 1:
            sys.exit(f"the {key} switch not found (the Bluetooth mode choice takes its place)")
    return t


def bt_modes():
    """The choices as web/options-model.js has them: [(label, experimental, who)] (one text, two places, as CABLE_360_NOTE)."""
    js = (WEB / "options-model.js").read_text(encoding="utf-8")
    found = re.findall(r'\{ value: "(\w+)", label: "([^"]+)",( experimental: true,)? keys: \[[^\]]*\],\s*who: "([^"]+)" \}',js[:js.index("export const USB_MODES")])
    if [f[0] for f in found] != ["xbox", "elite", "sinput", "u2", "stock"]:
        sys.exit("BT_MODES not found in web/options-model.js")
    return [(label, bool(exp), who) for _, label, exp, who in found]


def bt_mode_help():
    items = "".join(f"<li><b>{label}</b>{' (experimental)' if exp else ''}. {who}</li>" for label, exp, who in bt_modes())
    return ("    <li><b>Bluetooth mode.</b> One choice for what the controller is over Bluetooth:<ul>" + items + "</ul>"
            "Under it in Settings: the Bluetooth name, and what fits the mode (Rumble with Xbox and Xbox Elite, Star and square as"
            " paddles with the three modes that have paddles). After changing it, remove the controller from your device's Bluetooth"
            " list and pair it again. The toolkit's page has a switch for each mode instead.</li>\n")


def usb_mode_help():
    js = (WEB / "options-model.js").read_text(encoding="utf-8")
    found = re.findall(r'\{ value: "(stock|x360)", label: "([^"]+)", keys: \[[^\]]*\],\s*who: "([^"]+)" \}', js[js.index("export const USB_MODES"):])
    if [f[0] for f in found] != ["stock", "x360"]:
        sys.exit("USB_MODES not found in web/options-model.js")
    items = "".join(f"<li><b>{label}</b>. {who}</li>" for _, label, who in found)
    return ("    <li><b>USB mode.</b> One choice for what the controller is by cable:<ul>" + items + "</ul>"
            "The toolkit's page has a switch for Xbox 360 instead.</li>\n")


ELITE_ROW = ('<label class="tw"><input type="checkbox" class="tweak" value="bt_elite"><span class="sw"></span><span>Xbox Elite Series 2 over Bluetooth (experimental)'
             "<small>With the Xbox mode: the controller is an Xbox Elite Series 2, and the paddles are separate buttons in Steam "
             "(R4 P1, star P2, L4 P3, square P4; or star and square keep turbo and mappings: Star and square as paddles, in Settings). "
             "Pair again after changing it. Not tried on a controller yet.</small>"
             '</span></label>')

U2_ROW = ('<label class="tw"><input type="checkbox" class="tweak" value="bt_u2"><span class="sw"></span><span>8BitDo Ultimate 2 over Bluetooth'
          "<small>For Steam and other SDL programs: Steam shows an 8BitDo Ultimate 2 and keeps each controller's own layout, so two of them "
          "don't swap places. Rumble and the four paddles (R4 P1, star P2, L4 P3, square P4; or star and square keep turbo and mappings: "
          "Star and square as paddles, in Settings); the gyro Steam shows does nothing, as this controller has none. "
          "Pair it again after changing it. Pairing it again gives it a new id in Steam, so choose its layout again. "
          "For other games, the Xbox mode. Unofficial: not made or approved by 8BitDo. Tried on a Steam Deck with two controllers.</small>"
          '</span></label>')

# ours (modkit-45): the switches Star and square as paddles sets (options.js), hidden as Rumble's two
JOBS_ROWS = "".join(
    f'\n        <label class="tw" hidden><input type="checkbox" class="tweak" value="{key}"><span class="sw"></span><span>Star and square keep turbo and mappings ({mode}, experimental)'
    "<small>Chosen in Settings: Star and square as paddles, Off.</small></span></label>"
    for key, mode in (("bt_sinput_jobs", "SInput"), ("bt_u2_jobs", "Ultimate 2"), ("bt_elite_jobs", "Elite Series 2")))

PADDLES_HELP = ("    <li><b>Star and square as paddles.</b> In Settings, with the Bluetooth mode Steam (SInput), 8BitDo Ultimate 2 or Xbox Elite. "
                "On (the default): over Bluetooth star and square are the paddles P2 and P4, so Steam has four paddles; they don't set turbo "
                "or map buttons there, and turbo or mappings set by cable don't act over Bluetooth. By cable and over the dongle they work as before. "
                "Off: star + a button sets turbo and square + L4 or R4 + buttons maps that paddle, over Bluetooth too, as 8BitDo's firmware does; "
                "Steam then has two paddles, R4 P1 and L4 P3, and a mapped one sends its mapping instead. To clear a mapping, hold square + that paddle without another button. "
                "Off has been tried with 8BitDo Ultimate 2 over Bluetooth on a Steam Deck; in the other two modes only in an emulator so far.</li>\n")
CHARGE_ROW = ('<label class="tw"><input type="checkbox" class="tweak" value="charge_only"><span class="sw"></span><span>Charge only when plugged in while off (experimental)'
              "<small>A switched-off controller plugged in to charge only charges, without calling the device it's paired with. Press Home to start it. Tried on one controller so far.</small></span></label>")

CHARGE_HELP = ("    <li><b>Charge only when plugged in while off (experimental).</b> A switched-off controller turns itself on when a cable or charger is plugged in, "
               "and in the Bluetooth position it then calls the last device it was paired with, which can wake a sleeping Steam Deck or computer. "
               "With this tweak every start with the cable in only charges until you press Home: no Bluetooth at all and no vibration, while the red charging light works as before; the Home ring breathes while charging with Battery alerts and stays dark without them or when full. A cable to a computer still gives the wired controller. "
               "Press Home briefly (let go first if you were holding it) to start it normally with Bluetooth; unplug it and it turns off again. "
               "Plugged in while you play, nothing changes; when it would have turned off on the battery (the device went to sleep, Home held, or the idle time ran out) it goes back to only charging instead of calling the device again. "
               "Holding the pair button while it only charges starts it with Bluetooth, ready to pair. The 2.4 GHz position is unchanged. "
               "Plugged into a Steam Deck or its dock, the cable itself can still wake it. "
               "It has been tried on one controller so far: plugged into a separate charger it left a sleeping Steam Deck asleep. It's off, and no preset turns it on.</li>\n")

NAME_FIELD = '''<div class="gname" id="gname-box">
        <label for="gname">Controller name</label>
        <input type="text" id="gname" maxlength="40" spellcheck="false" autocomplete="off" placeholder="8BitDo Ultimate 2C" aria-describedby="gname-note" title="One name for every mode: each mode adds its own ending, such as (SInput) or (XUSB). Leave it empty for 8BitDo's own names.">
        <small id="gname-note">One name for every mode, such as “Louis's 2C”: each mode adds its ending. Empty: 8BitDo's own names.</small>
        <p class="gname-error" id="gname-error" role="alert" hidden></p>
      </div>'''


def cards(t):
    """Ours (Louis 2026-12-16): the Firmware tab as numbered cards, as builders of baked-in firmware do: 1 Back Up,
    2 Tweaks (presets, on/off only), 3 Settings (the set-once values of the ticked tweaks, installed beside new),
    4 Review & Install, 5 Restore. Values tuned by feel stay live in the Tuning tab; each value lives in one place."""
    # Home hold: the select leaves its row; the value the install sends stays in a .tname box, set from card 3
    t, n = re.subn(r'<select class="tname" data-for="home_hold"[^>]*>.*?</select>', "", t, flags=re.S)
    if n != 1:
        sys.exit(f"home hold select: expected 1, found {n}")
    # Rumble over Bluetooth is one choice in card 3 (Off / On / On, long effects too): its two switches stay as the
    # state the page sends, out of sight
    for key in ("bt_rumble", "bt_rumble_long"):
        t = sub(t, f'<label class="tw"><input type="checkbox" class="tweak" value="{key}"', f'<label class="tw" hidden><input type="checkbox" class="tweak" value="{key}"', name=key)
    t = sub(t, '<h2><span class="no">2</span>Tweaks<span class="tag">Installs new firmware</span></h2>', '<h2><span class="no">2</span>Tweaks</h2>', name="tweaks tag")
    # the base and the install move to card 4
    m = re.search(r'(      <div class="opts" id="tweaks-opts">.*?)(    </section>\n)', t, flags=re.S)
    if not m or 'id="tweaks-act"' not in m.group(1):
        sys.exit("tweaks-opts/tweaks-act not found")
    t = t.replace(m.group(0), m.group(2) + "\n" + OPTIONS_CARD + "\n" + REVIEW_CARD.replace("{install}\n", m.group(1)), 1)
    t = sub(t, '<h2><span class="no">3</span>Restore', '<h2><span class="no">5</span>Restore', name="restore no")
    return t


OPTIONS_CARD = '''    <section class="cd" id="options-card">
      <h2><span class="no">3</span>Settings<span class="tag">Installed with the tweaks</span></h2>
      <p data-dongle="Set once and installed with the dongle's firmware, for the tweaks ticked above.">Set once and installed with the firmware, for the tweaks ticked above. What it holds now is shown beside each. Values tuned by feel are in the Tuning tab.</p>
      ''' + NAME_FIELD + '''
      <input type="hidden" class="tname" data-for="home_hold" data-default="2.5 s" placeholder="2.5 s">
      <div class="optgroups" id="options-groups"></div>
      <p class="hint" id="options-empty" hidden>No settings for the chosen tweaks.</p>
    </section>
'''

REVIEW_CARD = '''    <section class="cd" id="review-card">
      <h2><span class="no">4</span>Review & Install<span class="tag">Installs new firmware</span></h2>
      <ul class="review" id="review-list" aria-live="polite"></ul>
      <p class="hint" id="review-check">Check First runs every check and counts the bytes that change, without writing anything.</p>
{install}
    </section>
'''


def tuning(t):
    """Ours (Louis 2026-12-16): the live Settings tab is called Tuning, so that "Settings" is only card 3; the help says
    where the name, Home hold and rumble are chosen now. Every replaced string of upstream's is listed here."""
    for old, new in [
        ('aria-controls="tab-settings">Settings</button>', 'aria-controls="tab-settings">Tuning</button>'),
        ('<button type="button" data-help="settings">Settings</button>', '<button type="button" data-help="settings">Tuning</button>'),
        ('<h4 id="help-settings">Settings</h4>', '<h4 id="help-settings">Tuning</h4>'),
        ("The Home ring is in the Settings tab.", "The Home ring is in the Tuning tab."),
        ("Lets you change the sticks, triggers, vibration, power and buttons in the Settings tab.",
         "Lets you change the sticks, triggers, vibration, power and buttons in the Tuning tab, by cable, without reinstalling."),
        ("use Home Ring in the Settings tab.", "use Home Ring in the Tuning tab."),
        ("Adds the options in the Settings tab.", "Adds the options in the Tuning tab."),
        ("and you change it in the Settings tab.", "and you change it in the Tuning tab."),
        ('<h4 id="help-restore">3. Restore</h4>', '<h4 id="help-restore">5. Restore</h4>'),
        ("<h4>Check First</h4>", HELP_CARDS + "<h4>Check First</h4>"),
        ("You can give it a name of up to 27 characters, or leave the box empty to keep the current one.",
         "Its name over Bluetooth is the controller name from Settings, with the ending “(X/S)”; left empty, 8BitDo's name with that ending."),
        ("It has the same name as the dongle, so you may want to give it another, such as “8BitDo Ultimate 2C (Wired)”, of up to 38 characters. If you leave the box empty, it keeps the current name.",
         "It has the same name as the dongle: to tell them apart, give it a controller name in Settings, and by cable it gets the ending “(XUSB)”. Left empty, it keeps 8BitDo's name."),
        ("You can give it a name of up to 38 characters, such as “8BitDo Ultimate 2C (Xbox 360)”, to tell it apart from the controller by cable. If you leave the box empty, it keeps the current name.",
         "It takes the controller name from Settings, with the ending “(2.4G)”, which tells it apart from the controller by cable. Left empty, it keeps 8BitDo's name."),
        ("In rare cases it could make the controller stop responding. This hasn't been observed.",
         "In rare cases it could make the controller stop responding. This hasn't been observed. In Settings it's one choice: Off, On, or On, long effects too."),
        ("It needs the Rumble tweak.", "It's the third choice of Rumble over Bluetooth in Settings."),
    ]:
        t = sub(t, old, new, name=old[:30])
    return t


HELP_CARDS = '''<h4 id="help-options">3. Settings</h4>
  <p>The values that are installed with the tweaks you ticked, under each tweak's name: the controller's name for each mode, how rumble works over Bluetooth, how long Home is held to turn it off. Beside each is what the controller holds now. To change one, choose it here and install again. Values tuned by feel, such as the sticks and vibration strength, are in the Tuning tab and change without installing.</p>
  <h4 id="help-review">4. Review &amp; Install</h4>
  <p>Lists what the install changes: the tweaks, and each setting from what the controller holds now to the new value. Nothing is written until you confirm Install.</p>
  '''

DIALOGS = '''<dialog id="grant">
  <h3 id="grant-title">Choose the device</h3>
  <p id="grant-text"></p>
  <p class="src">The browser asks once for each device. Pick the one named 8BitDo or, in update mode, the one with ID 2dc8:3208.</p>
  <menu><button id="grant-no" class="sec">Cancel</button><button id="grant-yes">Choose…</button></menu>
</dialog>

<dialog id="backups">
  <h3 id="backups-title">Your Backups</h3>
  <p class="src" id="backups-note">Kept in this browser, for this site only. Clearing the site's data deletes them, so save each to disk.</p>
  <table class="blist"><tbody id="backups-list"></tbody></table>
  <menu><label class="sec button" id="backups-import-label">Import…<input type="file" id="backups-import" accept=".bin" hidden></label><button id="backups-close">Close</button></menu>
</dialog>
'''

HELP_PRESETS = '''    <section data-hsec="presets" hidden>
  <h4>Presets</h4>
  <p>A preset only ticks tweaks: check them and change anything before installing. <b>Tested</b> means someone installed exactly this and used it on that system. <b>Expected</b> means each tweak is known to work there, but this combination hasn't been tried yet.</p>
  <ul>
    <li><b>SteamOS</b>, also Steam on Windows (tested on a Steam Deck from this page, Dec 2026): Bluetooth mode 8BitDo Ultimate 2, so Steam keeps each controller's own layout, with rumble and the four paddles; finer sticks; Home held 6 s to turn off; faster reconnect; battery alerts. Steam on Windows is expected to work the same way, but nobody has tried it yet. With Steam (SInput) installed, the page keeps it until you choose this preset or another Bluetooth mode; after the change, pair the controller again.</li>
    <li><b>Windows</b> (expected; nobody has tried the Xbox mode on Windows yet): Bluetooth mode Xbox with rumble, battery alerts, the fixes. For games without Steam; with Steam, use the SteamOS preset.</li>
    <li><b>macOS</b> (tested by the toolkit's author, not here): the toolkit's own choice, with dimmer LEDs and processor rest.</li>
    <li><b>Android</b> (expected; its parts were tried by the toolkit's author on an Android TV, the set as a whole not): Bluetooth mode Xbox with rumble and long rumble, battery alerts, the fixes. For a TV without Xbox support, the dongle's D-input mode is the other way.</li>
  </ul>
  <p>Finer stick movement changed in 1.4: its author tried the new one in the Xbox mode on a Mac, and it is in the SteamOS test above, with the Bluetooth mode 8BitDo Ultimate 2 on a Steam Deck; nobody has tried it with Steam (SInput) yet.</p>
  <p>SInput needs Steam or another SDL 3 program. SDL's connection fixes for SInput over Bluetooth are in SDL after release 3.4.0 (commit <code>ddfe1bed</code>); until Steam ships them, a reconnect may need Steam to restart.</p>
    </section>
'''

HELP_CREDITS = '''    <section data-hsec="credits" hidden>
  <h4>Credits</h4>
  <p>8bit-modkit is free software under the GPL-3.0. It is unofficial and not affiliated with or endorsed by 8BitDo. It doesn't include or download any of 8BitDo's firmware: the original firmware comes from your own backup or from 8BitDo's file you choose, checked by its known checksum.</p>
  <ul>
    <li><b><a href="https://github.com/arithon-f/8bitdo-ultimate-2c-toolkit" target="_blank" rel="noopener">arithon-f/8bitdo-ultimate-2c-toolkit</a></b> (GPL-3.0): this page and its texts, every firmware tweak, the safety checks and the write sequence. 8bit-modkit is a port of it to Rust and WebAssembly.</li>
    <li><b><a href="https://github.com/JehuAlv/Pad8Lab" target="_blank" rel="noopener">JehuAlv/Pad8Lab</a></b>: the Windows app the SInput and Home hold work started from.</li>
    <li><b><a href="https://github.com/jgus-org/8bitdo-2c-re-flake" target="_blank" rel="noopener">jgus</a></b>: the bootloader protocol, reversed from 8BitDo's updater.</li>
    <li><b><a href="https://github.com/vomba/8bitdo-ultimate-2c-apple" target="_blank" rel="noopener">vomba/8bitdo-ultimate-2c-apple</a></b>: the update record's fields.</li>
    <li><b><a href="https://github.com/HandHeldLegend/SInput" target="_blank" rel="noopener">Hand Held Legend's SInput</a></b> and <b><a href="https://github.com/libsdl-org/SDL" target="_blank" rel="noopener">SDL</a></b>: the SInput protocol and its driver.</li>
    <li><b><a href="https://github.com/Halhadus/ultimate2c-dongle" target="_blank" rel="noopener">Halhadus/ultimate2c-dongle</a></b>, <b><a href="https://github.com/ClosetPie107/8bitdo-u2w-custom-firmware" target="_blank" rel="noopener">ClosetPie107/8bitdo-u2w-custom-firmware</a></b>, <b><a href="https://github.com/Alan-Gomes/8bitdo-macos" target="_blank" rel="noopener">Alan-Gomes/8bitdo-macos</a></b>, <b><a href="https://github.com/catskull/8bitdo-retro-keyboard-tools" target="_blank" rel="noopener">catskull/8bitdo-retro-keyboard-tools</a></b> and <b><a href="https://github.com/craigmdennis/8bitdo-ultimate-toolkit" target="_blank" rel="noopener">craigmdennis/8bitdo-ultimate-toolkit</a></b>: earlier work on these controllers that showed what's possible.</li>
    <li><b><a href="https://kenney.nl/assets/input-prompts" target="_blank" rel="noopener">Input Prompts</a></b> by Kenney (www.kenney.nl), CC0: the button glyphs in Tuning's Live View. Star and square are ours.</li>
  </ul>
  <p>Source, issues and the full list: <a href="https://github.com/padok/8bit-modkit" target="_blank" rel="noopener">github.com/padok/8bit-modkit</a>.</p>
    </section>
'''

FOOTER = '''<p class="legal">Unofficial. Not affiliated with or endorsed by 8BitDo; 8BitDo is a trademark of its owner. No warranty. <a href="#" id="credits-open">Credits</a> · <a href="https://github.com/padok/8bit-modkit/blob/main/docs/recovery.md" target="_blank" rel="noopener">Recovery</a> · <a href="https://github.com/padok/8bit-modkit/blob/main/docs/faq.md" target="_blank" rel="noopener">FAQ</a> · <a href="https://github.com/padok/8bit-modkit/blob/main/CHANGELOG.md" target="_blank" rel="noopener">Changes</a> · <a href="https://github.com/padok/8bit-modkit/issues/new/choose" target="_blank" rel="noopener">Report a problem</a> · <a href="https://github.com/padok/8bit-modkit" target="_blank" rel="noopener">Source</a></p>'''


def app_js():
    t = (UP / "app.js").read_text(encoding="utf-8")
    t = sub(t, 'const token = new URLSearchParams(location.search).get("token") || "";\n', "", name="token")
    # ours (modkit-42): the Ultimate 2 mode is a third Bluetooth mode, named and unnamed as SInput, one mode at a time
    t = sub(t, 'const ENDINGS = { bt_xbox: " (X/S)", bt_sinput: " (SInput)", ', 'const ENDINGS = { bt_xbox: " (X/S)", bt_sinput: " (SInput)", bt_u2: " (U2)", ', name="u2 ending")
    t = sub(t, '...(on.includes("bt_sinput") ? { bt_sinput: "" } : {}), ', '...(on.includes("bt_sinput") ? { bt_sinput: "" } : {}), ...(on.includes("bt_u2") ? { bt_u2: "" } : {}), ', name="u2 unnamed")
    t = sub(t, '// the two Bluetooth modes are one group: ticking one unticks the other (before the page\'s own handlers see the change)\n'
               'document.addEventListener("change", (e) => {\n'
               '  const other = { bt_xbox: "bt_sinput", bt_sinput: "bt_xbox" }[e.target.classList.contains("tweak") && e.target.value];\n'
               '  const box = other && e.target.checked && tweakBoxes().find((x) => x.value === other);\n'
               '  if (box) box.checked = false;\n',
            '// the Bluetooth modes are one group: ticking one unticks the others (before the page\'s own handlers see the change)\n'
            'const MODES = ["bt_xbox", "bt_sinput", "bt_u2"];\n'
            'document.addEventListener("change", (e) => {\n'
            '  const x = e.target.classList.contains("tweak") && e.target.value;\n'
            '  if (MODES.includes(x) && e.target.checked) tweakBoxes().forEach((o) => { if (o !== e.target && MODES.includes(o.value)) o.checked = false; });\n',
            name="modes group")
    t = re.sub(r"const api = async \(method, path, body\) => \{.*?\n\};\n", "const api = (method, path, body) => window.modkit.api(method, path, body);   // answered in this browser: backend.js\n", t, count=1, flags=re.S)
    old_job = re.search(r"  try \{\n    await api\(\"POST\", path, body\);\n.*?  \} catch \(e\) \{ line\(e.message, true\); end = \{ type: \"error\", message: started \? LOST : e.message \}; \}\n", t, flags=re.S)
    if not old_job:
        sys.exit("runJob not found")
    t = t.replace(old_job.group(0), '''  try {
    started = true;
    end = await window.modkit.job(path, body, (e) => {
      if (e.type === "log") line(e.text);
      else if (e.type === "progress") { const [from, span] = STEPS[e.label] || [0, 100]; setPct(Math.floor(from + (span * e.done) / Math.max(e.total, 1))); }
    }, window.modkitWriting);
    if (end.type === "error") line(end.message, true);
  } catch (e) { line(e.message, true); end = { type: "error", message: started ? LOST : e.message }; }
''')
    t = sub(t, '  $("sinput-tw").hidden = !fw.recipes.includes("bt_sinput");   // experimental: not offered, but kept when installed\n', "", name="sinput hide")
    # ours (modkit-47): the confirm dialog names the Bluetooth mode once, by the choice (btmode.js), not its switches
    t = sub(t, "const tweakTitles = () => [...tweakBoxes().filter((x) => x.checked).map(",
            "const tweakTitles = () => [...window.modkitModeTitles(), ...tweakBoxes().filter((x) => x.checked && !window.modkitModeHidden(x.value)).map(", name="bt titles")
    # the read firmware's tweaks as backend.js titles them (the Elite and Xbox one entry): counted and ordered by those
    t = sub(t, "${fw.recipes.length} ${fw.recipes.length === 1 ?", "${(fw.titles || fw.recipes).length} ${(fw.titles || fw.recipes).length === 1 ?", count=2, name="bt count")
    t = sub(t, "tweakOrder(fw.recipes[i] || \"\")", "tweakOrder((fw.title_keys || fw.recipes)[i] || \"\")", name="bt order")
    # ours (modkit-35): the Elite is the Xbox mode with separate paddles (bt_elite needs bt_xbox), so it goes with it as Rumble does
    t = sub(t, "  if (!xbox.checked) rumble.checked = false;\n",
            '  const elite = tweakBoxes().find((x) => x.value === "bt_elite");\n  if (!xbox.checked) rumble.checked = elite.checked = false;\n', name="elite off")
    t = sub(t, "(x === rumble && !xbox.checked)", "((x === rumble || x === elite) && !xbox.checked)", name="elite needs xbox")
    # ours (modkit-45): Star and square as paddles Off is the ticked mode's _jobs switch; it moves with the mode, and goes
    # when no mode with paddles is ticked (the core refuses a _jobs without its mode)
    t = sub(t, "  if (!xbox.checked) rumble.checked = elite.checked = false;\n",
            "  if (!xbox.checked) rumble.checked = elite.checked = false;\n"
            '  const jobs = tweakBoxes().filter((x) => x.value.endsWith("_jobs")), jobsOff = jobs.some((x) => x.checked);\n'
            "  jobs.forEach((x) => (x.checked = jobsOff && tweakBoxes().some((m) => m.checked && m.value === x.value.slice(0, -5))));\n", name="jobs follow")
    # Home hold time needs Controller settings: upstream has it since 1.4.0 (our audit F4, arithon's #30)
    # ours (modkit-31): Charge only needs the Home ring's code (requires_group ring), as the toolkit's recipe says
    t = sub(t, '"cpu_rest", "home_hold"];', '"cpu_rest", "home_hold", "charge_only"];', name="charge ring code")
    t = sub(t, '"or quit the app until this finishes.`', '"or close this page until this finishes.`', name="quit") if '"or quit the app until this finishes.`' in t else t.replace("or quit the app until this finishes.", "or close this page until this finishes.")
    t = t.replace("taken from one of your backups or, if none has it, downloaded from 8BitDo.", "taken from one of your backups or from 8BitDo's file you chose.")
    t = t.replace("`Saved ${r.summary}, as “${r.name}” in the app's folder.`", "`Saved ${r.summary}, as “${r.name}” in your downloads.`")
    t = sub(t, "render(); refresh();\n", "window.modkitStart = () => { render(); refresh(); };\n", name="start")
    # ours: a device the page doesn't treat as the 2C or its dongle (u2w.js): the Ultimate 2 Wireless in a build with it,
    # or a device the core refuses; the 2C's cards are hidden then and nothing of the 2C's runs for it
    t = sub(t, "function render() {\n", "function render() {\n  if (window.modkitOther && window.modkitOther({ st, fw, busy, reading, tab })) return;\n", name="other device")
    # ours (modkit-13): the Settings card (options.js) and the review follow every render
    t = sub(t, "  settingsRender();\n", "  settingsRender();\n  window.modkitOptions({ fw, busy: off, dongle: dongleOnly });\n", name="options render")
    # one name for every mode (ours, main.js): sent with each install; the field shows the name the firmware holds
    # upstream 1.4 has its own one name (#cname, nameBody); ours is chosen in Settings (main.js), so its field goes (below)
    t = sub(t, "...nameBody(names()), base,", "names: names(), name: window.modkitName(), base,", count=2, name="name controller")
    t = sub(t, "names: dongleNames(),", "names: dongleNames(), name: window.modkitName(),", count=2, name="name dongle")
    t = sub(t, "  nameBoxes().forEach(showHeld);\n", "  nameBoxes().forEach(showHeld);\n  window.modkitNameHeld(fw);\n", name="name held")
    t = sub(t, "    dongleNameBoxes().forEach(showHeld);", "    dongleNameBoxes().forEach(showHeld); window.modkitNameHeld(fw);", name="dongle name held")
    t = sub(t, "b.hidden = !on.checked; b.disabled = busy; });\n", "b.hidden = !on.checked; b.disabled = busy; });\n  window.modkitNameBusy(busy);\n", name="name busy")
    # backups are files: nothing downloads on its own; after a backup a reminder with Save to Disk stays (main.js,
    # remind.js; Louis 2026-12-16). Restore asks for the file when the browser has none
    t = sub(t, '  if (ok) setPct(100);\n', '  if (ok && end.backup) window.modkitRemind();\n  if (ok) setPct(100);\n', name="remind")
    t = sub(t, '"restore-backup-dry": !!ctrl && !!fw && !!fw.restore_backup, "restore-backup": !!ctrl && !!fw && !!fw.restore_backup,',
            '"restore-backup-dry": !!ctrl && !!fw && !fw.error, "restore-backup": !!ctrl && !!fw && !fw.error,', name="ctrl restore on")
    t = sub(t, "const dRestore = dongleReady && !!fw.restore_backup,", "const dRestore = dongleReady,", name="dongle restore on")
    # the dongle's ticks start from what's installed only when that changes: every job reads the dongle again, and a
    # Check First wiped the person's choice (re-test 2026-12-17), as the controller's matchInstalled already avoids
    t = sub(t, "  if (isDongleFw && fw !== dongleRead) {   // each read starts from what's installed\n    dongleRead = fw;",
            "  const dongleKey = isDongleFw ? JSON.stringify([fw.tweaks, fw.names || null]) : \"\";\n"
            "  if (isDongleFw && dongleKey !== dongleRead) {   // what's installed changed: start from it\n    dongleRead = dongleKey;",
            name="dongle ticks kept")
    t = sub(t, '!dBacked ? "Back up the dongle first to restore it." : ""', '!dBacked ? "No backup of this dongle is kept in this browser. Restore your backup asks for the file you downloaded; the original firmware needs a backup made here." : ""', name="dongle why")
    t = sub(t, '!backed ? "Back up the controller first to restore your backup." : ""', '!backed ? "No backup of this controller is kept in this browser. Restore your backup asks for the file you downloaded; the original firmware needs a backup made here." : ""', name="ctrl why")
    # Restore: pick which of this device's backups (the toolkit always takes the newest recognised one)
    # with more than one, the backups window opens listing this device's, each with Restore…
    t = sub(t, '$("restore-backup-dry").onclick = () => runJob("Checking…", "/api/restore", { source: "backup", backup: fw.restore_backup.name, write: false, device: shownDevice() }, "Check passed");',
            '''async function pickBackup() {   // the newest recognised backup, or the one picked when there are several; null when closed
  const list = (fw && fw.restore_choices) || [];
  if (!fw.restore_backup) {   // none of this unit's in this browser: the file that was downloaded
    if (!(await window.modkitAskBackupFile())) return null;
    let f; try { f = await api("GET", "/api/firmware"); } catch (e) { f = {}; }
    if (!f.restore_backup) { alert(`That file isn't a backup of this ${onDongle() ? "dongle" : "controller"} with firmware this app recognises.`); return null; }
    fw = f; render();
    return f.restore_backup;
  }
  if (list.length < 2) return fw.restore_backup;
  const name = await window.modkitPickBackup(list.map((c) => c.name));
  return name ? list.find((c) => c.name === name) : null;
}
$("restore-backup-dry").onclick = async () => {
  const device = shownDevice(), b = await pickBackup();
  if (b) runJob("Checking…", "/api/restore", { source: "backup", backup: b.name, write: false, device }, "Check passed");
};''', name="pick dry")
    t = sub(t, "  const b = fw.restore_backup, device = shownDevice();\n",
            "  const device = shownDevice(), b = await pickBackup();\n  if (!b) return;\n", name="pick restore")
    (WEB / "app.js").write_text(t, encoding="utf-8", newline="")


def keep(name):
    (WEB / name).write_text((UP / name).read_text(encoding="utf-8"), encoding="utf-8", newline="")


def settings_js():
    t = (UP / "settings.js").read_text(encoding="utf-8")
    # A save writes the controller's flash, which takes a moment: say so at once, never a silent wait (modkit-19)
    t = sub(t, '  settingsBusy = true; settingsMessage = ""; settingsPaint();',
            '  settingsBusy = true; settingsMessage = body.save ? "Saving… Keep the cable in." : body.reset ? "Resetting… Keep the cable in." : ""; settingsPaint();',
            name="saving")
    # ours (Louis 2026-12-17): the Live View also lights each button's glyph while it's pressed (live.js)
    t = sub(t, '  place($("live-left"), e.lx, e.ly); place($("live-right"), e.rx, e.ry);\n',
            '  place($("live-left"), e.lx, e.ly); place($("live-right"), e.rx, e.ry);\n  window.modkitLive(e);\n', name="live buttons")
    t = sub(t, '  if (b) b.postMessage({ op: "stop" });\n}', '  if (b) b.postMessage({ op: "stop" });\n  window.modkitLive(null);\n}', name="live off")
    t = sub(t, "Move a stick or trigger to see it here.", "Move a stick or press a button to see it here.", name="live note")
    # the toolkit's note is for its Mac app ("${SYSTEM}" read "This browser" mid-sentence, and the Xbox 360 tweak is the
    # one that hides the controller from this page); browsers show a gamepad only after it has been used (re-test 2026-12-17)
    t = sub(t, "If nothing moves, ${SYSTEM} doesn't recognise the controller by cable. The Xbox 360 tweak fixes that.",
            "If nothing moves, press a button once: browsers show a controller only after it has been used.", name="live note why")
    # SInput sends L4 and R4 as paddles, and L4 + R4 leaves the ring alone there (F3, Louis 2026-12-16)
    t = sub(t, "Over Bluetooth, games only see them if you map them. Pressing both together changes the Home ring's brightness, and games still receive the buttons you mapped.",
            "In Xbox mode over Bluetooth, games only see them if you map them; SInput mode also sends them as paddles. Pressing both together changes the Home ring's brightness, except in SInput mode, and games still receive the buttons you mapped.",
            name="l4 r4 text")
    # main.js loads this script after the page has loaded (the Rust core comes first), so DOMContentLoaded has already
    # fired and its listeners never ran: Save, Reset and the Home ring buttons did nothing (re-test 2026-12-17)
    old = 'addEventListener("DOMContentLoaded", () => {'
    if t.count(old) != 2:
        raise SystemExit(f"settings.js: expected 2 DOMContentLoaded listeners, found {t.count(old)}")
    t = t.replace(old, '(document.readyState === "loading" ? (f) => addEventListener("DOMContentLoaded", f) : (f) => f())(() => {')
    # run now, $ (from app.js, loaded next) doesn't exist yet: the wiring uses document.getElementById itself
    t = sub(t, '  $("settings-save").onclick = settingsSave;\n  $("settings-reset").onclick = settingsReset;\n'
               '  $("settings-retry").onclick = () => { settingsData = null; settingsRender(); };\n'
               '  $("settings-goto").onclick = () => showTab("firmware");\n',
            '  const byId = (id) => document.getElementById(id);\n'
            '  byId("settings-save").onclick = settingsSave;\n  byId("settings-reset").onclick = settingsReset;\n'
            '  byId("settings-retry").onclick = () => { settingsData = null; settingsRender(); };\n'
            '  byId("settings-goto").onclick = () => showTab("firmware");\n', name="wiring without $")
    (WEB / "settings.js").write_text(t, encoding="utf-8", newline="")


def diagnostics_js():
    t = (UP / "diagnostics.js").read_text(encoding="utf-8")
    t = sub(t, 'const SYSTEM = navigator.platform.startsWith("Linux") ? "Linux" : "macOS";', 'const SYSTEM = "This browser";', name="system")
    t = sub(t, 'const bridge = () => nativeBridge() || (navigator.platform.startsWith("Linux") ? linuxBridge : null);',
            "const bridge = () => window.gamepadBridge;   // the Gamepad API, in gamepad.js", name="bridge")
    t = sub(t, 'none: "No controller found. Connect it by Bluetooth or cable to test it.",',
            'none: "No controller found. Connect the controller by Bluetooth, cable or 2.4 GHz, then press a button: browsers show a gamepad only once it has been used.",', name="none")
    t = sub(t, "background: `The controller test is paused because ${SYSTEM} only sends its input to the app in front.`,",
            'background: "The controller test is paused, because browsers only send controller input to the tab in front.",', name="background")
    (WEB / "diagnostics.js").write_text(t, encoding="utf-8", newline="")


page()
app_js()
diagnostics_js()
settings_js()
keep("style.css")
print("web/index.html and web/app.js made from web/upstream/")
