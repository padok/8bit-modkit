// SPDX-License-Identifier: GPL-3.0-or-later
// The dongle through the page's backend (backend.job) against the simulated dongle of web/dev/dongle-sim.js, in node:
//   python tools/build_web.py && node --test tests/web/
// Needs the developer's own dongle flash (web/dev/dongle-stock.bin.local or MODKIT_DONGLE_STOCK); skipped without it.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createDongleSim } from "../../web/dev/dongle-sim.js";
import { attach, loadBackend, resetStorage, runJob, WEB } from "./env.js";

const LOCAL = process.env.MODKIT_DONGLE_STOCK || join(WEB, "dev", "dongle-stock.bin.local");
const have = !process.env.MODKIT_NO_STOCK && existsSync(LOCAL);
const needStock = { skip: have ? false : "no dongle flash: put your own at web/dev/dongle-stock.bin.local (or MODKIT_DONGLE_STOCK)" };
const backend = await loadBackend();
const store = await import("../../web/store.js");
const BASE = 0x6000, SIZE = 0xa000;
const bankOf = (flash) => flash.slice(BASE, BASE + SIZE);

const fresh = async () => {
  resetStorage();
  const sim = createDongleSim({ flash: new Uint8Array(readFileSync(LOCAL)) });
  attach(sim);
  backend.setGrantPrompt(async () => (await sim.hid.requestDevice()).map((dev) => ({ dev, mode: dev.kind })).find((f) => f.dev.kind === "boot") || null);
  await backend.api("POST", "/api/accept");
  return sim;
};
const ok = (r) => { assert.equal(r.end.type, "done", r.end.message); return r; };

test("dongle: backup, install dongle_360 with a name, restore the backup", needStock, async () => {
  const sim = await fresh();
  const stock = sim.flash.slice();

  ok(await runJob(backend, "/api/backup", { device: "dongle" }));
  assert.equal(sim.writes, 0, "a backup writes nothing");
  assert.equal(sim.enters, 0);
  const saved = await store.list("dongle");
  assert.equal(saved.length, 1);
  assert.deepEqual(saved[0].data, stock, "the whole flash is saved");


  // a check only: nothing written, nothing entered
  const chk = ok(await runJob(backend, "/api/patch", { device: "dongle", tweaks: ["dongle_360"], name: "Pad 360", write: false }));
  assert.match(chk.end.message, /^The check passed and nothing was written\./);
  assert.equal(sim.writes, 0);
  assert.equal(sim.enters, 0);

  // the install: update mode entered, header last, restarted, back idle with the new bank
  const r = ok(await runJob(backend, "/api/patch", { device: "dongle", tweaks: ["dongle_360"], name: "Pad 360", write: true }));
  assert.equal(sim.enters, 1);
  assert.equal(sim.restarts, 1);
  assert.equal(sim.mode, "dongle", "back as the dongle");
  assert.equal(sim.writeLog.at(-1), BASE, "the header goes last");
  assert.equal(sim.writeLog.filter((a) => a === BASE).length, 1);
  assert.equal(sim.erases, 1);
  assert.deepEqual(sim.erased[0][0], BASE);
  assert.notDeepEqual(bankOf(sim.flash), bankOf(stock), "bank A changed");
  assert.deepEqual(sim.flash.slice(0, BASE), stock.slice(0, BASE), "the bootloader is never touched");
  assert.deepEqual(sim.flash.slice(BASE + SIZE), stock.slice(BASE + SIZE), "nothing outside bank A");
  assert.match(r.end.message, /Done\. The dongle restarted with its new firmware/);
  assert.deepEqual(r.writing.at(-1), false);

  // the report now sees the tweak, and the backup is the way back
  const back = ok(await runJob(backend, "/api/restore", { device: "dongle", source: "backup", write: true }));
  assert.deepEqual(sim.flash, stock, "restored byte for byte");
  assert.match(back.end.message, /Done\./);
  assert.equal(sim.mode, "dongle");
});

// The catalog doesn't carry 8BitDo's USB descriptor (dongle_360's edit, modkit-17): taking the tweak off copies it from
// the dongle's own backups, its bank A or bank B, checked by hash; with none of them holding it, nothing is written.
test("dongle: taking dongle_360 off takes 8BitDo's descriptor from the dongle's own backups", needStock, async () => {
  const sim = await fresh();
  const stock = sim.flash.slice();
  ok(await runJob(backend, "/api/backup", { device: "dongle" }));
  ok(await runJob(backend, "/api/patch", { device: "dongle", tweaks: ["dongle_360"], name: "", write: true }));
  const off = { device: "dongle", tweaks: [], name: "", write: true };

  // from the backup taken before the tweak
  ok(await runJob(backend, "/api/patch", off));
  assert.deepEqual(sim.flash, stock, "8BitDo's 1.03 again, byte for byte");

  // only a backup taken with the tweak: its bank B (8BitDo's second copy) still holds the original
  ok(await runJob(backend, "/api/patch", { ...off, tweaks: ["dongle_360"] }));
  for (const b of await store.list("dongle")) await store.remove(b.name);
  ok(await runJob(backend, "/api/backup", { device: "dongle" }));
  ok(await runJob(backend, "/api/patch", off));
  assert.deepEqual(sim.flash, stock, "from bank B");

  // neither bank holds it: refused, nothing written
  ok(await runJob(backend, "/api/patch", { ...off, tweaks: ["dongle_360"] }));
  sim.flash.fill(0xff, 0x13000, 0x13000 + SIZE);
  for (const b of await store.list("dongle")) await store.remove(b.name);
  ok(await runJob(backend, "/api/backup", { device: "dongle" }));
  const writes = sim.writes;
  const r = await runJob(backend, "/api/patch", off);
  assert.equal(r.end.type, "error");
  assert.match(r.end.message, /doesn't carry.*Nothing was written/s);
  assert.equal(sim.writes, writes, "nothing written");
});

test("dongle: another dongle's backup, and a staged update, stop before anything is erased", needStock, async () => {
  const sim = await fresh();
  ok(await runJob(backend, "/api/backup", { device: "dongle" }));
  sim.flash[0x1e000 + 3] ^= 1;   // its unit data differs from the backup now
  const r = await runJob(backend, "/api/patch", { device: "dongle", tweaks: ["dongle_360"], write: true });
  assert.equal(r.end.type, "error");
  assert.equal(sim.erases + sim.writes, 0);
  assert.equal(sim.enters, 0);
});

test("dongle: a write lost before the header leaves it in update mode, header blank", needStock, async () => {
  const sim = await fresh();
  ok(await runJob(backend, "/api/backup", { device: "dongle" }));
  sim.lose(BASE + 46 * 20);
  const r = await runJob(backend, "/api/patch", { device: "dongle", tweaks: ["dongle_360"], write: true });
  assert.equal(r.end.type, "error");
  assert.match(r.end.message, /Use Restore to install your backup or 8BitDo's original firmware 1\.03/);
  assert.equal(sim.mode, "boot", "stays in update mode");
  assert.equal(sim.restarts, 0);
  assert.ok(sim.flash.slice(BASE, BASE + 46).every((b) => b === 0xff), "header blank");
  assert.deepEqual(r.writing.at(-1), false);
});

test("dongle: the messages, and a staged update refused", needStock, async () => {
  const sim = await fresh();
  ok(await runJob(backend, "/api/backup", { device: "dongle" }));
  sim.flash[0x1e000 + 3] ^= 1;
  const a = await runJob(backend, "/api/patch", { device: "dongle", tweaks: ["dongle_360"], write: true });
  assert.match(a.end.message, /There's no backup of this dongle/);
  sim.flash[0x1e000 + 3] ^= 1;
  sim.flash.set([0x6c, 0x4d, 0xb1, 0xae], 0x12018);
  sim.flash.set([0, 0x10, 0, 0], 0x12020);
  const b = await runJob(backend, "/api/patch", { device: "dongle", tweaks: ["dongle_360"], write: true });
  assert.match(b.end.message, /^An update is staged on this dongle/);
  assert.equal(sim.erases + sim.writes + sim.enters, 0);
});
