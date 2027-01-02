// SPDX-License-Identifier: GPL-3.0-or-later
// One "Bluetooth mode" choice in place of the four switches Xbox, Elite, SInput and Ultimate 2 (modkit-47, Louis
// 2026-12-31). Page only: each choice must give exactly the recipe keys the old switches gave, and what sits under it
// follows the catalog's rules. Pure functions (web/options-model.js) against the catalog; no controller needed.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { WEB } from "./env.js";
import { BT_MODES, BT_KEYS, BT_PAIR, btModeOf, btModeKeys, btTitle, btLabel, btTitles, btChip, btChange, btRumbleKeep, optionGroups, rumbleKeys, paddlesKeys, tweakNotes } from "../../web/options-model.js";

const CAT = JSON.parse(readFileSync(join(WEB, "..", "catalog", "u2c.json"), "utf8"));
const RECIPES = CAT.recipes.map(({ key, requires, group, name }) => ({ key, requires, group, name }));
const rec = (k) => RECIPES.find((r) => r.key === k);

/** The catalog's rules, as the core checks them: at most one per group, and what each needs is there. */
function allowed(keys) {
  const groups = keys.map((k) => rec(k).group).filter(Boolean);
  return new Set(groups).size === groups.length && keys.every((k) => rec(k).requires.every((q) => keys.includes(q)));
}
const subsets = (xs) => xs.reduce((all, x) => all.concat(all.map((s) => [...s, x])), [[]]);
/** Every combination of Bluetooth keys the old page could install: its switches only ever gave what the catalog allows
 *  (modkit-46 tried all pairs in the browser), so these are the catalog's allowed subsets of the Bluetooth recipes. */
const BT_ALL = ["bt_xbox", "bt_elite", "bt_sinput", "bt_u2", "bt_rumble", "bt_rumble_long", "bt_sinput_jobs", "bt_u2_jobs", "bt_elite_jobs"];
const OLD_COMBOS = subsets(BT_ALL).filter(allowed);
const sorted = (xs) => [...xs].sort();

/** What the old page's render did after a change of the mode switches (app.js, adapt_page.py): Rumble and the Elite go
 *  without Xbox, Long rumble without Rumble, and Star and square's _jobs switch follows the ticked mode. */
function settle(on) {
  let k = new Set(on);
  if (!k.has("bt_xbox")) { k.delete("bt_rumble"); k.delete("bt_elite"); }
  if (!k.has("bt_rumble")) k.delete("bt_rumble_long");
  const jobsOff = [...k].some((x) => x.endsWith("_jobs"));
  for (const j of ["bt_sinput_jobs", "bt_u2_jobs", "bt_elite_jobs"]) { k.delete(j); if (jobsOff && k.has(j.slice(0, -5))) k.add(j); }
  return sorted(k);
}
/** Ticking one old switch: the three modes are one group (MODES), the Elite also needs Xbox (it was greyed out without). */
function oldTick(on, key) {
  let k = on.filter((x) => !(["bt_xbox", "bt_sinput", "bt_u2"].includes(key) && ["bt_xbox", "bt_sinput", "bt_u2"].includes(x)));
  return settle([...k, key]);
}
const oldUntick = (on, key) => settle(on.filter((x) => x !== key));
/** The old switch clicks that lead from a state to each mode (the shortest, as an owner would click). */
function oldTo(on, mode) {
  const has = (k) => on.includes(k);
  switch (mode) {
    case "xbox": return has("bt_elite") ? oldUntick(on, "bt_elite") : has("bt_xbox") ? on : oldTick(on, "bt_xbox");
    case "elite": return oldTick(has("bt_xbox") ? on : oldTick(on, "bt_xbox"), "bt_elite");
    case "sinput": return has("bt_sinput") ? on : oldTick(on, "bt_sinput");
    case "u2": return has("bt_u2") ? on : oldTick(on, "bt_u2");
    case "stock": return ["bt_xbox", "bt_sinput", "bt_u2"].reduce((k, m) => (k.includes(m) ? oldUntick(k, m) : k), on);
  }
}
/** The new choice: the page sets the four mode keys (options.js setMode) and app.js's render settles the rest. */
const newTo = (on, mode) => settle([...on.filter((k) => !BT_KEYS.includes(k)), ...Object.entries(btModeKeys(mode)).filter(([, v]) => v).map(([k]) => k)]);

test("five choices, named plainly, experimental where it was (Elite, SInput), 8BitDo's own last", () => {
  assert.deepEqual(BT_MODES.map((m) => m.value), ["xbox", "elite", "sinput", "u2", "stock"]);
  assert.deepEqual(BT_MODES.map((m) => btLabel(m.value)), ["Xbox", "Xbox Elite (experimental)", "Steam (SInput) (experimental)", "8BitDo Ultimate 2", "8BitDo's own"]);
  assert.deepEqual(BT_MODES.filter((m) => m.experimental).map((m) => m.value), ["elite", "sinput"]);
  assert.deepEqual(BT_KEYS, ["bt_xbox", "bt_elite", "bt_sinput", "bt_u2"]);
  for (const m of BT_MODES) {
    assert.ok(m.who && !/\n/.test(m.who) && m.who.length < 240, `${m.value}: one line on who it's for`);
    assert.doesNotMatch(m.who, /Instead of|[Pp]air (it )?again/, `${m.value}: no 'Instead of', and pairing is said once, by the choice`);
  }
  assert.match(BT_PAIR, /pair it again/);
  assert.equal(btTitle("elite"), "Bluetooth mode: Xbox Elite (experimental)");
  assert.equal(btTitle("u2"), "Bluetooth mode: 8BitDo Ultimate 2");
});

test("each choice is the keys of one old state the catalog allows: Elite includes Xbox, and is no option that needs it", () => {
  const modeSets = OLD_COMBOS.map((c) => sorted(c.filter((k) => BT_KEYS.includes(k))));
  const distinct = [...new Set(modeSets.map((s) => s.join()))].sort();
  const fromModes = BT_MODES.map((m) => sorted(Object.entries(btModeKeys(m.value)).filter(([, v]) => v).map(([k]) => k)).join()).sort();
  assert.deepEqual(fromModes, distinct, "the five choices are exactly the mode states the old switches could reach");
  assert.deepEqual(btModeKeys("elite"), { bt_xbox: true, bt_elite: true, bt_sinput: false, bt_u2: false });
  assert.deepEqual(btModeKeys("stock"), { bt_xbox: false, bt_elite: false, bt_sinput: false, bt_u2: false });
  for (const m of BT_MODES) assert.ok(allowed(Object.entries(btModeKeys(m.value)).filter(([, v]) => v).map(([k]) => k)), m.value);
});

test(`every combination the old page allowed (${OLD_COMBOS.length}) reads as one choice, and choosing it again changes nothing`, () => {
  assert.ok(OLD_COMBOS.length > 10);
  for (const c of OLD_COMBOS) {
    const mode = btModeOf(c);
    assert.ok(BT_MODES.some((m) => m.value === mode), c.join());
    assert.deepEqual(newTo(c, mode), sorted(c), `${c.join()} as ${mode}`);
  }
});

test("from every combination the old page allowed, each choice gives exactly the keys the old switches gave", () => {
  let n = 0, carried = 0;
  for (const c of OLD_COMBOS) for (const m of BT_MODES) {
    let old = oldTo(sorted(c), m.value);
    const now = newTo(c, m.value);
    // the one difference, by design: Star and square as paddles Off is one choice in Settings, and it carries over to the
    // Elite as it did between SInput and Ultimate 2. The old page lost it there, only because reaching the Elite from
    // SInput or Ultimate 2 took two clicks (Xbox, then Elite) and the first dropped it.
    if (m.value === "elite" && ["bt_sinput_jobs", "bt_u2_jobs"].some((j) => c.includes(j))) { old = sorted([...old, "bt_elite_jobs"]); carried++; }
    assert.deepEqual(now, old, `${c.join() || "nothing"} -> ${m.value}`);
    assert.ok(allowed(now), `${now.join()} is what the catalog allows`);
    assert.equal(btModeOf(now), m.value);
    n++;
  }
  assert.equal(n, OLD_COMBOS.length * BT_MODES.length);
  assert.equal(carried, 2, "only SInput + Off and Ultimate 2 + Off, chosen as Elite");
});

test("reading an installed controller: any key set names one choice, also ones the choice would not offer", () => {
  assert.equal(btModeOf([]), "stock");
  assert.equal(btModeOf(["settings", "ring_normal"]), "stock");
  assert.equal(btModeOf(["bt_xbox", "bt_rumble"]), "xbox");
  assert.equal(btModeOf(["bt_xbox", "bt_elite", "bt_elite_jobs"]), "elite");
  assert.equal(btModeOf(["bt_sinput", "bt_sinput_jobs"]), "sinput");
  assert.equal(btModeOf(["bt_u2"]), "u2");
  // never made by the page or the core, but a reading must still name something rather than nothing
  assert.equal(btModeOf(["bt_elite"]), "elite");
  assert.equal(btModeOf(["bt_sinput", "bt_u2"]), "sinput");
  assert.equal(btModeOf(["bt_rumble"]), "stock");
});

test("under the choice, only what fits the chosen mode, decided by the catalog's rules", () => {
  const kinds = (on) => optionGroups({ dongle: false, on, recipes: RECIPES, titles: {}, name: "", slots: [], fw: null, hold: "" })
    .filter((g) => g.mode).map((g) => [g.title, g.rows.map((r) => r.kind)]);
  assert.deepEqual(kinds(["bt_xbox", "bt_rumble"]), [["Bluetooth mode: Xbox", ["name", "rumble"]]]);
  assert.deepEqual(kinds(["bt_xbox", "bt_elite"]), [["Bluetooth mode: Xbox Elite (experimental)", ["name", "rumble", "paddles", "info"]]]);
  assert.deepEqual(kinds(["bt_sinput"]), [["Bluetooth mode: Steam (SInput) (experimental)", ["name", "info", "paddles", "info"]]]);
  assert.deepEqual(kinds(["bt_u2"]), [["Bluetooth mode: 8BitDo Ultimate 2", ["name", "info", "paddles", "info"]]]);
  assert.deepEqual(kinds(["settings"]), [], "8BitDo's own: nothing under it");
  // the catalog decides: were Rumble a recipe of the Ultimate 2 mode, it would show there; without a _jobs recipe, no paddles
  const moved = RECIPES.map((r) => (r.key === "bt_rumble" ? { ...r, requires: ["bt_u2"] } : r)).filter((r) => r.key !== "bt_u2_jobs");
  const g = optionGroups({ dongle: false, on: ["bt_u2"], recipes: moved, titles: {}, name: "", slots: [], fw: null, hold: "" }).find((x) => x.mode);
  assert.deepEqual(g.rows.map((r) => r.kind), ["name", "rumble"]);
  // the Elite has no name of its own in the catalog: its Bluetooth name is the Xbox mode's
  assert.equal(rec("bt_elite").name, undefined);
  assert.ok(rec("bt_xbox").name);
});

test("Star and square as paddles still sets only the chosen mode's _jobs key, for each choice with paddles", () => {
  for (const m of ["elite", "sinput", "u2"]) {
    const on = Object.entries(btModeKeys(m)).filter(([, v]) => v).map(([k]) => k);
    const off = Object.entries(paddlesKeys("off", on)).filter(([, v]) => v).map(([k]) => k);
    assert.deepEqual(off, RECIPES.filter((r) => r.key.endsWith("_jobs") && r.requires.every((q) => on.includes(q))).map((r) => r.key), m);
    assert.equal(off.length, 1, m);
  }
  assert.deepEqual(Object.values(paddlesKeys("off", ["bt_xbox"])).filter(Boolean), []);
  assert.deepEqual(rumbleKeys("on"), { bt_rumble: true, bt_rumble_long: false });
});

test("one name per mode on the read firmware, the review and the report: Elite and Xbox are one entry, 8BitDo's own none", () => {
  const title = (k) => CAT.recipes.find((r) => r.key === k).title;
  assert.deepEqual(btTitles(["bt_xbox", "bt_elite", "bt_rumble", "settings"], title), [
    { key: "bt_elite", title: "Bluetooth mode: Xbox Elite (experimental)" },
    { key: "bt_rumble", title: "Rumble over Bluetooth" },
    { key: "settings", title: title("settings") }]);
  assert.deepEqual(btTitles(["settings", "bt_u2", "bt_u2_jobs"], title).map((t) => t.title), [title("settings"), "Bluetooth mode: 8BitDo Ultimate 2", title("bt_u2_jobs")]);
  assert.deepEqual(btTitles(["settings"], title), [{ key: "settings", title: title("settings") }]);
  assert.deepEqual(btChip(["bt_sinput"]), { key: "bt_mode", title: "Bluetooth mode: Steam (SInput) (experimental)", on: true });
  assert.deepEqual(btChip([]), { key: "bt_mode", title: "Bluetooth mode", on: false });
});

test("the review names the change of choice; the pair note is the one for a change of identity, as before", () => {
  const fw = (recipes) => ({ known: true, recipes, names: {} });
  assert.deepEqual(btChange({ dongle: false, on: ["bt_u2"], fw: fw(["bt_xbox", "bt_rumble"]) }), { what: "Bluetooth mode", from: "Xbox", to: "8BitDo Ultimate 2" });
  assert.deepEqual(btChange({ dongle: false, on: [], fw: fw(["bt_xbox", "bt_elite"]) }), { what: "Bluetooth mode", from: "Xbox Elite (experimental)", to: "8BitDo's own" });
  assert.deepEqual(btChange({ dongle: false, on: ["bt_u2"], fw: null }), { what: "Bluetooth mode", from: null, to: "8BitDo Ultimate 2" });
  assert.equal(btChange({ dongle: false, on: ["bt_u2", "bt_u2_jobs"], fw: fw(["bt_u2"]) }), null, "the same choice: no change");
  assert.equal(btChange({ dongle: true, on: ["dongle_360"], fw: null }), null);
  for (const [on, inst] of [[["bt_u2"], ["bt_sinput"]], [["bt_xbox", "bt_elite"], ["bt_xbox"]], [[], ["bt_u2"]]])
    assert.deepEqual(tweakNotes({ dongle: false, on, fw: fw(inst) }).map((n) => n.key), ["pair"], `${inst} -> ${on}`);
});

test("Rumble comes back when the choice passes through a mode without it and returns to Xbox or Elite", () => {
  const long = ["bt_xbox", "bt_rumble", "bt_rumble_long"];
  const kept = btRumbleKeep(long, null);                         // leaving Xbox
  assert.equal(kept, "long");
  assert.equal(btRumbleKeep(["bt_sinput"], kept), "long");       // passing through SInput, Ultimate 2, 8BitDo's own
  assert.equal(btRumbleKeep([], kept), "long");
  assert.equal(btRumbleKeep(["bt_xbox"], kept), "off");          // Rumble Off chosen with Xbox stays Off
  assert.equal(btRumbleKeep(["bt_u2"], null), null);             // never with Xbox: the choice adds nothing
  const src = readFileSync(join(WEB, "btmode.js"), "utf8");
  assert.match(src, /if \(back && keptRumble\)/);
});
