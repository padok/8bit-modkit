// SPDX-License-Identifier: GPL-3.0-or-later
// A simulated Ultimate 2 Wireless in update mode (2dc8:3208), for the node tests and later the page (?fakehid). Only the
// bootloader: the frames are the 2C's (05, cmd, length, CRC-16, param, address, data), identity 0x6012 by default (set
// `identity` to play the 2C 0x301b, its dongle 0x301c, or anything else). Flash is 512 KB: random bootloader below 0x5000,
// the image given at 0x5000 (or random bytes), an erased update record at 0x31000. It refuses (throws on) any erase or
// write below 0x5000, and records every erase and write in `log`.
export const FLASH = 0x80000;
export const APP_START = 0x5000;

/** The simulator's made-up bootloader (byte i = 7i + 3): only the simulator's build (tools/build_web.py --sim) accepts
 *  it, so the write flows can run end to end in tests; no controller has it. */
export const SIM_BOOT = Uint8Array.from({ length: APP_START }, (_, i) => (i * 7 + 3) & 0xff);

export function createU2wSim({ image = null, seed = 0x2468ace, identity = 0x6012, simBoot = false } = {}) {
  let s = seed >>> 0 || 1;
  const rnd = (n) => Uint8Array.from({ length: n }, () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s & 0xff; });
  const flash = new Uint8Array(FLASH).fill(0xff);
  flash.set(simBoot ? SIM_BOOT : rnd(APP_START), 0);
  flash.set(image ? new Uint8Array(image) : rnd(0x23800), APP_START);
  const sim = { flash, identity, log: [], restarts: 0, reads: 0, writes: () => sim.log.filter((e) => e.cmd === 3 || e.cmd === 4).length };
  const u16 = (b, i) => b[i] | b[i + 1] << 8, u32 = (b, i) => (b[i] | b[i + 1] << 8 | b[i + 2] << 16 | b[i + 3] << 24) >>> 0;
  const queue = [];
  function answer(r) {
    if (r[0] !== 0x05) return;
    const cmd = r[1], len = u16(r, 5), param = u32(r, 9), addr = u32(r, 13), out = new Uint8Array(64);
    out[1] = 5; out[4] = cmd; out.set(r.slice(13, 17), 14);
    if (cmd === 3 || cmd === 4) {
      if (addr < APP_START) throw new Error(`command ${cmd} into the bootloader at ${addr.toString(16)}`);
      sim.log.push({ cmd, addr, n: cmd === 4 ? param : len });
    }
    if (cmd === 5) { sim.reads++; out[6] = len & 0xff; out[7] = len >> 8; out.set(flash.slice(addr, addr + param), 18); }
    else if (cmd === 4) flash.fill(0xff, addr, addr + param);
    else if (cmd === 3) for (let i = 0; i < len; i++) flash[addr + i] &= r[17 + i];
    else if (cmd === 8) { out[6] = 2; out[18] = sim.identity & 0xff; out[19] = sim.identity >> 8; }
    else if (cmd === 7) { sim.restarts++; return; }
    else throw new Error(`command ${cmd} sent`);   // 196 (8BitDo's "save", never answers) and anything else: a bug
    queue.push(out);
  }
  /** The link the core drives (send, recv, sleep), as hid.js builds on WebHID. */
  sim.link = () => ({
    async send(report) { answer(Uint8Array.from(report)); return true; },
    async recv() { return queue.length ? queue.shift() : null; },
    async sleep() {},
  });

  /** navigator.hid for the page and the backend: one device, the controller in update mode (2dc8:3208), or `normal`
   *  (vendor, product) in place of it, such as the adapter 2dc8:6013, which the page must never open. */
  const hid = new EventTarget();
  class Dev extends EventTarget {
    constructor(productId = 0x3208) { super(); Object.assign(this, { vendorId: 0x2dc8, productId, productName: productId === 0x3208 ? "8BitDo Boot" : "8BitDo Ultimate 2 Wireless", collections: [{ usagePage: 0xff00 }] }); this.opened = false; }
    async open() { if (this.productId !== 0x3208) throw new Error(`the page opened ${this.productId.toString(16)}`); this.opened = true; }
    async close() { this.opened = false; }
    async sendReport(id, data) {
      if (!present.includes(this)) throw new Error("gone");
      const r = new Uint8Array(data.buffer ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) : data);
      queueMicrotask(() => {
        const before = sim.restarts;
        answer(r);
        while (queue.length) { const e = new Event("inputreport"); const b = queue.shift(); e.reportId = 0; e.data = new DataView(b.buffer); e.device = this; this.dispatchEvent(e); }
        if (sim.restarts !== before) sim.unplug();   // restarted: it leaves update mode
      });
    }
  }
  let present = [new Dev()];
  sim.hid = hid;
  sim.devices = () => present.slice();
  sim.unplug = () => { const old = present[0]; present = []; if (old) { const e = new Event("disconnect"); e.device = old; hid.dispatchEvent(e); } };
  /** Plug in again: in update mode, or as another device (`productId`, such as 0x6013 for the adapter). */
  sim.plug = (productId = 0x3208) => { const d = new Dev(productId); present = [d]; const c = new Event("connect"); c.device = d; hid.dispatchEvent(c); };
  hid.getDevices = async () => present.slice();
  hid.requestDevice = async () => present.slice();
  return sim;
}
