// SPDX-License-Identifier: GPL-3.0-or-later
// Ours: the Firmware tab for a device the page doesn't treat as the Ultimate 2C or its dongle. That is the 8BitDo
// Ultimate 2 Wireless (experimental, only in a build with it: crates/web's feature u2w), or a device the core refuses
// (the Ultimate 2's adapter; the Ultimate 2 Wireless itself in the normal build), which gets a plain text and no options.
// app.js calls window.modkitOther on every render; true means this file drew the tab and the 2C's cards stay hidden.
// The connected device decides what is shown: nobody picks a model by hand. The feature list is the 2C's: the same
// names, order and help style, and what this controller can't do is left out.
import * as backend from "./backend.js";
import * as store from "./store.js";
import { ROWS, PACK_ALSO, RING, XBOX, XBOX_HELP, PRESETS, pickOf, selOf, tick, review } from "./u2w-model.js";

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

// ---- the page ----

let view = null, sel = null, readKey = "", lastShown = null;
const S = { st: null, fw: null, busy: false, reading: false, tab: "firmware" };

const BANNER = "Experimental: nobody of this project has tried the Ultimate 2 Wireless on a controller yet.";
const NOTICE = [
  "Support for the 8BitDo Ultimate 2 Wireless is experimental. Nobody of this project has tried it on a controller yet: it was checked only against simulated controllers and against the published builds it reproduces byte for byte.",
  "A backup is required first. Before every write the app checks the controller's update mode, your backup and 8BitDo's firmware 1.10 by their checksums, and refuses if any differs.",
  "Everything happens in update mode: switch the controller off, then hold LB + RB while you plug it in with its cable. The light blinks while it is in update mode, and the app restarts it when it's done. Update mode itself is never changed, so Restore (your backup or 8BitDo's 1.10) and 8BitDo's own updater keep working.",
  "Change one thing at a time, and try Steam over Bluetooth alone first.",
];

function build() {
  if (view) return;
  const tabFw = $("tab-firmware"), hero = $("hero");
  const banner = el("section", { className: "danger-zone hint u2w", id: "u2w-banner", hidden: true },
    el("div", {}, el("h2", { textContent: "Experimental" }), el("p", { id: "u2w-banner-text", textContent: BANNER })));
  tabFw.insertBefore(banner, hero);
  view = el("div", { className: "u2w", id: "u2w-view", hidden: true });
  view.innerHTML = `
  <section class="cd wide" id="u2w-backup-card">
    <h2><span class="no">1</span>Back Up<span class="tag">Nothing is written to the controller</span></h2>
    <p>Saves a full copy of the controller's firmware in this browser, so you can always go back to it. Download a copy to keep it safe.</p>
    <div class="btns"><button id="u2w-backup" class="job">Back Up</button><span class="hint" id="u2w-last-backup"></span></div>
  </section>
  <div class="stack">
    <section class="cd" id="u2w-tweaks-card">
      <h2><span class="no">2</span>Tweaks</h2>
      <p>Choose the tweaks to add to the controller's firmware.</p>
      <div class="presets" id="u2w-presets"><span>Start from:</span></div>
      <div class="twgrid" id="u2w-tweaks"></div>
      <p class="hint" id="u2w-pack-note"></p>
    </section>
    <section class="cd" id="u2w-options-card">
      <h2><span class="no">3</span>Settings<span class="tag">Installed with the tweaks</span></h2>
      <p>Set once and installed with the firmware, for the tweaks ticked above. Sticks, triggers and button mapping are set with 8BitDo's Ultimate Software.</p>
      <div class="optrow"><label class="optl" for="u2w-name">Controller name</label><span class="optv"><input type="text" id="u2w-name" maxlength="26" placeholder="8BitDo Ultimate 2 Wireless" autocomplete="off" spellcheck="false"></span>
        <small class="was" id="u2w-name-help"></small></div>
      <div id="u2w-options"></div>
      <p class="hint" id="u2w-options-empty" hidden>No settings for the chosen tweaks.</p>
    </section>
    <section class="cd" id="u2w-review-card">
      <h2><span class="no">4</span>Review & Install<span class="tag">Installs new firmware</span></h2>
      <ul class="review" id="u2w-review" aria-live="polite"></ul>
      <p class="hint">Check First runs every check and counts the sectors that change, without writing anything.</p>
      <div class="opts"><span>The tweaks are added to 8BitDo's original firmware 1.10, taken from your backup or from 8BitDo's file:</span><span class="hint" id="u2w-stock-state"></span>
        <div><button id="u2w-stock-file-open" class="sec small">8BitDo's File…</button><input type="file" id="u2w-stock-file" accept=".dat,.bin" hidden></div></div>
      <div class="btns"><button id="u2w-patch-dry" class="sec job">Check First</button><button id="u2w-patch-write" class="job">Install…</button></div>
      <p class="why" id="u2w-install-why" hidden></p>
    </section>
    <section class="cd">
      <h2><span class="no">5</span>Restore<span class="tag">Replaces the firmware</span></h2>
      <p>Restores your backup or 8BitDo's original firmware 1.10, in update mode. Your Bluetooth pairings and the pack's settings stay in the controller.</p>
      <div class="rest">
        <div><h3>Your Backup</h3><button id="u2w-restore-backup-dry" class="sec small job">Check First</button><button id="u2w-restore-backup" class="sec small job">Restore…</button></div>
        <div><h3>Original Firmware 1.10</h3><button id="u2w-restore-stock-dry" class="sec small job">Check First</button><button id="u2w-restore-stock" class="sec small job">Restore…</button></div>
      </div>
      <p class="why" id="u2w-restore-why" hidden></p>
    </section>
  </div>`;
  hero.after(view);
  const notice = el("dialog", { id: "u2w-notice", className: "u2w" });
  notice.innerHTML = `<h3>The Ultimate 2 Wireless is experimental</h3>${NOTICE.map((p) => `<p>${p}</p>`).join("")}
    <label><input type="checkbox" id="u2w-notice-ok"> I have read this and want to continue</label>
    <menu><button id="u2w-notice-no" class="sec">Cancel</button><button id="u2w-notice-yes" disabled>Continue</button></menu>`;
  document.body.append(notice);
  wire();
}

function rowsDraw() {
  const box = $("u2w-tweaks"); box.textContent = "";
  for (const r of ROWS) {
    const input = el("input", { type: "checkbox", className: "u2w-tweak", value: r.key });
    const name = el("span", {}, r.title);
    const small = el("small", { textContent: r.help });
    const b = el("button", { type: "button", className: "info", textContent: "i" }); b.setAttribute("aria-label", `About ${r.title}`);
    name.append(b, small);
    const label = el("label", { className: "tw" }, input, el("span", { className: "sw" }), name);
    box.append(label);
    if (typeof window.popover === "function") window.popover(b, small);   // app.js's (i) pop-up, as on the 2C
    input.onchange = () => { sel = tick(sel, r.key, input.checked); draw(); };
  }
}

const NAME_HELP = "What computers, phones and consoles show, over Bluetooth and by cable. Empty keeps 8BitDo's name. Installed with the tweaks, or alone. The pack's Xbox and Switch 2 modes use their own names. Your devices may keep the old name until you pair again.";

function optionsDraw() {
  const box = $("u2w-options"); box.textContent = "";
  const p = sel && pickOf(sel);
  $("u2w-options-empty").hidden = true;   // the name is always there
  const n = $("u2w-name");
  if (sel && document.activeElement !== n) n.value = sel.name || "";
  n.disabled = S.busy;
  const nameErr = sel ? window.modkitCore.u2w_check_name(sel.name || "") : null;
  $("u2w-name-help").textContent = nameErr || NAME_HELP;
  $("u2w-name-help").classList.toggle("bad", !!nameErr);
  if (!p || p.tweak !== "pack") return;
  const seg = (label, list, value, set, help) => {
    const s = el("div", { className: "seg" });
    s.setAttribute("role", "group"); s.setAttribute("aria-label", label);
    for (const [k, t] of list) {
      const b = el("button", { type: "button", textContent: t });
      b.classList.toggle("on", k === value); b.setAttribute("aria-pressed", k === value); b.disabled = S.busy;
      b.onclick = () => { set(k); draw(); };
      s.append(b);
    }
    return el("div", { className: "optrow" }, el("span", { className: "optl", textContent: label }), el("span", { className: "optv" }, s), ...(help ? [el("small", { className: "was", textContent: help })] : []));
  };
  box.append(seg("Xbox over Bluetooth as", XBOX, sel.xboxAs, (k) => (sel.xboxAs = k), `${XBOX_HELP[sel.xboxAs]} Change it later only with a new pairing.`));
  box.append(seg("Home ring", RING, sel.ring, (k) => (sel.ring = k), sel.ring === "stock" ? "The ring as 8BitDo's firmware has it." : "How bright the ring around Home is."));
}

function wire() {
  for (const p of PRESETS) {
    const b = el("button", { type: "button", className: "sec small" });
    b.innerHTML = `${p.label || p.name} <em>${p.state}</em>`;
    b.title = `Tick the tweaks for ${p.name} (${p.state}: nobody has tried it on this controller yet).`;
    b.onclick = () => { sel = { ...sel, ...Object.fromEntries(ROWS.map((r) => [r.key, p.on.includes(r.key)])) }; draw(); };
    $("u2w-presets").append(b);
  }
  rowsDraw();
  $("u2w-name").oninput = () => { sel.name = $("u2w-name").value; draw(); };
  const job = (...a) => window.runJob(...a);
  $("u2w-backup").onclick = () => job("Backing up…", "/api/backup", {}, "Backup saved");
  $("u2w-patch-dry").onclick = () => { const p = pickOf(sel); if (p) job("Checking…", "/api/u2w/patch", { ...p, write: false }, "Check passed"); };
  $("u2w-patch-write").onclick = async () => {
    const p = pickOf(sel);
    if (!p || !(await accepted())) return;
    const chips = review(sel).map(([, v]) => v);
    if (await window.ask("Install on the Ultimate 2 Wireless?", "This installs the tweaks below (experimental) on 8BitDo's firmware 1.10, in update mode, and restarts the controller afterwards. Pair again after changing a slot's mode.", chips, "Install", "install"))
      job("Installing…", "/api/u2w/patch", { ...p, write: true }, "Installed");
  };
  const backupName = async () => {
    const c = (S.fw && S.fw.restore_choices) || [];
    if (c.length > 1) return window.modkitPickBackup(c.map((x) => x.name));
    return c.length ? c[0].name : null;
  };
  $("u2w-restore-backup-dry").onclick = async () => { const n = await backupName(); if (n) job("Checking…", "/api/u2w/restore", { source: "backup", backup: n, write: false }, "Check passed"); };
  $("u2w-restore-backup").onclick = async () => {
    const n = await backupName();
    if (!n || !(await accepted())) return;
    const b = S.fw.restore_choices.find((x) => x.name === n);
    if (await window.ask("Restore your backup?", `This replaces the controller's firmware with your backup “${b.name}”, made on ${b.taken}, which has ${b.firmware}. The app restarts the controller afterwards.`, [], "Restore"))
      job("Restoring…", "/api/u2w/restore", { source: "backup", backup: n, write: true }, "Backup restored");
  };
  $("u2w-restore-stock-dry").onclick = () => job("Checking…", "/api/u2w/restore", { source: "stock", write: false }, "Check passed");
  $("u2w-restore-stock").onclick = async () => {
    if (!(await accepted())) return;
    if (await window.ask("Restore the original firmware 1.10?", "This replaces the controller's firmware with 8BitDo's original 1.10, taken from your backup or from 8BitDo's file you chose and checked against its known checksum. The app restarts the controller afterwards. Your pairings stay as they are.", [], "Restore", "danger"))
      job("Restoring…", "/api/u2w/restore", { source: "stock", write: true }, "Original firmware restored");
  };
  $("u2w-stock-file-open").onclick = () => $("u2w-stock-file").click();
  $("u2w-stock-file").onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = "";
    if (!f) return;
    const data = new Uint8Array(await f.arrayBuffer());
    try { window.modkitCore.u2w_stock_from_file(data); } catch (err) { alert(err.message || String(err)); return; }
    for (const old of await store.list("u2w_stock")) await store.remove(old.name);
    await store.save("u2w_stock", data, "u2w_stock-" + f.name.replace(/[^\w.+-]/g, "_"));
    $("refresh").click();
  };
  $("u2w-notice-ok").onchange = () => ($("u2w-notice-yes").disabled = !$("u2w-notice-ok").checked);
}

/** The notice, once, before the first write; it never turns the Ultimate 2 Wireless on (only the build does). */
async function accepted() {
  if (S.st && S.st.u2w_accepted) return true;
  const d = $("u2w-notice"); $("u2w-notice-ok").checked = false; $("u2w-notice-yes").disabled = true;
  const yes = await new Promise((resolve) => {
    let v = false;
    $("u2w-notice-yes").onclick = () => { v = true; d.close(); };
    $("u2w-notice-no").onclick = () => d.close();
    d.onclose = () => resolve(v);
    d.showModal();
  });
  if (!yes) return false;
  const r = await window.modkit.api("POST", "/api/u2w/accept", {});
  if (r && r.accepted) { S.st.u2w_accepted = true; return true; }
  return false;
}

function heroDraw({ cls, badge, title, note, led }) {
  $("hero").className = "hero compact " + cls;
  $("badge").className = "badge " + (cls === "bad" ? "bad" : "isboot");
  $("badge-text").textContent = badge;
  $("fw-title").textContent = title;
  $("fw-note").textContent = note;
  if (typeof pad === "function") $("pic").innerHTML = pad(led, cls === "none");   // app.js's drawing (a global const)
  for (const id of ["sumrow", "fw-update", "chips", "privacy-open"]) if ($(id)) $(id).hidden = true;
}

function detailsDraw(rows) {
  const box = $("details-body"); if (!box) return;
  box.textContent = "";
  const dl = el("dl", { className: "rows" });
  for (const [k, v] of rows) dl.append(el("dt", { textContent: k }), el("dd", { textContent: v }));
  box.append(dl);
}

function draw() {
  const fw = S.fw, off = S.busy || S.reading;
  const key = fw ? JSON.stringify([fw.state, fw.tweak, fw.choices, fw.name]) : "";
  if (!sel || key !== readKey) { readKey = key; sel = selOf(fw); }   // start from what's installed
  $("u2w-banner").hidden = false;
  const blOk = !!fw && !!fw.bootloader && fw.bootloader.known;
  const built = !fw ? "" : fw.tweak === "pack" ? "Firmware 1.10 with the Bluetooth pack" : fw.tweak === "steam_bt" ? "Firmware 1.10 with Steam over Bluetooth" : "Firmware 1.10";
  const titles = { stock: "Original firmware 1.10", build: fw && fw.name ? `${built}, named “${fw.name}”` : built,
    older: `Firmware ${fw && fw.version ? (fw.version / 100).toFixed(2) : ""} isn't supported`, other: "Unknown firmware", broken: "The firmware is incomplete" };
  const bad = !fw || fw.error || ["older", "other", "broken"].includes(fw.state);
  heroDraw({
    cls: bad ? "bad" : "", badge: "Update mode · 8BitDo Ultimate 2 Wireless · experimental",
    title: S.reading ? "Reading the firmware…" : fw && fw.error ? "Can't read the firmware" : titles[fw && fw.state] || "Firmware not read",
    note: fw && fw.error ? fw.error : fw && fw.text ? fw.text : !fw ? "" : !blOk ? "This controller's update mode isn't the one this app was checked with, so nothing can be written. Diagnostics → Firmware Details shows its checksum."
      : fw.state === "broken" ? "Restore your backup or 8BitDo's firmware 1.10." : fw.choice_titles && fw.choice_titles.length ? `With ${fw.choice_titles.join(", ")}.` : "",
    led: bad ? "#e8695b" : "#ffffff",
  });
  if (!fw || fw.error) { view.hidden = true; return; }
  view.hidden = false;
  const backed = !!fw.backed, p = pickOf(sel), packOn = !!p && p.tweak === "pack";
  $("u2w-last-backup").textContent = fw.unit_backups && fw.unit_backups.length ? `Last backup: ${store.taken(fw.unit_backups[fw.unit_backups.length - 1])}` : "";
  $("u2w-backup").classList.toggle("sec", backed);
  document.querySelectorAll(".u2w-tweak").forEach((x) => {
    x.checked = !!sel[x.value];
    x.disabled = off || (x.value === "steam" && packOn);   // the pack carries the Steam fix
    x.closest(".tw").classList.toggle("off", x.disabled);
  });
  $("u2w-pack-note").textContent = PACK_ALSO;
  optionsDraw();
  const list = $("u2w-review"); list.textContent = "";
  for (const [k, v] of review(sel)) list.append(el("li", {}, el("span", { textContent: k }), el("b", { textContent: v })));
  $("u2w-stock-state").textContent = fw.stock_ok ? "8BitDo's 1.10: found, checked." : "8BitDo's 1.10: not found yet. Back up a controller with 1.10, or choose 8BitDo's file.";
  const writable = blOk && ["stock", "build"].includes(fw.state);
  const nameErr = window.modkitCore.u2w_check_name(sel.name || "");
  const installWhy = !p ? "Choose at least one tweak, or type a name." : nameErr ? nameErr : !backed ? "Back up the controller first." : !fw.current_backup ? "Back up the controller again first: none of your backups is a copy of what it holds now." : !blOk ? "Writes are refused: this controller's update mode isn't the one this app was checked with."
    : fw.state === "older" ? "Install 8BitDo's firmware 1.10 with 8BitDo's own updater first." : !writable ? "Restore your backup or 8BitDo's firmware 1.10 first." : !fw.stock_ok ? "Choose 8BitDo's file for firmware 1.10 first." : "";
  $("u2w-install-why").textContent = installWhy; $("u2w-install-why").hidden = !installWhy;
  $("u2w-patch-dry").disabled = $("u2w-patch-write").disabled = off || !!installWhy;
  const canBackup = backed && blOk && (fw.restore_choices || []).length > 0, canStock = backed && blOk && fw.stock_ok;
  for (const id of ["u2w-restore-backup-dry", "u2w-restore-backup"]) $(id).disabled = off || !canBackup;
  for (const id of ["u2w-restore-stock-dry", "u2w-restore-stock"]) $(id).disabled = off || !canStock;
  const restoreWhy = !backed ? "Back up the controller first: Restore needs a backup of it made here." : !blOk ? "Writes are refused: this controller's update mode isn't the one this app was checked with." : "";
  $("u2w-restore-why").textContent = restoreWhy; $("u2w-restore-why").hidden = !restoreWhy;
  $("u2w-backup").disabled = off;
  detailsDraw([
    ["Device", "8BitDo Ultimate 2 Wireless, in update mode (experimental)"],
    ["Firmware", backend.u2wDescribe(fw)],
    ["Update mode", fw.bootloader ? `${fw.bootloader.known ? "the one this app was checked with" : "not the one this app was checked with: writes are refused"} (SHA-256 ${fw.bootloader.sha256})` : "not read"],
    ["Backups here", String((fw.unit_backups || []).length)],
  ]);
}

function refusedDraw(text) {
  $("u2w-banner").hidden = true;
  if (view) view.hidden = true;
  heroDraw({ cls: "bad", badge: "Not supported", title: "This device isn't supported", note: text, led: null });
  detailsDraw([["Device", text]]);
}

// ---- Help and Credits, only in a build with the Ultimate 2 Wireless (the normal build neither promises nor carries it) ----
const HELP_U2W = `<h4 id="help-u2w">Ultimate 2 Wireless (experimental)</h4>
  <p>This test version also works with the 8BitDo Ultimate 2 Wireless on 8BitDo's firmware 1.10. It is experimental: nobody of this project has tried it on a controller yet. Everything happens in update mode: switch the controller off, then hold LB + RB while you plug it in with its cable. The page then shows the controller's own list.</p>
  <ul>
    <li><b>Back Up</b> first. The page refuses to install without a backup of what the controller holds now.</li>
    <li><b>Steam over Bluetooth</b> alone is the smallest change: one byte, so Steam on Linux and the Steam Deck see the controller as what it is, with gyro and the four extra buttons.</li>
    <li><b>The Bluetooth pack</b> (ClosetPie107's firmware in sibwase's version): Xbox over Bluetooth with rumble, as an Xbox Series X|S or an Xbox Elite Series 2 with its paddles; four Bluetooth devices, each with its own mode; charge only when plugged in while off; the Home ring's brightness. Pair again after changing a slot's mode.</li>
    <li><b>Controller name</b> (in Settings): what computers, phones and consoles show, over Bluetooth and by cable, up to 26 bytes. It can be installed alone or with a tweak; empty keeps 8BitDo's name. The pack's Xbox and Switch 2 modes keep their own names.</li>
    <li><b>Restore</b> puts back your backup or 8BitDo's firmware 1.10, from your backup or 8BitDo's file. The update-mode code below 0x5000 is never written, so 8BitDo's own updater keeps working.</li>
    <li>On firmware 1.09 or older, install 1.10 with 8BitDo's own updater first. The 2.4 GHz adapter isn't changed by this app.</li>
    <li>Sticks, triggers and button mapping are set with 8BitDo's Ultimate Software.</li>
  </ul>`;
let helpDone = false;
function helpAdd() {
  if (helpDone || !backend.U2W) return;
  helpDone = true;
  const nav = document.querySelector(".hside"), last = document.querySelector('[data-hsec="dongle"]');
  if (nav && last) {
    const b = el("button", { type: "button", textContent: "Ultimate 2 Wireless" }); b.dataset.help = "u2w";
    b.onclick = () => window.showHelp("u2w");
    nav.querySelector('[data-help="dongle"]').after(b);
    const s = el("section", { hidden: true }); s.dataset.hsec = "u2w"; s.innerHTML = HELP_U2W;
    last.after(s);
  }
  const credits = document.querySelector('[data-hsec="credits"]'), notice = window.modkitCore.u2w_notice();
  if (credits && notice) {
    credits.append(el("p", { textContent: "This test version also carries ClosetPie107's 8bitdo-u2w-custom-firmware and sibwase's 8BitDo-Ultimate2-Patcher, compiled, for the Ultimate 2 Wireless's tweaks, under the MIT License:" }),
      el("pre", { className: "src", textContent: notice.replace(/^# .*\n\n/, ""), style: "white-space:pre-wrap;font-size:11.5px" }));
  }
}

/** app.js, on every render: true when this file drew the Firmware tab. */
window.modkitOther = (now) => {
  Object.assign(S, now);
  build();
  helpAdd();
  const devs = S.st ? S.st.devices : [];
  const ctrl = devs.some((d) => ["cable", "cable_360", "boot", "dongle", "dongle_paired"].includes(d.mode));
  const refusedDev = !ctrl && devs.find((d) => d.mode === "refused");
  const refused = S.fw && S.fw.device === "refused" ? S.fw.refused
    : refusedDev ? window.modkitCore.refused_device(refusedDev.vendor, refusedDev.product) : null;
  const u2w = !!backend.U2W && !!S.fw && S.fw.device === "u2w";
  const shown = refused ? "refused" : u2w ? "u2w" : null;
  $("tab-firmware").classList.toggle("other", !!shown);
  const only = document.querySelector(".only");   // the header names the controller shown
  if (only) {
    if (!("ctrl" in only.dataset)) only.dataset.ctrl = only.textContent;
    only.textContent = shown === "u2w" ? "Unofficial · for the 8BitDo Ultimate 2 Wireless, firmware 1.10 · experimental" : only.dataset.ctrl;
  }
  if (!shown) {
    if (lastShown) { $("u2w-banner").hidden = true; view.hidden = true; }
    lastShown = null;
    return false;
  }
  lastShown = shown;
  if (shown === "refused") refusedDraw(refused || "This device isn't supported, so nothing was read from it or written to it.");
  else draw();
  for (const id of ["refresh", "report-open"]) if ($(id)) $(id).disabled = S.busy || S.reading;
  if (typeof window.settingsRender === "function") window.settingsRender();
  if ($("settings-note") && shown === "u2w") $("settings-note").textContent = "The Ultimate 2 Wireless's sticks, triggers and button mapping are set with 8BitDo's Ultimate Software. This page doesn't tune it.";
  if (typeof window.diagnosticsRender === "function") window.diagnosticsRender();
  return true;
};
