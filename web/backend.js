// SPDX-License-Identifier: GPL-3.0-or-later
// What the toolkit's local server (u2c_customfw/web/server.py and cli.py) does, in the browser: the same calls and answers,
// so the page stays as arithon wrote it. The firmware logic is the Rust core (pkg/, from crates/web); the device is
// WebHID (hid.js); backups stay in this browser (store.js).
import init, * as core from "./pkg/modkit_web.js";
import * as hid from "./hid.js";
import * as store from "./store.js";
import * as remind from "./remind.js";
import { BT_KEYS, btTitles, btChip, usbChip } from "./options-model.js";

export let VERSION = "", CAT = null, DONGLE = null, U2W = null;
export async function ready() {
  await init();
  VERSION = core.version();   // Cargo.toml's, the one source
  CAT = core.catalog(); DONGLE = core.dongle_catalog();
  U2W = core.u2w_catalog();   // null in the normal build: the Ultimate 2 Wireless is off there, in the core
  hid.addRefused(core.refused_usb());
}
const recipe = (k) => CAT.recipes.find((r) => r.key === k);

const BOOT_HELP = "Turn the controller fully off, then hold LB + RB while plugging in the cable. The small light below the Home ring will blink white.";
const RESTARTED = "The controller restarted with its new firmware.";
const REPLUG = "The controller hasn't come back yet. Unplug it, hold Home for about 12 seconds until it turns off, then connect it again.";
const PAIR_AGAIN = "If you changed a Bluetooth tweak, remove the controller from your system's Bluetooth devices and pair it again.";
const INSTALLED = `Installed. {} ${PAIR_AGAIN}`;
const RESTORED = `Restored. {} ${PAIR_AGAIN}`;
const NOT_ENTERED = "The controller didn't appear in update mode, so nothing was written. If the small light below the Home ring is blinking white, it is in update mode: choose it when the browser asks, then try again. If it isn't blinking, ";
const UNCHANGED = "The controller already has this firmware, so nothing was written.";
const CHECKED = "The check passed and nothing was written.";
const DONGLE_DONE = "Done. The dongle restarted with its new firmware. Turn the controller on to use it.";
const DONGLE_REPLUG = "Done. Unplug the dongle and plug it back in, then turn the controller on to use it.";
const SETTINGS_MISSING = "Controller settings isn't installed. Install it in the Firmware tab to change the sticks, triggers, buttons and vibration.";
const NO_ANSWER = "The controller didn't answer. Check the cable and try again.";
const NO_OPEN = `The controller is in update mode, but the browser couldn't open it, so nothing was written. Close other apps or tabs that use it. ${REPLUG.slice(REPLUG.indexOf("Unplug"))}`;
const DONGLE_NO_OPEN = "The dongle is in update mode, but the browser couldn't open it, so nothing was written. Close other apps or tabs that use it, then unplug the dongle and plug it back in.";
const CONTROLLER_MODES = ["cable", "cable_360", "boot", "dongle"];

class Exit extends Error {}

// ---- devices, and asking the person for one when the browser needs a click ----

/** A device in these modes: found, or chosen by the person in the browser's dialog (which needs their click). */
export let grantPrompt = async (text, modes) => null;   // the page sets this; see app.js
export function setGrantPrompt(f) { grantPrompt = f; }

async function follow(modes, ms, prompt) {
  const f = await hid.waitFor(modes, ms);
  if (f || !prompt) return f;
  return grantPrompt(prompt, modes);
}

async function pick(modes) {
  const present = (await hid.list()).filter((f) => CONTROLLER_MODES.includes(f.mode));
  if (present.length > 1) throw new Exit("More than one device is connected. Unplug all but one controller.");
  if (!present.length || !modes.includes(present[0].mode)) {
    if (present.length && present[0].mode === "dongle") throw new Exit("That is the 2.4 GHz dongle, and this only works with the controller.");
    throw new Exit(`No controller found. Connect it by cable and choose it with Connect, or put it in update mode. ${BOOT_HELP}`);
  }
  return present[0];
}

const kindOf = (mode) => (mode === "boot" ? "boot" : "cable");

/** An Ultimate 2 Wireless in update mode, in a build with it. In the normal build this is never true, and the core's
 *  2C calls refuse it themselves. */
async function isU2w(f) {
  return !!U2W && f.mode === "boot" && await hid.withLink(f.dev, (l) => core.boot_identify(l)) === 0x6012;
}

async function dongleInBoot(f) {
  return f.mode === "boot" && await hid.withLink(f.dev, (l) => core.boot_identify(l)) === 0x301c;
}

// ---- backups ----

async function unitBackups(link, mode, whole) {
  const u = await core.read_unit(link, kindOf(mode), whole);
  return (await store.list("controller")).filter((b) => core.backup_matches(b.data, u.boot, u.mac));
}

async function backupFor(link, mode, recognised = false, name = null) {
  const found = await unitBackups(link, mode, true);
  if (!found.length) throw new Exit("There's no backup of this controller. Back it up first, connected by cable.");
  if (name) {   // the one picked on the page: it must be this controller's and recognised
    const b = found.find((b) => b.name === name);
    if (!b || !core.identify(b.data).state.known) throw new Exit("The backup to restore isn't the one shown, so nothing was written. Check again.");
    return b;
  }
  if (!recognised) return found[0];
  const b = found.find((b) => core.identify(b.data).state.known);
  if (!b) throw new Exit("None of this controller's backups has firmware this app recognises, so nothing was written. You can restore the original firmware 1.09 instead.");
  return b;
}

/** 8BitDo's 1.09 bank A: from a backup, or from the firmware file the person chose. */
async function stockFor(base) {
  if (base === "file") {
    const s = (await store.list("stock"))[0];
    if (!s) throw new Exit("Choose 8BitDo's firmware file first: Original firmware from → 8BitDo's File.");
    return core.stock_from_file(s.data);
  }
  const s = core.find_original((await store.list("controller")).map((b) => b.data));
  if (!s) throw new Exit("None of your backups contains the original firmware 1.09. Choose 8BitDo's firmware file instead: Original firmware from → 8BitDo's File.");
  return s;
}

async function anyStock() {
  return core.find_original((await store.list("controller")).map((b) => b.data))
    || await stockFor("file").catch(() => { throw new Exit("None of your backups contains the original firmware 1.09, and no firmware file from 8BitDo was chosen."); });
}

// ---- the calls the page makes ----

let accepted = () => localStorage.getItem("8bit-modkit.accepted") === "1";
const u2wAccepted = () => localStorage.getItem("8bit-modkit.u2w-accepted") === "1";   // the experimental notice, once: it never turns the Ultimate 2 Wireless on

async function state() {
  const devices = (await hid.list()).map((f) => ({ mode: f.mode, vendor: f.dev.vendorId, product: f.dev.productId, name: f.dev.productName }));
  return { version: VERSION, accepted: accepted(), u2w: !!U2W, u2w_accepted: !!U2W && u2wAccepted(), devices, backups: await store.names("controller"), disclaimer: DISCLAIMER };
}

async function firmware() {
  const all = await hid.list(), ours = all.filter((f) => CONTROLLER_MODES.includes(f.mode));
  if (ours.length > 1) return { error: "More than one device is connected. Unplug all but one controller." };
  const refused = all.find((f) => f.mode === "refused");
  if (!ours.length && refused) return { device: "refused", refused: core.refused_device(refused.dev.vendorId, refused.dev.productId) };   // never opened
  if (!ours.length) return { note: "Connect it by cable and choose it with Connect, or put it in update mode." };
  const f = ours[0];
  try {
    if (f.mode === "boot") {   // who is in update mode: the 2C, its dongle, the Ultimate 2 Wireless (in a build with it), or refused
      let who;
      try { who = await hid.withLink(f.dev, (l) => core.boot_device(l)); } catch (e) { return { device: "refused", refused: e.message }; }
      if (who === "u2c-dongle") return await dongleReport(f, true);
      if (who === "u2w") return await u2wReport(f);
    }
    if (f.mode === "dongle") return await dongleReport(f, false);
    return await hid.withLink(f.dev, async (link) => {
      const p = await core.read_firmware(link, kindOf(f.mode));
      const here = await unitBackups(link, f.mode, false);   // shown only; writes check the bootloader too
      const pick = here.find((b) => core.identify(b.data).state.known);
      const keys = p.shown, st = p.state;
      const ring = keys.filter((k) => recipe(k).group === "ring").map((k) => recipe(k).title);
      return {
        known: st.known, recipes: keys, version: p.version, version_from: p.version_from, pending: p.pending, boot_identity: p.boot_identity,
        outdated: st.outdated, update: p.update, ring_level: p.ring_level ?? null,
        restore_backup: pick ? { name: pick.name, taken: store.taken(pick.name), firmware: core.identify(pick.data).describe } : null,
        restore_choices: here.filter((b) => core.identify(b.data).state.known)
          .map((b) => ({ name: b.name, taken: store.taken(b.name), firmware: core.identify(b.data).describe })),
        unit_backups: here.map((b) => b.name).sort(),
        // the Bluetooth mode once, by the page's choice (modkit-47): the Elite and Xbox are one entry; title_keys says whose
        ...((ts) => ({ titles: ts.map((x) => x.title), title_keys: ts.map((x) => x.key) }))(btTitles(keys, (k) => recipe(k).title)),
        names: Object.fromEntries(CAT.recipes.filter((r) => r.name).map((r) => [r.key, { label: r.name.label, default: r.name.default, max: r.name.max_len, held: st.names[r.key] }])),
        tweaks: [btChip(keys), ...CAT.recipes.filter((r) => !BT_KEYS.includes(r.key) && core.shown([r.key]).length && r.group !== "ring" && r.key !== "fixes" && (!r.experimental || keys.includes(r.key)))   // experimental ones when installed, as the toolkit's server; the Bluetooth mode as one chip
          .map((r) => r.key === "cable_360" ? usbChip(keys) : ({ key: r.key, title: r.title, on: keys.includes(r.key) || (r.group === "idle" && keys.includes("fixes")) })),
          { key: "ring", title: ring[0] || "Home ring: normal", on: ring.length > 0 }],
      };
    });
  } catch (e) { return { error: e.message }; }
}

const sameBytes = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

async function dongleBackups(unit) {
  return (await store.list("dongle")).filter((b) => sameBytes(core.dongle_unit_of(b.data), unit));
}

async function dongleReport(f, inBoot) {
  const d = await hid.withLink(f.dev, (l) => core.dongle_read(l, inBoot));
  const found = await dongleBackups(d.unit);
  const pick = found.find((b) => core.dongle_analyse(b.data).known);
  return {
    device: "dongle", paired: false, boot: inBoot, backed: found.length > 0,
    restore_backup: pick ? { name: pick.name, taken: store.taken(pick.name), firmware: core.dongle_analyse(pick.data).describe } : null,
    restore_choices: found.filter((b) => core.dongle_analyse(b.data).known)
      .map((b) => ({ name: b.name, taken: store.taken(b.name), firmware: core.dongle_analyse(b.data).describe })),
    stock_ok: d.state.known || !!pick, known: d.state.known, version: d.version,
    tweaks: DONGLE.tweaks.map((t) => ({ key: t.key, title: t.title, on: d.state.tweaks.includes(t.key) })),
    names: Object.fromEntries(Object.entries(DONGLE.names).map(([k, n]) => [k, { label: n.label, default: n.default, max: (n.size - 2) / 2, held: d.state.names[k] ?? null }])),
  };
}

// ---- jobs: backup, patch, restore, with the toolkit's wording ----

async function jobBackup(a) {
  const f = await pick(["cable", "cable_360", "boot", "dongle"]);
  if (await isU2w(f)) {
    const data = await hid.withLink(f.dev, (l) => core.u2w_backup(l, a.progress));
    await keepBackup(a, "u2w", data, null, `The controller has ${u2wDescribe(core.u2w_what(data))}.`);
    return;
  }
  if (f.mode === "dongle") {
    const data = await hid.withLink(f.dev, (l) => core.dongle_backup(l, a.progress));
    const an = core.dongle_analyse(data);
    await keepBackup(a, "dongle", data, an.names, `The dongle has ${an.describe}.`);
    return;
  }
  const data = await hid.withLink(f.dev, (l) => core.backup(l, kindOf(f.mode), a.progress));
  const id = core.identify(data);
  await keepBackup(a, "controller", data, id.state.names, `The controller has ${id.describe}.`);
}

/** Keep a backup in this browser; nothing downloads on its own (Louis 2026-12-16): the page reminds the person to save
 *  it to disk until they do or dismiss it (remind.js; a.backup is its name). */
async function keepBackup(a, kind, data, names, what) {
  const own = names ? core.name_held(names) ?? "" : "";
  const b = await store.save(kind, data, store.backupName(kind, own));
  a.backup = b.name;
  remind.add(b.name);
  a.say(`Backup saved as “${b.name}” in this browser. Save it to disk too: the copy in this browser is lost when the site's data is cleared. ${what}`);
}

function say(a, plan, write) {   // the toolkit's _write, before writing: false when there's nothing to write
  if (!plan.changes) { a.unchanged = true; a.say(UNCHANGED); return false; }
  if (!write) { a.say(`${CHECKED} ${plan.summary}`); return false; }
  a.say(plan.summary);
  return true;
}

/** By cable, check through the update channel first, so a check leaves the controller as it is. Only to write, put it in
 *  update mode, check again there and write; then restart it, unless a write began and failed (Restore works there). */
async function planAndWrite(a, f, plan, done) {
  if (f.mode !== "boot") {
    const first = await hid.withLink(f.dev, async (l) => { await core.app_open(l); return plan(l, "cable"); });
    if (!a.write || !first.changes) { say(a, first, false); return; }
  }
  const entered = f.mode !== "boot";
  let boot = f;
  if (entered) {
    await hid.withLink(f.dev, (l) => core.enter_update_mode(l));
    boot = await follow(["boot"], 8000, "The controller restarted into update mode. Choose it so the app can write to it.");
    if (!boot) throw new Exit(NOT_ENTERED + BOOT_HELP[0].toLowerCase() + BOOT_HELP.slice(1));
  }
  let restart = false, wrote = false;
  try {
    await hid.withLink(boot.dev, async (l) => {
      try {
        const p = await plan(l, "boot");
        if (say(a, p, a.write)) {
          a.writing(true);
          await core.apply(l, p, a.progress);
          wrote = true;
        }
        restart = entered || wrote;
      } catch (e) {
        restart = entered && !e.wrote;   // a write that began and failed stays in update mode, for Restore
        throw e;
      } finally {
        if (restart) await core.boot_restart(l);
      }
    });
  } catch (e) {
    if (e && e.open) throw new Exit(NO_OPEN);   // never opened: nothing was sent, and it can't be told to restart
    throw e;
  } finally { a.writing(false); }
  if (restart) {
    const back = await follow(["cable", "cable_360"], 10000, null);
    if (wrote) a.say(done.replace("{}", back ? RESTARTED : REPLUG));
  }
}

/** Ours: the one name typed in the page (body.name) as each installed slot's name, with the slot's suffix; "" puts the
 *  tweak's own (8BitDo's) back. Without body.name, the names sent per slot, as the toolkit's page sends them. */
function withName(name, keys, names) {
  if (typeof name !== "string") return { ...names };
  const out = { ...names };
  for (const k of keys) {
    const text = core.name_for_slot(name, k);   // throws if the name doesn't fit a slot
    if (text !== null && text !== undefined) out[k] = text;
    else if (core.name_preview("").slots.some((s) => s.key === k)) out[k] = "";
  }
  return out;
}

async function jobPatch(a) {
  const f = await pick(["boot", "cable", "cable_360", "dongle"]);
  const dongle = f.mode === "dongle" || await dongleInBoot(f);
  if (a.device && (a.device === "dongle") !== dongle) throw new Exit(`The ${dongle ? "controller" : "dongle"} the window showed isn't connected anymore, so nothing was written. Check again.`);
  if (dongle) return dongleChange(a, f, { tweaks: a.tweaks, chosen: withName(a.name, a.tweaks, a.names) });
  const keys = core.with_hidden(a.tweaks);
  // one name holds by cable too: without the Xbox 360 identity the name-only tweak comes with it (as the toolkit's --name)
  if (typeof a.name === "string" && a.name.trim() && keys.length && !keys.includes("cable_360") && !keys.includes("cable_name")) keys.push("cable_name");
  const names = withName(a.name, keys, a.names);
  const btMode = ["bt_sinput", "bt_u2"].find((k) => keys.includes(k));
  if ("bt_xbox" in names && btMode) { names[btMode] = names.bt_xbox; delete names.bt_xbox; }   // the Bluetooth name goes with the mode installed
  for (const k of Object.keys(names)) if (!keys.includes(k)) delete names[k];
  // the name emptied: 8BitDo's goes back by cable too, though the core keeps a name over cable chosen before (as the
  // toolkit's patch.py, 22f4c49); "" there is 8BitDo's own
  if (typeof a.name === "string" && !a.name.trim() && keys.length && !keys.includes("cable_360")) names.cable_name = "";
  if (names.home_hold) core.check_home_hold(names.home_hold);
  const stock = await stockFor(a.base);
  await planAndWrite(a, f, async (l, mode) => {
    const b = await backupFor(l, mode);
    return core.plan_patch(l, b.data, stock, keys, names, mode);
  }, INSTALLED);
}

async function jobRestore(a) {
  const f = await pick(["boot", "cable", "cable_360", "dongle"]);
  const dongle = f.mode === "dongle" || await dongleInBoot(f);
  if (a.device && (a.device === "dongle") !== dongle) throw new Exit(`The ${dongle ? "controller" : "dongle"} the window showed isn't connected anymore, so nothing was written. Check again.`);
  if (dongle) return dongleChange(a, f, { source: a.source });
  const stock = a.source === "stock" ? await anyStock() : null;
  await planAndWrite(a, f, async (l, mode) => {
    const want = a.source === "backup" ? (a.backup || a.expect || null) : null;
    const b = await backupFor(l, mode, a.source === "backup", want);
    return core.plan_restore(l, b.data, a.source, `“${b.name}”, made on ${store.taken(b.name)}`, stock, !!a.force_unknown, mode);
  }, RESTORED);
}

async function dongleChange(a, f, { tweaks = [], chosen = {}, source = null }) {
  const inBoot = f.mode === "boot";
  const d = await hid.withLink(f.dev, (l) => core.dongle_read(l, inBoot));
  if (core.dongle_staged(d.record)) throw new Exit("An update is staged on this dongle, and its update-mode code would install it over the new firmware the next time it starts. Nothing was written. Unplug the dongle and plug it back in once, then try again.");
  const found = await dongleBackups(d.unit);
  if (!found.length) throw new Exit("There's no backup of this dongle. Back it up first, with the dongle connected on its own.");
  const bankOf = (b) => b.data.slice(DONGLE.layout.BASE, DONGLE.layout.BASE + DONGLE.layout.SIZE);
  let next, what;
  if (source === "backup") {
    const want = a.backup || a.expect || null;
    const p = found.find((b) => (!want || b.name === want) && core.dongle_analyse(b.data).known);
    if (!p && !want) throw new Exit("None of this dongle's backups has firmware this app recognises, so nothing was written. You can restore the original firmware 1.03 instead.");
    if (!p) throw new Exit("The backup to restore isn't the one shown, so nothing was written. Check again.");
    next = bankOf(p);
    what = `This restores the dongle's backup “${p.name}”, made on ${store.taken(p.name)}.`;
  } else {
    const base = d.state.known ? d.bank : (found.map(bankOf).find((b) => core.dongle_analyse(b).known) || null);
    if (!base) {
      if (d.version && d.version.toFixed(2) !== "1.03") throw new Exit(`This dongle has firmware ${d.version.toFixed(2)}, and this app only supports 1.03. Update it with 8BitDo's own updater first. Nothing was written.`);
      throw new Exit("Neither the dongle nor its backups hold firmware this app recognises, so nothing was written.");
    }
    chosen = { ...chosen };
    for (const k of Object.keys(DONGLE.names)) {   // reinstalling keeps a name chosen before, unless another (or "") is given
      const held = d.state.names[k];
      if (tweaks.includes(k) && !(k in chosen) && held && held !== DONGLE.names[k].stock) chosen[k] = held;
    }
    next = core.dongle_target(base, tweaks, chosen, found.map((b) => b.data));   // 8BitDo's descriptor comes from these
    const called = Object.keys(DONGLE.names).filter((k) => tweaks.includes(k)).map((k) => `${DONGLE.names[k].label}: “${chosen[k] || DONGLE.names[k].default}”.`).join(" ");
    what = tweaks.length ? `This installs ${core.dongle_analyse(next).describe} on the dongle.${called ? " " + called : ""}` : "This installs 8BitDo's original firmware 1.03 on the dongle.";
  }
  if (sameBytes(d.bank, next)) { a.unchanged = true; a.say("The dongle already has this firmware, so nothing was written."); return; }
  const diff = d.bank.reduce((n, x, i) => n + (x !== next[i]), 0);
  const summary = `${what} It changes ${diff.toLocaleString("en")} byte${diff === 1 ? "" : "s"} of its firmware. The app restarts the dongle into update mode to write, and checks it there again before erasing anything.`;
  if (!a.write) { a.say(`${CHECKED} ${summary}`); return; }
  a.say(summary);
  let boot = f, entered = false;
  if (!inBoot) {
    await hid.withLink(f.dev, async (l) => { await core.dongle_check_idle(l, found[0].data); await core.dongle_enter_update_mode(l); });
    boot = await follow(["boot"], 8000, "The dongle restarted into update mode. Choose it so the app can write to it.");
    if (!boot) throw new Exit("The dongle didn't restart into update mode, so nothing was written. Unplug it and plug it back in.");
    entered = true;
  }
  a.writing(true);
  try { await hid.withLink(boot.dev, (l) => core.dongle_write(l, found[0].data, next, entered, a.progress)); }
  catch (e) { throw e && e.open ? new Exit(DONGLE_NO_OPEN) : e; }
  finally { a.writing(false); }
  a.say(await follow(["dongle"], 10000, null) ? DONGLE_DONE : DONGLE_REPLUG);
}

// ---- the Ultimate 2 Wireless (experimental; only in a build with it, see crates/web's feature u2w) ----
// Everything happens in update mode (LB + RB while plugging in); the core checks the device, the bootloader, the
// backup and 8BitDo's 1.10 before every write, as strictly as on the 2C.

const U2W_OFF = "This version of 8bit-modkit doesn't support the 8BitDo Ultimate 2 Wireless.";
const U2W_DONE = "Done. The controller restarted with its new firmware. Pair again after changing a slot's mode: remove the controller from your system's Bluetooth devices and pair it again.";
const U2W_RESTORED = "Restored. The controller restarted with this firmware. Pair again if a host doesn't find it: remove the controller from your system's Bluetooth devices and pair it again.";
const U2W_BOOT_HELP = "Switch the controller off, then hold LB + RB while you plug it in with its cable: it starts in update mode.";
const u2wTitle = (key) => (U2W.tweaks.find((t) => t.key === key) || { title: key }).title;
const u2wOption = (key, choice, option) => {
  const c = (U2W.tweaks.find((t) => t.key === key) || { choices: [] }).choices.find((c) => c.key === choice);
  return c ? (c.options.find((o) => o.key === option) || { title: option }).title : option;
};

/** In plain words, what a region holds (u2w_what / u2w_read). */
export function u2wDescribe(s) {
  if (!s) return "something this app can't read";
  if (s.state === "stock") return "8BitDo's firmware 1.10";
  if (s.state === "build") {
    const parts = [s.tweak ? u2wTitle(s.tweak) : "", s.name ? `the name “${s.name}”` : ""].filter(Boolean);
    return `firmware 1.10 with ${parts.join(" and ")} (experimental)`;
  }
  if (s.state === "older") return `8BitDo's firmware ${(s.version / 100).toFixed(2)}`;
  if (s.state === "other") return `firmware ${(s.version / 100).toFixed(2)}, which this app doesn't know`;
  return "incomplete or damaged firmware";
}

const recognisedU2w = (b) => ["stock", "build"].includes((core.u2w_what(b.data) || {}).state);

/** 8BitDo's 1.10 image: from a backup of it, or from 8BitDo's file the person chose (checked by hash in the core). */
async function u2wStock() {
  for (const b of await store.list("u2w")) {
    try { return core.u2w_stock_from_file(b.data.slice(0, U2W.imageSize)); } catch (e) { /* not stock 1.10 */ }
  }
  const s = (await store.list("u2w_stock"))[0];
  if (!s) throw new Exit("None of your backups has 8BitDo's firmware 1.10, and no firmware file from 8BitDo was chosen. Choose it under Original firmware from → 8BitDo's File, then try again. Nothing was written.");
  return core.u2w_stock_from_file(s.data);
}

async function u2wReport(f) {
  return hid.withLink(f.dev, async (l) => {
    const r = await core.u2w_read(l, () => {});
    const bl = await core.u2w_bootloader(l);   // read only: its hash, and whether writes are allowed with it
    const all = await store.list("u2w"), good = all.filter(recognisedU2w);
    const pick = good[0] || null;
    const on = (key) => r.state === "build" && (r.tweak === key || (key === "steam_bt" && r.tweak === "pack"));
    const choices = r.state === "build" ? Object.entries(r.choices || {}).map(([c, o]) => u2wOption(r.tweak, c, o)) : [];
    const stock = await u2wStock().then(() => true, () => false);
    return {
      device: "u2w", boot: true, model: "8BitDo Ultimate 2 Wireless", experimental: true,
      state: r.state, tweak: r.state === "build" ? r.tweak : null, choices: r.choices || null, name: r.state === "build" ? r.name || "" : "", version: r.version ?? null, text: r.text || null,
      describe: u2wDescribe(r), choice_titles: choices,
      tweaks: U2W.tweaks.map((t) => ({ key: t.key, title: t.title, on: on(t.key) })),
      bootloader: bl, stock_ok: stock,
      backed: all.length > 0, unit_backups: all.map((b) => b.name).sort(),
      current_backup: (all.find((b) => sameBytes(b.data, r.region)) || {}).name || null,
      restore_backup: pick ? { name: pick.name, taken: store.taken(pick.name), firmware: u2wDescribe(core.u2w_what(pick.data)) } : null,
      restore_choices: good.map((b) => ({ name: b.name, taken: store.taken(b.name), firmware: u2wDescribe(core.u2w_what(b.data)) })),
    };
  });
}

/** Plan with the controller in update mode, then write when asked; the core restarts it afterwards (command 7). */
async function u2wPlanAndWrite(a, plan, done) {
  if (!U2W) throw new Exit(U2W_OFF);
  const f = await pick(["boot"]).catch(() => { throw new Exit(`The Ultimate 2 Wireless isn't in update mode, so nothing was written. ${U2W_BOOT_HELP}`); });
  if (!(await isU2w(f))) throw new Exit("The device in update mode isn't the Ultimate 2 Wireless the page showed, so nothing was written. Check again.");
  await hid.withLink(f.dev, async (l) => {
    const p = await plan(l);
    if (!p.sectors) { a.unchanged = true; a.say(UNCHANGED); return; }
    if (!a.write) { a.say(`${CHECKED} ${p.summary}`); return; }
    a.say(p.summary);
    a.writing(true);
    try { await core.u2w_apply(l, p, a.progress); } finally { a.writing(false); }
    a.say(done);
  });
}

async function u2wBackupNow(l) {   // the backup that is this controller as it is now; the core refuses any other
  const all = await store.list("u2w");
  if (!all.length) throw new Exit("There's no backup of this controller. Back it up first, in update mode. Nothing was written.");
  const now = await core.u2w_read(l, () => {});
  return (all.find((b) => sameBytes(b.data, now.region)) || all[0]).data;
}

async function jobU2wPatch(a) {
  if (!U2W) throw new Exit(U2W_OFF);
  const tweak = a.tweak || "", name = String(a.name || "").trim();
  if (!(tweak ? U2W.tweaks.some((t) => t.key === tweak) : name)) throw new Exit("Choose a tweak or a name first. Nothing was written.");
  const bad = core.u2w_check_name(name);
  if (bad) throw new Exit(`${bad} Nothing was written.`);
  const stock = await u2wStock();
  await u2wPlanAndWrite(a, async (l) => core.u2w_plan_install(l, stock, tweak, a.choices || {}, name, await u2wBackupNow(l), a.progress), U2W_DONE);
}

async function jobU2wRestore(a) {
  if (!U2W) throw new Exit(U2W_OFF);
  let source;
  if (a.source === "stock") source = await u2wStock();
  else {
    const all = (await store.list("u2w")).filter(recognisedU2w);
    const b = all.find((b) => !a.backup || b.name === a.backup);
    if (!b) throw new Exit(a.backup ? "The backup to restore isn't the one shown, so nothing was written. Check again." : "None of your backups of this controller has firmware this app recognises, so nothing was written. You can restore 8BitDo's firmware 1.10 instead.");
    source = b.data;
  }
  await u2wPlanAndWrite(a, (l) => core.u2w_plan_restore(l, source, a.progress), U2W_RESTORED);
}

const JOBS = { "/api/backup": jobBackup, "/api/patch": jobPatch, "/api/restore": jobRestore, "/api/u2w/patch": jobU2wPatch, "/api/u2w/restore": jobU2wRestore };

/** Run a job; onEvent gets {type: "log" | "progress", ...}; resolves with the end event {type: "done" | "error", message}. */
export async function job(path, body, onEvent, onWriting) {
  if (["/api/patch", "/api/restore", "/api/u2w/patch", "/api/u2w/restore"].includes(path) && !accepted()) return { type: "error", message: "Accept the disclaimer first." };
  if (path.startsWith("/api/u2w/") && body && body.write && !u2wAccepted()) return { type: "error", message: "Confirm the notice about the Ultimate 2 Wireless first. Nothing was written." };
  const a = { ...(body || {}), tweaks: (body && body.tweaks) || [], names: (body && body.names) || {}, last: "", unchanged: false };
  a.say = (text) => { a.last = text; onEvent({ type: "log", text }); };
  a.progress = (label, done, total) => onEvent({ type: "progress", label, done, total });
  a.writing = (on) => onWriting(on);
  a.expect = body && body.backup;
  try {
    await JOBS[path](a);
    return { type: "done", message: a.last, unchanged: a.unchanged, backup: a.backup || null };
  } catch (e) {
    return { type: "error", message: e.message || String(e) };
  }
}

// ---- settings, the Home ring and the battery, by cable ----

const SET = (() => {   // settings.py
  const shape = [["dz_l", 0, 30, 14], ["dz_r", 0, 30, 14], ["outer_l", 70, 100, 100], ["outer_r", 70, 100, 100], ["curve_l", 0, 2, 0],
    ["curve_r", 0, 2, 0], ["invert", 0, 15, 0], ["lt_start", 0, 40, 0], ["lt_end", 60, 100, 100], ["rt_start", 0, 40, 0], ["rt_end", 60, 100, 100]];
  const fields = shape.map(([name, low, high, def], number) => ({ name, number, low, high, default: def }));
  fields.push({ name: "vibration", number: 11, low: 0, high: 100, default: 100, choices: [0, 25, 50, 75, 100] });
  fields.push({ name: "idle_min", number: 12, low: 1, high: 60, default: 15, choices: [5, 10, 15, 30, 60] });
  fields.push({ name: "buzz", number: 13, low: 0, high: 1, default: 1 });
  for (let i = 0; i < 14; i++) fields.push({ name: `remap_${i}`, number: 14 + i, low: 0, high: 0xff, default: i, choices: [...Array(14).keys(), 0xff] });
  return { fields, by: Object.fromEntries(fields.map((f) => [f.name, f])), defaults: Object.fromEntries(fields.map((f) => [f.name, f.default])) };
})();
const SEND_MS = 3000;
const SETTINGS_AT = 0x7a000, SETTINGS_SIZE = 35, STOCK_SETTINGS = 0x73000, HOOK = 0xd1c8, MAP_MASK = 0xffff;
const holds = (n, v) => { const f = SET.by[n]; return !!f && Number.isInteger(v) && (n.startsWith("remap_") ? f.choices.includes(v) : f.low <= v && v <= f.high); };
const valid = (n, v) => { const f = SET.by[n]; return !!f && Number.isInteger(v) && (f.choices ? f.choices.includes(v) : f.low <= v && v <= f.high); };
function crc(data) {   // the firmware's 0xaf80
  let c = 0xffff;
  for (const b of data) { c ^= b; for (let i = 0; i < 8; i++) c = c & 1 ? (c >> 1) ^ 0x8408 : c >> 1; }
  return ((c >> 8) | (c << 8)) & 0xffff;
}
function parseSettings(raw) {
  if (raw.length !== SETTINGS_SIZE || String.fromCharCode(...raw.slice(0, 4)) !== "U2CS" || raw[4] !== 1) return null;
  if ((raw[33] | (raw[34] << 8)) !== crc(raw.slice(0, 33))) return null;
  const values = Object.fromEntries(SET.fields.map((f) => [f.name, raw[5 + f.number]]));
  return Object.entries(values).every(([n, v]) => holds(n, v)) ? values : null;
}
const hookBytes = () => { const e = recipe("settings").edits.find((e) => e.addr === HOOK); return e.new; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function read(l, addr, n) { const d = await core.app_read(l, addr, n); if (!d) throw new Exit(NO_ANSWER); return d; }
const installed = async (l) => sameBytes(await read(l, HOOK, 4), Uint8Array.from(hexBytes(hookBytes())));
function hexBytes(h) { return typeof h === "string" ? h.match(/../g).map((x) => parseInt(x, 16)) : h; }
const mapping = (raw, own) => { const m = (raw[0] | raw[1] << 8 | raw[2] << 16 | raw[3] << 24) >>> 0; return [0, 0xffffffff, own].includes(m) ? 0 : m & MAP_MASK; };
async function settingsRead(l) {
  const values = parseSettings(await read(l, SETTINGS_AT, SETTINGS_SIZE));
  const s = await read(l, STOCK_SETTINGS, 26);
  return { values: values || { ...SET.defaults }, saved: !!values, dead_zone_off: s[6] === 1,
    mapping: { r4: mapping(s.slice(17, 21), 1 << 25), l4: mapping(s.slice(21, 25), 1 << 26) },
    cable_mapping: { r4: mapping(s.slice(9, 13), 1 << 25), l4: mapping(s.slice(13, 17), 1 << 26) } };
}
const cmd = (l, ...data) => core.app_command(l, Uint8Array.from(data));
const u32 = (v) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff];
async function kept(l, values, map = null, dz = null) {
  await sleep(150);
  const end = Date.now() + 1000;
  for (;;) {
    const got = await settingsRead(l);
    const same = got.saved && SET.fields.every((f) => got.values[f.name] === values[f.name]);
    if (same && (!map || (got.mapping.r4 === map.r4 && got.mapping.l4 === map.l4)) && (dz === null || got.dead_zone_off === dz)) return true;
    if (Date.now() > end) return false;
    await sleep(50);
  }
}

async function byCable(work) {
  const ours = (await hid.list()).filter((f) => f.mode === "cable" || f.mode === "cable_360");
  if (ours.length !== 1) throw new Exit("Connect the controller by cable, without other controllers.");
  // SEND_MS: a controller busy writing its flash (a save) or restarting doesn't take reports, and Chrome then waits for ever
  return hid.withLink(ours[0].dev, async (l) => { await core.app_open(l).catch(() => { throw new Exit(NO_ANSWER); }); return work(l); }, { sendMs: SEND_MS });
}

async function settingsGet() {
  const fields = SET.fields.map(({ number, ...f }) => f);
  const answer = (rest) => ({ fields, available: false, note: "", ...rest });
  try {
    return await byCable(async (l) => {
      if (!await installed(l)) return answer({ note: SETTINGS_MISSING });
      const k = await settingsRead(l), cable = k.cable_mapping; delete k.cable_mapping;
      await cmd(l, 0x5a); await sleep(150);   // drop unsaved changes, so the page shows what the controller does
      await cmd(l, 0x58, k.dead_zone_off ? 1 : 0);
      for (const [n, slot] of [[0, "r4"], [1, "l4"]]) if (k.mapping[slot] === cable[slot]) await cmd(l, 0x57, n, ...u32(k.mapping[slot]));
      return answer({ available: true, ...k });
    });
  } catch (e) { return answer({ note: e instanceof Exit ? (e.message.startsWith("Connect") ? "Connect the controller by cable to change these settings." : e.message) : e.message }); }
}

async function settingsPost(req) {
  const { set: changes, mapping: map, dead_zone_off: dz, values } = req, save = req.save === true, reset = req.reset === true;
  let good = [changes, map, dz].filter((x) => x !== undefined && x !== null).length + save + reset === 1;
  if (changes) good = good && Object.entries(changes).every(([n, v]) => valid(n, v));
  if (map) good = good && ["r4", "l4"].includes(map.slot) && Number.isInteger(map.mask) && map.mask >= 0 && !(map.mask & ~MAP_MASK);
  if (save) good = good && values && SET.fields.every((f) => holds(f.name, values[f.name]));
  if (!good) throw new Error("bad request");
  return byCable(async (l) => {
    if (!await installed(l)) throw new Exit(SETTINGS_MISSING);
    if (changes) for (const [n, v] of Object.entries(changes)) await cmd(l, 0x54, SET.by[n].number, v);
    else if (map) await cmd(l, 0x57, map.slot === "l4" ? 1 : 0, ...u32(map.mask));
    else if (dz !== undefined && dz !== null) await cmd(l, 0x58, dz ? 1 : 0);
    else if (save) { await cmd(l, 0x55); if (!await kept(l, values, req.kept_mapping || null, req.kept_dead_zone_off ?? null)) throw new Exit("The controller didn't confirm the save. Check the cable and try again."); }
    else if (reset) {
      await cmd(l, 0x56);
      if (!await kept(l, SET.defaults, { r4: 0, l4: 0 }, false)) throw new Exit("The controller didn't confirm the reset. Check the cable and try again.");
      return { ok: true, values: { ...SET.defaults } };
    }
    await read(l, HOOK, 4);   // commands get no reply: this notices a controller that has gone
    return { ok: true };
  });
}

async function ring(req) {
  const level = req.level ?? null, save = req.save === true;
  if ((level === null && !save) || (level !== null && !(Number.isInteger(level) && level >= 0 && level < CAT.ring_order.length))) throw new Exit("bad request");
  return byCable(async (l) => {
    const code = await core.app_read(l, 0x18400, 4);
    if (!code || code.every((b) => b === 0xff)) throw new Exit("Install a Home ring brightness in Tweaks first.");
    if (level !== null) await cmd(l, 0x52, level);
    if (save) await cmd(l, 0x53);
    return { ok: true };
  });
}

async function battery() {
  try {
    return await byCable(async (l) => { const r = await core.app_battery(l); return r ? { source: "cable", ...r } : { source: "cable", unavailable: true }; });
  } catch (e) { return {}; }
}

const pyFloat = (v) => Number.isInteger(v) ? v.toFixed(1) : String(v);   // as Python's str() of a float: 8.0, 0.64
/** Python's f"{n / 60:.1f}": like toFixed(1), but an exact tie (n = 15, 75, ...) goes to the even tenth, as 1.25 → 1.2. */
const hoursOf = (n) => n % 30 === 15 ? ((((n - 3) / 6) + (((n - 3) / 6) % 2)) / 10).toFixed(1) : (n / 60).toFixed(1);
async function batteryLog() {   // ops/battlog.py: 8-byte records at 0x53000-0x73000, up to the first blank one
  const ours = (await hid.list()).filter((f) => f.mode === "cable" || f.mode === "cable_360");
  if (ours.length !== 1) return { error: "Connect the controller by cable to save its battery log." };
  const rows = await byCable(async (l) => {
    const out = [];
    for (let a = 0x53000; a < 0x73000; a += 0x1000) {
      const chunk = await core.read(l, "cable", a, 0x1000);
      for (let i = 0; i + 8 <= chunk.length; i += 8) {
        const r = chunk.slice(i, i + 8);
        if (r[0] === 0xff && r[1] === 0xff && r[2] === 0xff && r[3] === 0xff) return out;
        out.push([r[0], r[2] | r[3] << 8, r[4] | r[5] << 8, r[6], (r[7] >> 1) & 1, (r[7] >> 2) & 1, Math.round(r[1] * 64 / 10) / 100]);
      }
    }
    return out;
  }).catch((e) => ({ error: e.message }));
  if (rows.error) return rows;
  if (!rows.length) return { records: 0 };
  const name = `battery-log-${store.stampOf()}.csv`;
  store.download(name, "power_on,minute,mv,percent,connected,rumble,interval_ms\n" + rows.map((r) => [...r.slice(0, 6), pyFloat(r[6])].join(",")).join("\n") + "\n", "text/csv");
  const starts = new Set(rows.map((r) => r[0])).size;
  return { records: rows.length, name, summary: `${hoursOf(rows.length)} hours on battery from ${starts} power-on${starts === 1 ? "" : "s"}, from ${rows[0][2]} mV to ${rows[rows.length - 1][2]} mV` };
}

async function report(extras) {
  const devs = (await hid.list()).map((f) => `${f.mode} ${f.dev.vendorId.toString(16).padStart(4, "0")}:${f.dev.productId.toString(16).padStart(4, "0")} ${f.dev.productName}`);
  const lines = [`8bit-modkit ${VERSION} (catalog ${core.source()}${U2W ? ", test build with the Ultimate 2 Wireless" : ""})`, `Browser: ${navigator.userAgent}`, `WebHID: ${hid.supported() ? "yes" : "no"}`,
    "Devices:", ...(devs.length ? devs.map((d) => "  " + d) : ["  none allowed or connected"])];
  for (const [k, v] of Object.entries(extras || {})) if (v !== undefined && v !== null) lines.push(`${k}: ${v}`);
  return { text: lines.join("\n") };
}

/** The page's api(method, path, body), answered here. */
export async function api(method, path, body) {
  switch (path) {
    case "/api/state": return state();
    case "/api/firmware": return firmware();
    case "/api/accept": localStorage.setItem("8bit-modkit.accepted", "1"); return { accepted: true };
    case "/api/u2w/accept": if (!U2W) return { error: U2W_OFF }; localStorage.setItem("8bit-modkit.u2w-accepted", "1"); return { accepted: true };
    case "/api/settings": return method === "GET" ? settingsGet() : settingsPost(body);
    case "/api/ring": return ring(body);
    case "/api/battery": return battery();
    case "/api/battery-log": return batteryLog();
    case "/api/report": return report(body);
    case "/api/update": return {};   // the site is always the latest version
    default: throw new Error("unknown call");
  }
}

export const DISCLAIMER = `# Before you start

**This is unofficial software. It isn't made, endorsed or supported by 8BitDo.** 8BitDo is a trademark of its owner, used here only to say which controllers this works with.

It changes the firmware of the 8BitDo Ultimate 2C Wireless (firmware 1.09) and its 2.4 GHz dongle (firmware 1.03). **There's no warranty.** Installing modified firmware probably voids the controller's warranty, and a change can go wrong.

Before the first change the app makes a full backup of the controller, kept in this browser. Save it to disk when the page asks. The update-mode code that writes the firmware is never changed, so Restore can always put back your backup or 8BitDo's original firmware.

Everything runs in this browser: the page sends nothing about you or your controller anywhere.`;
