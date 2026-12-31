// SPDX-License-Identifier: GPL-3.0-or-later
// What the page's JS needs from a browser, in node: fetch of the .wasm, IndexedDB (in memory), localStorage, navigator.hid
// (the simulator of web/dev/sim.js). Build web/pkg first: python tools/build_web.py
import { readFileSync, existsSync, mkdtempSync, copyFileSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

export const WEB = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "web");
export const STOCK_LOCAL = process.env.MODKIT_STOCK_PAYLOAD || join(WEB, "dev", "stock.bin.local");
export const haveStock = !process.env.MODKIT_NO_STOCK && existsSync(STOCK_LOCAL);   // MODKIT_NO_STOCK=1: run as CI does, without the real bank
export const stockBank = () => new Uint8Array(readFileSync(STOCK_LOCAL));

const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });

// fetch(file:) for the wasm; everything else as node does
const realFetch = globalThis.fetch;
define("fetch", async (url, ...rest) => {
  const u = String(url);
  if (u.startsWith("file:")) return new Response(readFileSync(fileURLToPath(u)), { headers: { "content-type": "application/wasm" } });
  return realFetch(url, ...rest);
});

// ---- IndexedDB: just what store.js uses (open, one object store keyed by name, get/getAll/getAllKeys/put/delete) ----
let files = new Map();
export const resetStorage = () => { files = new Map(); define("localStorage", memoryStorage()); };

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear() };
}

function request(tx, run) {
  const r = { result: undefined, error: null, onsuccess: null, onerror: null };
  tx.pending++;
  setTimeout(() => {
    try { r.result = run(); } catch (e) { r.error = e; }
    if (r.error) r.onerror && r.onerror(); else r.onsuccess && r.onsuccess();
    tx.pending--;
    setTimeout(() => tx.finish(), 0);   // after the callers' promise continuations
  }, 0);
  return r;
}

/** Full disk or a private window's small quota: the next write's transaction aborts at commit, as browsers do. */
let quotaFull = false;
export const fillQuota = (on = true) => { quotaFull = on; };

function transaction() {
  const tx = { pending: 0, done: false, writes: false, oncomplete: null, onerror: null, onabort: null, error: null,
    finish() {
      if (tx.done || tx.pending !== 0) return;
      tx.done = true;
      if (tx.writes && quotaFull) { tx.error = Object.assign(new Error("The quota has been exceeded."), { name: "QuotaExceededError" }); tx.onabort && tx.onabort(); return; }
      tx.oncomplete && tx.oncomplete();
    },
    objectStore: () => ({
      get: (k) => request(tx, () => (files.has(k) ? structuredClone(files.get(k)) : undefined)),
      getAll: () => request(tx, () => [...files.values()].map((v) => structuredClone(v))),
      getAllKeys: () => request(tx, () => [...files.keys()]),
      put: (v) => { tx.writes = true; return request(tx, () => { if (!quotaFull) files.set(v.name, structuredClone(v)); return v.name; }); },
      delete: (k) => request(tx, () => { files.delete(k); }),
    }) };
  return tx;
}

define("indexedDB", { open() {
  const r = { result: { createObjectStore() {}, transaction: () => transaction(), close() {} }, onupgradeneeded: null, onsuccess: null, onerror: null };
  setTimeout(() => { r.onupgradeneeded && r.onupgradeneeded(); r.onsuccess && r.onsuccess(); }, 0);
  return r;
} });
resetStorage();

/** Use this simulator as navigator.hid. */
export function attach(sim) {
  define("navigator", { hid: sim.hid, userAgent: "node-test", storage: undefined });
}

/** The page's backend, loaded once with the wasm from web/pkg. */
export async function loadBackend() {
  if (!existsSync(join(WEB, "pkg", "modkit_web_bg.wasm"))) throw new Error("web/pkg is missing: run python tools/build_web.py first");
  const backend = await import(pathToFileURL(join(WEB, "backend.js")).href);
  await backend.ready();
  return backend;
}

/** The page's backend with another build of the core: "pkg-sim" (tools/build_web.py --sim, the Ultimate 2 Wireless on
 *  and the simulator's bootloader accepted), with that core: {backend, core}. The backend's files are copied next to that build, as build_site.py --u2w
 *  puts web/pkg-u2w in place of web/pkg; web/pkg itself stays the normal build. */
export async function loadBackendWith(pkg) {
  const from = join(WEB, pkg);
  if (!existsSync(join(from, "modkit_web_bg.wasm"))) throw new Error(`web/${pkg} is missing: run python tools/build_web.py --${pkg.slice(4)} first`);
  const dir = mkdtempSync(join(tmpdir(), "modkit-web-"));
  for (const f of ["backend.js", "hid.js", "store.js", "remind.js", "options-model.js"]) copyFileSync(join(WEB, f), join(dir, f));
  cpSync(from, join(dir, "pkg"), { recursive: true });
  const backend = await import(pathToFileURL(join(dir, "backend.js")).href);
  await backend.ready();
  const core = await import(pathToFileURL(join(dir, "pkg", "modkit_web.js")).href);   // the same instance, initialised
  return { backend, core };
}

/** Run a job as the page does; resolves with {end, logs, writing} (writing: every on/off the page was told). */
export async function runJob(backend, path, body) {
  const logs = [], writing = [];
  const end = await backend.job(path, body, (e) => { if (e.type === "log") logs.push(e.text); }, (on) => writing.push(on));
  return { end, logs, writing };
}

/** What store.download() hands the browser: {name, blob} per click, through stand-ins for the document and the Blob URL. */
export const downloads = [];
const blobs = new Map();
URL.createObjectURL = (b) => { const u = `blob:test/${blobs.size}`; blobs.set(u, b); return u; };
URL.revokeObjectURL = () => {};
define("document", { body: { append() {} }, createElement: () => {
  const a = { set href(u) { a.blob = blobs.get(u); }, click() { downloads.push({ name: a.download, blob: a.blob }); }, remove() {} };
  return a;
} });

/** Put a catalog recipe's bytes into the simulated controller's flash, as installing it would (the real install is in flows.test.js). */
export function installRecipes(sim, ...keys) {
  const cat = JSON.parse(readFileSync(join(WEB, "..", "catalog", "u2c.json"), "utf8"));
  for (const key of keys) {
    const r = cat.recipes.find((x) => x.key === key);
    if (!r) throw new Error(`no recipe ${key}`);
    for (const e of r.edits) sim.flash.set(editBytes(sim, e), e.addr);
  }
}

/** An edit's new bytes: hex, or pieces (hex, {copy, len} from the controller's own flash; names aren't needed here). */
function editBytes(sim, e) {
  const hex = (h) => h.match(/../g).map((x) => parseInt(x, 16));
  if (typeof e.new === "string") return Uint8Array.from(hex(e.new));
  return Uint8Array.from(e.new.flatMap((p) => {
    if (typeof p === "string") return hex(p);
    if ("copy" in p) return [...sim.flash.slice(p.copy, p.copy + p.len)];
    throw new Error(`a name piece at ${e.addr}: install it with flows instead`);
  }));
}
