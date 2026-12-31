// SPDX-License-Identifier: GPL-3.0-or-later
// The Settings card of the Firmware tab (web/options-model.js): the values baked in at install, grouped under the ticked
// tweaks, each with what is installed and what the install will write. Pure functions, no controller needed.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { WEB } from "./env.js";
import { HOLD_TIMES, parseHold, holdText, holdShown, RUMBLE, rumbleOf, rumbleKeys, PADDLES, paddlesOf, paddlesKeys, optionGroups, reviewChanges, sentName, typedStays, tweakNotes, PAIR_NOTE } from "../../web/options-model.js";

const TITLES = { bt_xbox: "Xbox Series X|S controller over Bluetooth", bt_sinput: "Steam over Bluetooth (experimental)",
  cable_360: "Xbox 360 controller over cable", home_hold: "Home hold time", settings: "Controller settings",
  dongle_360: "Xbox 360 controller over 2.4 GHz", dongle_dinput: "D-input mode with B + Home" };
const SUFFIX = { bt_xbox: " (X/S)", bt_sinput: " (SInput)", cable_360: " (XUSB)", cable_name: "", dongle_360: " (2.4G)", dongle_dinput: " (D-input)" };
const DEFAULT = { bt_xbox: "8BitDo Ultimate 2C (X/S)", bt_sinput: "8BitDo Ultimate 2C (SInput)", cable_360: "8BitDo Ultimate 2C Wireless Controller",
  cable_name: "8BitDo Ultimate 2C Wireless Controller", dongle_360: "8BitDo Ultimate 2C Wireless Controller", dongle_dinput: "8BitDo Ultimate 2C Wireless Controller" };
// as core.name_preview(name).slots gives them
const slots = (name) => Object.keys(SUFFIX).map((key) => ({ key, text: name ? name + SUFFIX[key] : DEFAULT[key], fits: true, short: null }));
const fwWith = (recipes, held = {}) => ({ known: true, recipes,
  names: Object.fromEntries([...Object.keys(SUFFIX).filter((k) => !k.startsWith("dongle")), "home_hold"].map((k) => [k, { default: k === "home_hold" ? "2.5 s" : DEFAULT[k], held: held[k] ?? null }])) });
// the catalog's rules decide what sits under the Bluetooth mode (modkit-47)
const RECIPES = JSON.parse(readFileSync(join(WEB, "..", "catalog", "u2c.json"), "utf8")).recipes.map(({ key, requires, name }) => ({ key, requires, name }));
const groups = (over) => optionGroups({ dongle: false, on: [], titles: TITLES, recipes: RECIPES, name: "", slots: slots(""), fw: null, hold: "", ...over });
const keysOf = (gs) => gs.map((g) => g.key);
const row = (gs, key, kind) => gs.find((g) => g.key === key).rows.find((r) => r.kind === kind);

test("Home hold: the time and the restart are one value, as the core reads it (home_hold_byte)", () => {
  assert.deepEqual(HOLD_TIMES, ["1.5 s", "2.0 s", "2.5 s", "3.0 s", "4.0 s", "5.0 s", "6.0 s"]);
  assert.deepEqual(parseHold(""), { time: "2.5 s", restart: false });
  assert.deepEqual(parseHold("6.0 s, restart"), { time: "6.0 s", restart: true });
  assert.deepEqual(parseHold("4.5 s"), { time: "4.5 s", restart: false }, "a time chosen elsewhere, as by the command line, is kept");
  assert.equal(holdText({ time: "2.5 s", restart: false }), "", "stock sends nothing");
  assert.equal(holdText({ time: "2.5 s", restart: true }), "2.5 s, restart");
  assert.equal(holdText({ time: "6.0 s", restart: false }), "6.0 s");
  assert.equal(holdShown(""), "2.5 s, as stock");
  assert.equal(holdShown("6.0 s, restart"), "6.0 s, restarts on other input");
});

test("Rumble over Bluetooth is one choice: Off, On, On with long effects (bt_rumble, bt_rumble_long)", () => {
  assert.deepEqual(RUMBLE.map((r) => r.label), ["Off", "On", "On, long effects too"]);
  assert.equal(rumbleOf(["bt_xbox"]), "off");
  assert.equal(rumbleOf(["bt_xbox", "bt_rumble"]), "on");
  assert.equal(rumbleOf(["bt_xbox", "bt_rumble", "bt_rumble_long"]), "long");
  assert.deepEqual(rumbleKeys("off"), { bt_rumble: false, bt_rumble_long: false });
  assert.deepEqual(rumbleKeys("on"), { bt_rumble: true, bt_rumble_long: false });
  assert.deepEqual(rumbleKeys("long"), { bt_rumble: true, bt_rumble_long: true });
});

test("no tweaks: nothing to set, and the card says so", () => {
  const gs = groups({});
  assert.deepEqual(gs, []);
  assert.equal(optionGroups.empty, "No settings for the chosen tweaks.");
});

test("each option shows only under its ticked tweak, in the order of the tweaks", () => {
  assert.deepEqual(keysOf(groups({ on: ["dim_leds"] })), []);
  assert.deepEqual(keysOf(groups({ on: ["bt_xbox", "bt_rumble", "cable_360", "settings", "home_hold"] })), ["bt_xbox", "cable_360", "home_hold", "settings"]);
  assert.deepEqual(keysOf(groups({ on: ["bt_sinput", "cable_360", "settings", "home_hold"] })), ["bt_sinput", "cable_360", "home_hold", "settings"]);
  assert.deepEqual(keysOf(groups({ on: ["bt_xbox"] })), ["bt_xbox"]);
  const gs = groups({ on: ["bt_xbox", "home_hold", "settings"] });
  assert.equal(gs[0].title, "Bluetooth mode: Xbox");   // modkit-47: the group is the Bluetooth mode
  assert.deepEqual(gs[0].rows.map((r) => r.kind), ["name", "rumble"]);
  assert.deepEqual(gs.find((g) => g.key === "home_hold").rows.map((r) => r.kind), ["hold"]);
  assert.deepEqual(gs.find((g) => g.key === "settings").rows, [{ kind: "info", text: "Fine-tuning is in the Tuning tab, by cable, without reinstalling." }]);
  assert.deepEqual(groups({ on: ["bt_sinput"] })[0].rows.filter((r) => r.kind === "info").map((r) => r.text),
    ["Rumble: built in, at the vibration strength set in the Tuning tab.", "Paddles: R4 P1, star P2, L4 P3, square P4. Over Bluetooth star and square then set no turbo and map nothing."]);
});

test("names: each named slot shows the one name with its mode's ending; by cable without Xbox 360 the name-only slot", () => {
  const gs = groups({ on: ["bt_sinput", "cable_360"], name: "Louis's 2C", slots: slots("Louis's 2C") });
  assert.equal(row(gs, "bt_sinput", "name").label, "Bluetooth name");
  assert.equal(row(gs, "bt_sinput", "name").next, "Louis's 2C (SInput)");
  assert.equal(row(gs, "cable_360", "name").label, "Cable name");
  assert.equal(row(gs, "cable_360", "name").next, "Louis's 2C (XUSB)");
  // no Xbox 360 tweak: with a name, the backend adds cable_name, so it shows too
  assert.deepEqual(keysOf(groups({ on: ["bt_sinput"], name: "Pad", slots: slots("Pad") })), ["bt_sinput", "cable_name"]);
  assert.equal(row(groups({ on: ["bt_sinput"], name: "Pad", slots: slots("Pad") }), "cable_name", "name").next, "Pad");
  assert.deepEqual(keysOf(groups({ on: ["bt_sinput"] })), ["bt_sinput"], "without a name, nothing by cable");
  // a name over cable installed before: the field emptied puts 8BitDo's back there too (the backend sends "", as the
  // toolkit, modkit-31), and the review says so
  const kept = groups({ on: ["bt_sinput"], fw: fwWith(["bt_sinput", "cable_name"], { cable_name: "Old" }) });
  assert.deepEqual(keysOf(kept), ["bt_sinput", "cable_name"]);
  assert.equal(row(kept, "cable_name", "name").next, DEFAULT.cable_name);
  assert.equal(row(kept, "cable_name", "name").changed, true);
});

test("installed and new: read from the firmware, compared, and listed for the review", () => {
  const fw = fwWith(["bt_xbox", "bt_rumble", "cable_360", "settings", "home_hold", "ring_normal"], { bt_xbox: "Pad (X/S)", home_hold: "6.0 s, restart" });
  const same = groups({ on: ["bt_xbox", "bt_rumble", "cable_360", "settings", "home_hold"], name: "Pad", slots: slots("Pad"), fw, hold: "6.0 s, restart" });
  assert.equal(row(same, "bt_xbox", "name").installed, "Pad (X/S)");
  assert.equal(row(same, "bt_xbox", "rumble").installed, "on");
  assert.equal(row(same, "bt_xbox", "rumble").installedText, "On");
  assert.equal(row(same, "home_hold", "hold").installedText, "6.0 s, restarts on other input");
  assert.equal(row(same, "cable_360", "name").installed, DEFAULT.cable_360, "no name held: 8BitDo's");
  assert.deepEqual(reviewChanges(same).map((c) => c.what), ["Cable name"], "only the cable name changes: 8BitDo's becomes Pad (XUSB)");

  const next = groups({ on: ["bt_xbox", "bt_rumble", "bt_rumble_long", "cable_360", "settings", "home_hold"], name: "Pad", slots: slots("Pad"), fw, hold: "" });
  assert.deepEqual(reviewChanges(next).map((c) => [c.what, c.from, c.to]), [
    ["Rumble over Bluetooth", "On", "On, long effects too"],
    ["Cable name", `“${DEFAULT.cable_360}”`, "“Pad (XUSB)”"],
    ["Home hold time", "6.0 s, restarts on other input", "2.5 s, as stock"],
  ]);
  // a tweak not installed yet
  const fresh = groups({ on: ["bt_sinput"], fw: fwWith(["bt_xbox"]) });
  assert.equal(row(fresh, "bt_sinput", "name").installed, false);
  assert.equal(row(fresh, "bt_sinput", "name").installedText, "Not installed");
  // nothing read: unknown, every value is new
  const none = groups({ on: ["home_hold"] });
  assert.equal(row(none, "home_hold", "hold").installed, null);
  assert.equal(row(none, "home_hold", "hold").installedText, "Not read");
  assert.equal(row(none, "home_hold", "hold").changed, true);
  // the review then names only the new value: there's nothing to compare it with
  assert.deepEqual(reviewChanges(groups({ on: ["home_hold"], hold: "4.0 s" })), [{ what: "Home hold time", from: null, to: "4.0 s" }]);
});

test("the dongle: its two names, installed from what the dongle holds", () => {
  const fw = { device: "dongle", known: true, tweaks: [{ key: "dongle_360", on: true }, { key: "dongle_dinput", on: false }],
    names: { dongle_360: { default: DEFAULT.dongle_360, held: "Pad (2.4G)" }, dongle_dinput: { default: DEFAULT.dongle_dinput, held: null } } };
  const gs = groups({ dongle: true, on: ["dongle_360", "dongle_dinput"], name: "Pad", slots: slots("Pad"), fw, titles: TITLES });
  assert.deepEqual(keysOf(gs), ["dongle_360", "dongle_dinput"]);
  assert.equal(row(gs, "dongle_360", "name").label, "Dongle name");
  assert.equal(row(gs, "dongle_360", "name").changed, false);
  assert.equal(row(gs, "dongle_dinput", "name").next, "Pad (D-input)");
  assert.equal(row(gs, "dongle_dinput", "name").installedText, "Not installed");
  assert.deepEqual(keysOf(groups({ dongle: true, on: ["bt_xbox"] })), [], "the controller's tweaks don't show for the dongle");
});

test("ticking the Xbox 360 cable mode brings its note; the dongle and other tweaks have none (modkit-17)", async () => {
  const { tweakNotes, CABLE_360_NOTE } = await import("../../web/options-model.js");
  assert.deepEqual(tweakNotes({ dongle: false, on: ["bt_xbox", "cable_360"] }), [{ key: "cable_360", text: CABLE_360_NOTE }]);
  assert.deepEqual(tweakNotes({ dongle: false, on: ["bt_xbox", "settings"] }), []);
  assert.deepEqual(tweakNotes({ dongle: true, on: ["dongle_360"] }), []);
});

test("names chosen per mode (1.3.1, or one mode before one name) stay until a name is typed (toolkit 22f4c49, modkit-31)", () => {
  const fw = fwWith(["bt_xbox", "cable_360", "ring_normal"], { bt_xbox: "Couch", cable_360: "Desk (XUSB)" });
  const kept = groups({ on: ["bt_xbox", "cable_360"], fw, keepNames: true });
  assert.equal(row(kept, "bt_xbox", "name").next, "Couch");
  assert.equal(row(kept, "cable_360", "name").next, "Desk (XUSB)");
  assert.deepEqual(reviewChanges(kept), [], "nothing renamed");
  assert.equal(sentName({ value: "", typed: false, perMode: true }), undefined, "no one name sent: the core keeps each");
  assert.equal(sentName({ value: "", typed: true, perMode: true }), "", "emptied by hand: 8BitDo's names");
  assert.equal(sentName({ value: " Pad ", typed: true, perMode: true }), "Pad");
  assert.equal(sentName({ value: "Pad", typed: false, perMode: false }), "Pad");
});

test("a name typed for the controller doesn't go to the dongle, nor the dongle's to the controller (toolkit 22f4c49)", () => {
  assert.equal(typedStays(true, "controller", { device: "controller" }), true);
  assert.equal(typedStays(true, "controller", { device: "dongle" }), false, "another device: its own name fills the field");
  assert.equal(typedStays(true, "dongle", { device: "controller" }), false);
  assert.equal(typedStays(false, "controller", { device: "controller" }), false);
});

test("the Ultimate 2 mode (modkit-42) has its own group: its Bluetooth name, then rumble and paddles as SInput's", () => {
  const u2slots = [...slots("Pad"), { key: "bt_u2", text: "Pad (U2)", fits: true, short: null }];
  const gs = groups({ on: ["bt_u2", "cable_360", "settings"], titles: { ...TITLES, bt_u2: "8BitDo Ultimate 2 over Bluetooth" }, name: "Pad", slots: u2slots });
  assert.deepEqual(keysOf(gs), ["bt_u2", "cable_360", "settings"]);
  assert.equal(gs[0].title, "Bluetooth mode: 8BitDo Ultimate 2");
  assert.deepEqual(gs[0].rows.map((r) => r.kind), ["name", "info", "paddles", "info"]);
  assert.equal(row(gs, "bt_u2", "name").label, "Bluetooth name");
  assert.equal(row(gs, "bt_u2", "name").next, "Pad (U2)");
  assert.deepEqual(gs[0].rows.filter((r) => r.kind === "info").map((r) => r.text),
    ["Rumble: built in, at the vibration strength set in the Tuning tab.", "Paddles: R4 P1, star P2, L4 P3, square P4. Over Bluetooth star and square then set no turbo and map nothing."]);
});

test("Star and square as paddles (modkit-45): one choice under each mode with paddles, On unless the mode's _jobs option is ticked", () => {
  assert.deepEqual(PADDLES.map((p) => p.label), ["On", "Off"]);
  assert.equal(paddlesOf(["bt_u2"]), "on");
  assert.equal(paddlesOf(["bt_u2", "bt_u2_jobs"]), "off");
  assert.deepEqual(paddlesKeys("off", ["bt_u2", "settings"]), { bt_sinput_jobs: false, bt_u2_jobs: true, bt_elite_jobs: false });
  assert.deepEqual(paddlesKeys("off", ["bt_xbox", "bt_elite"]), { bt_sinput_jobs: false, bt_u2_jobs: false, bt_elite_jobs: true });
  assert.deepEqual(paddlesKeys("on", ["bt_sinput", "bt_sinput_jobs"]), { bt_sinput_jobs: false, bt_u2_jobs: false, bt_elite_jobs: false });
  for (const [mode, on] of [["bt_u2", ["bt_u2"]], ["bt_sinput", ["bt_sinput"]], ["bt_xbox", ["bt_xbox", "bt_elite"]]]) {
    const r = row(groups({ on }), mode, "paddles");
    assert.equal(r.label, "Star and square as paddles");
    assert.equal(r.next, "on", `${mode}: on by default`);
    assert.equal(row(groups({ on: [...on, `${on.at(-1)}_jobs`] }), mode, "paddles").next, "off");
  }
  assert.equal(row(groups({ on: ["bt_xbox"] }), "bt_xbox", "paddles"), undefined, "the Xbox mode without the Elite has no paddles");
  assert.equal(row(groups({ on: ["cable_360"] }), "cable_360", "paddles"), undefined);
});

test("Star and square as paddles: read back on or off; firmware without the option reads as on (installs from 0.1.0-0.1.3)", () => {
  const on = row(groups({ on: ["bt_u2"], fw: fwWith(["bt_u2"]) }), "bt_u2", "paddles");
  assert.deepEqual([on.installed, on.next, on.changed], ["on", "on", false]);
  const off = row(groups({ on: ["bt_u2"], fw: fwWith(["bt_u2", "bt_u2_jobs"]) }), "bt_u2", "paddles");
  assert.deepEqual([off.installed, off.next, off.changed, off.installedText, off.nextText], ["off", "on", true, "Off", "On"]);
  const sinput = row(groups({ on: ["bt_u2"], fw: fwWith(["bt_sinput"]) }), "bt_u2", "paddles");
  assert.equal(sinput.installed, false, "another mode installed: not installed now");
  const review = reviewChanges(groups({ on: ["bt_u2", "bt_u2_jobs"], fw: fwWith(["bt_u2"]) }));
  assert.deepEqual(review.find((c) => c.what === "Star and square as paddles"), { what: "Star and square as paddles", from: "On", to: "Off" });
});

test("Star and square as paddles off: the info says what star and square do instead", () => {
  const info = (on) => groups({ on }).find((g) => g.key === "bt_u2").rows.filter((r) => r.kind === "info").map((r) => r.text);
  assert.ok(info(["bt_u2"]).includes("Paddles: R4 P1, star P2, L4 P3, square P4. Over Bluetooth star and square then set no turbo and map nothing."));
  assert.ok(info(["bt_u2", "bt_u2_jobs"]).includes("Paddles: R4 P1 and L4 P3. Star sets turbo and square maps L4 or R4, as by cable."));
});

test("a change of Bluetooth identity says to pair again (modkit-45): a preset or a switch, from what's installed", () => {
  const notes = (on, installed) => tweakNotes({ dongle: false, on, fw: installed && fwWith(installed) }).map((n) => n.key);
  assert.deepEqual(notes(["bt_u2", "settings"], ["bt_sinput", "settings"]), ["pair"], "SInput to Ultimate 2: the SteamOS preset over 0.1.0-0.1.3");
  assert.deepEqual(notes(["bt_xbox", "bt_elite"], ["bt_xbox"]), ["pair"], "the Elite is another controller too");
  assert.deepEqual(notes(["bt_u2"], null), [], "nothing read: nothing to compare with");
  assert.deepEqual(notes(["bt_u2", "bt_u2_jobs"], ["bt_u2"]), [], "Star and square as paddles doesn't change the identity");
  assert.deepEqual(notes(["bt_xbox", "bt_rumble"], ["bt_xbox"]), []);
  assert.deepEqual(notes(["bt_u2"], []), ["pair"], "from the original firmware");
  assert.match(PAIR_NOTE, /pair it again/i);
  assert.match(PAIR_NOTE, /layout/);
  assert.deepEqual(tweakNotes({ dongle: true, on: ["dongle_360"], fw: { known: true, device: "dongle", tweaks: [] } }), []);
});
