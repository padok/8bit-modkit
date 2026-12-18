// SPDX-License-Identifier: GPL-3.0-or-later
// Backups, kept in this browser (IndexedDB) for this site only, with their SHA-256. Nothing leaves the computer unless
// the person saves a copy to disk. A backup gets its name only once it has read back identically.

const DB = "8bit-modkit", STORE = "files";
export const SIZES = { controller: 0x80000, dongle: 0x20000 };

function db() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "name" });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

/** One transaction; it settles however it ends: complete, failed, or aborted (a full disk or a private window's quota),
 *  and closes the connection, so a later version change isn't blocked. */
async function tx(mode, work) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode), s = t.objectStore(STORE);
    let out;
    const fail = () => {
      d.close();
      const e = t.error;
      reject(new Error(`This browser couldn't keep the file: ${e && e.name === "QuotaExceededError" ? "there isn't enough disk space for this site" : (e && e.message) || "the browser stopped the write"}. Free some disk space, or use a normal (not private) window.`));
    };
    Promise.resolve(work(s)).then((v) => (out = v), () => {});
    t.oncomplete = () => { d.close(); resolve(out); };
    t.onerror = fail;
    t.onabort = fail;
  });
}

const req = (r) => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });

export async function sha256(data) {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", data))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const pad = (n) => String(n).padStart(2, "0");
const stamp = (d = new Date()) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
export const stampOf = stamp;

/** Every kept file of a kind ("controller", "dongle" or "stock"), newest first, with its data checked against its hash. */
export async function list(kind) {
  const all = await tx("readonly", (s) => req(s.getAll()));
  const out = [];
  for (const f of all.filter((f) => f.kind === kind)) {
    if (await sha256(f.data) === f.sha256) out.push(f);   // a damaged copy is never offered
  }
  return out.sort((a, b) => (when(a.name) < when(b.name) ? 1 : when(a.name) > when(b.name) ? -1 : a.name < b.name ? 1 : -1));
}

/** A device's own name as it goes into a backup's file name (Louis 2026-12-16, modkit-06): accents dropped, lowercase,
 *  each run of anything but a-z and 0-9 one "_", trimmed, at most 32 characters; "" when there is none. */
export function nameSlug(name) {
  return (name || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 32).replace(/_+$/, "");
}

/** A new backup's name: kind-YYYYMMDD-HHMMSS, or kind-<name>-YYYYMMDD-HHMMSS when the device has a name of its own. */
export function backupName(kind, ownName = "", d = new Date()) {
  const slug = nameSlug(ownName);
  return `${kind}-${slug ? slug + "-" : ""}${stamp(d)}.bin`;
}

/** "YYYYMMDD-HHMMSS" from anywhere in a backup's name (it may carry a device name or a suffix), newest sorts first. */
export function when(name) {
  const m = name.match(/\d{8}-\d{6}/);
  return m ? m[0] : "";
}

export async function names(kind) {
  const all = await tx("readonly", (s) => req(s.getAllKeys()));
  return all.filter((n) => n.startsWith(kind + "-")).sort();
}

export async function get(name) {
  const f = await tx("readonly", (s) => req(s.get(name)));
  if (!f) return null;
  if (await sha256(f.data) !== f.sha256) throw new Error(`The backup ${name} has changed since it was made: its checksum doesn't match.`);
  return f;
}

/** Keep data as kind-YYYYMMDD-HHMMSS.bin (or +1, +2…), read back before it counts. */
export async function save(kind, data, name = null) {
  const taken = new Set(await tx("readonly", (s) => req(s.getAllKeys())));
  const stem = name ? name.replace(/\.bin$/, "") : `${kind}-${stamp()}`;
  let n = `${stem}.bin`;
  for (let i = 1; taken.has(n); i++) n = `${stem}+${i}.bin`;
  const rec = { name: n, kind, data: new Uint8Array(data), sha256: await sha256(data), created: Date.now() };
  await tx("readwrite", (s) => req(s.put(rec)));
  const back = await get(n).catch(() => null);   // get() checks the hash; the bytes are compared too, as the toolkit does
  if (!back || back.data.length !== rec.data.length || back.data.some((x, i) => x !== rec.data[i])) {
    await remove(n);
    throw new Error(`The backup ${n} didn't read back identically, so it wasn't saved.`);
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});   // ask the browser not to evict it
  return rec;
}

export async function remove(name) {
  await tx("readwrite", (s) => req(s.delete(name)));
}

/** When a backup was made, from its name: "16 Dec 2026 at 09:30". */
export function taken(name) {
  const m = name.match(/(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)/);
  if (!m) return "an unknown date";
  const d = new Date(+m[1], m[2] - 1, +m[3]);
  return `${d.getDate()} ${d.toLocaleString("en", { month: "short" })} ${m[1]} at ${m[4]}:${m[5]}`;
}

export function download(name, data, type = "application/octet-stream") {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
