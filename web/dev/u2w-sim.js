// SPDX-License-Identifier: GPL-3.0-or-later
// A simulated Ultimate 2 Wireless in update mode (2dc8:3208), for the node tests and later the page (?fakehid). Only the
// bootloader: the frames are the 2C's (05, cmd, length, CRC-16, param, address, data), identity 0x6012 by default (set
// `identity` to play the 2C 0x301b, its dongle 0x301c, or anything else). Flash is 512 KB: random bootloader below 0x5000,
// the image given at 0x5000 (or random bytes), an erased update record at 0x31000. It refuses (throws on) any erase or
// write below 0x5000, and records every erase and write in `log`.
export const FLASH = 0x80000;
export const APP_START = 0x5000;

export function createU2wSim({ image = null, seed = 0x2468ace, identity = 0x6012 } = {}) {
  let s = seed >>> 0 || 1;
  const rnd = (n) => Uint8Array.from({ length: n }, () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s & 0xff; });
  const flash = new Uint8Array(FLASH).fill(0xff);
  flash.set(rnd(APP_START), 0);
  flash.set(image ? new Uint8Array(image) : rnd(0x23800), APP_START);
  const sim = { flash, identity, log: [], restarts: 0, writes: () => sim.log.filter((e) => e.cmd === 3 || e.cmd === 4).length };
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
    if (cmd === 5) { out[6] = len & 0xff; out[7] = len >> 8; out.set(flash.slice(addr, addr + param), 18); }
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
  return sim;
}
