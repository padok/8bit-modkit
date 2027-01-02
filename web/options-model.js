// SPDX-License-Identifier: GPL-3.0-or-later
// The Settings card of the Firmware tab (ours): the values baked into the firmware at install, grouped under the ticked
// tweaks they belong to, each with what the controller holds now and what the install will write. Only the choice is
// made here: the install sends the same recipe keys and names as before (backend.js jobPatch, withName), and the core
// checks them. Values tuned by feel live in the Tuning tab (settings.js), never here.

/** Home hold: the times offered (as upstream's page), stock first in meaning: 2.5 s without restart sends nothing. */
export const HOLD_TIMES = ["1.5 s", "2.0 s", "2.5 s", "3.0 s", "4.0 s", "5.0 s", "6.0 s"];
export const HOLD_STOCK = "2.5 s";

/** "6.0 s, restart" -> {time: "6.0 s", restart: true}; "" (or anything the core wouldn't read) is stock. */
export function parseHold(text) {
  const m = /^(\d\.\d s)(, restart)?$/.exec(String(text || "").trim());
  return m ? { time: m[1], restart: !!m[2] } : { time: HOLD_STOCK, restart: false };
}

/** The text the core reads (names::home_hold_byte); "" for stock, which keeps 8BitDo's own timing. */
export const holdText = ({ time, restart }) => (time === HOLD_STOCK && !restart ? "" : `${time}${restart ? ", restart" : ""}`);

/** How a hold value reads on the page. */
export function holdShown(text) {
  const h = parseHold(text);
  return `${h.time}${h.restart ? ", restarts on other input" : h.time === HOLD_STOCK ? ", as stock" : ""}`;
}

/** Rumble over Bluetooth: one choice, made of the two recipes bt_rumble and bt_rumble_long (Louis 2026-12-16). */
export const RUMBLE = [
  { value: "off", label: "Off" },
  { value: "on", label: "On" },
  { value: "long", label: "On, long effects too" },
];
export const rumbleOf = (keys) => (keys.includes("bt_rumble_long") ? "long" : keys.includes("bt_rumble") ? "on" : "off");
export const rumbleKeys = (choice) => ({ bt_rumble: choice !== "off", bt_rumble_long: choice === "long" });
/** The Rumble choice to keep while the Bluetooth mode passes through modes without it: the one now with Xbox (or the Elite),
 *  else the one kept before; null when Xbox was never chosen. */
export const btRumbleKeep = (keys, kept) => (keys.includes("bt_xbox") ? rumbleOf(keys) : kept);
const rumbleLabel = (v) => RUMBLE.find((r) => r.value === v).label;

/** Star and square as paddles (modkit-45, Louis 2026-12-30): one choice for the Bluetooth modes with paddles, on by
 *  default. Off ticks the mode's hidden _jobs recipe: star and square keep their turbo and mapping jobs over Bluetooth. */
export const PADDLES = [
  { value: "on", label: "On" },
  { value: "off", label: "Off" },
];
const PADDLE_MODES = ["bt_sinput", "bt_u2", "bt_elite"];
export const paddlesOf = (keys) => (PADDLE_MODES.some((m) => keys.includes(`${m}_jobs`)) ? "off" : "on");
/** The three _jobs switches for a choice: only the ticked mode's, and only for off. */
export const paddlesKeys = (choice, keys) => Object.fromEntries(PADDLE_MODES.map((m) => [`${m}_jobs`, choice === "off" && keys.includes(m)]));
const paddlesLabel = (v) => PADDLES.find((p) => p.value === v).label;
const PADDLES_ON = "Paddles: R4 P1, star P2, L4 P3, square P4. Over Bluetooth star and square then set no turbo and map nothing.";
const PADDLES_OFF = "Paddles: R4 P1 and L4 P3. Star sets turbo and square maps L4 or R4, as by cable.";

/** Bluetooth mode (modkit-47, Louis 2026-12-31): one choice in place of the switches Xbox, Elite, SInput and Ultimate 2.
 *  Page only: each choice ticks the same recipe keys the switches did (hidden switches, as Rumble's), so the catalog,
 *  the core and the firmware bytes are unchanged. The Elite is the Xbox mode with separate paddles: both keys. */
export const BT_MODES = [
  { value: "xbox", label: "Xbox", keys: ["bt_xbox"],
    who: "Windows, macOS, Android and their games recognise it as an Xbox Series X|S controller." },
  { value: "elite", label: "Xbox Elite", experimental: true, keys: ["bt_xbox", "bt_elite"],
    who: "The Xbox mode as an Xbox Elite Series 2, for Steam on Windows and Linux: the four paddles are separate buttons. Not tried on a controller yet." },
  { value: "sinput", label: "Steam (SInput)", experimental: true, keys: ["bt_sinput"],
    who: "For Steam and other SDL 3 programs, with rumble and the four paddles. Two of them can swap layouts in Steam; 8BitDo Ultimate 2 doesn't." },
  { value: "u2", label: "8BitDo Ultimate 2", keys: ["bt_u2"],
    who: "For Steam and other SDL programs: it keeps each controller's own layout, with rumble and the four paddles. Tried on a Steam Deck." },
  { value: "stock", label: "8BitDo's own", keys: [],
    who: "As without tweaks: 8BitDo's own Bluetooth controller, with no rumble over Bluetooth." },
];
export const BT_KEYS = ["bt_xbox", "bt_elite", "bt_sinput", "bt_u2"];
export const BT_PAIR = "After changing it, remove the controller from your device's Bluetooth list and pair it again.";
const btMode = (value) => BT_MODES.find((m) => m.value === value);
/** The choice a set of keys is: the mode whose keys are all there, the one with most keys first (the Elite before Xbox);
 *  8BitDo's own when none is. Any reading names one, also a combination the page would not make. */
export const btModeOf = (keys) => ([...BT_MODES].sort((a, b) => b.keys.length - a.keys.length)
  .find((m) => m.keys.length && (m.keys.every((k) => keys.includes(k)) || (m.value === "elite" && keys.includes("bt_elite")))) || btMode("stock")).value;
/** The four mode switches for a choice: {bt_xbox, bt_elite, bt_sinput, bt_u2: ticked}. */
export const btModeKeys = (value) => Object.fromEntries(BT_KEYS.map((k) => [k, btMode(value).keys.includes(k)]));
export const btLabel = (value) => `${btMode(value).label}${btMode(value).experimental ? " (experimental)" : ""}`;
export const btTitle = (value) => `Bluetooth mode: ${btLabel(value)}`;
/** Titles for read firmware ([{key, title}], in the keys' order): the mode's keys become one entry, named as the choice. */
export function btTitles(keys, titleOf) {
  const named = (k) => (k === "cable_360" ? usbTitle("x360") : titleOf(k));   // the USB mode, as its choice
  const mode = btModeOf(keys), main = mode === "elite" ? "bt_elite" : btMode(mode).keys[0];
  return keys.filter((k) => !BT_KEYS.includes(k) || k === main).map((k) => ({ key: k, title: k === main ? btTitle(mode) : named(k) }));
}
/** The read firmware's one chip for the Bluetooth mode. */
export const btChip = (keys) => (btModeOf(keys) === "stock" ? { key: "bt_mode", title: "Bluetooth mode", on: false } : { key: "bt_mode", title: btTitle(btModeOf(keys)), on: true });
/** The review's line when the install changes the choice; null when it stays (from: null when nothing was read). */
export function btChange(s) {
  if (s.dongle) return null;
  const fw = s.fw && s.fw.known && s.fw.device !== "dongle" ? s.fw : null;
  const from = fw ? btModeOf(fw.recipes || []) : null, to = btModeOf(s.on);
  return from === to ? null : { what: "Bluetooth mode", from: from && btLabel(from), to: btLabel(to) };
}

/** USB mode (Louis 2027-01-02): what the controller is by cable, one choice as the Bluetooth mode, in place of the switch
 *  Xbox 360 controller over cable. Page only: it ticks the same recipe key, cable_360. */
export const USB_MODES = [
  { value: "stock", label: "8BitDo's own", keys: [],
    who: "As without tweaks: 8BitDo's own wired controller. The Tuning tab works by cable." },
  { value: "x360", label: "Xbox 360", keys: ["cable_360"],
    who: "Windows, macOS and SteamOS recognise it as a wired Xbox 360 controller. The Tuning tab can't reach it by cable: to tune it later, install again with 8BitDo's own." },
];
export const usbModeOf = (keys) => (keys.includes("cable_360") ? "x360" : "stock");
export const usbModeKeys = (value) => ({ cable_360: value === "x360" });
const usbLabel = (value) => USB_MODES.find((m) => m.value === value).label;
export const usbTitle = (value) => `USB mode: ${usbLabel(value)}`;
/** The read firmware's chip for the USB mode. */
export const usbChip = (keys) => ({ key: "cable_360", title: usbModeOf(keys) === "stock" ? "USB mode" : usbTitle(usbModeOf(keys)), on: usbModeOf(keys) !== "stock" });
/** The review's line when the install changes the choice; null when it stays, and, as 8BitDo's own is what an unread
 *  controller is taken to have, also when nothing was read and it is chosen. */
export function usbChange(s) {
  if (s.dongle) return null;
  const fw = s.fw && s.fw.known && s.fw.device !== "dongle" ? s.fw : null;
  const from = fw ? usbModeOf(fw.recipes || []) : null, to = usbModeOf(s.on);
  return from === to || (from === null && to === "stock") ? null : { what: "USB mode", from: from && usbLabel(from), to: usbLabel(to) };
}

const NAME_LABEL = { bt_xbox: "Bluetooth name", bt_sinput: "Bluetooth name", bt_u2: "Bluetooth name", cable_360: "Cable name", cable_name: "Cable name",
  dongle_360: "Dongle name", dongle_dinput: "D-input name" };
const CONTROLLER_GROUPS = ["bt_mode", "cable_360", "cable_name", "home_hold", "settings"];
const DONGLE_GROUPS = ["dongle_360", "dongle_dinput"];
const RUMBLE_INFO = { kind: "info", text: "Rumble: built in, at the vibration strength set in the Tuning tab." };
const CABLE_NAME_TITLE = "Name over cable";   // the catalog's title; it has no switch of its own
const NOT = { false: "Not installed", null: "Not read" };

/** What the firmware read holds: {installed(key), name(key), hold, rumble}, or null when nothing known was read. */
function holding(fw, dongle) {
  if (!fw || !fw.known || (fw.device === "dongle") !== dongle) return null;
  const names = fw.names || {};
  const on = dongle ? (k) => (fw.tweaks || []).some((t) => t.key === k && t.on) : (k) => (fw.recipes || []).includes(k);
  return {
    on,
    name: (k) => (on(k) ? (names[k] && names[k].held) || (names[k] && names[k].default) || "" : false),
    hold: on("home_hold") ? holdText(parseHold(names.home_hold && names.home_hold.held)) : false,
    rumble: dongle ? "off" : rumbleOf(fw.recipes || []),
    paddles: (mode) => (on(mode) ? paddlesOf(fw.recipes || []) : false),   // without the option, as before it: on
  };
}

function row(kind, label, installed, next, show) {
  return { kind, label, installed, next, changed: installed !== next,
    installedText: installed === false || installed === null ? NOT[installed] : show(installed), nextText: show(next) };
}

/**
 * The card's groups, in the order of the tweaks: [{key, title, rows}], each row
 * {kind: "name" | "rumble" | "hold", label, installed, next, changed, installedText, nextText} or {kind: "info", text}.
 * installed: false when the tweak isn't installed, null when no known firmware was read.
 *   s.dongle  the dongle is shown          s.on     the ticked tweak keys (as the switches, before hidden recipes)
 *   s.titles  {key: the switch's title}    s.name   the one name typed     s.slots  core.name_preview(name).slots
 *   s.fw      the firmware read (/api/firmware)     s.hold   the Home hold value as the core reads it ("" = stock)
 */
export function optionGroups(s) {
  const has = holding(s.fw, s.dongle), slot = Object.fromEntries((s.slots || []).map((x) => [x.key, x]));
  const name = (key) => {
    const x = slot[key] || { text: "", fits: true, short: null };
    const installed = has ? has.name(key) : null;
    // with the field empty, 8BitDo's (the backend clears a name over cable chosen before too); names chosen per mode
    // stay until a name is typed (s.keepNames)
    const next = s.keepNames && typeof installed === "string" ? installed : x.text;
    return { ...row("name", NAME_LABEL[key], installed, next, (v) => v), fits: x.fits !== false, short: x.short || null };
  };
  const mode = btModeOf(s.on), modeKeys = btMode(mode).keys;
  const shown = (key) => key === "cable_name"
    ? s.on.length > 0 && !s.on.includes("cable_360") && (!!s.name.trim() || !!(has && has.on("cable_name")))
    : key === "bt_mode" ? mode !== "stock" : s.on.includes(key);
  const paddles = (key) => {
    const next = paddlesOf(s.on);
    return [row("paddles", "Star and square as paddles", has ? has.paddles(key) : null, next, paddlesLabel),
      { kind: "info", text: next === "on" ? PADDLES_ON : PADDLES_OFF }];
  };
  // under the Bluetooth mode, what the catalog's rules allow with the chosen mode's keys: its name (the recipe that has
  // one), Rumble (bt_rumble's requires), Star and square as paddles (a _jobs recipe of the mode); built-in rumble otherwise
  const recipe = (k) => (s.recipes || []).find((r) => r.key === k);
  const fits = (r) => !!r && r.requires.every((q) => modeKeys.includes(q));
  const bt = () => {
    const named = modeKeys.find((k) => recipe(k) && recipe(k).name);
    const jobs = (s.recipes || []).find((r) => r.key.endsWith("_jobs") && modeKeys.includes(r.key.slice(0, -5)) && fits(r));
    return [...(named ? [name(named)] : []),
      fits(recipe("bt_rumble")) ? row("rumble", "Rumble over Bluetooth", has ? has.rumble : null, rumbleOf(s.on), rumbleLabel) : RUMBLE_INFO,
      ...(jobs ? paddles(jobs.key.slice(0, -5)) : [])];
  };
  const rows = {
    bt_mode: bt,
    cable_360: () => [name("cable_360")],
    cable_name: () => [name("cable_name")],
    home_hold: () => [row("hold", "Home hold time", has ? has.hold : null, holdText(parseHold(s.hold)), holdShown)],
    settings: () => [{ kind: "info", text: "Fine-tuning is in the Tuning tab, by cable, without reinstalling." }],
    dongle_360: () => [name("dongle_360")],
    dongle_dinput: () => [name("dongle_dinput")],
  };
  // the Bluetooth group keeps its mode's key (bt_xbox for Xbox and the Elite), as before the choice
  const groupOf = (key) => key === "cable_360" ? { key, title: usbTitle("x360") } : key !== "bt_mode" ? { key, title: (s.titles || {})[key] || (key === "cable_name" ? CABLE_NAME_TITLE : key) }
    : { key: modeKeys[0], title: btTitle(mode), mode, installedMode: has ? btModeOf(s.fw.recipes || []) : null };
  return (s.dongle ? DONGLE_GROUPS : CONTROLLER_GROUPS).filter(shown).map((key) => ({ ...groupOf(key), rows: rows[key]() }));
}
optionGroups.empty = "No settings for the chosen tweaks.";

/** The values the install changes, for the review: [{what, from, to}], names in quotes; from is null when nothing was read. */
/** The one name an install sends: undefined (each mode keeps its name) while names chosen per mode are held and nothing
 *  was typed; otherwise the field, "" being 8BitDo's names. */
export function sentName({ value, typed, perMode }) {
  return perMode && !typed ? undefined : value.trim();
}

/** Whether a name typed in the field stays when firmware is read: only for the same kind of device it was typed for, so
 *  the controller's name never goes to the dongle nor the dongle's to the controller (as the toolkit's 22f4c49). */
export function typedStays(typed, kind, fw) {
  return typed && kind === (fw && fw.device === "dongle" ? "dongle" : "controller");
}

export function reviewChanges(groups) {
  const q = (r, text, v) => (r.kind === "name" && typeof v === "string" ? `“${text}”` : text);
  return groups.flatMap((g) => g.rows.filter((r) => r.kind !== "info" && r.changed)
    .map((r) => ({ what: r.label, from: r.installed === null ? null : q(r, r.installedText, r.installed), to: q(r, r.nextText, r.next) })));
}

/** With the Xbox 360 cable mode the cable connection is an XUSB pad, not HID, so WebHID (and with it the Tuning tab)
 * can't reach the controller by cable (Louis 2026-12-17). The review says it, adapt_page.py writes the same words in Help, and
 * the USB mode choice says it in its own line. */
export const CABLE_360_NOTE = "With the USB mode Xbox 360, the cable connection becomes an Xbox 360 pad. This browser can't see it then, so the Tuning tab can't reach the controller by cable. To tune it later, install again with the USB mode 8BitDo's own.";
const NOTES = { cable_360: CABLE_360_NOTE };

/** What the controller is over Bluetooth: the Bluetooth mode (the Elite apart from Xbox, 8BitDo's own when none). */
const btIdentity = btModeOf;
/** modkit-45: the review's note when the install changes what the controller is over Bluetooth, from a preset or a switch. */
export const PAIR_NOTE = "The controller becomes a different controller over Bluetooth: remove it from your device's Bluetooth list and pair it again. Steam then sees a new controller, so choose its layout again.";

/** The notes of the ticked controller tweaks, for the review: [{key, text}]. */
export function tweakNotes(s) {
  if (s.dongle) return [];
  const notes = Object.entries(NOTES).filter(([key]) => s.on.includes(key)).map(([key, text]) => ({ key, text }));
  const fw = s.fw && s.fw.known && s.fw.device !== "dongle" ? s.fw : null;
  if (fw && btIdentity(fw.recipes || []) !== btIdentity(s.on)) notes.push({ key: "pair", text: PAIR_NOTE });
  return notes;
}
