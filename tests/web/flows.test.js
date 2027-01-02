// SPDX-License-Identifier: GPL-3.0-or-later
// The page's backend (backend.js, hid.js, store.js, the wasm core) against the simulated controller, in node:
//   python tools/build_web.py && node --test tests/web/
import test from "node:test";
import assert from "node:assert/strict";
import { createSim } from "../../web/dev/sim.js";
import { attach, loadBackend, resetStorage, runJob, haveStock, stockBank, downloads, WEB } from "./env.js";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const backend = await loadBackend();
const core = await import("../../web/pkg/modkit_web.js");
const store = await import("../../web/store.js");
const remind = await import("../../web/remind.js");
const INTERRUPTED = "Use Restore to install your backup or 8BitDo's original firmware 1.09. Update mode isn't affected.";
const NO_STOCK = "no 8BitDo stock bank A: put your own at web/dev/stock.bin.local (or MODKIT_STOCK_PAYLOAD); the core accepts only the real one by hash";
const needStock = { skip: haveStock ? false : NO_STOCK };

const fresh = async (opts = {}) => {
  resetStorage();
  const sim = createSim({ delay: 5, latency: 0, bank: haveStock ? stockBank() : null, ...opts });
  attach(sim);
  backend.setGrantPrompt(async () => { sim.grants++; return (await sim.hid.requestDevice()).map((dev) => ({ dev, mode: dev.kind })).find((f) => f.dev.kind === "boot") || null; });
  await backend.api("POST", "/api/accept");
  return sim;
};
const backup = async () => { const r = await runJob(backend, "/api/backup", {}); assert.equal(r.end.type, "done", r.end.message); return r; };
const bankOf = (flash) => flash.slice(0x6000, 0x6000 + 0x12400);

test("backup, then the firmware report offers it", async () => {
  const sim = await fresh();
  const r = await backup();
  assert.match(r.end.message, /^Backup saved as “controller-\d{8}-\d{6}\.bin” in this browser\. Save it to disk too: the copy in this browser is lost when the site's data is cleared\. The controller has /);
  const [saved] = await store.list("controller");
  assert.deepEqual(saved.data, sim.flash);
  const fw = await backend.api("GET", "/api/firmware");
  assert.equal(fw.error, undefined);
  assert.equal(fw.restore_backup === null, !haveStock, "a backup is offered to restore when its firmware is recognised");
  assert.deepEqual(fw.unit_backups, [saved.name]);
  assert.equal(fw.pending, false);
  if (haveStock) assert.equal(fw.known, true);
  assert.equal(sim.writes, 0, "reading writes nothing");
});

test("the version shown is Cargo.toml's, the one source (audit N-5)", async () => {
  await fresh();
  const cargo = readFileSync(join(WEB, "..", "Cargo.toml"), "utf8").match(/\[workspace\.package\][^[]*?\nversion = "([^"]+)"/)[1];
  assert.equal((await backend.api("GET", "/api/state")).version, cargo);
  assert.ok((await backend.api("POST", "/api/report", {})).text.startsWith(`8bit-modkit ${cargo} (catalog `));
});

test("nothing is accepted without the disclaimer", async () => {
  resetStorage();
  attach(createSim({ delay: 5, latency: 0 }));
  const r = await runJob(backend, "/api/patch", { tweaks: [], names: {}, write: false });
  assert.deepEqual(r.end, { type: "error", message: "Accept the disclaimer first." });
});

test("check writes nothing and leaves the controller running", needStock, async () => {
  const sim = await fresh();
  await backup();
  const before = sim.flash.slice();
  const r = await runJob(backend, "/api/patch", { tweaks: ["bt_sinput", "ring_normal", "settings", "home_hold"], names: { home_hold: "3.0 s" }, base: "backup", write: false });
  assert.equal(r.end.type, "done", r.end.message);
  assert.match(r.end.message, /^The check passed and nothing was written\. /);
  assert.deepEqual(sim.flash, before);
  assert.equal(sim.writes, 0);
  assert.equal(sim.enters, 0, "a check by cable doesn't enter update mode");
  assert.equal(sim.mode, "cable");
  assert.deepEqual(r.writing, []);
});

test("install a preset with names, reinstall unchanged, restore the backup", needStock, async () => {
  const sim = await fresh();
  await backup();
  const [saved] = await store.list("controller");
  const body = { tweaks: ["bt_sinput", "ring_normal", "settings", "home_hold"], names: { home_hold: "3.0 s", bt_xbox: "Test Pad" }, base: "backup", write: true };

  const inst = await runJob(backend, "/api/patch", body);
  assert.equal(inst.end.type, "done", inst.end.message);
  assert.match(inst.end.message, /^Installed\. The controller restarted with its new firmware\. /);
  assert.deepEqual(inst.writing, [true, false]);
  assert.equal(sim.mode, "cable");
  assert.equal(sim.restarts, 1);
  const id = core.identify(sim.flash).state;
  assert.equal(id.known, true);
  assert.ok(id.recipes.includes("bt_sinput") && id.recipes.includes("home_hold"), `flash holds ${id.recipes}`);
  assert.equal(id.names.home_hold, "3.0 s");
  assert.equal(id.names.bt_sinput, "Test Pad", "the Bluetooth name goes with the mode installed");
  assert.deepEqual(core.identify(saved.data).state.recipes, [], "the stored backup is untouched");

  const writes = sim.writes;
  const again = await runJob(backend, "/api/patch", body);
  assert.equal(again.end.type, "done", again.end.message);
  assert.equal(again.end.message, "The controller already has this firmware, so nothing was written.");
  assert.equal(again.end.unchanged, true);
  assert.equal(sim.writes, writes);

  const rest = await runJob(backend, "/api/restore", { source: "backup", backup: saved.name, write: true });
  assert.equal(rest.end.type, "done", rest.end.message);
  assert.match(rest.end.message, /^Restored\. The controller restarted with its new firmware\. /);
  assert.deepEqual(sim.flash, saved.data, "the flash is the backup again");
});

test("one name: the preview of every slot, and a name too long for one is refused", () => {
  const p = core.name_preview("Mariah's 2C");
  assert.equal(p.error ?? null, null);
  assert.deepEqual(p.slots.map((s) => s.text), ["Mariah's 2C (X/S)", "Mariah's 2C (SInput)", "Mariah's 2C (U2)", "Mariah's 2C (XUSB)", "Mariah's 2C", "Mariah's 2C (2.4G)", "Mariah's 2C (D-input)"]);
  assert.equal(p.slots[4].title, "Cable, normal mode", "by cable without the Xbox 360 identity: the name alone");
  assert.equal(p.slots[1].short, "Mariah's 2C");
  assert.deepEqual(core.name_preview("").slots.map((s) => s.text).slice(0, 4), ["8BitDo Ultimate 2C (X/S)", "8BitDo Ultimate 2C (SInput)", "8BitDo Ultimate 2C (U2)", "8BitDo Ultimate 2C Wireless Controller"]);
  assert.match(core.name_preview("x".repeat(19)).error, /too long for Bluetooth, SInput mode: .* is 28 bytes, and it holds 27\./);
  assert.match(core.name_preview("Jürgen's Controller").error, /counts as two/);
  assert.equal(core.name_preview("Jürgen’s 2C").error ?? null, null);
  assert.equal(core.name_held({ bt_sinput: "Louis's 2C (SInput)", cable_360: "8BitDo Ultimate 2C Wireless Controller", home_hold: "6.0 s" }), "Louis's 2C");
  assert.equal(core.name_held({ bt_xbox: "Mariah's 2C" }), "Mariah's 2C", "a name chosen per slot before");
  assert.equal(core.name_held({ bt_xbox: "8BitDo Ultimate 2C (X/S)" }) ?? null, null);
});

test("the name the firmware holds, as backups' file names carry it (modkit-06's rule)", () => {
  const slug = (held) => store.nameSlug(core.name_held(held) ?? "");
  assert.equal(slug({ bt_sinput: "Louis's 2C (SInput)" }), "louis_s_2c");
  assert.equal(slug({ bt_xbox: "Jürgen’s Pad (X/S)" }), "jurgen_s_pad");
  assert.equal(slug({ cable_360: "Ærø Ünïcödé (XUSB)" }), "r_unicode");   // Æ and ø have no plain letter in NFKD
  assert.equal(slug({ bt_xbox: "8BitDo Ultimate 2C (X/S)" }), "", "8BitDo's own: no name");
  assert.equal(store.nameSlug("🎮 Pad 🎮"), "pad");
  assert.equal(store.nameSlug("a".repeat(40)), "a".repeat(32));
  assert.equal(store.nameSlug("abcdefghij abcdefghij abcdefghij x"), "abcdefghij_abcdefghij_abcdefghij");
  assert.equal(store.nameSlug(""), "");
});

test("install with one name: every slot gets it with its suffix, identify reads it back; too long writes nothing", needStock, async () => {
  const sim = await fresh();
  await backup();
  const body = (name) => ({ tweaks: ["bt_sinput", "cable_360", "ring_normal", "settings"], name, names: {}, base: "backup", write: true });
  const inst = await runJob(backend, "/api/patch", body("Jürgen’s 2C"));
  assert.equal(inst.end.type, "done", inst.end.message);
  const id = core.identify(sim.flash).state;
  assert.equal(id.names.bt_sinput, "Jürgen’s 2C (SInput)");
  assert.equal(id.names.cable_360, "Jürgen’s 2C (XUSB)");
  assert.equal(core.name_held(id.names), "Jürgen’s 2C");
  const fw = await backend.api("GET", "/api/firmware");
  assert.equal(fw.names.bt_sinput.held, "Jürgen’s 2C (SInput)", "the firmware report shows the installed name");

  const writes = sim.writes;
  const long = await runJob(backend, "/api/patch", body("Mariah's Controller"));
  assert.equal(long.end.type, "error");
  assert.match(long.end.message, /too long for Bluetooth, SInput mode/);
  assert.equal(sim.writes, writes, "nothing written");

  const back = await runJob(backend, "/api/patch", body(""));
  assert.equal(back.end.type, "done", back.end.message);
  const st = core.identify(sim.flash).state;
  assert.equal(st.names.bt_sinput, "8BitDo Ultimate 2C (SInput)", "an empty name puts the tweak's own back");
  assert.equal(core.name_held(st.names) ?? null, null);
});

test("one name without the Xbox 360 tweak: the name over cable comes with it, alone, and stays on reinstall", needStock, async () => {
  const sim = await fresh();
  await backup();
  const inst = await runJob(backend, "/api/patch", { tweaks: ["bt_sinput", "ring_normal", "settings"], name: "Louis's 2C", names: {}, base: "backup", write: true });
  assert.equal(inst.end.type, "done", inst.end.message);
  let id = core.identify(sim.flash).state;
  assert.ok(id.recipes.includes("cable_name") && !id.recipes.includes("cable_360"), id.recipes.join());
  assert.equal(id.names.cable_name, "Louis's 2C");
  assert.equal(id.names.bt_sinput, "Louis's 2C (SInput)");
  // the Settings tab's Home ring card needs the level the ring starts at (probe.py's _ring_level), not null
  sim.flash[0x73000 + 25] = 0xff;
  assert.equal((await backend.api("GET", "/api/firmware")).ring_level, 0, "nothing saved: the installed level");
  sim.flash[0x73000 + 25] = 0x02;
  assert.equal((await backend.api("GET", "/api/firmware")).ring_level, 2, "saved under the installed level");
  const again = await runJob(backend, "/api/patch", { tweaks: ["bt_sinput", "ring_normal", "settings", "dim_leds"], names: {}, base: "backup", write: true });
  assert.equal(again.end.type, "done", again.end.message);
  id = core.identify(sim.flash).state;
  assert.equal(id.names.cable_name, "Louis's 2C", "a name over cable chosen before stays");
  // ticking the Xbox 360 cable mode later: the name goes along with " (XUSB)" (Louis 2026-12-17), from the page's name
  // box (filled from the names held) and from the core when the page sends none for it
  const held = core.name_held(Object.fromEntries(Object.entries(id.names).map(([k, n]) => [k, n])));
  assert.equal(held, "Louis's 2C");
  for (const body of [{ name: held, names: {} }, { names: {} }]) {
    const to360 = await runJob(backend, "/api/patch", { tweaks: ["bt_sinput", "cable_360"], base: "backup", write: true, ...body });
    assert.equal(to360.end.type, "done", to360.end.message);
    id = core.identify(sim.flash).state;
    assert.ok(id.recipes.includes("cable_360") && !id.recipes.includes("cable_name"), id.recipes.join());
    assert.equal(id.names.cable_360, "Louis's 2C (XUSB)", JSON.stringify(body));
    const back = await runJob(backend, "/api/patch", { tweaks: ["bt_sinput"], name: "Louis's 2C", names: {}, base: "backup", write: true });
    assert.equal(back.end.type, "done", back.end.message);
  }
});

test("emptying the one name puts 8BitDo's names back in every mode, the name over cable too (toolkit 22f4c49, modkit-31)", needStock, async () => {
  const sim = await fresh();
  await backup();
  const inst = await runJob(backend, "/api/patch", { tweaks: ["bt_sinput", "ring_normal", "settings"], name: "Louis's 2C", names: {}, base: "backup", write: true });
  assert.equal(inst.end.type, "done", inst.end.message);
  const cleared = await runJob(backend, "/api/patch", { tweaks: ["bt_sinput", "ring_normal", "settings"], name: "", names: {}, base: "backup", write: true });
  assert.equal(cleared.end.type, "done", cleared.end.message);
  const st = core.identify(sim.flash).state;
  assert.equal(core.name_held(st.names) ?? null, null, JSON.stringify(st.names));
  assert.equal(st.names.bt_sinput, "8BitDo Ultimate 2C (SInput)");
});

test("names chosen per mode (as 1.3.1 left them) stay on an update that sends no one name (modkit-31)", needStock, async () => {
  const sim = await fresh();
  await backup();
  const tweaks = ["bt_xbox", "cable_360", "ring_normal"];
  const inst = await runJob(backend, "/api/patch", { tweaks, names: { bt_xbox: "Couch", cable_360: "Desk (XUSB)" }, base: "backup", write: true });
  assert.equal(inst.end.type, "done", inst.end.message);
  let st = core.identify(sim.flash).state;
  assert.equal(core.names_per_mode(st.names), true);
  const again = await runJob(backend, "/api/patch", { tweaks: [...tweaks, "settings"], names: {}, base: "backup", write: true });
  assert.equal(again.end.type, "done", again.end.message);
  st = core.identify(sim.flash).state;
  assert.deepEqual([st.names.bt_xbox, st.names.cable_360], ["Couch", "Desk (XUSB)"]);
});

test("installed experimental tweaks (SInput, Charge only) are listed and counted, as the toolkit does; not installed they aren't (modkit-31)", needStock, async () => {
  const sim = await fresh();
  await backup();
  let tw = (await backend.api("GET", "/api/firmware")).tweaks.map((t) => t.key);
  assert.ok(!tw.includes("bt_sinput") && !tw.includes("charge_only"), tw.join());
  const steam = ["bt_sinput", "stick_precision", "ring_normal", "settings", "home_hold", "idle_reconnect", "battery_alerts", "charge_only"];
  const inst = await runJob(backend, "/api/patch", { tweaks: steam, names: { home_hold: "6.0 s, restart" }, base: "backup", write: true });
  assert.equal(inst.end.type, "done", inst.end.message);
  assert.ok(core.identify(sim.flash).state.recipes.includes("charge_only"));
  const read = await backend.api("GET", "/api/firmware"), on = read.tweaks.filter((t) => t.on).map((t) => t.key);
  for (const k of ["bt_mode", "charge_only", "settings", "home_hold", "idle_reconnect", "ring"]) assert.ok(on.includes(k), `${k} in ${on.join()}`);
  // modkit-47: SInput is listed as the Bluetooth mode it is, by the choice's name, in the chips and the titles
  assert.equal(read.tweaks.find((t) => t.key === "bt_mode").title, "Bluetooth mode: Steam (SInput) (experimental)");
  assert.ok(read.titles.includes("Bluetooth mode: Steam (SInput) (experimental)") && read.recipes.includes("bt_sinput"), read.titles.join());
});

test("the Xbox mode as an Elite Series 2: installed, read back, taken off again, and never alone or with SInput (modkit-35)", needStock, async () => {
  const sim = await fresh();
  await backup();
  const elite = ["bt_xbox", "bt_elite", "bt_rumble", "ring_normal"];
  const inst = await runJob(backend, "/api/patch", { tweaks: elite, base: "backup", write: true });
  assert.equal(inst.end.type, "done", inst.end.message);
  assert.deepEqual([...core.identify(sim.flash).state.recipes].sort(), [...elite, "ble_interval", "battery_table", "ota_block", "bt_plain_icon"].sort());
  const read = await backend.api("GET", "/api/firmware");
  assert.ok(read.recipes.includes("bt_elite") && read.recipes.includes("bt_xbox"), read.recipes.join());
  // modkit-47: one entry for the Elite and Xbox, named as the choice, in the chips and the titles (counted once)
  assert.deepEqual(read.tweaks.filter((t) => t.key.startsWith("bt_") && t.key !== "bt_rumble" && t.key !== "bt_rumble_long"), [{ key: "bt_mode", title: "Bluetooth mode: Xbox Elite (experimental)", on: true }]);
  assert.deepEqual(read.titles.filter((t) => /Xbox/.test(t)), ["Bluetooth mode: Xbox Elite (experimental)"]);
  assert.equal(read.titles.length, read.title_keys.length);
  const off = await runJob(backend, "/api/patch", { tweaks: ["bt_xbox", "bt_rumble", "ring_normal"], base: "backup", write: true });
  assert.equal(off.end.type, "done", off.end.message);
  assert.ok(!core.identify(sim.flash).state.recipes.includes("bt_elite"));
  for (const bad of [["bt_elite"], ["bt_sinput", "bt_elite"]]) {
    const r = await runJob(backend, "/api/patch", { tweaks: bad, base: "backup", write: true });
    assert.equal(r.end.type, "error", bad.join());
  }
});

test("install on a stock file as the base", needStock, async () => {
  const sim = await fresh();
  await backup();
  const file = await runJob(backend, "/api/patch", { tweaks: ["ring_normal", "settings", "home_hold"], names: { home_hold: "2.0 s" }, base: "file", write: true });
  assert.equal(file.end.type, "error");
  assert.match(file.end.message, /^Choose 8BitDo's firmware file first/);
  await store.save("stock", stockBank());
  const ok = await runJob(backend, "/api/patch", { tweaks: ["ring_normal", "settings", "home_hold"], names: { home_hold: "2.0 s" }, base: "file", write: true });
  assert.equal(ok.end.type, "done", ok.end.message);
  assert.equal(core.identify(sim.flash).state.names.home_hold, "2.0 s");
});

test("a synthetic stock is not accepted as the base", { skip: haveStock ? "a real stock is present, so the synthetic one isn't used" : false }, async () => {
  const sim = await fresh();
  await backup();
  await store.save("stock", bankOf(sim.flash));
  const r = await runJob(backend, "/api/patch", { tweaks: ["ring_normal", "settings", "home_hold"], names: {}, base: "file", write: false });
  assert.equal(r.end.type, "error");
  assert.match(r.end.message, /isn't 8BitDo's firmware 1\.09 for the Ultimate 2C: its checksum is different\.$/);
});

test("another controller's backup is not used", needStock, async () => {
  const sim = await fresh();
  const other = createSim({ delay: 5, latency: 0, seed: 99, bank: stockBank() });
  await store.save("controller", other.flash);
  const r = await runJob(backend, "/api/patch", { tweaks: ["ring_normal", "settings", "home_hold"], names: { home_hold: "3.0 s" }, base: "backup", write: true });
  assert.equal(r.end.type, "error");
  assert.equal(r.end.message, "There's no backup of this controller. Back it up first, connected by cable.");
  assert.equal(sim.writes, 0);
  assert.equal(sim.enters, 0);
  const fw = await backend.api("GET", "/api/firmware");
  assert.deepEqual(fw.unit_backups, []);
});

test("a pending update stops a write", needStock, async () => {
  const sim = await fresh();
  await backup();
  sim.stage();
  const fw = await backend.api("GET", "/api/firmware");
  assert.equal(fw.pending, true);
  const r = await runJob(backend, "/api/patch", { tweaks: ["ring_normal", "settings", "home_hold"], names: { home_hold: "3.0 s" }, base: "backup", write: true });
  assert.equal(r.end.type, "error");
  assert.match(r.end.message, /^A firmware update is pending on this controller/);
  assert.match(r.end.message, /Nothing was written\./);
  assert.equal(sim.writes, 0);
  assert.equal(sim.enters, 0);
});

test("a lost write is reported as interrupted; the controller stays in update mode, no restart", needStock, async () => {
  const sim = await fresh();
  await backup();
  sim.lose(0x6000);
  const r = await runJob(backend, "/api/patch", { tweaks: ["ring_normal", "settings", "home_hold"], names: { home_hold: "3.0 s" }, base: "backup", write: true });
  assert.equal(r.end.type, "error");
  assert.ok(r.end.message.endsWith(INTERRUPTED), r.end.message);
  assert.equal(sim.mode, "boot", "still in update mode, where Restore works");
  assert.equal(sim.restarts, 0, "no restart was sent");
  assert.deepEqual(r.writing.at(-1), false);
});

test("the update-mode device opens on a later try: the install goes on (audit W-2)", needStock, async () => {
  const sim = await fresh();
  await backup();
  sim.failOpen = 2;
  const r = await runJob(backend, "/api/patch", { tweaks: ["ring_normal", "settings", "home_hold"], names: { home_hold: "3.0 s" }, base: "backup", write: true });
  assert.equal(r.end.type, "done", r.end.message);
  assert.equal(sim.failOpen, 0);
  assert.ok(sim.writes > 0);
});

test("the update-mode device won't open: nothing written, and the person is told how to get out of update mode (audit W-2)", needStock, async () => {
  const sim = await fresh();
  await backup();
  sim.failOpen = 99;
  const r = await runJob(backend, "/api/patch", { tweaks: ["ring_normal", "settings", "home_hold"], names: { home_hold: "3.0 s" }, base: "backup", write: true });
  assert.equal(r.end.type, "error");
  assert.match(r.end.message, /^The controller is in update mode, but the browser couldn't open it, so nothing was written\. Close other apps or tabs that use it\. Unplug it, hold Home for about 12 seconds until it turns off, then connect it again\.$/);
  assert.equal(sim.writes, 0);
  assert.deepEqual(r.writing.at(-1) ?? false, false);
});

test("update mode not reached: nothing written, the person is asked once", needStock, async () => {
  const sim = await fresh();
  await backup();
  sim.noBoot = true;
  const asked = [];
  backend.setGrantPrompt(async (text, modes) => { asked.push([text, modes]); return null; });
  const r = await runJob(backend, "/api/patch", { tweaks: ["ring_normal", "settings", "home_hold"], names: { home_hold: "3.0 s" }, base: "backup", write: true });
  assert.equal(r.end.type, "error");
  assert.match(r.end.message, /^The controller didn't appear in update mode, so nothing was written\. /);
  assert.match(r.end.message, /turn the controller fully off, then hold LB \+ RB/);
  assert.equal(asked.length, 1);
  assert.deepEqual(asked[0][1], ["boot"]);
  assert.equal(sim.writes, 0);
  assert.equal(sim.restarts, 0);
});

const own = (name) => ({ get: () => name });
test("a backup never downloads on its own: a reminder to save it stays until it is saved or dismissed (Louis 2026-12-16)", async () => {
  const sim = await fresh();
  downloads.length = 0;
  const r = await backup();
  const [saved] = await store.list("controller");
  assert.equal(downloads.length, 0, "nothing downloads on its own");
  assert.equal(r.end.backup, saved.name, "the page is told which file, for its reminder");
  assert.deepEqual(remind.pending(), [saved.name]);
  assert.equal(await remind.save(saved.name), true);
  assert.equal(downloads.length, 1);
  assert.equal(downloads[0].name, saved.name);
  assert.deepEqual(new Uint8Array(await downloads[0].blob.arrayBuffer()), sim.flash, "the file is the backup, byte for byte");
  assert.deepEqual(remind.pending(), [], "saved: the reminder goes");
});

test("a dismissed reminder goes, others stay; reminders of deleted backups go too", async () => {
  await fresh();
  downloads.length = 0;
  await backup();
  await new Promise((r) => setTimeout(r, 1100));   // the next backup gets the next second's name
  await backup();
  const names = (await store.list("controller")).map((b) => b.name);
  assert.equal(remind.pending().length, 2);
  remind.dismiss(names[0]);
  assert.deepEqual(remind.pending(), [names[1]]);
  await store.remove(names[1]);
  await remind.prune();
  assert.deepEqual(remind.pending(), []);
  assert.equal(downloads.length, 0);
});

test("a backup file imported when the browser has none is this unit's backup again (modkit-06)", async () => {
  const sim = await fresh();
  downloads.length = 0;
  await backup();
  await remind.save((await store.list("controller"))[0].name);
  const file = new Uint8Array(await downloads[0].blob.arrayBuffer());
  assert.deepEqual((await backend.api("GET", "/api/firmware")).unit_backups.length, 1);
  resetStorage();   // another computer, or the site's data cleared
  assert.deepEqual((await backend.api("GET", "/api/firmware")).unit_backups, [], "nothing kept: Restore must ask for the file");
  await store.save("controller", file, downloads[0].name);   // what the page's Import does with the chosen file
  assert.deepEqual((await backend.api("GET", "/api/firmware")).unit_backups, [downloads[0].name]);
  const other = createSim({ delay: 5, latency: 0, bank: haveStock ? stockBank() : null });
  other.flash[0x100] ^= 0xff;   // a file from some other unit would not match this one: the unit check stays as it is
  assert.notDeepEqual(other.flash, sim.flash);
});

test("a backup's file name carries the device's own name, the old form still reads", () => {
  const d = new Date(2026, 11, 16, 9, 30, 5);
  assert.equal(store.backupName("controller", "", d), "controller-20261216-093005.bin");
  assert.equal(store.backupName("dongle", "Louis's 2C", d), "dongle-louis_s_2c-20261216-093005.bin");
  assert.equal(store.taken("controller-louis_s_2c-20261216-093005.bin"), store.taken("controller-20261216-093005.bin"));
  assert.equal(store.when("dongle-jurgen_s_pad-20261216-093005+1.bin"), "20261216-093005");
  assert.equal(store.when("controller-20261216-093005.bin"), "20261216-093005");
});

test("the Ultimate 2 mode (modkit-42): install with a name, read back, then back to SInput, then the backup again", needStock, async () => {
  const sim = await fresh();
  await backup();
  const before = bankOf(sim.flash);
  const inst = await runJob(backend, "/api/patch", { tweaks: ["bt_u2", "cable_360", "ring_normal", "settings"], name: "Mariah's 2C", names: {}, base: "backup", write: true });
  assert.equal(inst.end.type, "done", inst.end.message);
  let id = core.identify(sim.flash).state;
  assert.ok(id.known && id.recipes.includes("bt_u2") && !id.recipes.includes("bt_sinput") && !id.recipes.includes("bt_xbox"), id.recipes.join());
  assert.equal(id.names.bt_u2, "Mariah's 2C (U2)");
  assert.equal(core.name_held(id.names), "Mariah's 2C", "one name read back from every mode");
  const fw = await backend.api("GET", "/api/firmware");
  assert.ok(fw.known && fw.recipes.includes("bt_u2"), "the page recognises it");
  assert.equal(fw.names.bt_u2.held, "Mariah's 2C (U2)");
  // a Bluetooth name sent as the Xbox mode's goes with the mode installed, as for SInput
  const named = await runJob(backend, "/api/patch", { tweaks: ["bt_u2", "ring_normal", "settings"], names: { bt_xbox: "Test Pad" }, base: "backup", write: true });
  assert.equal(named.end.type, "done", named.end.message);
  assert.equal(core.identify(sim.flash).state.names.bt_u2, "Test Pad");
  // back to SInput: one Bluetooth mode, the Ultimate 2's code gone
  const back = await runJob(backend, "/api/patch", { tweaks: ["bt_sinput", "ring_normal", "settings"], names: {}, base: "backup", write: true });
  assert.equal(back.end.type, "done", back.end.message);
  id = core.identify(sim.flash).state;
  assert.ok(id.recipes.includes("bt_sinput") && !id.recipes.includes("bt_u2"), id.recipes.join());
  const [saved] = await store.list("controller");
  const restore = await runJob(backend, "/api/restore", { source: "backup", backup: saved.name, write: true });
  assert.equal(restore.end.type, "done", restore.end.message);
  assert.deepEqual(bankOf(sim.flash), before, "the backup again");
});

test("the Ultimate 2 mode and another Bluetooth mode can't be installed together", needStock, async () => {
  await fresh();
  await backup();
  for (const other of ["bt_sinput", "bt_xbox"]) {
    const r = await runJob(backend, "/api/patch", { tweaks: ["bt_u2", other], names: {}, base: "backup", write: false });
    assert.equal(r.end.type, "error", other);
  }
});

test("Star and square as paddles Off (modkit-45): installs as the mode's _jobs, reads back, moves from Ultimate 2 to SInput and back, then On", needStock, async () => {
  await fresh();
  await backup();
  const install = async (tweaks) => {
    const r = await runJob(backend, "/api/patch", { tweaks, names: {}, base: "backup", write: true });
    assert.equal(r.end.type, "done", `${tweaks}: ${r.end.message}`);
    return (await backend.api("GET", "/api/firmware")).recipes;
  };
  let got = await install(["bt_u2", "ring_normal", "settings"]);
  assert.ok(got.includes("bt_u2") && !got.some((k) => k.endsWith("_jobs")), `On, the default: ${got}`);
  got = await install(["bt_u2", "bt_u2_jobs", "ring_normal", "settings"]);
  assert.ok(got.includes("bt_u2") && got.includes("bt_u2_jobs") && !got.includes("bt_sinput_jobs"), `Off read back: ${got}`);
  got = await install(["bt_sinput", "bt_sinput_jobs", "ring_normal", "settings"]);
  assert.ok(got.includes("bt_sinput") && got.includes("bt_sinput_jobs") && !got.includes("bt_u2") && !got.includes("bt_u2_jobs"), `SInput, Off: ${got}`);
  got = await install(["bt_u2", "ring_normal", "settings"]);
  assert.ok(got.includes("bt_u2") && !got.some((k) => k.endsWith("_jobs")), `back to the Ultimate 2, On: ${got}`);
  got = await install(["bt_xbox", "bt_elite", "bt_elite_jobs", "bt_rumble", "ring_normal"]);
  assert.ok(got.includes("bt_elite") && got.includes("bt_elite_jobs"), `the Elite, Off: ${got}`);
  for (const bad of [["bt_u2_jobs"], ["bt_sinput", "bt_u2_jobs"], ["bt_xbox", "bt_elite_jobs"]]) {
    const r = await runJob(backend, "/api/patch", { tweaks: bad, names: {}, base: "backup", write: false });
    assert.equal(r.end.type, "error", `${bad} is refused`);
  }
});
