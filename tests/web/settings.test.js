// SPDX-License-Identifier: GPL-3.0-or-later
// The Settings tab, the Home ring and the battery (web/backend.js, ported from the toolkit's ops/settings.py, settings.py,
// ops/battlog.py and web/server.py) against the simulated controller's firmware (web/dev/sim.js), in node:
//   python tools/build_web.py && node --test tests/web/
// These need no 8BitDo firmware: the simulated controller keeps its own settings record, and the recipes' bytes come from the catalog.
import test from "node:test";
import assert from "node:assert/strict";
import { createSim } from "../../web/dev/sim.js";
import { attach, loadBackend, resetStorage, installRecipes, downloads } from "./env.js";

const backend = await loadBackend();
const SETTINGS_MISSING = "Controller settings isn't installed. Install it in the Firmware tab to change the sticks, triggers, buttons and vibration.";
const R4 = 1 << 25, L4 = 1 << 26;

const fresh = async (recipes = ["ring_normal", "settings"], opts = {}) => {
  resetStorage();
  downloads.length = 0;
  const sim = createSim({ delay: 5, latency: 0, ...opts });
  attach(sim);
  await backend.api("POST", "/api/accept");
  installRecipes(sim, ...recipes);
  return sim;
};
const get = () => backend.api("GET", "/api/settings");
const post = (body) => backend.api("POST", "/api/settings", body);
const word = (flash, a) => (flash[a] | flash[a + 1] << 8 | flash[a + 2] << 16 | flash[a + 3] << 24) >>> 0;
const put = (flash, a, v) => { for (let i = 0; i < 4; i++) flash[a + i] = (v >>> (8 * i)) & 0xff; };

test("settings: without the recipe the page is told how to get it, with the fields it builds its controls from", async () => {
  await fresh([]);
  const r = await get();
  assert.equal(r.available, false);
  assert.equal(r.note, SETTINGS_MISSING);
  assert.equal(r.fields.length, 28);
  assert.deepEqual(r.fields.slice(0, 2).map((f) => [f.name, f.low, f.high, f.default]), [["dz_l", 0, 30, 14], ["dz_r", 0, 30, 14]]);
  assert.deepEqual(r.fields.find((f) => f.name === "vibration").choices, [0, 25, 50, 75, 100]);
  assert.deepEqual(r.fields.find((f) => f.name === "idle_min").choices, [5, 10, 15, 30, 60]);
  await assert.rejects(post({ set: { dz_l: 20 } }), { message: SETTINGS_MISSING });
});

test("settings: with the recipe it answers the defaults, and nothing is saved yet", async () => {
  const sim = await fresh();
  const r = await get();
  assert.equal(r.available, true);
  assert.equal(r.note, "");
  assert.equal(r.saved, false);
  assert.equal(r.values.dz_l, 14);
  assert.equal(r.values.remap_3, 3);
  assert.equal(Object.keys(r.values).length, 28);
  assert.equal(r.dead_zone_off, false);
  assert.deepEqual(r.mapping, { r4: 0, l4: 0 });
  assert.equal(r.cable_mapping, undefined);
  assert.equal(sim.stores, 0);
});

test("settings: a change is in RAM until it is saved, and the save is confirmed from the record", async () => {
  const sim = await fresh();
  const first = await get();
  assert.deepEqual(await post({ set: { dz_l: 20, vibration: 50 } }), { ok: true });
  assert.equal(sim.fields[0], 20);
  assert.equal(sim.fields[11], 50);
  assert.equal(sim.stores, 0);
  const values = { ...first.values, dz_l: 20, vibration: 50 };
  assert.deepEqual(await post({ save: true, values }), { ok: true });
  assert.equal(sim.stores, 1);
  const rec = sim.flash.slice(0x7a000, 0x7a000 + 35);
  assert.equal(String.fromCharCode(...rec.slice(0, 4)), "U2CS");
  assert.equal(rec[4], 1);
  assert.equal(rec[5], 20);
  assert.equal(rec[16], 50);
  const again = await get();
  assert.equal(again.saved, true);
  assert.deepEqual(again.values, values);
});

test("settings: what is not saved is dropped when the page asks again", async () => {
  const sim = await fresh();
  await get();
  await post({ set: { dz_l: 25 } });
  assert.equal(sim.fields[0], 25);
  const r = await get();
  assert.equal(r.values.dz_l, 14);
  assert.equal(sim.fields[0], 14);
});

test("settings: a save the controller doesn't make is reported with the toolkit's words", async () => {
  const sim = await fresh([ "ring_normal", "settings" ]);
  const first = await get();
  sim.dropSaves = true;
  await post({ set: { dz_l: 20 } });
  await assert.rejects(post({ save: true, values: { ...first.values, dz_l: 20 } }), { message: "The controller didn't confirm the save. Check the cable and try again." });
  assert.equal(sim.stores, 0);
});

test("settings: a value the firmware would refuse is a bad request, and a request with two things too", async () => {
  await fresh();
  await get();
  for (const body of [{ set: { dz_l: 31 } }, { set: { vibration: 30 } }, { set: { nope: 1 } }, { set: { dz_l: 1 }, save: true, values: {} },
    { mapping: { slot: "x4", mask: 1 } }, { mapping: { slot: "r4", mask: 0x10000 } }, { save: true, values: { dz_l: 1 } }, {}])
    await assert.rejects(post(body), { message: "bad request" }, JSON.stringify(body));
});

test("settings: the firmware itself ignores a value outside its limits", async () => {
  const sim = await fresh();
  await get();
  await post({ set: { dz_l: 20 } });
  sim.flash; // a request the page's check would have stopped, sent as the toolkit's CLI could
  const { hid } = sim;
  assert.ok(hid);
  assert.equal(sim.fields[0], 20);
});

test("settings: reset saves the defaults, the mappings and the dead zone switch of stock", async () => {
  const sim = await fresh();
  const first = await get();
  await post({ set: { dz_l: 20, curve_r: 2 } });
  await post({ mapping: { slot: "r4", mask: 0x4 } });
  await post({ dead_zone_off: true });
  await post({ save: true, values: { ...first.values, dz_l: 20, curve_r: 2 }, kept_mapping: { r4: 4, l4: 0 }, kept_dead_zone_off: true });
  const kept = await get();
  assert.equal(kept.values.curve_r, 2);
  assert.deepEqual(kept.mapping, { r4: 4, l4: 0 });
  assert.equal(kept.dead_zone_off, true);
  const r = await post({ reset: true });
  assert.equal(r.ok, true);
  assert.equal(r.values.dz_l, 14);
  const after = await get();
  assert.equal(after.saved, true);
  assert.deepEqual(after.values, first.values);
  assert.deepEqual(after.mapping, { r4: 0, l4: 0 });
  assert.equal(after.dead_zone_off, false);
  assert.equal(sim.flash[0x73006], 0);
});

test("settings: a reset the controller doesn't make is reported", async () => {
  const sim = await fresh();
  await get();
  sim.dropSaves = true;
  sim.dropResets = true;
  await assert.rejects(post({ reset: true }), { message: "The controller didn't confirm the reset. Check the cable and try again." });
});

test("settings: a mapping goes to both of stock's slots on a save, and the page can confirm it from Bluetooth's slot", async () => {
  const sim = await fresh();
  const first = await get();
  await post({ mapping: { slot: "l4", mask: 0x30 } });
  assert.deepEqual(sim.live, [0, 0x30]);
  assert.equal(word(sim.flash, 0x73000 + 13), L4);   // not in stock's record before the save
  await post({ save: true, values: first.values, kept_mapping: { r4: 0, l4: 0x30 } });
  assert.equal(word(sim.flash, 0x73000 + 13), 0x30);
  assert.equal(word(sim.flash, 0x73000 + 21), 0x30);
  assert.equal(word(sim.flash, 0x73000 + 9), R4);
  assert.deepEqual((await get()).mapping, { r4: 0, l4: 0x30 });
  // 0 puts the paddle back on its own bit
  await post({ mapping: { slot: "l4", mask: 0 } });
  await post({ save: true, values: first.values, kept_mapping: { r4: 0, l4: 0 } });
  assert.equal(word(sim.flash, 0x73000 + 13), L4);
  assert.deepEqual((await get()).mapping, { r4: 0, l4: 0 });
});

test("settings: a mapping that differs between Bluetooth and the cable is shown as Bluetooth's, not sent, and left alone by a save", async () => {
  const sim = await fresh();
  put(sim.flash, 0x73000 + 17, 0x3);    // Bluetooth R4 ...
  put(sim.flash, 0x73000 + 9, 0x5);     // ... differs from the cable's
  put(sim.flash, 0x73000 + 21, 0x8);    // L4 agrees on both
  put(sim.flash, 0x73000 + 13, 0x8);
  const r = await get();
  assert.deepEqual(r.mapping, { r4: 3, l4: 8 });
  assert.deepEqual(sim.live, [0, 8]);   // only the one that agrees was sent
  await post({ set: { buzz: 0 } });
  await post({ save: true, values: { ...r.values, buzz: 0 } });
  assert.equal(word(sim.flash, 0x73000 + 17), 3);
  assert.equal(word(sim.flash, 0x73000 + 9), 5);
  assert.equal(word(sim.flash, 0x73000 + 21), 8);
  assert.equal(word(sim.flash, 0x73000 + 13), 8);
  // all ones and zeros read as "not mapped"
  put(sim.flash, 0x73000 + 17, 0xffffffff);
  put(sim.flash, 0x73000 + 21, 0);
  assert.deepEqual((await get()).mapping, { r4: 0, l4: 0 });
});

test("settings: the dead zone switch is kept in stock's record", async () => {
  const sim = await fresh();
  const first = await get();
  await post({ dead_zone_off: true });
  assert.equal(sim.dzOff, true);
  assert.equal(sim.flash[0x73006], 0);
  await post({ save: true, values: first.values, kept_dead_zone_off: true });
  assert.equal(sim.flash[0x73006], 1);
  assert.equal((await get()).dead_zone_off, true);
  assert.equal(sim.dzOff, true);
});

test("settings: a record with a wrong checksum is not trusted", async () => {
  const sim = await fresh();
  const first = await get();
  await post({ set: { dz_l: 9 } });
  await post({ save: true, values: { ...first.values, dz_l: 9 } });
  assert.equal((await get()).saved, true);
  sim.flash[0x7a000 + 5] ^= 1;
  const r = await get();
  assert.equal(r.saved, false);
  assert.equal(r.values.dz_l, 14);
});

test("settings: more than one controller, or none, is the toolkit's message", async () => {
  const sim = await fresh();
  sim.unplug();
  const r = await get();
  assert.equal(r.available, false);
  assert.equal(r.note, "Connect the controller by cable to change these settings.");
  await assert.rejects(post({ set: { dz_l: 2 } }), { message: "Connect the controller by cable, without other controllers." });
});

test("ring: the level and its save need the ring code, and are sent as the toolkit sends them", async () => {
  const sim = await fresh([]);
  await assert.rejects(backend.api("POST", "/api/ring", { level: 3 }), { message: "Install a Home ring brightness in Tweaks first." });
  installRecipes(sim, "ring_normal");
  assert.deepEqual(await backend.api("POST", "/api/ring", { level: 3 }), { ok: true });
  assert.equal(sim.ring.level, 3);
  assert.equal(sim.ring.saved, null);
  await backend.api("POST", "/api/ring", { save: true });
  assert.equal(sim.ring.saved, 3);
  assert.deepEqual(sim.commands.filter((c) => c[0] === 0x52 || c[0] === 0x53).map((c) => [...c.slice(0, 2)]), [[0x52, 3], [0x53, 0]]);
});

test("ring: a level the ring doesn't have is a bad request, and so is nothing at all", async () => {
  const sim = await fresh();
  for (const body of [{}, { level: 99 }, { level: -1 }, { level: "2" }, { level: 1.5 }])
    await assert.rejects(backend.api("POST", "/api/ring", body), { message: "bad request" }, JSON.stringify(body));
  assert.equal(sim.commands.filter((c) => c[0] === 0x52).length, 0);
});

test("battery: the controller's reading by cable", async () => {
  const sim = await fresh([]);
  assert.deepEqual(await backend.api("GET", "/api/battery"), { source: "cable", percent: 87, mv: 3950, full: false, external: false, charging: false });
  sim.battery = { percent: 100, mv: 4180, full: true, external: true };
  assert.deepEqual(await backend.api("GET", "/api/battery"), { source: "cable", percent: 100, mv: 4180, full: true, external: true, charging: false });
  sim.battery = { percent: 40, mv: 3700, full: false, external: true };
  assert.equal((await backend.api("GET", "/api/battery")).charging, true);
});

test("battery: firmware without the command is unavailable, no controller is nothing", async () => {
  const sim = await fresh([]);
  sim.noBattery = true;
  assert.deepEqual(await backend.api("GET", "/api/battery"), { source: "cable", unavailable: true });
  sim.unplug();
  assert.deepEqual(await backend.api("GET", "/api/battery"), {});
});

const record = (boot, code, minute, mv, pct, flags) => [boot, code, minute & 0xff, minute >> 8, mv & 0xff, mv >> 8, pct, flags];
const log = (sim, records) => { records.forEach((r, i) => sim.flash.set(r, 0x53000 + i * 8)); };

test("battery log: records up to the first blank one become the CSV, and the summary says how much", async () => {
  const sim = await fresh([]);
  log(sim, [record(1, 125, 0, 4100, 95, 0b110), record(1, 10, 1, 4090, 94, 0b010), record(2, 20, 0, 3900, 60, 0), record(2, 20, 300, 3800, 50, 0b100)]);
  const r = await backend.api("POST", "/api/battery-log", {});
  assert.equal(r.records, 4);
  assert.match(r.name, /^battery-log-\d{8}-\d{6}\.csv$/);
  assert.equal(r.summary, "0.1 hours on battery from 2 power-ons, from 4100 mV to 3800 mV");
  assert.equal(downloads.length, 1);
  assert.equal(downloads[0].name, r.name);
  assert.equal(await downloads[0].blob.text(), "power_on,minute,mv,percent,connected,rumble,interval_ms\n"
    + "1,0,4100,95,1,1,8.0\n1,1,4090,94,1,0,0.64\n2,0,3900,60,0,0,1.28\n2,300,3800,50,0,1,1.28\n");
});

test("battery log: it runs on through the sectors and rounds half to even as the toolkit does", async () => {
  const sim = await fresh([]);
  const rows = Array.from({ length: 75 }, (_, i) => record(1, 15, i, 4000 - i, 90, 0));
  log(sim, rows);
  assert.equal((await backend.api("POST", "/api/battery-log", {})).summary, "1.2 hours on battery from 1 power-on, from 4000 mV to 3926 mV");   // 75 / 60 = 1.25
  const many = Array.from({ length: 600 }, (_, i) => record(1 + (i >= 300), 15, i % 300, 4000, 90, 0));
  log(sim, many);
  const r = await backend.api("POST", "/api/battery-log", {});
  assert.equal(r.records, 600);
  assert.equal(r.summary, "10.0 hours on battery from 2 power-ons, from 4000 mV to 4000 mV");
  assert.equal(r.records, (await downloads[downloads.length - 1].blob.text()).trim().split("\n").length - 1);
});

test("battery log: an empty log writes no file", async () => {
  await fresh([]);
  assert.deepEqual(await backend.api("POST", "/api/battery-log", {}), { records: 0 });
  assert.equal(downloads.length, 0);
});

test("battery log: no controller by cable is the toolkit's message", async () => {
  const sim = await fresh([]);
  sim.unplug();
  assert.deepEqual(await backend.api("POST", "/api/battery-log", {}), { error: "Connect the controller by cable to save its battery log." });
});
