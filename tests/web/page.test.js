// SPDX-License-Identifier: GPL-3.0-or-later
// The page as tools/adapt_page.py makes it from web/upstream/ (web/index.html, web/app.js): what ours changes there.
// No DOM in node, so these read the generated files; CI also checks they are current (adapt_page.py, then git diff).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { WEB } from "./env.js";

const html = readFileSync(join(WEB, "index.html"), "utf8");
const app = readFileSync(join(WEB, "app.js"), "utf8");

test("SInput's help says what it gives and needs, not the toolkit's command-line note (audit F1)", () => {
  assert.doesNotMatch(html, /Installed by name from the command line/);
  assert.match(html, /value="bt_sinput".*?with rumble and the four paddles \(R4 P1, star P2, L4 P3, square P4\)\. Needs Steam/s);
});

test("SInput's known issues are SInput's only; star and square as paddles is a choice in Settings, never 'always' (modkit-45)", () => {
  const help = (k) => new RegExp(`value="${k}".*?<small>(.*?)</small>`, "s").exec(html)[1];
  assert.match(help("bt_sinput"), /Steam doesn't tell two of them apart, so their layouts can swap, and after a reconnect Steam sometimes uses a generic mapping/);
  assert.doesNotMatch(help("bt_u2"), /swap places when|generic mapping/);
  for (const k of ["bt_sinput", "bt_u2", "bt_elite"]) {
    assert.match(help(k), /Star and square as paddles, in Settings/, k);
    assert.doesNotMatch(help(k), /only paddles/, k);
  }
  assert.doesNotMatch(html, /[Ss]tar and square are (only|always) paddles/);
  for (const k of ["bt_sinput_jobs", "bt_u2_jobs", "bt_elite_jobs"]) assert.match(html, new RegExp(`<label class="tw" hidden><input type="checkbox" class="tweak" value="${k}">`), k);
  assert.match(html, /<li><b>Star and square as paddles\.<\/b>[^\n]*On \(the default\)[^\n]*Off[^\n]*<\/li>/);
});

test("one Bluetooth mode choice where the four switches were; the switches stay, hidden and without notes (modkit-47)", () => {
  const row = (k) => html.split("</label>").find((l) => l.includes(`value="${k}"`));
  const grid = html.indexOf('id="ctrl-tweaks"'), choice = html.indexOf('<div class="btmode" id="bt-mode"></div>');
  assert.ok(grid > 0 && grid < choice && choice < html.indexOf('value="bt_xbox"'), "the choice comes first in the switch grid");
  for (const k of ["bt_xbox", "bt_elite", "bt_sinput", "bt_u2"]) {
    assert.match(row(k), /<label class="tw"( id="sinput-tw")? hidden><input type="checkbox" class="tweak" value="/, k);
    assert.doesNotMatch(row(k), /<em class="note">/, `${k}: no 'Instead of' or 'Needs' note`);
  }
  assert.doesNotMatch(html, /Instead of (Xbox Series|Steam over Bluetooth)|Needs Xbox Series X\|S controller over Bluetooth\.<\/em><\/span><\/label>\n\s*<label class="tw" id="sinput/);
  // app.js keeps its rules for the hidden switches, which the choice ticks
  assert.match(app, /const MODES = \["bt_xbox", "bt_sinput", "bt_u2"\];/);
  assert.match(app, /if \(!xbox\.checked\) rumble\.checked = elite\.checked = false;/);
  // the confirm dialog, the firmware's count and its details name the mode once (btmode.js, backend.js)
  assert.match(app, /const tweakTitles = \(\) => \[\.\.\.window\.modkitBtTitles\(\), \.\.\.tweakBoxes\(\)\.filter\(\(x\) => x\.checked && !window\.modkitBtHidden\(x\.value\)\)/);
  assert.equal(app.split("(fw.titles || fw.recipes).length === 1").length, 3);
  assert.match(app, /tweakOrder\(\(fw\.title_keys \|\| fw\.recipes\)\[i\]/);
});

test("Help has the Bluetooth mode with its five choices, named as on the page, and says it differs from the toolkit (modkit-47)", async () => {
  const { BT_MODES } = await import("../../web/options-model.js");
  const li = /<li><b>Bluetooth mode\.<\/b>(.*?)<\/li>\n/s.exec(html)[1];
  for (const m of BT_MODES) assert.ok(li.includes(`<li><b>${m.label}</b>${m.experimental ? " (experimental)" : ""}. ${m.who}</li>`), m.value);
  assert.match(li, /pair it again/);
  assert.match(li, /The toolkit's page has a switch for each mode instead\./);
  assert.match(html, /<li><b>Bluetooth mode: Xbox\.<\/b> macOS only recognises/);
  assert.match(html, /It needs the Bluetooth mode Xbox or Xbox Elite\./);
  assert.match(html, /<li><b>Star and square as paddles\.<\/b> In Settings, with the Bluetooth mode Steam \(SInput\), 8BitDo Ultimate 2 or Xbox Elite\./);
});

test("adapt_page.py fails loudly when a Bluetooth switch upstream changes (modkit-47)", () => {
  const py = readFileSync(join(WEB, "..", "tools", "adapt_page.py"), "utf8");
  assert.match(py, /if found != 1:\n\s+sys\.exit\(f"the \{key\} switch not found/);
  assert.match(py, /sys\.exit\("BT_MODES not found in web\/options-model\.js"\)/);
});

test("every pair of switches that replace each other says so the same way: 'Instead of' in the note (audit modkit-46)", () => {
  const row = (k) => html.split("</label>").find((l) => l.includes(`value="${k}"`));
  const notes = (k) => [...row(k).matchAll(/<em class="note">(.*?)<\/em>/g)].map((m) => m[1]);
  // Finer and Unfiltered stick movement: one group in the catalog, one at most on the page (STICKS), as the Bluetooth modes
  assert.deepEqual(notes("stick_precision"), ["Instead of Unfiltered stick movement."]);
  assert.deepEqual(notes("stick_raw"), ["Instead of Finer stick movement.", "A stick held still trembles slightly."]);
  assert.doesNotMatch(row("stick_raw"), /Turns off Finer stick movement/);
  assert.match(app, /const STICKS = \["stick_precision", "stick_raw"\];/);
});

test("what isn't tried on a controller says so where it is chosen; what Louis tried doesn't say it's untried (audit modkit-46)", () => {
  const small = (k) => new RegExp(`value="${k}".*?<small>(.*?)</small>`, "s").exec(html)[1];
  // Charge only and paddles Off: Louis tried both with 0.1.4-rc7 (2026-12-31)
  assert.match(small("charge_only"), /Tried on one controller so far\.$/);
  assert.match(html, /To clear a mapping, hold square \+ that paddle without another button\. Off has been tried with 8BitDo Ultimate 2 over Bluetooth on a Steam Deck/);
  assert.match(small("bt_u2"), /Tried on a Steam Deck with two controllers\./);
  assert.doesNotMatch(small("bt_u2"), /experimental|Not tried/);
  assert.match(small("bt_elite"), /Not tried on a controller yet\./);
});

test("the paddles' choice follows the Bluetooth mode: Off moves with it, and goes when no mode with paddles is ticked (modkit-45)", () => {
  assert.match(app, /const jobs = tweakBoxes\(\)\.filter\(\(x\) => x\.value\.endsWith\("_jobs"\)\), jobsOff = jobs\.some\(\(x\) => x\.checked\);/);
  assert.match(app, /jobs\.forEach\(\(x\) => \(x\.checked = jobsOff && tweakBoxes\(\)\.some\(\(m\) => m\.checked && m\.value === x\.value\.slice\(0, -5\)\)\)\);/);
});

test("Battery alerts' help says the ring breathes, unlike the pairing blink (Louis 2026-12-17)", () => {
  const li = html.match(/<li><b>Battery alerts\.<\/b>[^<]*<\/li>/);
  assert.ok(li, "Battery alerts' help item");
  assert.match(li[0], /The ring breathes .*slowly while charging,? and quickly at 6 % or less/);
  assert.match(li[0], /doesn't look like the blink of pairing or connecting/);
  assert.doesNotMatch(li[0], /blinks slowly/);
});

test("Home hold time is off and can't be ticked without Controller settings (audit F4)", () => {
  assert.match(app, /if \(!sets\.checked\) hold\.checked = false;/);
  assert.match(app, /\(x === hold && !sets\.checked\)/);
  assert.match(html, /value="home_hold".*?Needs Controller settings\./s);
});

test("nothing downloads on its own: the page reminds after a backup (Louis 2026-12-16)", () => {
  assert.doesNotMatch(app, /dock-download|modkitDownload/);
  assert.match(app, /if \(ok && end\.backup\) window\.modkitRemind\(\);/);
  assert.match(html, /<div class="reminders" id="reminders" aria-live="polite"><\/div>/);
});

test("a Content-Security-Policy: same-origin files only, WebAssembly allowed, nothing inline (audit N-4)", () => {
  const csp = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
  assert.ok(csp, "no CSP meta tag");
  assert.ok(html.indexOf(csp[0]) < html.indexOf("<link"), "the policy comes before the first file it governs");
  const rules = Object.fromEntries(csp[1].split(";").map((r) => r.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
  assert.deepEqual(rules["default-src"], ["'self'"]);
  assert.deepEqual(rules["script-src"], ["'self'", "'wasm-unsafe-eval'"]);
  assert.deepEqual(rules["style-src"], ["'self'"]);
  assert.deepEqual(rules["object-src"], ["'none'"]);
  // what the policy forbids isn't in the page: inline scripts, inline styles, handlers in attributes
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/);
  assert.doesNotMatch(html, /<style|\sstyle="|\son[a-z]+="/);
  assert.equal([...html.matchAll(/<(?:script|link)[^>]+(?:src|href)="([^"]+)"/g)].filter(([, u]) => /^(https?:)?\/\//.test(u)).length, 0, "only same-origin files");
});

test("presets say who tested them; Sticks keep it awake joins SteamOS only after hardware check 8 (audit F6, Louis 2026-12-16)", () => {
  const main = readFileSync(join(WEB, "main.js"), "utf8");
  const steam = main.match(/\{ name: "SteamOS",[^\n]*\}/)[0];
  assert.match(steam, /label: "SteamOS \/ Steam", state: "tested"/);
  assert.match(steam, /on: \["bt_u2", "stick_precision", "settings", "home_hold", "idle_reconnect", "battery_alerts"\]/, "modkit-45: the Ultimate 2 mode, not SInput");
  assert.doesNotMatch(steam, /bt_sinput|_jobs/);
  assert.doesNotMatch(steam, /idle_sticks/);
  assert.match(main, /\{ name: "macOS", state: "tested by the toolkit"/);
  assert.match(html, /<b>SteamOS<\/b>, also Steam on Windows \(tested on a Steam Deck from this page, Dec 2026\): Bluetooth mode 8BitDo Ultimate 2,/);   // modkit-47: named as the choice
  assert.match(html, /<b>macOS<\/b> \(tested by the toolkit's author, not here\)/);
  assert.match(html, /<b>Windows<\/b> \(expected; nobody has tried the Xbox mode on Windows yet\)/);
});

test("Finer and Unfiltered stick movement: ticking one unticks the other, as the core refuses both (1.4)", () => {
  assert.match(html, /value="stick_precision" checked>.*?Finer stick movement/s);
  assert.match(html, /value="stick_raw">.*?Unfiltered stick movement<small>[^<]*<\/small><em class="note">Instead of Finer stick movement\./s);
  assert.match(app, /const STICKS = \["stick_precision", "stick_raw"\];/);
  assert.match(app, /if \(x\.checked && STICKS\.includes\(x\.value\)\) tweakBoxes\(\)\.forEach\(\(o\) => \{ if \(o !== x && STICKS\.includes\(o\.value\)\) o\.checked = false; \}\);/);
});

test("presets use 1.4's Finer stick movement where Finer was, and say who tried it (modkit-36)", () => {
  const main = readFileSync(join(WEB, "main.js"), "utf8");
  const preset = (n) => main.match(new RegExp(`\\{ name: "${n}",[^\\n]*\\}`))[0];
  assert.match(preset("SteamOS"), /"stick_precision"/);
  assert.match(preset("macOS"), /"stick_precision"/);   // the toolkit's own choice, which has it since 1.4
  for (const n of ["SteamOS", "Windows", "macOS", "Android"]) assert.doesNotMatch(preset(n), /stick_raw/);
  assert.match(html, /Finer stick movement changed in 1\.4: its author tried the new one in the Xbox mode on a Mac, and it is in the SteamOS test above, with the Bluetooth mode 8BitDo Ultimate 2 on a Steam Deck; nobody has tried it with Steam \(SInput\) yet\./);
});

test("the footer leads owners to recovery, the FAQ, the changes and the issue forms", () => {
  const legal = html.match(/<p class="legal">.*?<\/p>/s)[0];
  for (const [text, url] of [["Recovery", "docs/recovery.md"], ["FAQ", "docs/faq.md"], ["Changes", "CHANGELOG.md"], ["Report a problem", "issues/new/choose"]]) {
    assert.match(legal, new RegExp(`href="https://github\.com/padok/8bit-modkit/[^"]*${url.replace(/\./g, "\.")}"[^>]*>${text}</a>`), text);
  }
  assert.match(legal, /Unofficial\. Not affiliated with or endorsed by 8BitDo/);
});

// ---- modkit-13: the Firmware tab as numbered cards; set-once values in Settings (card 3), the live ones in Tuning ----
const section = (id) => { const m = html.match(new RegExp(`<section class="cd[^"]*" id="${id}">.*?\n    </section>`, "s")); assert.ok(m, `no card ${id}`); return m[0]; };

test("the Firmware tab: 1 Back Up, 2 Tweaks, 3 Settings, 4 Review & Install, 5 Restore, in that order (Louis 2026-12-16)", () => {
  const tab = html.match(/<div id="tab-firmware".*?<div id="tab-settings"/s)[0];
  const cards = [...tab.matchAll(/<h2><span class="no">(\d)<\/span>([^<]+)/g)].map((m) => `${m[1]} ${m[2]}`);
  assert.deepEqual(cards, ["1 Back Up", "2 Tweaks", "3 Settings", "4 Review & Install", "5 Restore"]);
  assert.match(html, /<h4 id="help-restore">5\. Restore<\/h4>/);
});

test("Tweaks has on/off rows only; the name, Home hold and rumble choice are in Settings", () => {
  const tweaks = section("tweaks-card"), opts = section("options-card");
  assert.doesNotMatch(tweaks, /<select|<input type="text"|id="gname"|class="seg"/);
  assert.match(opts, /id="gname"/);
  assert.match(opts, /<input type="hidden" class="tname" data-for="home_hold" data-default="2\.5 s" placeholder="2\.5 s">/);
  // rumble is one choice: its two switches stay as the state the page sends, out of sight
  assert.match(tweaks, /<label class="tw" hidden><input type="checkbox" class="tweak" value="bt_rumble"/);
  assert.match(tweaks, /<label class="tw" hidden><input type="checkbox" class="tweak" value="bt_rumble_long"/);
  assert.match(opts, /No settings for the chosen tweaks\./);
});

test("Review & Install holds the base, the checks and both buttons; nothing of it is left in Tweaks", () => {
  const tweaks = section("tweaks-card"), review = section("review-card");
  for (const id of ["tweaks-opts", "tweaks-act", "patch-dry", "patch-write", "pre-backup", "review-list", "review-check"]) {
    assert.match(review, new RegExp(`id="${id}"`), id);
    assert.doesNotMatch(tweaks, new RegExp(`id="${id}"`), id);
  }
});

test("the live tab is called Tuning, and no text points to a Settings tab", () => {
  assert.match(html, /<button class="t" id="strip-settings"[^>]*>Tuning<\/button>/);
  assert.match(html, /<button type="button" data-help="settings">Tuning<\/button>/);
  assert.match(html, /<h4 id="help-settings">Tuning<\/h4>/);
  assert.doesNotMatch(html, /Settings tab/);
  assert.doesNotMatch(html, /in the box under the switch/);
});

test("the Settings card follows every render, and its script loads after the page's", () => {
  assert.match(app, /settingsRender\(\);\n  window\.modkitOptions\(\{ fw, busy: off, dongle: dongleOnly \}\);\n/);
  const main = readFileSync(join(WEB, "main.js"), "utf8");
  assert.match(main, /for \(const s of \["diagnostics\.js", "settings\.js", "app\.js"\]\) await load\(s\);\n[^]*?import\("\.\/options\.js"\)|await import\("\.\/options\.js"\)/);
});

// ---- modkit-17 (Louis 2026-12-17): with cable_360 the cable is an XUSB pad, not HID, so Tuning can't reach it ----
test("no preset and not the fresh page ticks the Xbox 360 cable mode; a name by cable goes by cable_name", () => {
  const main = readFileSync(join(WEB, "main.js"), "utf8");
  const presets = main.match(/const PRESETS = \[.*?\n\];/s)[0];
  assert.equal((presets.match(/\{ name: "/g) || []).length, 4);
  assert.doesNotMatch(presets, /cable_360/);
  assert.match(html, /<input type="checkbox" class="tweak" value="cable_360">/, "off on a fresh page");
});

// ---- modkit-31 (Louis 2026-12-24): Charge only in the test version, untested on hardware ----
test("Charge only: a switch off on a fresh page, in no preset, marked experimental, with help that says it's untested", () => {
  const tweaks = section("tweaks-card");
  assert.match(tweaks, /<label class="tw"><input type="checkbox" class="tweak" value="charge_only"><span class="sw"><\/span><span>Charge only when plugged in while off \(experimental\)<small>[^<]+<\/small><\/span><\/label>/);
  const presets = readFileSync(join(WEB, "main.js"), "utf8").match(/const PRESETS = \[.*?\n\];/s)[0];
  assert.doesNotMatch(presets, /charge_only/);
  const li = html.match(/<li><b>Charge only when plugged in while off \(experimental\)\.<\/b>[^<]*<\/li>/);
  assert.ok(li, "Charge only's help item");
  assert.match(li[0], /only charges/);
  assert.match(li[0], /Press Home/);
  assert.match(li[0], /pair button/);
  assert.match(li[0], /Steam Deck or its dock/);
  assert.match(li[0], /tried on one controller/);
  assert.match(li[0], /Home ring breathes while charging/);   // modkit-43: no connecting blink while only charging
  assert.doesNotMatch(tweaks, /value="charge_only">.*Not tried on a controller yet/);
  // modkit-44 (Louis 2026-12-30): every start with the cable in only charges until Home, whatever ran before
  assert.match(li[0], /every start with the cable in only charges until you press Home/);
  assert.doesNotMatch(li[0], /Plugging in a controller that is on changes nothing, and holding Home while plugging in starts it normally/);
  assert.match(li[0], /goes back to only charging/);
  assert.match(li[0], /red charging light/);
  assert.match(li[0], /left a sleeping Steam Deck asleep/);
});

test("Charge only brings the Home ring's code, as it needs (requires_group ring)", () => {
  assert.match(app, /const RING_CODE_USERS = \[[^\]]*"charge_only"[^\]]*\];/);
});

test("the Xbox 360 cable switch carries its warning, and Help says the same", async () => {
  const { CABLE_360_NOTE } = await import("../../web/options-model.js");
  assert.match(CABLE_360_NOTE, /Xbox 360 pad.*Tuning tab can't reach the controller by cable.*install again without this tweak/s);
  const row = html.match(/<label class="tw"><input type="checkbox" class="tweak" value="cable_360">.*?<\/label>\s*<p [^>]*>[^<]*<\/p>/s);
  assert.ok(row, "a note right after the switch");
  assert.match(row[0], /<p class="tweak-note" id="note-cable_360" role="note" hidden>/);
  assert.ok(row[0].includes(CABLE_360_NOTE), "the same words as the review");
  const help = html.match(/<li><b>Xbox 360 controller over cable\.<\/b>.*?<\/li>/s)[0];
  assert.ok(help.includes(CABLE_360_NOTE), "and in Help");
});

test("the Settings card shows the cable note while the switch is ticked, and the review lists it", () => {
  const opts = readFileSync(join(WEB, "options.js"), "utf8");
  assert.match(opts, /tweakNotes\(s\)/);
  assert.match(opts, /note-\$\{/);
});

test("every element app.js reaches by id is in the page (1.4.1's #cname-preview was not: reading a controller with tweaks stopped halfway)", () => {
  const ids = new Set([...app.matchAll(/\$\("([\w-]+)"\)/g)].map(([, id]) => id));
  assert.ok(ids.size > 50, "app.js's ids found");
  const never = ["update-version", "update-link"];   // the Mac app's update notice: our backend never reports an update
  assert.deepEqual([...ids].filter((id) => !never.includes(id) && !html.includes(`id="${id}"`)), []);
});
