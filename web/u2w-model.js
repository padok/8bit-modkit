// SPDX-License-Identifier: GPL-3.0-or-later
// The Ultimate 2 Wireless's tweak list (experimental), without the page, so node can test it: the 2C's names, order and
// help style, and what this controller can't do is left out. The pack's rows come together; u2w.js draws them.

// The rows, in the 2C's order and with its names; "pack" rows come together, as the Bluetooth pack. What the Ultimate 2
// Wireless can't do yet (Home hold, battery alerts, finer sticks, faster reconnect) isn't listed. The name is ours and
// goes with any tweak or alone (Settings → Controller name).
export const ROWS = [
  { key: "xbox", pack: true, title: "Xbox Series X|S controller over Bluetooth",
    help: "Windows sees an Xbox controller over Bluetooth, with rumble. In Settings it can be an Xbox Elite Series 2 instead, with its paddles as separate buttons." },
  { key: "steam", pack: false, title: "Steam over Bluetooth",
    help: "Steam on Linux and the Steam Deck see the controller over Bluetooth as what it is, so gyro and the four extra buttons work there. One byte changes. You may have to pair the controller again on the Deck." },
  { key: "multi", pack: true, title: "Several Bluetooth devices",
    help: "Stays paired with up to four devices, each with its own mode: 8BitDo's own, Xbox or Switch 2. Hold Home and a D-pad direction while turning it on to choose one; D-pad + B, X or Y + Home changes a device's mode. Pair again after changing a slot's mode." },
  { key: "charge", pack: true, title: "Charge only when plugged in while off (experimental)",
    help: "A switched-off controller plugged in to charge only charges: it doesn't advertise over Bluetooth, so it doesn't wake a console. Not tried on a controller yet." },
];
export const PACK_ALSO = "They come together, as the Bluetooth pack (ClosetPie107's firmware in sibwase's version), which also brings mode memory, less input lag over Bluetooth, and Switch 2 over Bluetooth and by cable.";
// The Home ring's steps in the 2C's words (Tuning → Home Ring), brightest first; the levels are the pack's.
export const RING = [["100", "Normal"], ["50", "50 %"], ["25", "25 %"], ["10", "10 %"], ["0", "Off"], ["stock", "8BitDo's own"]];
export const XBOX = [["series", "Xbox Series X|S"], ["elite", "Xbox Elite Series 2"], ["elite-legacy", "Xbox Elite Series 2, older"]];
export const XBOX_HELP = { series: "Widest support; the paddles aren't separate buttons.", elite: "The paddles are separate buttons (P1 to P4) in Steam on Windows and Linux.", "elite-legacy": "The paddles are separate buttons on macOS, iOS and Linux (with a udev rule)." };
// Only the presets that make sense here; nobody has tried either on this controller yet.
export const PRESETS = [
  { name: "SteamOS", state: "untested", on: ["steam"] },
  { name: "Windows", state: "untested", on: ["xbox", "steam", "multi", "charge"] },
];

/** What the page installs for these ticks and name: { tweak, choices, name } (tweak "" for a name alone), or null when
 * nothing is ticked and no name typed. */
export function pickOf(sel) {
  const name = (sel.name || "").trim();
  if (sel.xbox || sel.multi || sel.charge) return { tweak: "pack", choices: { xbox: sel.xboxAs, ring: sel.ring }, name };
  if (sel.steam) return { tweak: "steam_bt", choices: {}, name };
  return name ? { tweak: "", choices: {}, name } : null;
}

/** The ticks for what the controller holds now; stock starts from Steam over Bluetooth alone, the smallest change. */
export function selOf(fw) {
  const base = { xbox: false, steam: true, multi: false, charge: false, xboxAs: "series", ring: "100", name: "" };
  if (!fw || fw.state !== "build") return base;
  const name = fw.name || "";
  if (fw.tweak === "steam_bt") return { ...base, name };
  if (!fw.tweak) return { ...base, steam: false, name };
  return { xbox: true, steam: true, multi: true, charge: true, xboxAs: (fw.choices || {}).xbox || "series", ring: (fw.choices || {}).ring || "100", name };
}

/** One tick changed: the pack's rows go together, and the pack carries the Steam fix. */
export function tick(sel, key, on) {
  const s = { ...sel };
  if (ROWS.find((r) => r.key === key).pack) { s.xbox = s.multi = s.charge = on; if (on) s.steam = true; }
  else if (!(s.xbox || s.multi || s.charge)) s.steam = on;
  return s;
}

/** The review list: [label, value] rows. */
export function review(sel) {
  const p = pickOf(sel);
  if (!p) return [];
  const rows = ROWS.filter((r) => sel[r.key]).map((r) => ["Tweak", r.title]);
  if (p.tweak === "pack") {
    rows.push(["Xbox over Bluetooth as", XBOX.find(([k]) => k === sel.xboxAs)[1]]);
    rows.push(["Home ring", RING.find(([k]) => k === sel.ring)[1]]);
  }
  if (p.name) rows.push(["Name", p.name]);
  return rows;
}
