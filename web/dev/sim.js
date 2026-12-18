// SPDX-License-Identifier: GPL-3.0-or-later
// A simulated Ultimate 2C in place of navigator.hid, as the toolkit's sim.py, shared by the page (?fakehid, see fakehid.js)
// and the node tests (tests/web). By cable it answers the update channel; `81 05 00 51 00` makes it leave and come back as
// the bootloader, whose restart (7) brings it back by cable. Its bank A is the one given, or random bytes.
export const FLASH = 0x80000;

export function createSim({ bank = null, seed = 0x1234567, delay = 400, latency = 1 } = {}) {   // latency: ms per report; 0 = as soon as possible (tests)
  let s = seed >>> 0 || 1;
  const rnd = (n) => Uint8Array.from({ length: n }, () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s & 0xff; });
  const app = bank ? new Uint8Array(bank) : rnd(0x12400);
  const flash = new Uint8Array(FLASH).fill(0xff);
  flash.set(rnd(0x5000), 0); flash.set(app, 0x6000); flash.set(app, 0x40000);
  flash.set(rnd(0x34), 0x3f000); flash[0x3f00c] = 0x6d; flash.fill(0, 0x3f018, 0x3f01c); flash.fill(0, 0x3f020, 0x3f024);
  for (let a = 0x73000; a < FLASH; a += 0x1000) flash.set(rnd(64), a);
  // stock's record at 0x73000 as a controller with nothing changed keeps it: dead zone switch on (byte 6 = 0), L4 and R4 on their own bits
  // (word bits 26 and 25) as cable and 2.4 GHz at 9 and 13, as Bluetooth at 17 and 21
  const put32 = (a, v) => { for (let i = 0; i < 4; i++) flash[a + i] = (v >>> (8 * i)) & 0xff; };
  flash[0x73006] = 0; put32(0x73009, 1 << 25); put32(0x7300d, 1 << 26); put32(0x73011, 1 << 25); put32(0x73015, 1 << 26);

  // ---- the firmware's side of the settings, the Home ring and the battery (firmware-src/settings.c of the toolkit) ----
  // The code is there when flash 0x18ff1 holds 1, as the settings recipe leaves it; its record is at 0x7a000. Commands `81 05 00 <cmd>`
  // get no reply (but 5b, the battery); the 100 ms pass of the main loop does the flash, so a save lands a pass later.
  const SETTINGS_AT = 0x7a000, SETTINGS_SIZE = 35, STOCK_AT = 0x73000, RING_CODE = 0x18400, NOTHING = 0xff, REMAP = 14, COUNT = 28;
  const LOW = [0, 0, 70, 70, 0, 0, 0, 0, 60, 0, 60, 0, 1, 0], HIGH = [30, 30, 100, 100, 2, 2, 15, 40, 100, 40, 100, 100, 60, 1];
  const DEFAULTS = [...[14, 14, 100, 100, 0, 0, 0, 0, 100, 0, 100, 100, 15, 1], ...Array.from({ length: REMAP }, (_, i) => i)];
  const fieldOk = (n, v) => n < REMAP ? v >= LOW[n] && v <= HIGH[n] : n < COUNT && (v < REMAP || v === NOTHING);
  const crc = (b) => { let c = 0xffff; for (const x of b) { c ^= x; for (let i = 0; i < 8; i++) c = c & 1 ? (c >> 1) ^ 0x8408 : c >> 1; } return ((c >> 8) | (c << 8)) & 0xffff; };
  const own = [1 << 25, 1 << 26];   // R4 and L4 pressing their own bit: stock's default
  const fw = { loaded: false, f: DEFAULTS.slice(), save: false, reset: false, dzOff: false, dzChanged: false,
    pending: [0, 0], mapChanged: 0, live: [0, 0],   // live: what the scan's table presses now (0 = its own bit)
    mapA: [0, 0], mapB: [0, 0] };                    // stock's variables: cable and 2.4 GHz (+9, +13), Bluetooth (+17, +21)
  const active = () => flash[0x18ff1] === 1;
  const storedOk = () => {
    const r = flash.slice(SETTINGS_AT, SETTINGS_AT + SETTINGS_SIZE);
    return String.fromCharCode(...r.slice(0, 4)) === "U2CS" && r[4] === 1 && (r[33] | r[34] << 8) === crc(r.slice(0, 33)) && [...r.slice(5, 33)].every((v, n) => fieldOk(n, v));
  };
  function fwLoad() {
    fw.f = storedOk() ? [...flash.slice(SETTINGS_AT + 5, SETTINGS_AT + 5 + COUNT)] : DEFAULTS.slice();
    fw.dzOff = flash[STOCK_AT + 6] === 1;
    fw.loaded = true;
  }
  const word = (a) => u32(flash, a);
  function stockLoad() { fw.mapA = [word(STOCK_AT + 9), word(STOCK_AT + 13)]; fw.mapB = [word(STOCK_AT + 17), word(STOCK_AT + 21)]; }
  function setMapping(slot, mask) { fw.live[slot] = mask; fw.pending[slot] = mask || own[slot]; fw.mapChanged |= 1 << slot; }
  function fwPass() {   // settings_poll
    if (!active()) return;
    if (!fw.loaded) { fwLoad(); return; }
    if (fw.reset) { fw.reset = false; fw.f = DEFAULTS.slice(); setMapping(0, 0); setMapping(1, 0); fw.dzOff = false; fw.dzChanged = true; fw.save = true; }
    if (!fw.save) return;
    fw.save = false;
    const r = new Uint8Array(SETTINGS_SIZE);
    r.set([0x55, 0x32, 0x43, 0x53, 1]); r.set(fw.f, 5);
    const c = crc(r.slice(0, 33)); r[33] = c & 0xff; r[34] = c >> 8;
    flash.fill(0xff, SETTINGS_AT, SETTINGS_AT + 0x1000); flash.set(r, SETTINGS_AT); sim.stores++;
    if (fw.mapChanged & 1) fw.mapA[0] = fw.mapB[0] = fw.pending[0];
    if (fw.mapChanged & 2) fw.mapA[1] = fw.mapB[1] = fw.pending[1];
    fw.mapChanged = 0;
    for (const [at, v] of [[9, fw.mapA[0]], [13, fw.mapA[1]], [17, fw.mapB[0]], [21, fw.mapB[1]]]) put32(STOCK_AT + at, v);   // stock_save_mappings
    if (fw.dzChanged) { fw.dzChanged = false; flash[STOCK_AT + 6] = fw.dzOff ? 1 : 0; }
  }
  const passSoon = () => { const t = setTimeout(fwPass, sim.pass); if (t.unref) t.unref(); };
  const ringOn = () => flash.slice(RING_CODE, RING_CODE + 4).some((b) => b !== 0xff);
  /** One short command: `d` is the report without its ID, `81 05 00 <cmd> ...` as d = 05 00 <cmd> ... */
  function command(dev, d) {
    const cmd = d[2], a = d.slice(3);
    sim.commands.push(Uint8Array.from(d.slice(2, 12)));
    if (cmd === 0x51) { sim.enters++; swap("boot"); return; }
    if (cmd === 0x52 && ringOn()) { sim.ring.level = a[0]; return; }
    if (cmd === 0x53 && ringOn()) { sim.ring.saved = sim.ring.level; return; }
    if (cmd === 0x5b && !sim.noBattery) {   // input report 2: 5b, percent, mV (2), full, external power
      const b = sim.battery, out = new Uint8Array(63);
      out.set([0x5b, b.percent, b.mv & 0xff, b.mv >> 8, b.full ? 1 : 0, b.external ? 1 : 0]);
      reply(dev, 0x02, out); return;
    }
    if (!active()) return;
    if (!sim.booted) { sim.booted = true; stockLoad(); fwLoad(); }   // the main loop's first passes, long before any command
    if (!fw.loaded) return;   // after 5a, until the next pass has read the record again
    if (cmd === 0x54) { if (fieldOk(a[0], a[1])) fw.f[a[0]] = a[1]; }
    else if (cmd === 0x55) { if (!sim.dropSaves) { fw.save = true; passSoon(); } }
    else if (cmd === 0x56) { if (!sim.dropResets) { fw.reset = true; passSoon(); } }
    else if (cmd === 0x57) { const m = u32(a, 1); if (a[0] < 2 && m <= 0xffff) setMapping(a[0], m); }
    else if (cmd === 0x58) { if (a[0] < 2) { fw.dzOff = a[0] === 1; fw.dzChanged = true; } }
    else if (cmd === 0x5a) { fw.loaded = false; passSoon(); }
  }

  const hid = new EventTarget();
  const KINDS = {
    cable: { vendorId: 0x2dc8, productId: 0x310a, productName: "8BitDo Ultimate 2C Wireless Controller", collections: [{ usagePage: 0xff7a }] },
    boot: { vendorId: 0x2dc8, productId: 0x3208, productName: "8BitDo Boot", collections: [{ usagePage: 0xff00 }] },
  };
  const lost = new Set();
  const sim = { flash, hid, restarts: 0, enters: 0, writes: 0, grants: 0, noBoot: false,
    /** The next n opens of the update-mode device fail, as when Windows is still binding its driver or another app holds it. */
    failOpen: 0,
    lose: (addr) => lost.add(addr),
    /** Pull the cable: the controller is gone until plug(). */
    unplug: () => { const old = present[0]; present = []; if (old) { const e = new Event("disconnect"); e.device = old; hid.dispatchEvent(e); } },
    plug: () => { const d = new Dev("cable"); present = [d]; const c = new Event("connect"); c.device = d; hid.dispatchEvent(c); },
    /** Stage an update, as a controller that was told to update and not yet restarted normally. */
    stage: () => { flash.fill(0x11, 0x3f018, 0x3f01c); flash.fill(0x22, 0x3f020, 0x3f024); },
    commands: [], stores: 0, pass: 100, booted: false, dropSaves: false, dropResets: false, noBattery: false,
    battery: { percent: 87, mv: 3950, full: false, external: false }, ring: { level: null, saved: null },
    /** The firmware's settings in RAM, and the live mapping; for the tests. */
    get fields() { return fw.f.slice(); }, get loaded() { return fw.loaded; }, get live() { return fw.live.slice(); }, get dzOff() { return fw.dzOff; },
    runPass: () => fwPass(),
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
      const go = () => (this.kind === "boot" ? boot(this, r) : cable(this, id, r));
      if (latency) setTimeout(go, latency); else queueMicrotask(go);
    }
  }
  let present = [new Dev("cable")];
  sim.devices = () => present.slice();
  function reply(dev, id, bytes) {
    const e = new Event("inputreport");
    e.reportId = id; e.data = new DataView(bytes.buffer); e.device = dev;
    dev.dispatchEvent(e);
  }
  function swap(to) {
    const old = present[0];
    present = [];
    const ev = new Event("disconnect"); ev.device = old; hid.dispatchEvent(ev);
    if (to === "boot" && sim.noBoot) return;   // never comes back in update mode
    setTimeout(() => { const d = new Dev(to); present = [d]; const c = new Event("connect"); c.device = d; hid.dispatchEvent(c); }, delay);
  }
  const u16 = (b, i) => b[i] | b[i + 1] << 8, u32 = (b, i) => (b[i] | b[i + 1] << 8 | b[i + 2] << 16 | b[i + 3] << 24) >>> 0;
  function cable(dev, id, d) {   // d is the report without its ID
    if (id !== 0x81) return;
    if (d[0] === 0x05 && d[1] === 0x05) {
      const n = u16(d, 5), addr = u32(d, 13), out = new Uint8Array(63);
      out.set([0x05, 0x00, 0, 0x05], 0); out[5] = n & 0xff; out[6] = n >> 8; out.set(d.slice(13, 17), 13);
      out.set(flash.slice(addr, addr + n), 17);
      reply(dev, 0x02, out);
    } else if (d[0] === 0x05 && d[1] === 0x00) command(dev, d);
  }
  function boot(dev, r) {
    const cmd = r[1], len = u16(r, 5), param = u32(r, 9), addr = u32(r, 13), out = new Uint8Array(64);
    out[1] = 5; out[4] = cmd; out.set(r.slice(13, 17), 14);
    if (cmd === 5) { out[6] = len & 0xff; out[7] = len >> 8; out.set(flash.slice(addr, addr + param), 18); }
    else if (cmd === 4) flash.fill(0xff, addr, addr + param);
    else if (cmd === 3) { if (addr < 0x6000) throw new Error("write into the bootloader"); sim.writes++; if (!lost.has(addr)) for (let i = 0; i < len; i++) flash[addr + i] &= r[17 + i]; }
    else if (cmd === 8) { out[6] = 2; out[18] = 0x1b; out[19] = 0x30; }
    else if (cmd === 7) { sim.restarts++; return swap("cable"); }
    reply(dev, 0, out);
  }
  hid.getDevices = async () => present.slice();
  hid.requestDevice = async () => { sim.grants++; return present.slice(); };
  return sim;
}
