// SPDX-License-Identifier: GPL-3.0-or-later
// Phone layout (Louis 2026-12-18): the hero's Connect… / Read Again and the status badge must wrap on a narrow screen,
// not push past the card or the viewport. No DOM in node, so these read the CSS rules (found by headless Chrome at 360 px).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { WEB } from "./env.js";

const css = readFileSync(join(WEB, "modkit.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const rule = (sel) => [...css.matchAll(/(?<=^|\})\s*([^{}@]+)\{([^}]*)\}/g)].filter((m) => m[1].split(",").map((s) => s.trim()).includes(sel)).map((m) => m[2]).join(";");

test("the hero's header row wraps, and its text may shrink, so the buttons drop below it", () => {
  assert.match(rule(".hhead"), /flex-wrap:\s*wrap/);
  assert.match(rule(".hhead>div"), /min-width:\s*0/);
});

test("the Connect… / Read Again buttons wrap among themselves and have no fixed width", () => {
  const r = rule(".hbtns");
  assert.match(r, /flex-wrap:\s*wrap/);
  assert.doesNotMatch(r, /(?<!max-)(?<!-)(min-)?width:\s*\d/);
});

test("the tab strip wraps its connection badge below the tabs on a phone", () => {
  assert.match(css, /@media \(max-width:560px\)\{[^@]*\.strip\{[^}]*flex-wrap:\s*wrap/);
});

test("with reduced motion asked for, the busy dot doesn't pulse and the switches don't slide (audit modkit-46)", () => {
  const m = /@media \(prefers-reduced-motion:reduce\)\{([^@]*)\}\s*(?:\/|$|\n)/.exec(css);
  assert.ok(m, "a reduced-motion block");
  assert.match(m[1], /\.dock\.run \.st i\{[^}]*animation:\s*none/);
  assert.match(m[1], /\.sw,\s*\.sw::after\{[^}]*transition:\s*none/);
});

test("the Save to Disk reminder is a bar of its own above the status bar, so it covers neither the footer links nor the page (audit F8)", () => {
  const r = rule(".reminders");
  assert.doesNotMatch(r, /position:\s*(fixed|absolute|sticky)/, "not laid over the page");
  assert.match(r, /flex:\s*none/, "a row of the page's column, as the footer and the status bar");
  assert.match(r, /max-height:\s*\d+vh/, "and on a phone it can't take the whole screen");
  // on a phone the status bar's message goes under the status, full width, instead of a narrow column half the screen high
  assert.match(css, /@media \(max-width:560px\)\{[^@]*\.dock \.row\{[^}]*flex-wrap:\s*wrap/);
  assert.match(css, /@media \(max-width:560px\)\{[^@]*\.dock \.msg\{[^}]*flex:\s*1 1 100%/);
  const html = readFileSync(join(WEB, "index.html"), "utf8");
  assert.ok(html.indexOf('class="legal"') < html.indexOf('id="reminders"') && html.indexOf('id="reminders"') < html.indexOf('id="dock"'), "between the footer and the status bar");
});

test("the Bluetooth mode choice spans the switch grid, and its focus shows (modkit-47)", () => {
  assert.match(rule(".btmode"), /grid-column:\s*1\s*\/\s*-1/);
  assert.match(rule(".btm-o:has(input:focus-visible)"), /outline:/);
});
