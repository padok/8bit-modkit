// SPDX-License-Identifier: GPL-3.0-or-later
//! The 2.4 GHz dongle (the toolkit's ops/dongle.py): read its firmware, back it up, and write its bank A with any of its
//! tweaks. Writing follows the stream proven on hardware: `81 05 00 51 00` on the idle dongle restarts it into its
//! bootloader (identity 0x301c), where the bootloader must match the backup; erase bank A, write all but the first 46
//! bytes (the app header), read back, write the header last, read the whole bank back, restart. Stopped before the header
//! is written, the bootloader finds no app and stays in update mode, where Restore works. Nothing outside bank A is
//! ever written.
use crate::catalog::hexbytes as de_hex;
use crate::ops::{OpError, Progress};
use crate::proto::{app, boot, Link, ProtocolError, CHUNK, DONGLE_ID};
use serde::Deserialize;
use std::collections::BTreeMap;

#[derive(Debug, Clone, Deserialize)]
#[allow(non_snake_case)]
pub struct DongleLayout {
    pub BASE: u32,
    pub SIZE: u32,
    pub FLASH: u32,
    pub BOOT_END: u32,
    /// the second copy of bank A, where 8BitDo's updater stages it (ours; the toolkit doesn't read it): one more place
    /// to find the dongle's own bytes the catalog doesn't carry
    pub BANK_B: u32,
    pub RECORD: u32,
    pub CHUNK: u32,
    /// (address, size) of what is each dongle's own: its calibration and signature
    pub UNIT: Vec<(u32, u32)>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct DongleEdit {
    pub addr: u32,
    /// 8BitDo's bytes there, or empty when the catalog doesn't carry them (no 8BitDo bytes, Louis 2026-12-16): then
    /// `stock_sha256` names them and they come from the owner's own firmware (`Dongle::learn`)
    #[serde(default, deserialize_with = "de_hex")]
    pub stock: Vec<u8>,
    #[serde(default)]
    pub stock_sha256: Option<String>,
    #[serde(deserialize_with = "de_hex")]
    pub new: Vec<u8>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Tweak {
    pub key: String,
    pub title: String,
    pub edits: Vec<DongleEdit>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct DongleName {
    pub label: String,
    pub default: String,
    /// 8BitDo's string there: firmware with it reads as the tweak with no name chosen
    pub stock: String,
    pub at: u32,
    pub size: u32,
    /// `movs r3, #len` before the string is sent
    pub length_at: u32,
    #[serde(default)]
    pub code: Vec<DongleEdit>,
    #[serde(default)]
    pub suggestion: String,
}

impl DongleName {
    pub fn max_len(&self) -> usize {
        (self.size as usize - 2) / 2
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct DongleCatalog {
    pub layout: DongleLayout,
    pub version: f64,
    pub stock_sha256: String,
    /// stock bank A with every edit the catalog doesn't carry zeroed: what a recognised bank hashes to once undone
    pub base_sha256: String,
    pub tweaks: Vec<Tweak>,
    pub names: BTreeMap<String, DongleName>,
}

impl DongleCatalog {
    pub fn from_json(s: &str) -> serde_json::Result<Self> {
        serde_json::from_str(s)
    }
}

/// As the controller's names: printable, one UTF-16 unit a character.
pub fn valid_name(text: &str, max_len: usize) -> bool {
    crate::names::valid_name(text, max_len, false)
}

fn units(text: &str) -> usize {
    text.encode_utf16().count()
}

fn slot(n: &DongleName, text: &str) -> Vec<u8> {
    let mut v = vec![(2 + 2 * units(text)) as u8, 3];
    for u in text.encode_utf16() {
        v.extend_from_slice(&u.to_le_bytes());
    }
    v.resize(n.size as usize, 0);
    v
}

#[derive(Debug, Clone, PartialEq)]
pub struct DongleState {
    pub known: bool,
    pub tweaks: Vec<String>,
    /// tweak -> the name it holds; None for one installed before names
    pub names: BTreeMap<String, Option<String>>,
}

pub struct Dongle<'c> {
    pub cat: &'c DongleCatalog,
    /// 8BitDo's bytes of the edits the catalog doesn't carry, found in the owner's own firmware: address -> bytes
    own: BTreeMap<u32, Vec<u8>>,
}

impl<'c> Dongle<'c> {
    pub fn new(cat: &'c DongleCatalog) -> Self {
        Dongle { cat, own: BTreeMap::new() }
    }

    fn at(&self, a: u32) -> usize {
        (a - self.cat.layout.BASE) as usize
    }

    fn edits(&self) -> impl Iterator<Item = &'c DongleEdit> {
        let cat: &'c DongleCatalog = self.cat;
        cat.tweaks.iter().flat_map(|t| &t.edits).chain(cat.names.values().flat_map(|n| &n.code))
    }

    /// Whether these are 8BitDo's bytes for the edit: compared, or by hash where the catalog doesn't carry them.
    fn is_stock(e: &DongleEdit, held: &[u8]) -> bool {
        match &e.stock_sha256 {
            Some(h) => held.len() == e.new.len() && crate::firmware::sha256_hex(held) == *h,
            None => held == e.stock.as_slice(),
        }
    }

    /// 8BitDo's bytes for the edit: the catalog's, the bank's own if it holds them, or else those learnt.
    fn stock_of(&self, e: &DongleEdit, bank: &[u8]) -> Option<Vec<u8>> {
        if e.stock_sha256.is_none() {
            return Some(e.stock.clone());
        }
        let held = &bank[self.at(e.addr)..self.at(e.addr) + e.new.len()];
        if Self::is_stock(e, held) {
            Some(held.to_vec())
        } else {
            self.own.get(&e.addr).cloned()
        }
    }

    /// Takes the bytes the catalog doesn't carry from the owner's own firmware: a bank A, or a whole backup (its bank A
    /// and bank B). Only bytes that hash as 8BitDo's are kept. True if it found any.
    pub fn learn(&mut self, data: &[u8]) -> bool {
        let l = &self.cat.layout;
        let starts: Vec<usize> = if data.len() == l.SIZE as usize {
            vec![0]
        } else if data.len() == l.FLASH as usize {
            vec![l.BASE as usize, l.BANK_B as usize]
        } else {
            return false;
        };
        let mut found = false;
        for e in self.edits().filter(|e| e.stock_sha256.is_some()) {
            for &s in &starts {
                let a = s + self.at(e.addr);
                let Some(held) = data.get(a..a + e.new.len()) else { continue };
                if Self::is_stock(e, held) {
                    self.own.insert(e.addr, held.to_vec());
                    found = true;
                    break;
                }
            }
        }
        found
    }

    fn read_name(&self, n: &DongleName, bank: &[u8]) -> Option<String> {
        let r = &bank[self.at(n.at)..self.at(n.at) + n.size as usize];
        let k = r[0] as usize;
        if r[1] != 3
            || !k.is_multiple_of(2)
            || !(4..=n.size as usize).contains(&k)
            || r[k..].iter().any(|&b| b != 0)
            || bank[self.at(n.length_at)] as usize != k
        {
            return None;
        }
        let units: Vec<u16> = r[2..k].chunks(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
        let text = String::from_utf16(&units).ok()?;
        valid_name(&text, n.max_len()).then_some(text)
    }

    /// 8BitDo's v1.03 by hash once each tweak found whole is undone, its name with it. A tweak found only in part, or a
    /// name that isn't one, makes it unknown.
    pub fn analyse(&self, bank: &[u8]) -> DongleState {
        let unknown = DongleState { known: false, tweaks: vec![], names: BTreeMap::new() };
        if bank.len() != self.cat.layout.SIZE as usize {
            return unknown;
        }
        let mut base = bank.to_vec();
        let mut on = vec![];
        let mut names = BTreeMap::new();
        let held = |e: &DongleEdit| &bank[self.at(e.addr)..self.at(e.addr) + e.new.len()];
        for t in &self.cat.tweaks {
            if t.edits.iter().all(|e| held(e) == e.new.as_slice()) {
                on.push(t.key.clone());
                for e in &t.edits {
                    base[self.at(e.addr)..self.at(e.addr) + e.stock.len()].copy_from_slice(&e.stock);
                }
            } else if !t.edits.iter().all(|e| Self::is_stock(e, held(e))) {
                return unknown;
            }
        }
        for (key, n) in &self.cat.names {
            let code_stock = n.code.iter().all(|e| Self::is_stock(e, held(e)));
            let code_new = n.code.iter().all(|e| held(e) == e.new.as_slice());
            let is_stock = code_stock && bank[self.at(n.at)..self.at(n.at) + n.size as usize] == slot(n, &n.stock)[..];
            let installed = on.contains(key);
            if is_stock && (!installed || !n.code.is_empty()) {
                if installed {
                    names.insert(key.clone(), None);
                }
                continue;
            }
            let text = if installed { self.read_name(n, bank) } else { None };
            let Some(text) = text.filter(|_| code_new) else { return unknown };
            names.insert(key.clone(), Some(text));
            base[self.at(n.at)..self.at(n.at) + n.size as usize].copy_from_slice(&slot(n, &n.stock));
            base[self.at(n.length_at)] = (2 + 2 * units(&n.stock)) as u8;
            for e in &n.code {
                base[self.at(e.addr)..self.at(e.addr) + e.stock.len()].copy_from_slice(&e.stock);
            }
        }
        for e in self.edits().filter(|e| e.stock_sha256.is_some()) {
            // checked by their own hash above
            base[self.at(e.addr)..self.at(e.addr) + e.new.len()].fill(0);
        }
        if crate::firmware::sha256_hex(&base) == self.cat.base_sha256 {
            DongleState { known: true, tweaks: on, names }
        } else {
            unknown
        }
    }

    pub fn describe(&self, tweaks: &[String]) -> String {
        if tweaks.is_empty() {
            return "the original firmware 1.03".into();
        }
        let t: Vec<&str> =
            self.cat.tweaks.iter().filter(|t| tweaks.contains(&t.key)).map(|t| t.title.as_str()).collect();
        format!("firmware 1.03 with {}", t.join(" and "))
    }

    /// Bank A with exactly these tweaks, each with the name chosen for it, or else 8BitDo's own ("" too), made from a
    /// bank the app recognises and checked by hash.
    pub fn target(
        &self,
        bank: &[u8],
        tweaks: &[String],
        chosen: &BTreeMap<String, String>,
    ) -> Result<Vec<u8>, OpError> {
        let chosen: BTreeMap<&String, &String> = chosen.iter().filter(|(_, v)| !v.is_empty()).collect();
        for k in tweaks {
            if !self.cat.tweaks.iter().any(|t| &t.key == k) {
                return Err(OpError(format!("The dongle has no tweak called {k}. Nothing was written.")));
            }
        }
        for (k, text) in &chosen {
            let Some(n) = self.cat.names.get(*k).filter(|_| tweaks.contains(k)) else {
                return Err(OpError(format!(
                    "A name for {k}, which isn't being installed or has no name. Nothing was written."
                )));
            };
            if !valid_name(text, n.max_len()) {
                return Err(OpError(format!("The dongle's {} must be 1 to {} characters of letters, digits, spaces and punctuation, without spaces at either end. Nothing was written.", n.label, n.max_len())));
            }
        }
        if !self.analyse(bank).known {
            return Err(OpError("This backup's dongle firmware isn't one the app recognises, so the new firmware can't be made from it. Nothing was written.".into()));
        }
        let own = |e: &DongleEdit| self.stock_of(e, bank).ok_or_else(|| OpError(NOT_OWN.into()));
        let mut new = bank.to_vec();
        for t in &self.cat.tweaks {
            for e in &t.edits {
                let b = if tweaks.contains(&t.key) { e.new.clone() } else { own(e)? };
                new[self.at(e.addr)..self.at(e.addr) + b.len()].copy_from_slice(&b);
            }
        }
        for (k, n) in &self.cat.names {
            let named = tweaks.contains(k) && chosen.contains_key(k);
            let text = if named { chosen[k].as_str() } else { n.stock.as_str() };
            new[self.at(n.at)..self.at(n.at) + n.size as usize].copy_from_slice(&slot(n, text));
            new[self.at(n.length_at)] = (2 + 2 * units(text)) as u8;
            for e in &n.code {
                let b = if named { e.new.clone() } else { own(e)? };
                new[self.at(e.addr)..self.at(e.addr) + b.len()].copy_from_slice(&b);
            }
        }
        let st = self.analyse(&new);
        let want: Vec<String> =
            self.cat.tweaks.iter().filter(|t| tweaks.contains(&t.key)).map(|t| t.key.clone()).collect();
        if !st.known || st.tweaks != want || chosen.iter().any(|(k, v)| st.names.get(*k) != Some(&Some((*v).clone()))) {
            return Err(OpError(
                "The new dongle firmware doesn't match its known checksum. Nothing was written.".into(),
            ));
        }
        Ok(new)
    }

    /// What tells this dongle from another one: its bootloader, calibration and signature, compared, never shown.
    pub fn unit_of(&self, full: &[u8]) -> Vec<u8> {
        let l = &self.cat.layout;
        let mut v = full[..l.BOOT_END as usize].to_vec();
        for &(a, n) in &l.UNIT {
            v.extend_from_slice(&full[a as usize..(a + n) as usize]);
        }
        v
    }
}

/// Taking a tweak off needs 8BitDo's bytes the app doesn't carry, and neither the dongle nor its backups hold them.
pub const NOT_OWN: &str = "Taking this tweak off needs a part of 8BitDo's original firmware 1.03 that this app doesn't carry, and neither the dongle nor its backups hold it. Nothing was written. Restore a backup taken before the tweak was installed, or put 1.03 back with 8BitDo's own updater.";

pub const STAGED: &str = "An update is staged on this dongle, and its update-mode code would install it over the new firmware the next time it starts. Nothing was written. Unplug the dongle and plug it back in once, then try again.";
pub const INTERRUPTED: &str = "The dongle may stay in update mode until it's finished. Use Restore to install your backup or 8BitDo's original firmware 1.03.";

/// The bootloader's own test before it applies a staged update: the magic at +0x18 and a length of 1 to 0x3efff at +0x20.
pub fn staged(record: &[u8]) -> bool {
    let len = u32::from_le_bytes([record[0x20], record[0x21], record[0x22], record[0x23]]);
    record[0x18..0x1C] == 0xAEB1_4D6Cu32.to_le_bytes() && (1..=0x3EFFF).contains(&len)
}

/// Reads through the idle dongle's update channel (`in_boot` false) or its bootloader.
pub async fn read<L: Link>(
    l: &mut L,
    in_boot: bool,
    addr: u32,
    n: usize,
    progress: &mut dyn FnMut(usize, usize),
) -> Result<Vec<u8>, OpError> {
    if in_boot {
        return Ok(boot::read(l, addr, n, progress).await?);
    }
    let mut out = Vec::with_capacity(n);
    let mut a = addr;
    while (a as usize) < addr as usize + n {
        let k = CHUNK.min(addr as usize + n - a as usize);
        let c = app::read(l, a, k, 3).await.ok_or_else(|| {
            OpError(format!("The dongle didn't answer at {a:#x}. Unplug it, plug it back in and try again."))
        })?;
        out.extend_from_slice(&c);
        if out.len() % 0x2000 < CHUNK {
            progress(out.len(), n);
        }
        a += k as u32;
    }
    Ok(out)
}

#[derive(Debug, Clone)]
pub struct DongleFirmware {
    pub known: bool,
    pub version: Option<f64>,
    pub state: DongleState,
}

pub async fn read_firmware<L: Link>(l: &mut L, d: &Dongle<'_>, in_boot: bool) -> Result<DongleFirmware, OpError> {
    let lay = &d.cat.layout;
    let bank = read(l, in_boot, lay.BASE, lay.SIZE as usize, &mut |_, _| {}).await?;
    let state = d.analyse(&bank);
    if state.known {
        return Ok(DongleFirmware { known: true, version: Some(d.cat.version), state });
    }
    let record = read(l, in_boot, lay.RECORD, 16, &mut |_, _| {}).await?;
    let version =
        crate::ops::parse_version(&record).or_else(|| (bank[8..12] == *b"KNLT").then(|| bank[2] as f64 / 100.0));
    Ok(DongleFirmware { known: false, version, state })
}

pub async fn read_unit<L: Link>(l: &mut L, d: &Dongle<'_>, in_boot: bool) -> Result<Vec<u8>, OpError> {
    let lay = &d.cat.layout;
    let mut v = read(l, in_boot, 0, lay.BOOT_END as usize, &mut |_, _| {}).await?;
    for &(a, n) in &lay.UNIT {
        v.extend(read(l, in_boot, a, n as usize, &mut |_, _| {}).await?);
    }
    Ok(v)
}

/// The whole 128 KB read twice and compared, through the idle dongle.
pub async fn backup<L: Link>(l: &mut L, d: &Dongle<'_>, progress: Progress<'_>) -> Result<Vec<u8>, OpError> {
    let n = d.cat.layout.FLASH as usize;
    let a = read(l, false, 0, n, &mut |x, t| progress("pass 1", x, t)).await?;
    let b = read(l, false, 0, n, &mut |x, t| progress("pass 2", x, t)).await?;
    if a != b {
        return Err(OpError(
            "The two reads of the dongle's memory differ, so nothing was saved. Try again in another USB port.".into(),
        ));
    }
    Ok(a)
}

/// On the idle dongle, before it is sent into update mode: it must be the backup's, with no update staged.
pub async fn check_idle<L: Link>(l: &mut L, d: &Dongle<'_>, unit_backup: &[u8]) -> Result<(), OpError> {
    if unit_backup.len() != d.cat.layout.FLASH as usize {
        return Err(OpError("The backup doesn't have the dongle's size. Nothing was written.".into()));
    }
    if read_unit(l, d, false).await? != d.unit_of(unit_backup) {
        return Err(OpError("This dongle doesn't match the backup, so nothing was written.".into()));
    }
    if staged(&read(l, false, d.cat.layout.RECORD, 0x24, &mut |_, _| {}).await?) {
        return Err(OpError(STAGED.into()));
    }
    Ok(())
}

/// In update mode: check it is this dongle, then write bank A header-last. `entered`: this app put it there, so a check
/// that stops before anything is erased restarts it, and it works again. Restarts it after a write that read back.
pub async fn write_in_boot<L: Link>(
    l: &mut L,
    d: &Dongle<'_>,
    unit_backup: &[u8],
    bank: &[u8],
    entered: bool,
    progress: Progress<'_>,
) -> Result<(), OpError> {
    let lay = &d.cat.layout;
    let (base, size) = (lay.BASE, lay.SIZE as usize);
    let end = base + size as u32;
    if bank.len() != size || unit_backup.len() != lay.FLASH as usize {
        return Err(OpError("The firmware or the backup doesn't have the dongle's size. Nothing was written.".into()));
    }
    let is_dongle = boot::identify(l).await == Some(DONGLE_ID);
    let checks = async {
        if !is_dongle {
            return Err(OpError("The device in update mode isn't the dongle, so nothing was written.".into()));
        }
        if read_unit(l, d, true).await? != d.unit_of(unit_backup) {
            return Err(OpError("The dongle in update mode doesn't match the backup, so nothing was written.".into()));
        }
        if staged(&boot::read(l, lay.RECORD, 0x24, &mut |_, _| {}).await?) {
            return Err(OpError(STAGED.into()));
        }
        Ok(())
    };
    if let Err(e) = checks.await {
        if entered && is_dongle {
            boot::restart(l).await;
        }
        return Err(e);
    }
    let interrupted = |e: ProtocolError| OpError(format!("{e}. {INTERRUPTED}"));
    boot::erase(l, base, size as u32).await.map_err(interrupted)?;
    let mut a = base + CHUNK as u32;
    let mut done = 0;
    while a < end {
        let e = (a + CHUNK as u32).min(end);
        let blk = &bank[(a - base) as usize..(e - base) as usize];
        if blk.iter().any(|&x| x != 0xFF) {
            boot::write_chunk(l, a, size as u32, blk).await.map_err(interrupted)?;
        }
        done += blk.len();
        progress("write", done, size);
        a = e;
    }
    let mismatch = || OpError(format!("The dongle's firmware read back doesn't match what was written. {INTERRUPTED}"));
    if boot::read(l, base + CHUNK as u32, size - CHUNK, &mut |_, _| {}).await.map_err(interrupted)? != bank[CHUNK..] {
        return Err(mismatch());
    }
    boot::write_chunk(l, base, size as u32, &bank[..CHUNK]).await.map_err(interrupted)?;
    progress("write", size, size);
    if boot::read(l, base, size, &mut |_, _| {}).await.map_err(interrupted)? != bank {
        return Err(mismatch());
    }
    boot::restart(l).await;
    Ok(())
}
