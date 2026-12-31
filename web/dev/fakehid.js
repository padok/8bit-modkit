// SPDX-License-Identifier: GPL-3.0-or-later
// Local testing only (?fakehid): a simulated device in place of navigator.hid.
//   ?fakehid            the 2C of sim.js; its bank A is dev/stock.bin.local (your own 1.09 bank A, never committed) or random
//   ?fakehid=u2w        the Ultimate 2 Wireless in update mode (u2w-sim.js) with dev/u2w-stock.bin.local (your own 1.10
//                       .dat) and the simulator's made-up bootloader, which only the simulator's build accepts
//   ?fakehid=u2w-other  the same with a bootloader no build accepts (writes refused)
//   ?fakehid=adapter    the Ultimate 2's 2.4 GHz adapter (2dc8:6013), which the page must never open
//   ?fakehid=dongle     the 2C's 2.4 GHz dongle (dongle-sim.js) with dev/dongle-stock.bin.local (your own 1.03 backup)
import { createSim } from "./sim.js";
import { createU2wSim } from "./u2w-sim.js";
import { createDongleSim, FLASH as DONGLE_FLASH } from "./dongle-sim.js";

const kind = new URLSearchParams(location.search).get("fakehid") || "";
const local = (f) => fetch(f).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
let sim, what;
if (kind.startsWith("u2w") || kind === "adapter") {
  const dat = await local("dev/u2w-stock.bin.local");
  sim = createU2wSim({ image: dat ? new Uint8Array(dat).slice(0x1c) : null, simBoot: kind === "u2w" });
  if (kind === "adapter") sim.plug(0x6013);
  what = kind === "adapter" ? "the Ultimate 2's adapter" : `the Ultimate 2 Wireless in update mode, image ${dat ? "from dev/u2w-stock.bin.local" : "random"}`;
} else if (kind === "dongle") {
  const dat = await local("dev/dongle-stock.bin.local");
  const flash = dat && dat.byteLength === DONGLE_FLASH ? new Uint8Array(dat) : new Uint8Array(DONGLE_FLASH).fill(0xff);
  sim = createDongleSim({ flash, delay: 300 });
  what = `the dongle, flash ${dat ? "from dev/dongle-stock.bin.local" : "empty (not recognised)"}`;
} else {
  const stock = await local("dev/stock.bin.local");
  sim = createSim({ bank: stock ? new Uint8Array(stock) : null });
  what = `the 2C, bank A ${stock ? "from dev/stock.bin.local" : "random (not recognised)"}`;
}
window.fakeSim = sim;
window.fakeFlash = sim.flash;
window.fakeLose = sim.lose;
Object.defineProperty(navigator, "hid", { value: sim.hid, configurable: true });
console.log(`fakehid: simulated ${what}`);
