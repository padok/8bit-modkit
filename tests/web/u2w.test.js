// SPDX-License-Identifier: GPL-3.0-or-later
// The Ultimate 2 Wireless (experimental) through the wasm core against the simulated bootloader of web/dev/u2w-sim.js:
// which device answers, backups, and that a broken, partial or foreign image is refused with nothing written. This is the
// simulator's build (the Ultimate 2 Wireless on); the normal build is u2w-off.test.js, the page's flows u2w-flows.test.js.
//   python tools/build_web.py --sim && node --test tests/web/
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createU2wSim, APP_START } from "../../web/dev/u2w-sim.js";
import { loadBackendWith, WEB } from "./env.js";

const { core } = await loadBackendWith("pkg-sim");
const STOCK = process.env.MODKIT_U2W_STOCK || join(WEB, "dev", "u2w-stock.bin.local");   // your own 8BitDo u2w 1.10 .dat
const haveStock = !process.env.MODKIT_NO_STOCK && existsSync(STOCK);
const needStock = { skip: haveStock ? false : "no 8BitDo Ultimate 2 Wireless 1.10 file at web/dev/u2w-stock.bin.local" };
const REGION = 0x24000, IMAGE = 0x23800;
const quiet = () => {};

test("the models: the 2C first and as before, the Ultimate 2 Wireless experimental and only in update mode", () => {
  const m = core.models();
  assert.equal(m[0].id, "u2c");
  assert.equal(m[0].experimental, false);
  assert.ok(m[0].usb.some((u) => u.mode === "cable" && u.productId === 0x310a && u.usagePage === 0xff7a));
  const w = m.find((x) => x.id === "u2w");
  assert.equal(w.experimental, true);
  assert.equal(w.bootIdentity, 0x6012);
  assert.ok(w.usb.every((u) => u.productId === 0x3208));
});

test("the Ultimate 2's adapter, the Ultimate 2 through it, and the Ultimate 2 Bluetooth get a plain text, the 2C none", () => {
  assert.match(core.refused_device(0x2dc8, 0x6013), /adapter/);
  assert.match(core.refused_device(0x2dc8, 0x6012), /LB \+ RB/);
  assert.match(core.refused_device(0x2dc8, 0x600f), /Bluetooth/);
  assert.match(core.refused_device(0x2dc8, 0x6011), /Bluetooth/);
  assert.equal(core.refused_device(0x2dc8, 0x310a), undefined);
  assert.equal(core.refused_device(0x2dc8, 0x301c), undefined);
});

test("update mode: each identity is named, the others are refused", async () => {
  const cases = [[0x6012, "u2w"], [0x301b, "u2c"], [0x301c, "u2c-dongle"]];
  for (const [id, want] of cases) assert.equal(await core.boot_device(createU2wSim({ identity: id }).link()), want);
  for (const id of [0x6013, 0x600f, 0x6011, 0x1234]) {
    await assert.rejects(core.boot_device(createU2wSim({ identity: id }).link()), /nothing was written/);
  }
});

test("a backup reads the region twice from the Ultimate 2 only; nothing is ever erased or written", async () => {
  const sim = createU2wSim();
  const b = await core.u2w_backup(sim.link(), quiet);
  assert.equal(b.length, REGION);
  assert.deepEqual(b, sim.flash.slice(APP_START, APP_START + REGION));
  assert.equal(sim.writes(), 0);
  for (const id of [0x301b, 0x301c, 0x6013, 0x6011]) {
    const other = createU2wSim({ identity: id });
    await assert.rejects(core.u2w_backup(other.link(), quiet), /nothing was written|isn't an Ultimate 2 Wireless|dongle/);
    assert.equal(other.writes(), 0);
  }
});

test("random bytes, a partial backup or a 2C-sized file are refused, with nothing written", async () => {
  const sim = createU2wSim();
  assert.equal(core.u2w_what(sim.flash.slice(APP_START, APP_START + REGION)).state, "broken");
  for (const n of [0, 1000, REGION - 0x1000, 0x12400, 0x80000]) {
    await assert.rejects(core.u2w_plan_restore(sim.link(), new Uint8Array(n), quiet), /Nothing was written|isn't/);
  }
  await assert.rejects(core.u2w_plan_restore(sim.link(), sim.flash.slice(APP_START, APP_START + REGION), quiet));
  await assert.rejects(core.u2w_plan_restore(sim.link(), sim.flash.slice(APP_START, APP_START + IMAGE), quiet), /isn't 8BitDo's firmware 1.10/);
  assert.equal(sim.writes(), 0);
});

test("8BitDo's file for the 2C, its dongle, the adapter or another device is named and refused", () => {
  const dat = (pid, size = 0x1c + IMAGE) => { const d = new Uint8Array(size); const v = new DataView(d.buffer); v.setUint32(0, 110, true); v.setUint32(4, 0x5000, true); v.setUint32(8, size - 0x1c, true); v.setUint32(12, pid, true); return d; };
  assert.throws(() => core.u2w_stock_from_file(dat(0x6013)), /adapter/);
  assert.throws(() => core.u2w_stock_from_file(dat(0x301b)), /Ultimate 2C/);
  assert.throws(() => core.u2w_stock_from_file(dat(0x310a)), /Ultimate 2C/);
  assert.throws(() => core.u2w_stock_from_file(dat(0x1234)), /another device/);
  assert.throws(() => core.u2w_stock_from_file(dat(0x6012)), /isn't 8BitDo's firmware/);   // right header, wrong bytes
  assert.throws(() => core.u2w_stock_from_file(new Uint8Array(IMAGE)), /checksum is different/);
});

test("your own 1.10: accepted by hash, read as stock; one byte off anywhere in its main part is broken", needStock, async () => {
  const img = core.u2w_stock_from_file(new Uint8Array(readFileSync(STOCK)));
  assert.equal(img.length, IMAGE);
  const sim = createU2wSim({ image: img });
  const region = sim.flash.slice(APP_START, APP_START + REGION);
  assert.equal(core.u2w_what(region).state, "stock");
  const r = await core.u2w_read(sim.link(), quiet);
  assert.equal(r.state, "stock");
  for (const at of [0x40, 0x1000, 0x10000]) {
    const bad = region.slice();
    bad[at] ^= 1;
    assert.equal(core.u2w_what(bad).state, "broken", `byte ${at.toString(16)}`);
  }
  assert.equal(core.u2w_what(region.slice(0, REGION - 1)).state, "broken");
  // stock, but in update mode whose bootloader isn't one the tools were checked with (this sim's is random, not even
  // the simulator's made-up one): no write
  await assert.rejects(core.u2w_plan_restore(sim.link(), img, quiet), /update mode isn't the one/);
  assert.equal(sim.writes(), 0);
});

test("the catalog for the page: two tweaks, Steam over Bluetooth alone and the pack with its choices", () => {
  const c = core.u2w_catalog();
  assert.equal(c.version, 110);
  const keys = c.tweaks.map((t) => t.key);
  assert.deepEqual(keys, ["steam_bt", "pack"]);
  const pack = c.tweaks[1];
  assert.deepEqual(pack.choices.map((ch) => ch.key).sort(), ["ring", "xbox"]);
  assert.ok(c.sources.some((s) => s.license === "MIT"));
});
