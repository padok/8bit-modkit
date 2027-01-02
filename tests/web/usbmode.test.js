// SPDX-License-Identifier: GPL-3.0-or-later
// One "USB mode" choice, 8BitDo's own or Xbox 360, in place of the switch Xbox 360 controller over cable (Louis
// 2027-01-02). Page only: it ticks the same recipe key. Pure functions and the page's text; no controller needed.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { WEB } from "./env.js";
import { BT_MODES, USB_MODES, usbModeOf, usbModeKeys, usbTitle, usbChip, usbChange, btTitles, optionGroups, CABLE_360_NOTE, tweakNotes } from "../../web/options-model.js";

const html = readFileSync(join(WEB, "index.html"), "utf8");
const fw = (recipes) => ({ known: true, recipes, names: {} });

test("two choices, 8BitDo's own first and named as in the Bluetooth mode; the limit is said before choosing", () => {
  assert.deepEqual(USB_MODES.map((m) => m.label), ["8BitDo's own", "Xbox 360"]);
  assert.ok(BT_MODES.some((m) => m.label === USB_MODES[0].label));
  assert.match(USB_MODES[0].who, /Tuning tab works by cable/);
  assert.match(USB_MODES[1].who, /Tuning tab can't reach it by cable.*install again with 8BitDo's own/);
});

test("each choice is exactly the old switch on or off, and any reading names one", () => {
  assert.deepEqual(usbModeKeys("x360"), { cable_360: true });
  assert.deepEqual(usbModeKeys("stock"), { cable_360: false });
  const all = JSON.parse(readFileSync(join(WEB, "..", "catalog", "u2c.json"), "utf8")).recipes.map((r) => r.key);
  for (const k of all) assert.equal(usbModeOf([k]), k === "cable_360" ? "x360" : "stock", k);
  assert.equal(usbModeOf([]), "stock");
  for (const m of USB_MODES) assert.equal(usbModeOf(Object.entries(usbModeKeys(m.value)).filter(([, v]) => v).map(([k]) => k)), m.value);
  assert.deepEqual(USB_MODES.map((m) => m.keys), [[], ["cable_360"]]);
});

test("the read firmware, the Settings group and the review name the choice, not the switch", () => {
  assert.equal(usbTitle("x360"), "USB mode: Xbox 360");
  assert.deepEqual(btTitles(["bt_u2", "cable_360", "settings"], (k) => k).map((t) => t.title), ["Bluetooth mode: 8BitDo Ultimate 2", "USB mode: Xbox 360", "settings"]);
  assert.deepEqual(usbChip(["cable_360"]), { key: "cable_360", title: "USB mode: Xbox 360", on: true });
  assert.deepEqual(usbChip([]), { key: "cable_360", title: "USB mode", on: false });
  const g = optionGroups({ dongle: false, on: ["cable_360"], recipes: [], titles: {}, name: "", slots: [], fw: null, hold: "" }).find((x) => x.key === "cable_360");
  assert.equal(g.title, "USB mode: Xbox 360");
  assert.deepEqual(usbChange({ dongle: false, on: ["cable_360"], fw: fw([]) }), { what: "USB mode", from: "8BitDo's own", to: "Xbox 360" });
  assert.deepEqual(usbChange({ dongle: false, on: [], fw: fw(["cable_360"]) }), { what: "USB mode", from: "Xbox 360", to: "8BitDo's own" });
  assert.deepEqual(usbChange({ dongle: false, on: ["cable_360"], fw: null }), { what: "USB mode", from: null, to: "Xbox 360" });
  assert.equal(usbChange({ dongle: false, on: [], fw: null }), null);
  assert.equal(usbChange({ dongle: false, on: ["cable_360"], fw: fw(["cable_360"]) }), null);
  assert.equal(usbChange({ dongle: true, on: ["dongle_360"], fw: null }), null);
});

test("the choice is where the switch was, which stays hidden and off; Help and the review say the limit", () => {
  assert.match(html, /<div class="btmode" id="usb-mode"><\/div>\s*<label class="tw" hidden><input type="checkbox" class="tweak" value="cable_360">/);
  assert.doesNotMatch(html, /note-cable_360/);
  assert.match(CABLE_360_NOTE, /Xbox 360 pad.*Tuning tab can't reach the controller by cable.*install again with the USB mode 8BitDo's own/s);
  assert.deepEqual(tweakNotes({ dongle: false, on: ["cable_360"] }).map((n) => n.text), [CABLE_360_NOTE]);
  const help = html.match(/<li><b>USB mode\.<\/b>(.*?)<\/li>\n/s)[1];
  for (const m of USB_MODES) assert.ok(help.includes(`<li><b>${m.label}</b>. ${m.who}</li>`), m.value);
  assert.ok(html.match(/<li><b>USB mode: Xbox 360\.<\/b>.*?<\/li>/s)[0].includes(CABLE_360_NOTE));
  assert.match(readFileSync(join(WEB, "..", "tools", "adapt_page.py"), "utf8"), /sys\.exit\("USB_MODES not found in web\/options-model\.js"\)/);
});
