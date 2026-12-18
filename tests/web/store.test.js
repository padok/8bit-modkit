// SPDX-License-Identifier: GPL-3.0-or-later
// Keeping backups in this browser (web/store.js) against the stand-in IndexedDB of env.js, in node:
//   node --test tests/web/
import test from "node:test";
import assert from "node:assert/strict";
import { resetStorage, fillQuota } from "./env.js";

const store = await import("../../web/store.js");

test("a backup that reads back with other bytes (same length) is not kept, as the toolkit compares the bytes", async () => {
  resetStorage();
  const name = "controller-20261216-120000.bin";
  const clone = globalThis.structuredClone;
  let kept = false;
  globalThis.structuredClone = (v) => {   // the stand-in store keeps a clone (put, then get): flip one bit of what it keeps
    const c = clone(v);
    if (!kept && c && c.name === name && c.data instanceof Uint8Array) { c.data[5] ^= 1; kept = true; }
    return c;
  };
  try {
    await assert.rejects(store.save("controller", new Uint8Array(64).fill(7), name), /didn't read back identically/);
  } finally {
    globalThis.structuredClone = clone;
  }
  assert.equal(await store.get(name), null);   // the damaged copy was removed
});

test("a backup that reads back identically is kept under its name", async () => {
  resetStorage();
  const data = Uint8Array.from({ length: 64 }, (_, i) => i);
  const b = await store.save("dongle", data, "dongle-20261216-120000.bin");
  assert.equal(b.name, "dongle-20261216-120000.bin");
  assert.deepEqual((await store.get(b.name)).data, data);
});

test("a full disk (the transaction aborts) fails the save with a message, instead of waiting for ever (audit W-3)", async () => {
  resetStorage();
  fillQuota(true);
  try {
    const hang = new Promise((resolve) => setTimeout(() => resolve("hangs"), 2000));
    const got = await Promise.race([store.save("controller", new Uint8Array(64), "controller-20261216-120000.bin").then(() => "saved", (e) => e), hang]);
    assert.ok(got instanceof Error, `expected an error, got ${got}`);
    assert.match(got.message, /^This browser couldn't keep the file: .*disk space/);
  } finally {
    fillQuota(false);
  }
});
