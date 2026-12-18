// SPDX-License-Identifier: GPL-3.0-or-later
// Tuning's Live View buttons (web/live-buttons.js, web/live.js): each input's glyph by the 2C button word's bit, the
// browser's Gamepad API buttons on the same bits, and the glyphs shipped in web/glyphs/ (Kenney's Input Prompts, CC0).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { WEB } from "./env.js";
import { BUTTONS, TRIGGERS, GAMEPAD_BIT, wordKeys, pressedKeys, glyphFiles } from "../../web/live-buttons.js";

const read = (p) => readFileSync(join(WEB, p), "utf8");

test("every button of the 2C button word has its glyph, on the toolkit's bits", () => {
  const want = { 0: "start", 1: "l3", 2: "r3", 3: "select", 4: "x", 5: "y", 6: "right", 7: "left", 8: "down", 9: "up",
    10: "lb", 11: "rb", 12: "b", 13: "a", 16: "star", 17: "home", 25: "r4", 26: "l4", 27: "square" };
  assert.deepEqual(Object.fromEntries(BUTTONS.map((b) => [b.bit, b.key])), want);
  assert.equal(new Set(BUTTONS.map((b) => b.key)).size, BUTTONS.length);
  for (const b of [...BUTTONS, ...TRIGGERS]) assert.ok(b.glyph && b.label, b.key);
});

test("a button word lights the buttons it holds", () => {
  assert.deepEqual(wordKeys(0), []);
  assert.deepEqual(new Set(wordKeys((1 << 13) | (1 << 16))), new Set(["a", "star"]));
  assert.deepEqual(new Set(wordKeys((1 << 25) | (1 << 26) | (1 << 27) | (1 << 17))), new Set(["r4", "l4", "square", "home"]));
  assert.deepEqual(new Set(wordKeys(0x0e033fff)), new Set(BUTTONS.map((b) => b.key)));   // every button at once
  assert.deepEqual(wordKeys(0x80000000), []);   // the top bit is no button and doesn't turn the word negative
  assert.deepEqual(wordKeys(1 << 14), []);   // bits with no button: nothing
});

test("the paddles say what SInput sends for them: R4 P1, star P2, L4 P3, square P4", () => {
  const paddle = Object.fromEntries(BUTTONS.filter((b) => b.paddle).map((b) => [b.key, b.paddle]));
  assert.deepEqual(paddle, { r4: "P1", star: "P2", l4: "P3", square: "P4" });
});

test("each button the Gamepad API reports lands on its 2C bit; the triggers by their own glyphs", () => {
  const names = JSON.parse(read("gamepad.js").match(/^const BUTTONS = (\[[^\]]*\]);/m)[1]);
  for (const n of names) assert.ok(n in GAMEPAD_BIT || TRIGGERS.some((t) => t.gamepad === n), `${n} has no glyph`);
  const key = (n) => BUTTONS.find((b) => b.bit === GAMEPAD_BIT[n]).key;
  assert.equal(key("A"), "a"); assert.equal(key("View"), "select"); assert.equal(key("Menu"), "start");
  assert.equal(key("Up"), "up"); assert.equal(key("Right"), "right"); assert.equal(key("L3"), "l3"); assert.equal(key("Home"), "home");
  assert.deepEqual(new Set(pressedKeys(["A", "LT", "Menu", "Down"])), new Set(["a", "lt", "start", "down"]));
  assert.deepEqual(pressedKeys(["Paddle 9"]), []);   // a name it doesn't know: nothing
  // the standard mapping has no star, square, L4 or R4: the page says so rather than show them dead
  for (const k of ["star", "square", "l4", "r4"]) assert.ok(!Object.values(GAMEPAD_BIT).includes(BUTTONS.find((b) => b.key === k).bit));
});

test("web/glyphs holds exactly the glyphs used, each with its SPDX line and nothing that loads from elsewhere", () => {
  const shipped = readdirSync(join(WEB, "glyphs")).filter((f) => f.endsWith(".svg")).sort();
  assert.deepEqual(shipped, [...glyphFiles()].sort());
  for (const f of shipped) {
    const svg = read(join("glyphs", f));
    assert.match(svg, /SPDX-License-Identifier: (CC0-1\.0|GPL-3\.0-or-later)/, f);
    assert.doesNotMatch(svg, /<script|<image|<use|href=|<foreignObject|@import|url\(/i, f);
    for (const c of svg.match(/<!--[\s\S]*?-->/g)) assert.ok(!c.slice(4, -3).includes("--"), `${f}: "--" in a comment, the browser won't draw it`);
    assert.match(svg, /<svg width="64" height="64" viewBox="0 0 64 64" /, `${f}: a viewBox, so the mask scales`);
    assert.equal(svg.match(/https?:\/\/[^"'\s]+/g).filter((u) => !u.startsWith("http://www.w3.org/")).length, 0, f);
  }
  const licence = read("glyphs/LICENSE-kenney.txt");
  assert.match(licence, /Creative Commons Zero, CC0/);
  assert.match(licence, /Input Prompts/);
});

test("the page wires it: Live View calls the buttons, the Credits and README name Kenney", () => {
  assert.match(read("settings.js"), /window\.modkitLive\(e\)/);
  assert.match(read("main.js"), /import "\.\/live\.js";/);
  assert.match(read("index.html"), /Input Prompts<\/a><\/b> by Kenney[^<]*CC0/);
  assert.match(readFileSync(join(WEB, "..", "README.md"), "utf8"), /Input Prompts by Kenney \(www\.kenney\.nl\), CC0/);
});
