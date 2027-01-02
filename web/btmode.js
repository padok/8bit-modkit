// SPDX-License-Identifier: GPL-3.0-or-later
// The Bluetooth and USB mode choices of the Tweaks card (ours, modkit-47, Louis 2026-12-31): one choice in place of the
// toolkit's switches Xbox, Elite, SInput and Ultimate 2. tools/adapt_page.py hides those switches and leaves #bt-mode
// where they were; a choice ticks the same hidden switches (options-model.js btModeKeys), so the install, the presets
// and reading a controller go on as before. Radio buttons: Tab reaches the choice, the arrow keys move within it.
// The USB mode (Louis 2027-01-02) is the same for the cable: #usb-mode, in place of Xbox 360 controller over cable.
// Nothing here talks to a device.
import { BT_MODES, BT_KEYS, BT_PAIR, btModeOf, btModeKeys, btRumbleKeep, btTitle, rumbleKeys, USB_MODES, usbModeOf, usbModeKeys, usbTitle } from "./options-model.js";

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

function chooseUsb(value) {
  for (const [key, on] of Object.entries(usbModeKeys(value))) box(key).checked = on;
  box("cable_360").dispatchEvent(new Event("change", { bubbles: true }));
}

/** One choice: draws it once in #<id>-mode; later calls only mark the chosen mode and follow busy. */
function drawChoice({ id, title, modes, value, onchoose, foot, busy }) {
  const host = $(`${id}-mode`);
  if (!host) return;
  if (!host.firstChild) {
    const head = el("span", { className: "btm-h", id: `${id}-mode-h`, textContent: title });
    const opts = modes.map((m) => {
      const input = el("input", { type: "radio", name: `${id}-mode`, value: m.value, onchange: () => onchoose(m.value) });
      input.dataset.opt = `${id}-${m.value}`;
      input.setAttribute("aria-describedby", `${id}-mode-${m.value}-who${foot ? ` ${id}-mode-foot` : ""}`);
      const name = el("b", {}, m.label, ...(m.experimental ? [el("span", { className: "exp", textContent: " (experimental)" })] : []));
      return el("label", { className: "btm-o" }, input, el("span", {}, name, el("small", { id: `${id}-mode-${m.value}-who`, textContent: m.who })));
    });
    const list = el("div", { className: "btm-l" }, ...opts);
    list.setAttribute("role", "radiogroup"); list.setAttribute("aria-labelledby", `${id}-mode-h`);
    host.append(head, list, ...(foot ? [el("p", { className: "btm-p", id: `${id}-mode-foot`, textContent: foot })] : []));
  }
  host.querySelectorAll(`input[name="${id}-mode"]`).forEach((r) => {
    r.checked = r.value === value; r.disabled = busy;
    r.closest("label").classList.toggle("on", r.checked);
  });
  host.classList.toggle("off", busy);
}

export function drawModes(busy) {
  const on = ticked();
  drawChoice({ id: "bt", title: "Bluetooth mode", modes: BT_MODES, value: btModeOf(on), onchoose: choose, foot: BT_PAIR, busy });
  drawChoice({ id: "usb", title: "USB mode", modes: USB_MODES, value: usbModeOf(on), onchoose: chooseUsb, busy });
}

/** For app.js (adapt_page.py): the confirm dialog lists each mode once, by the choice's name, not its switches. */
window.modkitModeHidden = (key) => BT_KEYS.includes(key) || key === "cable_360";
window.modkitModeTitles = () => [...(btModeOf(ticked()) === "stock" ? [] : [btTitle(btModeOf(ticked()))]),
  ...(usbModeOf(ticked()) === "stock" ? [] : [usbTitle(usbModeOf(ticked()))])];
