// SPDX-License-Identifier: GPL-3.0-or-later
// The page's flows for the Ultimate 2 Wireless (experimental), in the simulator's build (web/pkg-sim: the switch on, and
// the simulator's made-up bootloader accepted), against web/dev/u2w-sim.js: report, backup, the Steam fix alone, the
// full pack, restore, the adapter refused, and no backup of one model ever used on the other. Installing needs your own
// 8BitDo 1.10 file (web/dev/u2w-stock.bin.local or MODKIT_U2W_STOCK); without it those tests skip.
//   python tools/build_web.py --sim && node --test tests/web/
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createU2wSim, APP_START } from "../../web/dev/u2w-sim.js";
import { createSim } from "../../web/dev/sim.js";
import { attach, loadBackendWith, resetStorage, runJob, WEB } from "./env.js";

const { backend, core } = await loadBackendWith("pkg-sim");
const STOCK = process.env.MODKIT_U2W_STOCK || join(WEB, "dev", "u2w-stock.bin.local");
const haveStock = !process.env.MODKIT_NO_STOCK && existsSync(STOCK);
const needStock = { skip: haveStock ? false : "no 8BitDo Ultimate 2 Wireless 1.10 file at web/dev/u2w-stock.bin.local" };
const REGION = 0x24000;
const region = (sim) => sim.flash.slice(APP_START, APP_START + REGION);

function setUp({ stock = false, accept = true } = {}) {
  resetStorage();
  const image = stock ? core.u2w_stock_from_file(new Uint8Array(readFileSync(STOCK))) : null;
  const sim = createU2wSim({ image, simBoot: true });
  attach(sim);
  backend.setGrantPrompt(async () => null);
  localStorage.setItem("8bit-modkit.accepted", "1");
  if (accept) localStorage.setItem("8bit-modkit.u2w-accepted", "1");
  return sim;
}
const replug = (sim) => { if (!sim.devices().length) sim.plug(); };

test("the switch is on in this build, and the build says so", () => {
  assert.equal(core.u2w_enabled(), true);
  assert.match(core.build(), /u2w-on/);
  assert.deepEqual(core.models().map((m) => m.id), ["u2c", "u2w"]);
  assert.deepEqual(backend.U2W.tweaks.map((t) => t.key), ["steam_bt", "pack"]);
});

test("the report: the Ultimate 2 Wireless, experimental, its update mode checked; nothing written", async () => {
  const sim = setUp();
  const fw = await backend.api("GET", "/api/firmware");
  assert.equal(fw.device, "u2w");
  assert.equal(fw.experimental, true);
  assert.equal(fw.state, "broken");   // random bytes in the simulator
  assert.equal(fw.bootloader.known, true);
  assert.match(fw.bootloader.sha256, /^[0-9a-f]{64}$/);
  assert.equal(fw.backed, false);
  assert.equal(sim.writes(), 0);
});

test("a controller whose update mode isn't the checked one: shown with its hash, and every write refused", async () => {
  resetStorage();
  const sim = createU2wSim();   // a random bootloader
  attach(sim);
  localStorage.setItem("8bit-modkit.accepted", "1"); localStorage.setItem("8bit-modkit.u2w-accepted", "1");
  const fw = await backend.api("GET", "/api/firmware");
  assert.equal(fw.bootloader.known, false);
  assert.equal((await runJob(backend, "/api/backup", {})).end.type, "done");   // a backup only reads
  const { end } = await runJob(backend, "/api/u2w/restore", { source: "stock", write: true });
  assert.equal(end.type, "error");
  assert.equal(sim.writes(), 0);
});

test("back up: the region, kept as this controller's backup; nothing written", async () => {
  const sim = setUp();
  const { end } = await runJob(backend, "/api/backup", {});
  assert.equal(end.type, "done", end.message);
  assert.match(end.backup, /^u2w-/);
  const fw = await backend.api("GET", "/api/firmware");
  assert.equal(fw.backed, true);
  assert.equal(sim.writes(), 0);
});

test("writing needs the experimental notice confirmed first", async () => {
  const sim = setUp({ accept: false });
  await runJob(backend, "/api/backup", {});
  const { end } = await runJob(backend, "/api/u2w/restore", { source: "stock", write: true });
  assert.match(end.message, /Confirm the notice/);
  assert.equal(sim.writes(), 0);
  assert.equal((await backend.api("POST", "/api/u2w/accept", {})).accepted, true);
});

test("the 2C's flows refuse it, with nothing read or written", async () => {
  const sim = setUp();
  for (const [path, body] of [["/api/patch", { tweaks: ["bt_xbox"], names: {}, base: "backup", write: true }], ["/api/restore", { source: "stock", write: true }]]) {
    const { end } = await runJob(backend, path, body);
    assert.equal(end.type, "error", path);
  }
  await assert.rejects(core.read_firmware(sim.link(), "boot"), /not the Ultimate 2C/);
  await assert.rejects(core.backup(sim.link(), "boot", () => {}), /not the Ultimate 2C/);
  assert.equal(sim.writes(), 0);
});

test("a 2C backup is never offered or used on the Ultimate 2 Wireless", async () => {
  const sim = setUp();
  const { save } = await import(pathToFileURL(join(WEB, "store.js")).href);   // the same IndexedDB as the backend
  await save("controller", new Uint8Array(0x80000), "controller-20261225-120000.bin");
  const { end } = await runJob(backend, "/api/u2w/restore", { source: "backup", write: true });
  assert.equal(end.type, "error");
  await assert.rejects(core.u2w_plan_restore(sim.link(), new Uint8Array(0x80000), () => {}), /isn't a backup of an Ultimate 2 Wireless/);
  assert.equal(sim.writes(), 0);
});

test("an Ultimate 2 Wireless backup is never used on the 2C", async () => {
  resetStorage();
  const sim = createSim({ latency: 0 });
  attach(sim);
  localStorage.setItem("8bit-modkit.accepted", "1");
  backend.setGrantPrompt(async () => null);
  const { end } = await runJob(backend, "/api/restore", { source: "backup", write: true });
  assert.equal(end.type, "error");
  assert.match(end.message, /no backup of this controller/i);
  assert.equal(sim.writes, 0);
});

test("the adapter: named and refused, never opened", async () => {
  const sim = setUp();
  sim.plug(0x6013);
  const fw = await backend.api("GET", "/api/firmware");
  assert.equal(fw.device, "refused");
  assert.match(fw.refused, /adapter/);
  assert.ok(sim.devices().every((d) => !d.opened));
});

test("the Steam fix alone: backup, install, restarted; then the pack; then restore the backup and 8BitDo's 1.10", needStock, async () => {
  const sim = setUp({ stock: true });
  const before = region(sim);
  let r = await runJob(backend, "/api/backup", {});
  assert.equal(r.end.type, "done", r.end.message);
  let fw = await backend.api("GET", "/api/firmware");
  assert.equal(fw.state, "stock");
  assert.equal(fw.stock_ok, true);   // 8BitDo's 1.10 from the backup

  r = await runJob(backend, "/api/u2w/patch", { tweak: "steam_bt", write: false });
  assert.equal(r.end.type, "done", r.end.message);
  assert.equal(sim.writes(), 0, "Check First writes nothing");
  r = await runJob(backend, "/api/u2w/patch", { tweak: "steam_bt", write: true });
  assert.equal(r.end.type, "done", r.end.message);
  assert.match(r.end.message, /Pair again after changing a slot's mode/);
  assert.equal(sim.restarts, 1);
  assert.deepEqual(r.writing, [true, false]);
  replug(sim);
  fw = await backend.api("GET", "/api/firmware");
  assert.equal(fw.state, "build");
  assert.equal(fw.tweak, "steam_bt");
  assert.equal(core.u2w_what(region(sim)).tweak, "steam_bt");

  // a write needs a backup of what the controller holds now: the one of 8BitDo's 1.10 is refused, nothing written
  const writes = sim.writes();
  r = await runJob(backend, "/api/u2w/patch", { tweak: "pack", choices: { xbox: "elite", ring: "25" }, write: true });
  assert.equal(r.end.type, "error");
  assert.match(r.end.message, /Back up this controller first.*Nothing was written/);
  assert.equal(sim.writes(), writes);
  assert.equal(fw.current_backup, null);
  r = await runJob(backend, "/api/backup", {});
  assert.equal(r.end.type, "done", r.end.message);
  assert.match(r.end.message, /Steam over Bluetooth/);
  r = await runJob(backend, "/api/u2w/patch", { tweak: "pack", choices: { xbox: "elite", ring: "25" }, write: true });
  assert.equal(r.end.type, "done", r.end.message);
  replug(sim);
  const w = core.u2w_what(region(sim));
  assert.equal(w.state, "build");
  assert.equal(w.tweak, "pack");
  assert.deepEqual(w.choices, { xbox: "elite", ring: "25" });

  const first = (await backend.api("GET", "/api/firmware")).restore_choices.find((c) => /8BitDo's firmware 1.10/.test(c.firmware)).name;
  r = await runJob(backend, "/api/u2w/restore", { source: "backup", backup: first, write: true });
  assert.equal(r.end.type, "done", r.end.message);
  replug(sim);
  assert.deepEqual(region(sim), before);

  r = await runJob(backend, "/api/u2w/patch", { tweak: "steam_bt", write: true });   // the backup of 1.10 is what it holds again
  assert.equal(r.end.type, "done", r.end.message);
  replug(sim);
  r = await runJob(backend, "/api/u2w/restore", { source: "stock", write: true });
  assert.equal(r.end.type, "done", r.end.message);
  replug(sim);
  assert.equal(core.u2w_what(region(sim)).state, "stock");
  assert.equal(sim.flash.slice(0, APP_START).every((b, i) => b === ((i * 7 + 3) & 0xff)), true, "the bootloader is untouched");
});

test("the name (ours): alone, then with the Steam fix; read back with it; a name that doesn't fit is refused unwritten", needStock, async () => {
  const sim = setUp({ stock: true });
  let r = await runJob(backend, "/api/backup", {});
  assert.equal(r.end.type, "done", r.end.message);
  const writes = sim.writes();
  r = await runJob(backend, "/api/u2w/patch", { tweak: "", name: "x".repeat(27), write: true });
  assert.equal(r.end.type, "error");
  assert.match(r.end.message, /too long.*Nothing was written/);
  r = await runJob(backend, "/api/u2w/patch", { tweak: "", name: "", write: true });
  assert.equal(r.end.type, "error");
  assert.match(r.end.message, /Choose a tweak or a name/);
  assert.equal(sim.writes(), writes);

  r = await runJob(backend, "/api/u2w/patch", { tweak: "", name: "Deck Pad", write: true });
  assert.equal(r.end.type, "done", r.end.message);
  replug(sim);
  let fw = await backend.api("GET", "/api/firmware");
  assert.equal(fw.state, "build");
  assert.equal(fw.tweak, "");
  assert.equal(fw.name, "Deck Pad");
  assert.match(fw.describe, /the name “Deck Pad”/);

  r = await runJob(backend, "/api/backup", {});
  r = await runJob(backend, "/api/u2w/patch", { tweak: "steam_bt", name: "Deck Pad", write: true });
  assert.equal(r.end.type, "done", r.end.message);
  replug(sim);
  const w = core.u2w_what(region(sim));
  assert.deepEqual([w.state, w.tweak, w.name], ["build", "steam_bt", "Deck Pad"]);
  assert.equal(core.u2w_check_name("8BitDo Ultimate 2 Wireless"), null, "8BitDo's own name is fine");
  assert.equal(core.u2w_check_name(""), null);
});
