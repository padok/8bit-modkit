// SPDX-License-Identifier: GPL-3.0-or-later
// The Bluetooth mode choice of the Tweaks card (ours, modkit-47, Louis 2026-12-31): one choice in place of the
// toolkit's switches Xbox, Elite, SInput and Ultimate 2. tools/adapt_page.py hides those switches and leaves #bt-mode
// where they were; a choice ticks the same hidden switches (options-model.js btModeKeys), so the install, the presets
// and reading a controller go on as before. Radio buttons: Tab reaches the choice, the arrow keys move within it.
// Nothing here talks to a device.
import { BT_MODES, BT_KEYS, BT_PAIR, btModeOf, btModeKeys, btRumbleKeep, btTitle, rumbleKeys } from "./options-model.js";

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const box = (key) => document.querySelector(`.tweak[value="${key}"]`);
const ticked = () => [...document.querySelectorAll(".tweak")].filter((x) => x.checked).map((x) => x.value);

let keptRumble = null;   // Rumble as it was with Xbox, for when the arrow keys pass through other modes and come back

function choose(value) {
  const before = ticked(), back = !before.includes("bt_xbox") && btModeKeys(value).bt_xbox;
  keptRumble = btRumbleKeep(before, keptRumble);
  for (const [key, on] of Object.entries(btModeKeys(value))) box(key).checked = on;
  if (back && keptRumble) for (const [key, on] of Object.entries(rumbleKeys(keptRumble))) box(key).checked = on;
  // app.js renders as for a switch: Rumble and the Elite go without Xbox, Star and square's switch follows the mode.
  // Not one of app.js's MODES, so its one-at-a-time rule leaves the keys as set here.
  box("bt_elite").dispatchEvent(new Event("change", { bubbles: true }));
}

/** Draws the choice once; later calls only mark the chosen mode and follow busy. */
export function drawMode(busy) {
  const host = $("bt-mode");
  if (!host) return;
  if (!host.firstChild) {
    const head = el("span", { className: "btm-h", id: "bt-mode-h", textContent: "Bluetooth mode" });
    const opts = BT_MODES.map((m) => {
      const input = el("input", { type: "radio", name: "bt-mode", value: m.value, onchange: () => choose(m.value) });
      input.dataset.opt = `bt-${m.value}`;
      input.setAttribute("aria-describedby", `bt-mode-${m.value}-who bt-mode-pair`);
      const name = el("b", {}, m.label, ...(m.experimental ? [el("span", { className: "exp", textContent: " (experimental)" })] : []));
      return el("label", { className: "btm-o" }, input, el("span", {}, name, el("small", { id: `bt-mode-${m.value}-who`, textContent: m.who })));
    });
    const list = el("div", { className: "btm-l" }, ...opts);
    list.setAttribute("role", "radiogroup"); list.setAttribute("aria-labelledby", "bt-mode-h");
    host.append(head, list, el("p", { className: "btm-p", id: "bt-mode-pair", textContent: BT_PAIR }));
  }
  const mode = btModeOf(ticked());
  host.querySelectorAll('input[name="bt-mode"]').forEach((r) => {
    r.checked = r.value === mode; r.disabled = busy;
    r.closest("label").classList.toggle("on", r.checked);
  });
  host.classList.toggle("off", busy);
}

/** For app.js (adapt_page.py): the confirm dialog lists the mode once, by the choice's name, not its switches. */
window.modkitBtHidden = (key) => BT_KEYS.includes(key);
window.modkitBtTitles = () => (btModeOf(ticked()) === "stock" ? [] : [btTitle(btModeOf(ticked()))]);
