// SPDX-License-Identifier: GPL-3.0-or-later
// A simulated 2.4 GHz dongle in place of navigator.hid, as sim.js is for the controller, for the node tests (tests/web).
// Idle it answers the update channel on usage page 0xffa0; `81 05 00 51 00` makes it leave and come back as the
// bootloader (identity 0x301c), whose restart (7) brings it back idle. Its 128 KB flash is the one given, and reads past
// the end alias back (the part decodes fewer address bits), so a read never fails outside it.
export const FLASH = 0x20000;
const BASE = 0x6000, BOOT_END = 0x5000;

export function createDongleSim({ flash: given, delay = 5, latency = 0 } = {}) {
  if (given.length !== FLASH) throw new Error("a dongle's flash is 128 KB");
  const flash = new Uint8Array(given);
  const lost = new Set();
  const hid = new EventTarget();
  const KINDS = {
    dongle: { vendorId: 0x2dc8, productId: 0x301c, productName: "8BitDo 2.4G Wireless Adapter", collections: [{ usagePage: 0xffa0 }] },
    boot: { vendorId: 0x2dc8, productId: 0x3208, productName: "8BitDo Boot", collections: [{ usagePage: 0xff00 }] },
  };
  const sim = { flash, hid, enters: 0, restarts: 0, writes: 0, erases: 0, grants: 0, noBoot: false,
    /** every write command's address, in order */
    writeLog: [], erased: [],
    /** The next n opens of the update-mode device fail. */
    failOpen: 0,
    /** Writes at this address are acknowledged and not kept, as a flash that lost it. */
    lose: (addr) => lost.add(addr),
    /** Stage an update: the bootloader would install it at its next start (the toolkit's check on the record at 0x3f000). */
    unplug: () => { const old = present[0]; present = []; if (old) { const e = new Event("disconnect"); e.device = old; hid.dispatchEvent(e); } },
    get mode() { return present.length ? present[0].kind : null; } };

  class Dev extends EventTarget {
    constructor(kind) { super(); Object.assign(this, KINDS[kind]); this.kind = kind; this.opened = false; }
    async open() {
      if (!present.includes(this)) throw new Error("gone");
      if (this.kind === "boot" && sim.failOpen > 0) { sim.failOpen--; throw new Error("Failed to open the device."); }
      this.opened = true;
    }
    async close() { this.opened = false; }
    async sendReport(id, data) {
      if (!present.includes(this)) throw new Error("gone");
      const r = new Uint8Array(data.buffer ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) : data);
      const go = () => (this.kind === "boot" ? boot(this, r) : idle(this, id, r));
      if (latency) setTimeout(go, latency); else queueMicrotask(go);
    }
  }
  let present = [new Dev("dongle")];
  sim.devices = () => present.slice();
  const u16 = (b, i) => b[i] | b[i + 1] << 8, u32 = (b, i) => (b[i] | b[i + 1] << 8 | b[i + 2] << 16 | b[i + 3] << 24) >>> 0;
  const at = (addr, n) => { const out = new Uint8Array(n); for (let i = 0; i < n; i++) out[i] = flash[(addr + i) % FLASH]; return out; };
  function reply(dev, id, bytes) {
    const e = new Event("inputreport");
    e.reportId = id; e.data = new DataView(bytes.buffer); e.device = dev;
    dev.dispatchEvent(e);
  }
  function swap(to) {
    const old = present[0];
    present = [];
    const ev = new Event("disconnect"); ev.device = old; hid.dispatchEvent(ev);
    if (to === "boot" && sim.noBoot) return;
    setTimeout(() => { const d = new Dev(to); present = [d]; const c = new Event("connect"); c.device = d; hid.dispatchEvent(c); }, delay);
  }
  function idle(dev, id, d) {   // d is the report without its ID
    if (id !== 0x81) return;
    if (d[0] === 0x05 && d[1] === 0x05) {
      const n = u16(d, 5), addr = u32(d, 13), out = new Uint8Array(63);
      out.set([0x05, 0x00, 0, 0x05], 0); out[5] = n & 0xff; out[6] = n >> 8; out.set(d.slice(13, 17), 13);
      out.set(at(addr, n), 17);
      reply(dev, 0x02, out);
    } else if (d[0] === 0x05 && d[1] === 0x00 && d[2] === 0x51) { sim.enters++; swap("boot"); }
  }
  function boot(dev, r) {
    const cmd = r[1], len = u16(r, 5), param = u32(r, 9), addr = u32(r, 13), out = new Uint8Array(64);
    out[1] = 5; out[4] = cmd; out.set(r.slice(13, 17), 14);
    if (cmd === 5) { out[6] = len & 0xff; out[7] = len >> 8; out.set(at(addr, param), 18); }
    else if (cmd === 4) { if (addr < BASE) throw new Error("erase in the bootloader"); sim.erases++; sim.erased.push([addr, param]); flash.fill(0xff, addr, addr + param); }
    else if (cmd === 3) {
      if (addr < BASE) throw new Error("write into the bootloader");
      sim.writes++; sim.writeLog.push(addr);
      if (!lost.has(addr)) for (let i = 0; i < len; i++) flash[addr + i] &= r[17 + i];
    }
    else if (cmd === 8) { out[6] = 2; out[18] = 0x1c; out[19] = 0x30; }
    else if (cmd === 7) { sim.restarts++; return swap("dongle"); }
    reply(dev, 0, out);
  }
  hid.getDevices = async () => present.slice();
  hid.requestDevice = async () => { sim.grants++; return present.slice(); };
  return sim;
}
void BOOT_END;
