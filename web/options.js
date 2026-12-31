// SPDX-License-Identifier: GPL-3.0-or-later
// The Settings card (3) and the review (4) of the Firmware tab (ours, modkit-13), drawn from options-model.js on every
// render of app.js. A choice goes where the install reads it: the Home hold into its .tname box, rumble into the two
// hidden switches bt_rumble and bt_rumble_long, Star and square as paddles into the mode's hidden _jobs switch; the name
// is main.js's field. Nothing here talks to a device.
import * as core from "./pkg/modkit_web.js";
import { optionGroups, reviewChanges, tweakNotes, NOTE_KEYS, HOLD_TIMES, HOLD_STOCK, parseHold, holdText, RUMBLE, rumbleKeys, PADDLES, paddlesKeys, btChange } from "./options-model.js";
import { drawMode } from "./btmode.js";

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const setOn = (b, on) => { b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); };
const boxes = (dongle) => [...document.querySelectorAll(dongle ? ".dongle-tweak" : ".tweak")];
const box = (key) => document.querySelector(`.tweak[value="${key}"]`);
const titleOf = (x) => x.parentElement.lastElementChild.firstChild.textContent;
const holdBox = () => document.querySelector('.tname[data-for="home_hold"]');
const changed = (key) => box(key).dispatchEvent(new Event("change", { bubbles: true }));   // app.js renders, as for a switch
let shown = { fw: null, busy: false, dongle: false };

function state() {
  const all = boxes(shown.dongle), name = $("gname").value;
  return { dongle: shown.dongle, fw: shown.fw, name, recipes: window.modkitRecipes ? window.modkitRecipes() : [], slots: core.name_preview(name).slots, hold: holdBox().value,
    keepNames: !!(window.modkitKeepNames && window.modkitKeepNames()),
    on: all.filter((x) => x.checked).map((x) => x.value), titles: Object.fromEntries(all.map((x) => [x.value, titleOf(x)])) };
}

function setHold(h) { holdBox().value = holdText(h); changed("home_hold"); }
function setRumble(choice) {
  for (const [key, on] of Object.entries(rumbleKeys(choice))) box(key).checked = on;
  changed("bt_rumble");
}

const quoted = (r, text, v) => (r.kind === "name" && typeof v === "string" ? `“${text}”` : text);
const installed = (r) => r.installed === null ? []   // nothing read: nothing to compare with
  : [el("small", { className: "was", textContent: r.installed === false ? "Not installed now" : `Installed: ${quoted(r, r.installedText, r.installed)}` })];

function nameRow(r) {
  const now = el("b", { textContent: r.nextText });
  const short = r.short && r.short !== r.nextText ? [el("em", { textContent: `advertised as “${r.short}”` })] : [];
  return [now, ...short];
}

function setPaddles(choice) {
  const on = boxes(false).filter((x) => x.checked).map((x) => x.value);
  for (const [key, off] of Object.entries(paddlesKeys(choice, on))) box(key).checked = off;
  changed("bt_u2_jobs");
}

function segRow(r, choices, set, opt) {
  const seg = el("div", { className: "seg" }, ...choices.map((o) => {
    const b = el("button", { type: "button", textContent: o.label, onclick: () => set(o.value) });
    b.dataset.opt = `${opt}-${o.value}`; setOn(b, o.value === r.next);
    return b;
  }));
  seg.setAttribute("role", "group"); seg.setAttribute("aria-label", r.label);
  return [seg];
}
const rumbleRow = (r) => segRow(r, RUMBLE, setRumble, "rumble");
const paddlesRow = (r) => segRow(r, PADDLES, setPaddles, "paddles");

function holdRow(r) {
  const h = parseHold(r.next), times = HOLD_TIMES.includes(h.time) ? HOLD_TIMES : [...HOLD_TIMES, h.time];   // a time chosen elsewhere, as by the command line
  const sel = el("select", { title: "How long Home is held to turn the controller off." },
    ...times.map((t) => el("option", { value: t, textContent: t === HOLD_STOCK ? `${t} (stock)` : t, selected: t === h.time })));
  const restart = el("input", { type: "checkbox", checked: h.restart });
  sel.dataset.opt = "hold-time"; restart.dataset.opt = "hold-restart";
  sel.setAttribute("aria-label", r.label);
  sel.onchange = restart.onchange = () => setHold({ time: sel.value, restart: restart.checked });
  const label = el("label", { className: "optcheck", title: "Any other button, trigger or stick moved while Home is held starts the time again, so Home can work as a modifier." }, restart, " Restart on other input");
  return [sel, label];
}

const DRAW = { name: nameRow, rumble: rumbleRow, paddles: paddlesRow, hold: holdRow };
function row(r) {
  if (r.kind === "info") return el("p", { className: "optinfo", textContent: r.text });
  const cls = "optrow" + (r.changed && r.installed !== null ? " chg" : "") + (r.fits === false ? " bad" : "");
  return el("div", { className: cls }, el("span", { className: "optl", textContent: r.label }), el("span", { className: "optv" }, ...DRAW[r.kind](r)), ...installed(r));
}

function review(s, groups) {
  const item = (what, text) => el("li", {}, el("span", { textContent: what }), el("b", { textContent: text }));
  // the Bluetooth mode by its choice's name (btmode.js); its switches are hidden
  const ticked = [...(s.dongle ? [] : window.modkitBtTitles()), ...boxes(s.dongle).filter((x) => x.checked && !x.closest(".tw").hidden).map(titleOf)];
  const none = s.dongle ? "None: the original firmware 1.03" : "None";
  $("review-list").replaceChildren(item("Tweaks", ticked.length ? ticked.join(", ") : none),
    ...[btChange(s), ...reviewChanges(groups)].filter(Boolean).map((c) => item(c.what, c.from === null ? c.to : `${c.from} → ${c.to}`)),
    ...tweakNotes(s).map((n) => item("Note", n.text)));
}

function draw() {
  if (!shown.dongle) drawMode(shown.busy);
  const s = state(), groups = optionGroups(s), list = $("options-groups");
  const focus = list.contains(document.activeElement) ? document.activeElement.dataset.opt : null;   // a redraw keeps the keyboard where it was
  list.replaceChildren(...groups.map((g) => el("div", { className: "optg" }, el("h3", { textContent: g.title }), ...g.rows.map(row))));
  list.querySelectorAll("select, input, button").forEach((c) => (c.disabled = shown.busy));
  if (focus) list.querySelector(`[data-opt="${focus}"]`)?.focus();
  $("options-empty").hidden = groups.length > 0;
  $("gname-box").hidden = !groups.some((g) => g.rows.some((r) => r.kind === "name"));
  const notes = tweakNotes(s).map((n) => n.key);   // a ticked tweak's warning shows under its switch (adapt_page.py)
  for (const key of NOTE_KEYS) { const p = document.getElementById(`note-${key}`); if (p) p.hidden = !notes.includes(key); }
  review(s, groups);
}

window.modkitOptions = (now) => { shown = now; draw(); };
$("gname").addEventListener("input", draw);
