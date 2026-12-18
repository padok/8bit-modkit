// SPDX-License-Identifier: GPL-3.0-or-later
// main.js loads arithon's classic scripts only after the Rust core is ready, long after DOMContentLoaded: a listener
// for it there never runs (re-test 2026-12-17: Tuning's Save, Reset and Home ring buttons had no handlers).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { WEB } from "./env.js";

test("the scripts main.js loads late never wait for DOMContentLoaded", () => {
  const main = readFileSync(join(WEB, "main.js"), "utf8");
  const late = main.match(/for \(const s of \[([^\]]+)\]\) await load\(s\)/)[1].match(/"([^"]+)"/g).map((s) => s.slice(1, -1));
  assert.deepEqual(late, ["diagnostics.js", "settings.js", "app.js"]);
  for (const name of late) {
    const t = readFileSync(join(WEB, name), "utf8");
    assert.ok(!/addEventListener\("DOMContentLoaded", \(\) =>/.test(t), `${name} waits for DOMContentLoaded, which has already fired`);
  }
});
