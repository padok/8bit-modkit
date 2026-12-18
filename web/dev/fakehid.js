// SPDX-License-Identifier: GPL-3.0-or-later
// Local testing only (?fakehid): the simulated controller of sim.js in place of navigator.hid. Its bank A is
// dev/stock.bin.local (your own 1.09 bank A, never committed) or random bytes.
import { createSim } from "./sim.js";

const stock = await fetch("dev/stock.bin.local").then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
const sim = createSim({ bank: stock ? new Uint8Array(stock) : null });
window.fakeFlash = sim.flash;
window.fakeLose = sim.lose;
Object.defineProperty(navigator, "hid", { value: sim.hid, configurable: true });
console.log(`fakehid: simulated controller, bank A ${stock ? "from dev/stock.bin.local" : "random (not recognised)"}`);
