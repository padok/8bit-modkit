// SPDX-License-Identifier: GPL-3.0-or-later
// Starts the page: the Rust core first, then arithon's scripts (classic scripts sharing globals, as in the toolkit), then
// what the browser adds: Connect, choosing a device in update mode, the backups, 8BitDo's file, the presets.
import * as backend from "./backend.js";
import * as hid from "./hid.js";
import * as store from "./store.js";
import * as remind from "./remind.js";
import * as core from "./pkg/modkit_web.js";
import { sentName, typedStays } from "./options-model.js";
import "./gamepad.js";
import "./live.js";   // the Live View's buttons (ours)
import "./u2w.js";   // the Ultimate 2 Wireless (experimental, in a build with it) and refused devices (ours)

if (new URLSearchParams(location.search).has("fakehid") && ["localhost", "127.0.0.1"].includes(location.hostname)) await import("./dev/fakehid.js");   // local testing only

const $ = (id) => document.getElementById(id);
let writing = false;
window.modkit = backend;
window.modkitWriting = (on) => { writing = on; };
window.addEventListener("beforeunload", (e) => { if (writing) { e.preventDefault(); e.returnValue = ""; } });   // a write stopped halfway needs Restore

function load(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src; s.onload = resolve; s.onerror = () => reject(new Error(`${src} didn't load`));
    document.body.append(s);
  });
}

await backend.ready();
window.modkitCore = core;
window.modkitRecipes = () => backend.CAT.recipes;   // the catalog's rules, for what sits under the Bluetooth mode (options.js)
await import("./options.js");   // the Settings card and the review (ours): app.js draws them on every render
for (const s of ["diagnostics.js", "settings.js", "app.js"]) await load(s);
$("version").textContent = "v" + backend.VERSION;

// ---- devices ----
const refresh = () => $("refresh").click();
if (!hid.supported()) {
  $("nohid").hidden = false;
  $("connect").disabled = true;
} else {
  navigator.hid.addEventListener("connect", refresh);
  navigator.hid.addEventListener("disconnect", refresh);
}
$("connect").onclick = async () => {
  try { if ((await hid.request()).length) refresh(); } catch (e) { /* the person closed the browser's dialog */ }
};

// In update mode the controller is another USB device, which the browser asks about once: the page waits for a click.
backend.setGrantPrompt((text, modes) => new Promise((resolve) => {
  const d = $("grant");
  $("grant-text").textContent = text;
  let got = null;
  $("grant-yes").onclick = async () => {
    try { got = (await hid.request(modes)).find((f) => modes.includes(f.mode)) || null; } catch (e) { got = null; }
    d.close();
  };
  $("grant-no").onclick = () => d.close();
  d.onclose = () => resolve(got);
  d.showModal();
}));

// ---- backups ----
const describeBackup = (b) => (b.kind === "dongle" ? window.modkitCore.dongle_analyse(b.data).describe
  : b.kind === "u2w" ? `Ultimate 2 Wireless: ${backend.u2wDescribe(window.modkitCore.u2w_what(b.data))}` : window.modkitCore.identify(b.data).describe);
let picking = null;   // while Restore asks which backup: { names, chosen }
async function showBackups(pick = null) {
  picking = pick ? { names: pick, chosen: null } : null;
  $("backups-title").textContent = pick ? "Restore Which Backup?" : "Your Backups";
  $("backups-note").textContent = pick ? "This controller's backups that this app recognises, newest first." : "Kept in this browser, for this site only. Clearing the site's data deletes them, so save each to disk.";
  $("backups-import-label").hidden = !!pick;
  const list = $("backups-list");
  list.textContent = "";
  let all = [...await store.list("controller"), ...await store.list("dongle"), ...(backend.U2W ? await store.list("u2w") : [])];
  if (pick) all = all.filter((b) => pick.includes(b.name));
  if (!all.length) list.innerHTML = '<tr><td class="src">No backups yet.</td></tr>';
  for (const b of all) {
    if (pick) {
      const tr = document.createElement("tr"), name = document.createElement("td"), what = document.createElement("td"), act = document.createElement("td");
      name.textContent = b.name; what.className = "src";
      what.textContent = `${store.taken(b.name)}: ${describeBackup(b)}`;
      const go = document.createElement("button"); go.className = "small"; go.textContent = "Restore…";
      go.onclick = () => { picking.chosen = b.name; $("backups").close(); };
      act.append(go); tr.append(name, what, act); list.append(tr);
      continue;
    }
    const tr = document.createElement("tr"), name = document.createElement("td"), what = document.createElement("td"), act = document.createElement("td");
    name.textContent = b.name;
    what.className = "src";
    what.textContent = describeBackup(b);
    const dl = document.createElement("button"); dl.className = "sec small"; dl.textContent = "Save to Disk";
    dl.onclick = async () => { await remind.save(b.name); showReminders(); };
    const del = document.createElement("button"); del.className = "sec small"; del.textContent = "Delete…";
    del.onclick = async () => {
      if (!confirm(`Delete the backup “${b.name}” from this browser? Save it to disk first if you may need it: without a backup, Restore can't put this controller back as it was.`)) return;
      await store.remove(b.name); showBackups(); showReminders(); refresh();
    };
    act.append(dl, " ", del);
    tr.append(name, what, act); list.append(tr);
  }
}
$("backups-open").onclick = async () => { await showBackups(); $("backups").showModal(); };
$("backups-close").onclick = () => $("backups").close();
/** Restore with more than one backup of this device: the backups window lists them, each with Restore…; the name or null. */
window.modkitPickBackup = (names) => new Promise(async (resolve) => {
  await showBackups(names);
  $("backups").addEventListener("close", () => { const c = picking && picking.chosen; picking = null; resolve(c); }, { once: true });
  $("backups").showModal();
});
/** Keep a chosen file as a backup (by its size: controller, dongle or, in a build with it, the Ultimate 2 Wireless's
 *  region); false, with a message, when it can't be one. */
async function importBackup(f) {
  const data = new Uint8Array(await f.arrayBuffer());
  const kind = data.length === store.SIZES.controller ? "controller" : data.length === store.SIZES.dongle ? "dongle"
    : backend.U2W && data.length === backend.U2W.regionSize ? "u2w" : null;
  if (!kind) { alert(`${f.name} isn't a full backup of the controller or the dongle (${data.length} bytes).`); return false; }
  // keep the file's own name (made safe, with the kind in front) and its date: from the name, else the file's own time
  let stem = f.name.replace(/\.bin$/i, "").replace(/[^A-Za-z0-9_+.-]+/g, "_");
  if (!stem.startsWith(`${kind}-`)) stem = `${kind}-${stem}`;
  if (!store.when(stem)) stem += `-${store.stampOf(new Date(f.lastModified || Date.now()))}`;
  try {
    await store.save(kind, data, `${stem}.bin`);   // a full disk or a damaged read-back: say so, and the job goes on without it
  } catch (e) { alert(e.message); return false; }
  return true;
}
$("backups-import").onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = "";
  if (f && await importBackup(f)) { showBackups(); refresh(); }
};
/** Restore with no backup of this unit in this browser: ask for the downloaded file. true when one was imported. */
window.modkitAskBackupFile = () => new Promise((resolve) => {
  const input = document.createElement("input");
  input.type = "file"; input.accept = ".bin";
  input.addEventListener("change", async () => resolve(input.files[0] ? await importBackup(input.files[0]) : false), { once: true });
  input.addEventListener("cancel", () => resolve(false), { once: true });
  input.click();
});

// ---- backups not saved to disk yet: a reminder each, until saved or dismissed (nothing downloads on its own) ----
async function showReminders() {
  await remind.prune().catch(() => {});
  const box = $("reminders");
  box.textContent = "";
  for (const name of remind.pending()) {
    const r = document.createElement("div"), text = document.createElement("p"), save = document.createElement("button"), later = document.createElement("button");
    r.className = "reminder"; r.setAttribute("role", "status");
    text.textContent = `Save the backup “${name}” to disk: the copy in this browser is lost when the site's data is cleared.`;
    save.className = "small"; save.textContent = "Save to Disk";
    save.onclick = async () => {
      try { await remind.save(name); } catch (e) { text.textContent = e.message; return; }
      showReminders();
    };
    later.className = "sec small"; later.textContent = "Dismiss";
    later.title = "Hide this reminder. The backup stays in this browser: Your Backups… can still save it.";
    later.onclick = () => { remind.dismiss(name); showReminders(); };
    r.append(text, save, later);
    box.append(r);
  }
}
window.modkitRemind = showReminders;
// the reminders sit above the status bar (the dock), never over its message: the dock grows with what it says
new ResizeObserver(() => document.documentElement.style.setProperty("--dock-h", $("dock").offsetHeight + "px")).observe($("dock"));

// ---- 8BitDo's firmware file, chosen by the person: checked by hash, kept in this browser ----
async function stockState() {
  const s = (await store.list("stock"))[0];
  $("stock-state").textContent = s ? `8BitDo's file: ${s.name}, checked.` : "";
}
document.querySelector('[data-base="file"]').addEventListener("click", async () => {
  if (!(await store.list("stock")).length) $("stock-file").click();
});
$("stock-file").onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = "";
  if (!f) return;
  const data = new Uint8Array(await f.arrayBuffer());
  try {
    window.modkitCore.stock_from_file(data);
    for (const old of await store.list("stock")) await store.remove(old.name);
    await store.save("stock", data, "stock-" + f.name.replace(/[^\w.+-]/g, "_"));
  } catch (err) { alert(err.message); }
  stockState();
};
stockState();

// ---- presets: they only tick tweaks ----
const PRESETS = [
  { name: "SteamOS", label: "SteamOS / Steam", state: "tested", on: ["bt_u2", "stick_precision", "settings", "home_hold", "idle_reconnect", "battery_alerts"], names: { home_hold: "6.0 s, restart" } },
  { name: "Windows", state: "expected", on: ["bt_xbox", "bt_rumble", "battery_alerts", "settings", "idle_sticks", "idle_reconnect"] },
  { name: "macOS", state: "tested by the toolkit", on: ["bt_xbox", "bt_rumble", "dim_leds", "battery_alerts", "settings", "idle_sticks", "idle_reconnect", "cpu_rest", "stick_precision"] },
  { name: "Android", state: "expected", on: ["bt_xbox", "bt_rumble", "bt_rumble_long", "battery_alerts", "settings", "idle_sticks", "idle_reconnect"] },
];
for (const p of PRESETS) {
  const b = document.createElement("button");
  b.type = "button"; b.className = "sec small";
  b.innerHTML = `${p.label || p.name} <em>${p.state}</em>`;
  b.title = `Tick the tweaks for ${p.name} (${p.state}: see Help → Presets).`;
  b.onclick = () => {
    document.querySelectorAll(".tweak").forEach((x) => { x.checked = p.on.includes(x.value); });
    for (const [k, v] of Object.entries(p.names || {})) {
      const box = document.querySelector(`.tname[data-for="${k}"]`);
      if (box) box.value = v;   // the Home hold, shown in Settings
    }
    document.querySelector('.tweak[value="dim_leds"]').dispatchEvent(new Event("change", { bubbles: true }));
  };
  $("presets").append(b);
}

// ---- one name for every mode (ours): each slot gets it with its mode's ending; empty is 8BitDo's own ----
const gname = $("gname");
let gnameTyped = false;   // once someone types, a firmware read no longer fills the field
let nameKind = "controller";   // the device the field's name is for
let namesPerMode = false;   // the firmware holds names chosen per mode (1.3.1's, or one mode's before one name): kept until typed
const NAME_NOTE = $("gname-note").textContent, NAME_PLACEHOLDER = gname.placeholder;
window.modkitName = () => sentName({ value: gname.value, typed: gnameTyped, perMode: namesPerMode });
window.modkitKeepNames = () => namesPerMode && !gnameTyped;
const showName = () => {   // each ticked mode's name shows in Settings (options.js); here only whether the name fits
  const p = core.name_preview(gname.value);
  $("gname-error").hidden = !p.error;
  $("gname-error").textContent = p.error || "";
  gname.setCustomValidity(p.error || "");
};
gname.addEventListener("input", () => { gnameTyped = true; showName(); });
gname.addEventListener("click", (e) => e.stopPropagation());
window.modkitNameHeld = (fw) => {   // the name the firmware holds, from a name typed here or one chosen per mode before
  if (!fw || !fw.names) return;
  gnameTyped = typedStays(gnameTyped, nameKind, fw);
  nameKind = fw.device === "dongle" ? "dongle" : "controller";
  if (gnameTyped) return;
  const held = Object.fromEntries(Object.entries(fw.names).map(([k, n]) => [k, n.held ?? null]));
  namesPerMode = core.names_per_mode(held);
  gname.value = namesPerMode ? "" : core.name_held(held) ?? "";
  gname.placeholder = namesPerMode ? "Each mode keeps its own name" : NAME_PLACEHOLDER;
  $("gname-note").textContent = namesPerMode ? "Each mode has a name chosen for it before, and keeps it. Type a name to give every mode this one, with its ending." : NAME_NOTE;
  showName();
};
window.modkitNameBusy = (busy) => { gname.disabled = busy; };
showName();

$("credits-open").onclick = (e) => {
  e.preventDefault();
  document.querySelector('[data-help="credits"]').click();
  $("help").showModal();
};

window.modkitStart();
showReminders();
