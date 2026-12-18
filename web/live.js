// SPDX-License-Identifier: GPL-3.0-or-later
// Tuning's Live View buttons (ours): every input's glyph beside the sticks and triggers, lit while it's pressed, from
// the same Gamepad API reads the sticks use (settings.js calls window.modkitLive with each one, null to clear).
import { BUTTONS, TRIGGERS, DPAD_GLYPH, pressedKeys } from "./live-buttons.js";

const LAYOUT = [[["lt", "lb", "l4"], ["dpad", "l3"]], [["select", "star", "home", "square", "start"]], [["r4", "rb", "rt"], ["r3", "face"]]];   // as held: left, middle, right
const ALL = Object.fromEntries([...BUTTONS, ...TRIGGERS].map((b) => [b.key, b]));
const FACE = ["y", "x", "b", "a"];

function glyph(file, key) {   // a glyph as a mask, so it takes the page's colours (CSSOM styles, allowed by the CSP)
  const i = document.createElement("i");
  i.style.setProperty("mask-image", `url("glyphs/${file}")`);
  i.style.setProperty("-webkit-mask-image", `url("glyphs/${file}")`);
  if (key) i.dataset.key = key;
  return i;
}

function item(key) {
  const box = document.createElement("span");
  if (key === "dpad") {
    box.className = "live-btn live-dpad";
    box.title = "D-pad";
    box.append(glyph(DPAD_GLYPH), ...BUTTONS.filter((b) => b.dpad).map((b) => glyph(b.glyph, b.key)));
    return box;
  }
  if (key === "face") {
    box.className = "live-face";
    box.append(...FACE.map(item));
    return box;
  }
  const b = ALL[key];
  box.className = "live-btn";
  box.title = b.paddle ? `${b.label}: SInput's ${b.paddle}` : b.label;
  box.append(glyph(b.glyph, key));
  if (b.paddle) { const s = document.createElement("small"); s.textContent = b.paddle; box.append(s); }
  return box;
}

const card = document.getElementById("live-card");
const grid = document.createElement("div"), note = document.createElement("p");
grid.className = "live-btns";
grid.setAttribute("role", "group");
grid.setAttribute("aria-label", "Buttons");
const row = (keys) => { const r = document.createElement("div"); r.append(...keys.map(item)); return r; };
grid.append(...LAYOUT.map((rows) => { const side = document.createElement("div"); side.append(...rows.map(row)); return side; }));
note.className = "res live-paddles";
note.textContent = "Star, square, L4 and R4 don't reach the browser: pressed, they light the buttons you mapped them to. P1 to P4 is what SInput mode sends for them over Bluetooth.";
card.append(grid, note);
const lit = [...grid.querySelectorAll("[data-key]")];

window.modkitLive = (e) => {
  const on = new Set(e ? pressedKeys(e.pressed || []) : []);
  lit.forEach((i) => i.classList.toggle("on", on.has(i.dataset.key)));
};
