// SPDX-License-Identifier: GPL-3.0-or-later
// Tuning's Live View buttons (ours): each input of the 2C by its bit in the controller's button word (as the toolkit's
// firmware-src/test_sinput.py names them), its glyph in web/glyphs/ (Kenney's Input Prompts, CC0, and two of ours), and
// the buttons the browser's Gamepad API reports (gamepad.js) on those bits.

// by bit; paddle: what SInput sends for it, as Steam numbers the paddles
export const BUTTONS = [
  { bit: 13, key: "a", label: "A", glyph: "a.svg" },
  { bit: 12, key: "b", label: "B", glyph: "b.svg" },
  { bit: 4, key: "x", label: "X", glyph: "x.svg" },
  { bit: 5, key: "y", label: "Y", glyph: "y.svg" },
  { bit: 9, key: "up", label: "D-pad up", glyph: "dpad-up.svg", dpad: true },
  { bit: 8, key: "down", label: "D-pad down", glyph: "dpad-down.svg", dpad: true },
  { bit: 7, key: "left", label: "D-pad left", glyph: "dpad-left.svg", dpad: true },
  { bit: 6, key: "right", label: "D-pad right", glyph: "dpad-right.svg", dpad: true },
  { bit: 10, key: "lb", label: "LB", glyph: "lb.svg" },
  { bit: 11, key: "rb", label: "RB", glyph: "rb.svg" },
  { bit: 1, key: "l3", label: "Left stick press", glyph: "l3.svg" },
  { bit: 2, key: "r3", label: "Right stick press", glyph: "r3.svg" },
  { bit: 3, key: "select", label: "− (Select)", glyph: "select.svg" },
  { bit: 0, key: "start", label: "+ (Start)", glyph: "start.svg" },
  { bit: 17, key: "home", label: "Home", glyph: "home.svg" },
  { bit: 16, key: "star", label: "Star", glyph: "star.svg", paddle: "P2" },
  { bit: 27, key: "square", label: "Square", glyph: "square.svg", paddle: "P4" },
  { bit: 26, key: "l4", label: "L4", glyph: "l4.svg", paddle: "P3" },
  { bit: 25, key: "r4", label: "R4", glyph: "r4.svg", paddle: "P1" },
];

// the triggers are no bits of the word: they light from the Gamepad API's own press
export const TRIGGERS = [
  { key: "lt", label: "LT", glyph: "lt.svg", gamepad: "LT" },
  { key: "rt", label: "RT", glyph: "rt.svg", gamepad: "RT" },
];

export const DPAD_GLYPH = "dpad.svg";   // the cross the four directions light on

// the standard mapping's buttons (gamepad.js names them) on the 2C's bits; it has no star, square, L4 or R4
export const GAMEPAD_BIT = { A: 13, B: 12, X: 4, Y: 5, LB: 10, RB: 11, View: 3, Menu: 0, L3: 1, R3: 2, Up: 9, Down: 8, Left: 7, Right: 6, Home: 17 };

export const wordKeys = (word) => BUTTONS.filter((b) => ((word >>> b.bit) & 1) === 1).map((b) => b.key);

export function pressedKeys(names) {   // the Gamepad API's pressed names, as glyph keys
  const word = names.reduce((w, n) => (n in GAMEPAD_BIT ? w | (1 << GAMEPAD_BIT[n]) : w), 0);
  return [...wordKeys(word), ...TRIGGERS.filter((t) => names.includes(t.gamepad)).map((t) => t.key)];
}

export const glyphFiles = () => new Set([...BUTTONS, ...TRIGGERS].map((b) => b.glyph).concat(DPAD_GLYPH));
