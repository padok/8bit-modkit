// SPDX-License-Identifier: GPL-3.0-or-later
// One feature list for both controllers: what both can do has the same name and comes in the same order on the 2C's
// page (web/index.html, from tools/adapt_page.py) and on the Ultimate 2 Wireless's (web/u2w-model.js). What a
// controller can't do is left out. The "(experimental)" after a name says how far that tweak is on that controller.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { WEB } from "./env.js";
import { ROWS, RING, PRESETS, pickOf, selOf, tick, review } from "../../web/u2w-model.js";

const html = readFileSync(join(WEB, "index.html"), "utf8");
const SAME = { xbox: "bt_xbox", steam: "bt_sinput", multi: "multi_host", charge: "charge_only" };   // same goal, both controllers
const bare = (s) => s.replace(/\s*\(experimental\)$/, "");
const label2c = (key) => {
  const m = new RegExp(`value="${key}"[^>]*><span class="sw"></span><span>([^<]+)<small>`).exec(html);
  assert.ok(m, key);
  return m[1];
};

test("what both controllers do has the same name on both", () => {
  for (const r of ROWS) assert.equal(bare(r.title), bare(label2c(SAME[r.key])), r.key);
  assert.equal(label2c("bt_sinput"), "Steam over Bluetooth (experimental)");
  assert.equal(label2c("charge_only"), "Charge only when plugged in while off (experimental)");
});

test("the Elite has the Ultimate 2 Wireless's name, comes right after the Xbox mode, off, and goes with it (modkit-35)", async () => {
  const { XBOX } = await import("../../web/u2w-model.js");
  assert.equal(bare(label2c("bt_elite")), `${Object.fromEntries(XBOX).elite} over Bluetooth`);
  assert.match(label2c("bt_elite"), /\(experimental\)$/);
  const x = html.indexOf('value="bt_xbox"'), e = html.indexOf('value="bt_elite"'), s = html.indexOf('value="bt_sinput"');
  assert.ok(x > 0 && x < e && e < s);
  assert.doesNotMatch(html, /value="bt_elite" checked/);
  const app = readFileSync(join(WEB, "app.js"), "utf8");
  assert.match(app, /if \(!xbox\.checked\) rumble\.checked = elite\.checked = false;/);
  assert.match(app, /\(x === rumble \|\| x === elite\) && !xbox\.checked/);
});

test("and comes in the same order", () => {
  const at = ROWS.map((r) => html.indexOf(`value="${SAME[r.key]}"`));
  assert.ok(at.every((x) => x > 0));
  assert.deepEqual([...at].sort((a, b) => a - b), at);
});

test("the help says what it gives first, in the same style: a sentence, no command lines", () => {
  for (const r of ROWS) {
    assert.match(r.help, /^[A-Z][^]*\.$/, r.key);
    assert.doesNotMatch(r.help, /command line|--/, r.key);
  }
  assert.match(ROWS.find((r) => r.key === "steam").help, /Steam on Linux and the Steam Deck/);
  assert.match(html, /value="bt_sinput".*?Steam's SInput driver reads the controller over Bluetooth/s, "the 2C's help still names SInput");
});

test("the Home ring's steps use the 2C's words where they are the same level", () => {
  const words = Object.fromEntries(RING);
  assert.equal(words["100"], "Normal");
  assert.equal(words["25"], "25 %");
  assert.equal(words["0"], "Off");
  for (const w of ["Normal", "25 %", "Off"]) assert.match(html, new RegExp(`data-live="\\d+">${w}<`), w);
});

test("the Ultimate 2 Wireless's presets: only those that make sense, untested", () => {
  assert.deepEqual(PRESETS.map((p) => p.name), ["SteamOS", "Windows"]);
  assert.ok(PRESETS.every((p) => p.state === "untested"));
});

test("the pack's rows go together and carry the Steam fix; the Steam fix alone is the smallest change", () => {
  let s = selOf(null);
  assert.deepEqual(pickOf(s), { tweak: "steam_bt", choices: {}, name: "" });
  s = tick(s, "multi", true);
  assert.ok(s.xbox && s.multi && s.charge && s.steam);
  assert.deepEqual(pickOf(s), { tweak: "pack", choices: { xbox: "series", ring: "100" }, name: "" });
  assert.equal(tick(s, "steam", false).steam, true, "the pack has the Steam fix built in");
  s = tick(s, "xbox", false);
  assert.ok(!s.xbox && !s.multi && !s.charge && s.steam);
  assert.equal(pickOf(tick(s, "steam", false)), null);
  assert.deepEqual(selOf({ state: "build", tweak: "pack", choices: { xbox: "elite", ring: "25" } }).xboxAs, "elite");
  assert.deepEqual(review(tick(selOf(null), "xbox", true)).slice(-2), [["Xbox over Bluetooth as", "Xbox Series X|S"], ["Home ring", "Normal"]]);
});

test("the Ultimate 2 Wireless's name: alone, with a tweak, and kept from what the controller holds", () => {
  const none = tick(selOf(null), "steam", false);
  assert.deepEqual(pickOf({ ...none, name: "Deck Pad" }), { tweak: "", choices: {}, name: "Deck Pad" }, "a name alone");
  assert.deepEqual(pickOf({ ...none, name: "  " }), null, "blank is no name");
  assert.deepEqual(pickOf({ ...selOf(null), name: " Deck Pad " }), { tweak: "steam_bt", choices: {}, name: "Deck Pad" });
  assert.equal(selOf({ state: "build", tweak: "", choices: {}, name: "Deck Pad" }).name, "Deck Pad");
  assert.equal(selOf({ state: "build", tweak: "", choices: {}, name: "Deck Pad" }).steam, false, "a name alone ticks nothing");
  assert.equal(selOf({ state: "build", tweak: "pack", choices: {}, name: "Deck Pad" }).name, "Deck Pad");
  assert.deepEqual(review({ ...none, name: "Deck Pad" }), [["Name", "Deck Pad"]]);
});

test("the Ultimate 2 mode (modkit-42): one switch right after SInput, off, in plain words; one Bluetooth mode at a time", () => {
  assert.equal(label2c("bt_u2"), "8BitDo Ultimate 2 over Bluetooth", "not experimental since modkit-45");
  // modkit-47: the switch is hidden; the Bluetooth mode choice offers it as "8BitDo Ultimate 2" (btmode.test.js)
  const s = html.indexOf('value="bt_sinput"'), u = html.indexOf('value="bt_u2"'), r = html.indexOf('value="bt_rumble"');
  assert.ok(s > 0 && s < u && u < r);
  assert.doesNotMatch(html, /value="bt_u2" checked/);
  const help = /value="bt_u2".*?<small>(.*?)<\/small>/s.exec(html)[1];
  assert.match(help, /^For Steam and other SDL programs: /);
  assert.match(help, /Steam shows an 8BitDo Ultimate 2 and keeps each controller's own layout/);
  assert.match(help, /R4 P1, star P2, L4 P3, square P4/);
  assert.match(help, /the gyro Steam shows does nothing/);
  assert.match(help, /Pairing it again gives it a new id in Steam, so choose its layout again\./);
  assert.match(help, /For other games, the Xbox mode\./);
  assert.match(help, /[Uu]nofficial: not made or approved by 8BitDo\./);
  assert.match(help, /Tried on a Steam Deck with two controllers\.$/);
  assert.doesNotMatch(help, /Not tried on a controller yet/);
  assert.doesNotMatch(help, /command line|--/);
  const app = readFileSync(join(WEB, "app.js"), "utf8");
  assert.match(app, /const MODES = \["bt_xbox", "bt_sinput", "bt_u2"\];/);
  assert.match(app, /if \(MODES\.includes\(x\) && e\.target\.checked\) tweakBoxes\(\)\.forEach\(\(o\) => \{ if \(o !== e\.target && MODES\.includes\(o\.value\)\) o\.checked = false; \}\);/);
  assert.doesNotMatch(app, /bt_sinput: "bt_xbox"/, "not the two-mode pair any more");
  assert.match(app, /const ENDINGS = \{ bt_xbox: " \(X\/S\)", bt_sinput: " \(SInput\)", bt_u2: " \(U2\)", cable_360: " \(XUSB\)", cable_name: "" \};/);
  assert.match(app, /\.\.\.\(on\.includes\("bt_u2"\) \? \{ bt_u2: "" \} : \{\}\)/, "an emptied name puts the mode's own back, as SInput's");
});

test("the SteamOS / Steam preset ticks the Ultimate 2 mode, no other preset does (modkit-45)", async () => {
  const main = readFileSync(join(WEB, "main.js"), "utf8");
  assert.equal(main.match(/bt_u2/g).length, 1);
  assert.match(main, /\{ name: "SteamOS",[^\n]*"bt_u2"/);
});
