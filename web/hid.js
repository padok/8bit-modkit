// SPDX-License-Identifier: GPL-3.0-or-later
// WebHID: which device is which, and the link the Rust core talks through. Reports travel as 64 bytes with the report ID
// first when there is one (0x81 out, 0x02 in on the running controller's update channel; none in update mode).

export const MODES = [   // as the toolkit's ops/devices.py; the running controller's update channel is vendor page 0xff7a
  { mode: "cable", vendorId: 0x2dc8, productId: 0x310a, usagePage: 0xff7a },
  { mode: "cable_360", vendorId: 0x045e, productId: 0x028e, usagePage: 0xff7a },
  { mode: "boot", vendorId: 0x2dc8, productId: 0x3208 },
  { mode: "dongle", vendorId: 0x2dc8, productId: 0x301c, usagePage: 0xffa0 },
];

/** The devices the chooser also lists only so that the page can say why it doesn't use them (the core's refused_usb:
 *  the Ultimate 2's adapter, the Ultimate 2 Wireless in normal use or over Bluetooth). They are never opened. */
export function addRefused(ids) {
  for (const { vendorId, productId } of ids)
    if (!MODES.some((m) => m.vendorId === vendorId && m.productId === productId)) MODES.push({ mode: "refused", vendorId, productId });
}

export const supported = () => "hid" in navigator;

export function modeOf(dev) {
  const m = MODES.find((m) => m.vendorId === dev.vendorId && m.productId === dev.productId
    && (m.usagePage === undefined || dev.collections.some((c) => c.usagePage === m.usagePage)));
  return m ? m.mode : null;
}

/** The devices this page may use that are connected now, each once. */
export async function list() {
  if (!supported()) return [];
  const out = [];
  for (const dev of await navigator.hid.getDevices()) {
    const mode = modeOf(dev);
    if (mode && !out.some((f) => f.dev === dev)) out.push({ dev, mode });
  }
  return out;
}

/** Ask the person for a device (needs a click). Returns the ones they allowed. */
export async function request(modes = MODES.map((m) => m.mode)) {
  const filters = MODES.filter((m) => modes.includes(m.mode)).map(({ mode, ...f }) => f);
  const got = await navigator.hid.requestDevice({ filters });
  return got.map((dev) => ({ dev, mode: modeOf(dev) })).filter((f) => f.mode);
}

let held = Promise.resolve();   // one user of the devices at a time, as the toolkit's runner

/** Across tabs of the site too: a second tab waits while one reads or writes (Web Locks, where the browser has them). */
const acrossTabs = (work) => (typeof navigator !== "undefined" && navigator.locks ? navigator.locks.request("8bit-modkit-hid", work) : work());

/** Run work(link) on dev, holding every device; the link is closed after. */
export function withLink(dev, work, { sendMs = 0 } = {}) {   // sendMs: give up on a report the device doesn't take (0: never)
  const run = held.then(() => acrossTabs(async () => {
    const link = await open(dev, 4, 400, sendMs);
    try { return await work(link); } finally { await link.close(); }
  }));
  held = run.catch(() => {});
  return run;
}

/** Open dev, trying a few times: a device that just restarted may not open at once (Windows still binding its driver).
 *  The error of the last try has .open set, so a caller can tell "never opened" (nothing sent) from a failure later. */
export async function open(dev, tries = 4, wait = 400, sendMs = 0) {
  for (let i = 1; !dev.opened; i++) {
    try { await dev.open(); } catch (e) {
      if (i >= tries) throw Object.assign(new Error(e && e.message ? e.message : "Failed to open the device."), { open: true });
      await new Promise((r) => setTimeout(r, wait));
    }
  }
  const queue = [], waiting = [];
  const onReport = (e) => {
    const d = new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength);
    const r = e.reportId ? Uint8Array.of(e.reportId, ...d) : Uint8Array.from(d);
    const w = waiting.shift();
    if (w) w(r); else queue.push(r);
    if (queue.length > 64) queue.shift();
  };
  dev.addEventListener("inputreport", onReport);
  return {
    dev,
    async send(report) {
      let t;
      try {
        const sent = report[0] === 0x81 ? dev.sendReport(0x81, report.slice(1)) : dev.sendReport(0, report);
        if (!sendMs) { await sent; return true; }
        sent.catch(() => {});
        return await Promise.race([sent.then(() => true), new Promise((r) => { t = setTimeout(() => r(false), sendMs); })]);
      } catch (e) { return false; } finally { clearTimeout(t); }   // gone or a USB error: no answer, so reads retry and a write says it was interrupted
    },
    recv(ms) {
      if (queue.length) return Promise.resolve(queue.shift());
      if (!ms) return Promise.resolve(null);
      return new Promise((resolve) => {
        const done = (r) => { clearTimeout(t); resolve(r); };
        const t = setTimeout(() => { const i = waiting.indexOf(done); if (i >= 0) waiting.splice(i, 1); resolve(null); }, ms);
        waiting.push(done);
      });
    },
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    async close() {
      dev.removeEventListener("inputreport", onReport);
      try { if (dev.opened) await (sendMs ? Promise.race([dev.close(), new Promise((r) => setTimeout(r, sendMs))]) : dev.close()); } catch (e) { /* already gone, as after a restart */ }
    },
  };
}

/** Wait up to ms for a device in one of these modes; null if none came. */
export async function waitFor(modes, ms, step = 300) {
  const end = Date.now() + ms;
  for (;;) {
    const found = (await list()).filter((f) => modes.includes(f.mode));
    if (found.length === 1) return found[0];
    if (Date.now() > end) return null;
    await new Promise((r) => setTimeout(r, step));
  }
}
