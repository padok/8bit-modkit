// SPDX-License-Identifier: GPL-3.0-or-later
// One user of the devices at a time, across tabs too (web/hid.js; audit modkit-07 W-6). Two module instances of hid.js
// stand in for two tabs of the site; node's navigator.locks is shared between them as a browser's is between tabs.
import test from "node:test";
import assert from "node:assert/strict";
import "./env.js";

const tab1 = await import("../../web/hid.js?tab=1");
const tab2 = await import("../../web/hid.js?tab=2");

test("two tabs never use the devices at the same time", async () => {
  const dev = { opened: false, async open() { this.opened = true; }, async close() { this.opened = false; }, addEventListener() {}, removeEventListener() {} };
  const log = [];
  const work = (who) => async () => { log.push(`${who} in`); await new Promise((r) => setTimeout(r, 50)); log.push(`${who} out`); };
  await Promise.all([tab1.withLink(dev, work("a")), tab2.withLink(dev, work("b"))]);
  assert.deepEqual(log, ["a in", "a out", "b in", "b out"]);
});

test("a report the controller doesn't take fails after sendMs, where asked, instead of waiting for ever", async () => {
  const stuck = () => ({ opened: false, async open() { this.opened = true; }, async close() { this.opened = false; },
    addEventListener() {}, removeEventListener() {}, sendReport: () => new Promise(() => {}) });
  const t0 = Date.now();
  assert.equal(await tab1.withLink(stuck(), (l) => l.send(Uint8Array.of(0x81, 5, 0, 0x55)), { sendMs: 100 }), false);
  assert.ok(Date.now() - t0 < 1000);
});
