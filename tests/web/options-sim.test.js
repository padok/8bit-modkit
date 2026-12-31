// SPDX-License-Identifier: GPL-3.0-or-later
// The Settings card against the simulated controller: what the card sends is installed through the usual install path,
// read back as the installed values, and a new choice is offered as a reinstall with exactly that change.
//   python tools/build_web.py && node --test tests/web/
import test from "node:test";
import assert from "node:assert/strict";
import { createSim } from "../../web/dev/sim.js";
import { attach, loadBackend, resetStorage, runJob, haveStock, stockBank } from "./env.js";
import { holdText, rumbleKeys, optionGroups, reviewChanges } from "../../web/options-model.js";

const backend = await loadBackend();
const core = await import("../../web/pkg/modkit_web.js");
const needStock = { skip: haveStock ? false : "no 8BitDo stock bank A: put your own at web/dev/stock.bin.local (or MODKIT_STOCK_PAYLOAD)" };

async function fresh() {
  resetStorage();
  const sim = createSim({ delay: 5, latency: 0, bank: haveStock ? stockBank() : null });
  attach(sim);
  backend.setGrantPrompt(async () => (await sim.hid.requestDevice()).map((dev) => ({ dev, mode: dev.kind })).find((f) => f.dev.kind === "boot") || null);
  await backend.api("POST", "/api/accept");
  const r = await runJob(backend, "/api/backup", {});
  assert.equal(r.end.type, "done", r.end.message);
  return sim;
}

// what app.js sends for the ticked switches (tweaks(): the ring code and the hidden recipes every install gets)
const switches = (rumble, more = []) => { const k = rumbleKeys(rumble); return ["bt_xbox", ...(k.bt_rumble ? ["bt_rumble"] : []), ...(k.bt_rumble_long ? ["bt_rumble_long"] : []), "settings", "home_hold", ...more]; };
const body = (on, hold, name, write) => ({ tweaks: [...on, "ring_normal", "ble_interval", "battery_table", "ota_block", "bt_plain_icon"],
  names: { home_hold: hold }, name, base: "backup", write, device: "controller" });
const card = (fw, on, hold, name) => optionGroups({ dongle: false, fw, on, name, hold, slots: core.name_preview(name).slots, titles: {}, recipes: backend.CAT.recipes });

test("an install with the card's values reads back as installed, and nothing is left to change", needStock, async () => {
  const sim = await fresh();
  const on = switches("long"), hold = holdText({ time: "4.0 s", restart: true });
  const r = await runJob(backend, "/api/patch", body(on, hold, "Pad", true));
  assert.equal(r.end.type, "done", r.end.message);
  assert.ok(sim.writes > 0);
  const fw = await backend.api("GET", "/api/firmware");
  assert.ok(fw.recipes.includes("bt_rumble") && fw.recipes.includes("bt_rumble_long"), `installed ${fw.recipes}`);
  assert.equal(fw.names.home_hold.held, "4.0 s, restart");
  const groups = card(fw, on, hold, "Pad");
  assert.deepEqual(groups.flatMap((g) => g.rows.filter((x) => x.kind !== "info").map((x) => [x.label, x.installedText])),
    [["Bluetooth name", "Pad (X/S)"], ["Rumble over Bluetooth", "On, long effects too"],
      ["Cable name", "Pad"],   // a name without the Xbox 360 tweak goes by cable too (backend.js adds cable_name)
      ["Home hold time", "4.0 s, restarts on other input"]]);
  assert.deepEqual(reviewChanges(groups), []);
});

test("a new rumble choice and hold time are offered as a reinstall, and the check plans exactly that", needStock, async () => {
  const sim = await fresh();
  assert.equal((await runJob(backend, "/api/patch", body(switches("long"), "4.0 s, restart", "Pad", true))).end.type, "done");
  const fw = await backend.api("GET", "/api/firmware");
  const on = switches("on"), hold = holdText({ time: "2.5 s", restart: false });
  assert.deepEqual(reviewChanges(card(fw, on, hold, "Pad")), [
    { what: "Rumble over Bluetooth", from: "On, long effects too", to: "On" },
    { what: "Home hold time", from: "4.0 s, restarts on other input", to: "2.5 s, as stock" },
  ]);
  const writes = sim.writes;
  const check = await runJob(backend, "/api/patch", body(on, hold, "Pad", false));
  assert.equal(check.end.type, "done", check.end.message);
  assert.equal(sim.writes, writes, "a check writes nothing");
  const done = await runJob(backend, "/api/patch", body(on, hold, "Pad", true));
  assert.equal(done.end.type, "done", done.end.message);
  const after = await backend.api("GET", "/api/firmware");
  assert.ok(after.recipes.includes("bt_rumble") && !after.recipes.includes("bt_rumble_long"), `installed ${after.recipes}`);
  assert.deepEqual(reviewChanges(card(after, on, hold, "Pad")), []);
});

test("rumble Off drops both rumble recipes", needStock, async () => {
  await fresh();
  assert.equal((await runJob(backend, "/api/patch", body(switches("on"), "", "", true))).end.type, "done");
  const on = switches("off");
  assert.equal((await runJob(backend, "/api/patch", body(on, "", "", true))).end.type, "done");
  const fw = await backend.api("GET", "/api/firmware");
  assert.ok(!fw.recipes.some((k) => k.startsWith("bt_rumble")), `installed ${fw.recipes}`);
  assert.deepEqual(reviewChanges(card(fw, on, "", "")), []);
});
