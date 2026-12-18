// SPDX-License-Identifier: GPL-3.0-or-later
// Backups never download on their own (Louis 2026-12-16): after each one the page reminds the person to save it to disk,
// with a Save to Disk button, until the file is saved or the reminder dismissed, also after the page is reloaded.
import * as store from "./store.js";

const KEY = "8bit-modkit.unsaved";
const read = () => { try { const l = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(l) ? l : []; } catch { return []; } };
const write = (l) => localStorage.setItem(KEY, JSON.stringify(l));

/** The backups not saved to disk yet, oldest first. */
export const pending = () => read();

export function add(name) { write([...read().filter((n) => n !== name), name]); }

export function dismiss(name) { write(read().filter((n) => n !== name)); }

/** Hands the backup to the browser as a file (the person's click starts it) and drops its reminder; false when it's gone. */
export async function save(name) {
  const f = await store.get(name);
  if (!f) { dismiss(name); return false; }
  store.download(f.name, f.data);
  dismiss(name);
  return true;
}

/** Drops reminders of backups no longer kept (deleted, or the site's data cleared). */
export async function prune() {
  const kept = new Set([...await store.names("controller"), ...await store.names("dongle")]);
  write(read().filter((n) => kept.has(n)));
}
