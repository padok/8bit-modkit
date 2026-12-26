// SPDX-License-Identifier: GPL-3.0-or-later
// The normal build (web/pkg: CI's site, Pages, a release) has the Ultimate 2 Wireless switched off, in the core: a connected
// one is told it isn't supported yet, and nothing is read from it or written to it, through any call of the core or
// any flow of the page. The 2C and its dongle work as before (flows.test.js, dongle.test.js).
//   python tools/build_web.py && node --test tests/web/
import test from "node:test";
import assert from "node:assert/strict";
import { createU2wSim } from "../../web/dev/u2w-sim.js";
import { attach, loadBackend, resetStorage, runJob } from "./env.js";

const backend = await loadBackend();
const core = await import("../../web/pkg/modkit_web.js");
const OFF = /doesn't support it yet, so nothing was read from it or written to it/;
const quiet = () => {};

test("the switch is off, and the build says so; only the 2C is offered", () => {
  assert.equal(core.u2w_enabled(), false);
  assert.equal(core.build(), "normal");
  assert.deepEqual(core.models().map((m) => m.id), ["u2c"]);
  assert.equal(core.u2w_catalog(), null);
  assert.equal(backend.U2W, null);
});

test("the Ultimate 2 Wireless and its adapter in normal use: not supported yet, and never opened", () => {
  assert.match(core.refused_device(0x2dc8, 0x6012), OFF);
  assert.match(core.refused_device(0x2dc8, 0x6013), OFF);
  assert.match(core.refused_device(0x2dc8, 0x600f), /Bluetooth/);
  assert.equal(core.refused_device(0x2dc8, 0x310a), undefined);
});

test("in update mode, every call of the core refuses it before reading anything", async () => {
  const sim = createU2wSim();
  const l = sim.link();
  await assert.rejects(core.boot_device(l), OFF);
  for (const call of [() => core.u2w_read(l, quiet), () => core.u2w_backup(l, quiet), () => core.u2w_bootloader(l),
    () => core.u2w_plan_restore(l, new Uint8Array(0x24000), quiet), () => core.u2w_plan_install(l, new Uint8Array(0x23800), "steam_bt", {}, "Deck Pad", new Uint8Array(0x24000), quiet)])
    await assert.rejects(call(), OFF);
  assert.throws(() => core.u2w_stock_from_file(new Uint8Array(0x23800)), OFF);
  assert.equal(core.u2w_what(new Uint8Array(0x24000)), null);
  assert.match(String(core.u2w_check_name("Deck Pad")), OFF);   // the name check is off too
  // the 2C's and the dongle's calls ask who it is first (command 8) and stop there
  for (const call of [() => core.read(l, "boot", 0x6000, 64), () => core.read_unit(l, "boot", true), () => core.read_firmware(l, "boot"),
    () => core.backup(l, "boot", quiet), () => core.dongle_read(l, true), () => core.dongle_write(l, new Uint8Array(0x20000), new Uint8Array(0x10000), true, quiet)])
    await assert.rejects(call(), OFF);
  assert.equal(sim.reads, 0, "nothing was read");
  assert.equal(sim.writes(), 0, "nothing was written");
});

test("the page: the firmware report names it as not supported; back up, install and restore stop with nothing read", async () => {
  resetStorage();
  const sim = createU2wSim();
  attach(sim);
  backend.setGrantPrompt(async () => null);
  localStorage.setItem("8bit-modkit.accepted", "1");
  localStorage.setItem("8bit-modkit.u2w-accepted", "1");   // a stored setting never turns it on
  const s = await backend.api("GET", "/api/state");
  assert.equal(s.u2w, false);
  const fw = await backend.api("GET", "/api/firmware");
  assert.equal(fw.device, "refused");
  assert.match(fw.refused, OFF);
  for (const [path, body] of [["/api/backup", {}], ["/api/patch", { tweaks: ["bt_xbox"], names: {}, base: "backup", write: true }],
    ["/api/restore", { source: "stock", write: true }], ["/api/u2w/patch", { tweak: "steam_bt", write: true }], ["/api/u2w/restore", { source: "stock", write: true }]]) {
    const { end } = await runJob(backend, path, body);
    assert.equal(end.type, "error", path);
  }
  assert.equal((await backend.api("POST", "/api/u2w/accept", {})).error !== undefined, true);
  assert.equal(sim.reads, 0, "nothing was read");
  assert.equal(sim.writes(), 0, "nothing was written");
});

test("the adapter in the chooser: named, never opened", async () => {
  resetStorage();
  const sim = createU2wSim();
  sim.plug(0x6013);
  attach(sim);
  const fw = await backend.api("GET", "/api/firmware");
  assert.equal(fw.device, "refused");
  assert.match(fw.refused, OFF);
  assert.ok(sim.devices().every((d) => !d.opened));
});
