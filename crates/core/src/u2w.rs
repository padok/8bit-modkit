// SPDX-License-Identifier: GPL-3.0-or-later
//! The 8BitDo Ultimate 2 Wireless (experimental): its firmware image, its catalog of tweaks, and building an image.
//! Talking to the controller is in [`crate::u2w_ops`].
//!
//! The controller's flash, as the tools of ClosetPie107 and sibwase (MIT) and Afterlight0338's notes describe it, and
//! as 8BitDo's own file 1.10 confirms where a file can:
//!
//! | Flash | What | Written by this app |
//! |---|---|---|
//! | 0x00000-0x05000 | the bootloader (update mode) | never |
//! | 0x05000-0x28800 | the image: the main chip's app, then the co-processor's (RISC-V) firmware | the app part only |
//! | 0x28800-0x29000 | the rest of the last sector: erased in stock, code of the tweak pack | yes |
//! | 0x2b000, 0x2c000 | the tweak pack's own settings (two copies); stock 1.10 has no reference to them | never |
//! | 0x31000 | the bootloader's record of a staged update | never; a pending one stops every write |
//! | 0x6e000- | pairing records | never |
//!
//! The image is 8BitDo's file after its 0x1C-byte header. In it: "KNLT" at +8, the version at +2, the product ID 0x6012
//! at +0x1C, the end of the main code N at +0x18, a CRC-32 of the code at N-4 and the byte sum of everything before that
//! CRC at N; then the co-processor's firmware from N+4 with its length at +0x14 of it and its byte sum after it. The
//! bootloader checks the CRC and both sums before it starts the image (Afterlight0338, and both checksums hold in
//! 8BitDo's 1.09 and 1.10). It flashes the co-processor only when that firmware's version differs from the chip's, so a
//! co-processor part kept byte for byte is never flashed again: this app never changes it.
//!
//! No 8BitDo bytes are in the catalog: the stock image is known only by its SHA-256, and a tweak's bytes that come from
//! stock are copy steps from the user's own stock image.

use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
use std::sync::OnceLock;

pub const APP_START: u32 = 0x5000;
pub const IMAGE_SIZE: usize = 0x23800;
pub const APP_END: u32 = APP_START + IMAGE_SIZE as u32;
pub const SECTOR: u32 = 0x1000;
/// The end of what this app ever writes: the image and the rest of its last sector.
pub const REGION_END: u32 = 0x29000;
pub const REGION_SIZE: usize = (REGION_END - APP_START) as usize;
pub const TAIL_SIZE: usize = (REGION_END - APP_END) as usize;
pub const BOOT_END: u32 = APP_START;
/// The bootloader's record of a staged update: a pending one has this mark at +0x18 (as on the 2C's dongle).
pub const METADATA: u32 = 0x31000;
pub const METADATA_LEN: usize = 0x34;
pub const PENDING_MAGIC: u32 = 0xAEB1_4D6C;
/// 8BitDo's .dat: a 0x1C-byte header (version x100, load address, size, product ID, a checksum, 0, 0), then the image.
pub const DAT_HEADER: usize = 0x1C;
pub const PRODUCT_ID: u16 = 0x6012;
/// The firmware the tweaks are made for.
pub const VERSION: u16 = 110;

pub fn sha256_hex(b: &[u8]) -> String {
    hex::encode(Sha256::digest(b))
}

fn le16(b: &[u8], o: usize) -> u16 {
    u16::from_le_bytes([b[o], b[o + 1]])
}

fn le32(b: &[u8], o: usize) -> u32 {
    u32::from_le_bytes([b[o], b[o + 1], b[o + 2], b[o + 3]])
}

/// The image's CRC-32: zlib's (IEEE) without its final inversion, as stock 1.09 and 1.10 store it and as both patchers
/// compute it (`zlib.crc32(x) ^ 0xFFFFFFFF`).
pub fn crc32(data: &[u8]) -> u32 {
    let mut c = 0xFFFF_FFFFu32;
    for &x in data {
        c ^= x as u32;
        for _ in 0..8 {
            c = if c & 1 != 0 { (c >> 1) ^ 0xEDB8_8320 } else { c >> 1 };
        }
    }
    c
}

/// CRC-16/MODBUS, as the bootloader's record of a staged update uses.
pub fn crc16_modbus(data: &[u8]) -> u16 {
    let mut c = 0xFFFFu16;
    for &x in data {
        c ^= x as u16;
        for _ in 0..8 {
            c = if c & 1 != 0 { (c >> 1) ^ 0xA001 } else { c >> 1 };
        }
    }
    c
}

fn byte_sum(data: &[u8]) -> u32 {
    data.iter().fold(0u32, |s, &b| s.wrapping_add(b as u32))
}

fn version_text(v: u16) -> String {
    format!("{}.{:02}", v / 100, v % 100)
}

/// What an image says about itself.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ImageInfo {
    /// The version x100 (110 = 1.10).
    pub version: u16,
    /// The end of the main code: its CRC-32 is at N-4, its byte sum at N.
    pub n: usize,
    /// Where the co-processor's firmware starts (N+4) and ends (after its own byte sum).
    pub riscv: (usize, usize),
}

/// Check an image as the bootloader does before it starts it, and more: the size, "KNLT", a version, the product ID of
/// the Ultimate 2 Wireless, the CRC-32 and byte sum of the main code, the co-processor's length and byte sum. A 2C image,
/// a partial or damaged one, or one for another model, is refused with the reason.
pub fn check_image(img: &[u8]) -> Result<ImageInfo, String> {
    if img.len() != IMAGE_SIZE {
        return Err(format!("It has {} bytes, not the {IMAGE_SIZE} of an Ultimate 2 Wireless firmware.", img.len()));
    }
    if &img[8..12] != b"KNLT" {
        return Err("It isn't an Ultimate 2 Wireless firmware: it has no firmware header.".into());
    }
    let pid = le16(img, 0x1C);
    if pid != PRODUCT_ID {
        return Err(format!("It's a firmware for another device ({pid:#06x}), not for the Ultimate 2 Wireless."));
    }
    let version = le16(img, 2);
    if version == 0 || version == 0xFFFF {
        return Err("Its header has no version.".into());
    }
    let n = le32(img, 0x18) as usize;
    if !(0x1000..IMAGE_SIZE - 0x100).contains(&n) || !n.is_multiple_of(4) {
        return Err("Its header doesn't say where the code ends.".into());
    }
    if le32(img, n - 4) != crc32(&img[..n - 4]) || le32(img, n) != byte_sum(&img[..n - 4]) {
        return Err("Its main part is damaged or incomplete: the checksum doesn't match.".into());
    }
    let r = n + 4;
    let m = le32(img, r + 0x14) as usize;
    if m < 0x40 || r + m + 4 > IMAGE_SIZE {
        return Err("Its co-processor part is damaged or incomplete: it has no valid length.".into());
    }
    if le32(img, r + m) != byte_sum(&img[r..r + m]) {
        return Err("Its co-processor part is damaged or incomplete: the checksum doesn't match.".into());
    }
    Ok(ImageInfo { version, n, riscv: (r, r + m + 4) })
}

/// Write the main code's CRC-32 and byte sum, as both toolkits do after a change. The co-processor part isn't touched.
pub fn fix_sums(img: &mut [u8]) {
    let n = le32(img, 0x18) as usize;
    let crc = crc32(&img[..n - 4]);
    img[n - 4..n].copy_from_slice(&crc.to_le_bytes());
    let sum = byte_sum(&img[..n - 4]);
    img[n..n + 4].copy_from_slice(&sum.to_le_bytes());
}

/// The flash region this app writes: an image, the code for the rest of its last sector, erased bytes after.
pub fn region(img: &[u8], tail: &[u8]) -> Vec<u8> {
    let mut r = Vec::with_capacity(REGION_SIZE);
    r.extend_from_slice(img);
    r.extend_from_slice(tail);
    r.resize(REGION_SIZE, 0xFF);
    r
}

/// The bootloader's record of a staged update: erased, or idle with a valid CRC-16 is fine; a pending update (it would
/// replace the app at the next start) or anything unknown stops every write.
pub fn check_metadata(meta: &[u8]) -> Result<(), String> {
    if meta.len() != METADATA_LEN {
        return Err("The controller's update record couldn't be read. Nothing was written.".into());
    }
    if meta.iter().all(|&b| b == 0xFF) {
        return Ok(());
    }
    if le16(meta, 0x30) != crc16_modbus(&meta[..0x30]) {
        return Err("The controller's update record is damaged, so nothing was written. Install 8BitDo's firmware with its own updater first.".into());
    }
    match le32(meta, 0x18) {
        0 => Ok(()),
        PENDING_MAGIC => Err(PENDING.into()),
        _ => Err("The controller's update record is in a state this app doesn't know, so nothing was written.".into()),
    }
}

pub const PENDING: &str = "A firmware update is pending on this controller, and it would replace the firmware the next time the controller starts. Nothing was written. Start the controller normally once, then come back.";

// ---- the catalog ----

/// A piece of an edit's bytes: hex, or `{"copy": flash address, "len": n}` bytes of the user's own stock 1.10.
#[derive(Debug, Clone, Deserialize)]
#[serde(untagged)]
pub enum Piece {
    Hex(String),
    Copy { copy: u32, len: usize },
}

/// One change: bytes at a flash address.
#[derive(Debug, Clone, Deserialize)]
pub struct Edit {
    pub name: String,
    pub addr: u32,
    pub bytes: Vec<Piece>,
}

impl Edit {
    pub fn size(&self) -> usize {
        self.bytes.iter().map(|p| if let Piece::Copy { len, .. } = p { *len } else { 0 }).sum::<usize>()
            + self.bytes.iter().map(|p| if let Piece::Hex(h) = p { h.len() / 2 } else { 0 }).sum::<usize>()
    }

    /// The bytes, with the copy steps filled from stock's image.
    pub fn resolve(&self, stock: &[u8]) -> Result<Vec<u8>, String> {
        let mut out = vec![];
        for p in &self.bytes {
            match p {
                Piece::Hex(h) => out.extend(hex::decode(h).map_err(|e| format!("{}: {e}", self.name))?),
                Piece::Copy { copy, len } => {
                    let o =
                        copy.checked_sub(APP_START).ok_or_else(|| format!("{}: copy below the image", self.name))?;
                    let s = stock
                        .get(o as usize..o as usize + len)
                        .ok_or_else(|| format!("{}: copy outside the image", self.name))?;
                    out.extend_from_slice(s);
                }
            }
        }
        Ok(out)
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct Stock {
    pub version: u16,
    pub dat_sha256: String,
    pub image_sha256: String,
    /// The region (image and the erased rest of its last sector).
    pub region_sha256: String,
    /// The end of the main code (N) and the co-processor part (image offsets): kept byte for byte by every write.
    pub n: usize,
    pub riscv: (usize, usize),
    pub riscv_sha256: String,
}

/// 8BitDo's firmware before the one the tweaks need, known by hash so it gets the right text.
#[derive(Debug, Clone, Deserialize)]
pub struct Older {
    pub version: u16,
    pub dat_sha256: String,
    pub image_sha256: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ChoiceOption {
    pub key: String,
    pub title: String,
    #[serde(default)]
    pub edits: Vec<Edit>,
    /// Edits of the tweak left out with this option.
    #[serde(default)]
    pub skip: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Choice {
    pub key: String,
    pub title: String,
    pub help: String,
    pub default: String,
    pub options: Vec<ChoiceOption>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct Tweak {
    pub key: String,
    pub title: String,
    pub help: String,
    pub edits: Vec<Edit>,
    #[serde(default)]
    pub choices: Vec<Choice>,
    /// What the tweak includes, in owners' words.
    #[serde(default)]
    pub includes: Vec<String>,
    /// Who made it, from [`U2wCatalog::sources`].
    #[serde(default)]
    pub source: Option<String>,
}

/// A build the catalog knows, by the SHA-256 of its region.
#[derive(Debug, Clone, Deserialize)]
pub struct Build {
    pub tweak: String,
    pub choices: BTreeMap<String, String>,
    pub region_sha256: String,
}

#[derive(Debug, Clone, Deserialize, serde::Serialize)]
pub struct Source {
    pub key: String,
    pub name: String,
    pub url: String,
    pub commit: String,
    pub license: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct U2wCatalog {
    pub format: u32,
    pub stock: Stock,
    #[serde(default)]
    pub older: Vec<Older>,
    /// The bootloaders the tools this is ported from were checked with (SHA-256 of 0-0x5000); another one stops writes.
    pub bootloader_sha256: Vec<String>,
    pub tweaks: Vec<Tweak>,
    pub builds: Vec<Build>,
    /// Ours: the name slots, for the name tweak (absent: no name can be set).
    #[serde(default)]
    pub names: Option<Names>,
    pub sources: Vec<Source>,
}

/// Ours: where stock 1.10 keeps the controller's name (tools/export_u2w_catalog.py finds and checks each one).
#[derive(Debug, Clone, Deserialize)]
pub struct NameSlot {
    /// "adv" (advertising data, the short name), "scan" (scan response), "gap" (the Device Name attribute), "usb" (the
    /// USB product string).
    pub key: String,
    pub addr: u32,
    pub size: usize,
    /// The byte that holds the length: a `tmovs` immediate in the code, or the attribute's length.
    pub len_addr: u32,
    /// 8BitDo's name there (the full name; the advertising data holds its short form). The USB one is longer.
    pub stock: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Names {
    /// UTF-8 bytes.
    pub max: usize,
    pub slots: Vec<NameSlot>,
}

impl NameSlot {
    /// The slot's bytes and its length byte(s) for `text`.
    fn encode(&self, text: &str) -> Result<(Vec<u8>, Vec<u8>), String> {
        use crate::catalog::TextKind;
        use crate::names::encode;
        let n = text.len();
        let pad = |mut v: Vec<u8>| {
            v.resize(self.size.max(v.len()), 0);
            v
        };
        let (b, l) = match self.key.as_str() {
            "adv" => (encode(TextKind::AdvData, text, self.size)?, encode(TextKind::AdvLen, text, 2)?),
            "scan" => {
                let mut v = vec![(n + 1) as u8, 9];
                v.extend_from_slice(text.as_bytes());
                (pad(v), vec![(n + 2) as u8, 0xA1])
            }
            "gap" => (pad(text.as_bytes().to_vec()), vec![n as u8]),
            "usb" => (encode(TextKind::UsbString, text, self.size)?, encode(TextKind::UsbLen, text, 1)?),
            k => return Err(format!("unknown name slot {k}")),
        };
        if b.len() != self.size {
            return Err(format!("The name is too long for the controller's {} name.", self.key));
        }
        Ok((b, l))
    }

    /// The flash ranges the slot changes: its bytes and its length byte(s).
    fn ranges(&self) -> [std::ops::Range<u32>; 2] {
        let l = if matches!(self.key.as_str(), "adv" | "scan") { 2 } else { 1 };
        [self.addr..self.addr + self.size as u32, self.len_addr..self.len_addr + l]
    }
}

impl Names {
    /// 8BitDo's name, as Bluetooth shows it.
    pub fn stock(&self) -> &str {
        self.slots.iter().find(|s| s.key == "gap").map(|s| s.stock.as_str()).unwrap_or("")
    }

    fn write(&self, img: &mut [u8], s: &NameSlot, text: &str) -> Result<(), String> {
        let (b, l) = s.encode(text)?;
        let o = (s.addr - APP_START) as usize;
        img[o..o + b.len()].copy_from_slice(&b);
        let o = (s.len_addr - APP_START) as usize;
        img[o..o + l.len()].copy_from_slice(&l);
        Ok(())
    }

    /// 8BitDo's own names back in every slot. The checksums are left to the caller.
    pub fn put_stock(&self, img: &mut [u8]) -> Result<(), String> {
        self.slots.iter().try_for_each(|s| self.write(img, s, &s.stock))
    }

    /// Whether `text` can be the controller's name: 1 to `max` UTF-8 bytes of printable text, no space at either end.
    pub fn check(&self, text: &str) -> Result<(), String> {
        if let Some(c) = text.chars().find(|&c| !crate::names::printable(c)) {
            let shown = if c.is_control() { format!("U+{:04X}", c as u32) } else { c.to_string() };
            return Err(format!(
                "A name can have letters, digits, spaces and punctuation, not \u{201c}{shown}\u{201d}."
            ));
        }
        if text != text.trim() || text.is_empty() {
            return Err("A name can't start or end with a space.".into());
        }
        if text.len() > self.max {
            return Err(format!(
                "The name is too long: \u{201c}{text}\u{201d} is {} bytes, and the controller holds {}{}.",
                text.len(),
                self.max,
                if text.is_ascii() { "" } else { " (a letter such as \u{e4} counts as two)" }
            ));
        }
        Ok(())
    }

    /// Write `text` into every slot of an image (stock 1.10's layout); 8BitDo's own name puts back 8BitDo's names. The
    /// checksums are left to the caller.
    pub fn put(&self, img: &mut [u8], text: &str) -> Result<(), String> {
        if text == self.stock() {
            return self.put_stock(img);
        }
        self.check(text)?;
        self.slots.iter().try_for_each(|s| self.write(img, s, text))
    }

    /// The name an image holds, if every slot holds the same name, laid out as this app writes it.
    pub fn read(&self, img: &[u8]) -> Option<String> {
        let g = self.slots.iter().find(|s| s.key == "gap")?;
        let o = (g.addr - APP_START) as usize;
        let n = *img.get((g.len_addr - APP_START) as usize)? as usize;
        let text = std::str::from_utf8(img.get(o..o + n.min(g.size))?).ok()?.to_string();
        self.check(&text).ok()?;
        for s in &self.slots {
            let (b, l) = s.encode(&text).ok()?;
            let o = (s.addr - APP_START) as usize;
            let ol = (s.len_addr - APP_START) as usize;
            if img.get(o..o + b.len())? != b.as_slice() || img.get(ol..ol + l.len())? != l.as_slice() {
                return None;
            }
        }
        Some(text)
    }
}

/// The tweak the user picked, and an option for each of its choices (the defaults for the rest). Ours, added: a name
/// for the controller ("" for 8BitDo's), with or without a tweak (`tweak` "" is 8BitDo's 1.10 with only the name).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Pick {
    pub tweak: String,
    pub name: String,
    pub choices: BTreeMap<String, String>,
}

impl Pick {
    pub fn new(tweak: &str, choices: &[(&str, &str)]) -> Pick {
        Pick {
            tweak: tweak.into(),
            name: String::new(),
            choices: choices.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect(),
        }
    }

    /// The same pick with the controller's name ("" for 8BitDo's).
    pub fn named(mut self, name: &str) -> Pick {
        self.name = name.trim().to_string();
        self
    }
}

/// What a controller's firmware (or a backup of it) is.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum State {
    /// 8BitDo's 1.10.
    Stock,
    /// One of the catalog's builds.
    Build(Pick),
    /// 8BitDo's firmware before 1.10 (version x100).
    Older(u16),
    /// A valid image this app doesn't know: another tool's build, or a newer 8BitDo firmware (version x100).
    Other(u16),
    /// Not a valid image: an interrupted write, or not this controller's.
    Broken(String),
}

impl U2wCatalog {
    pub fn from_json(s: &str) -> Result<U2wCatalog, String> {
        let c: U2wCatalog = serde_json::from_str(s).map_err(|e| e.to_string())?;
        c.validate()?;
        Ok(c)
    }

    /// Every edit lies in the image's app part or after the co-processor part, never in the co-processor part, the
    /// header's first 0x20 bytes or the checksums (those are computed); copy steps read from stock's app part only.
    fn validate(&self) -> Result<(), String> {
        if self.format != 1 {
            return Err(format!("catalog format {} isn't 1", self.format));
        }
        let (rs, re) = self.stock.riscv;
        let riscv = APP_START + rs as u32..APP_START + re as u32;
        let sums = APP_START + self.stock.n as u32 - 4..APP_START + self.stock.n as u32 + 4;
        let check = |e: &Edit| -> Result<(), String> {
            let end = e.addr + e.size() as u32;
            let hits = |r: &std::ops::Range<u32>| e.addr < r.end && r.start < end;
            if e.size() == 0 || e.addr < APP_START + 0x20 || end > REGION_END || hits(&riscv) || hits(&sums) {
                return Err(format!("edit {} at {:#x} is outside what a tweak may change", e.name, e.addr));
            }
            for p in &e.bytes {
                match p {
                    Piece::Hex(h) if hex::decode(h).is_err() => return Err(format!("edit {}: bad hex", e.name)),
                    Piece::Copy { copy, len } if *copy < APP_START || copy + *len as u32 > APP_START + rs as u32 => {
                        return Err(format!("edit {} copies from {copy:#x}, outside stock's app part", e.name))
                    }
                    _ => {}
                }
            }
            Ok(())
        };
        // The name slots lie in the app part, outside the checksums, and touch no edit of any tweak or option, so a name
        // goes with every build.
        if let Some(ns) = &self.names {
            let app = APP_START + 0x20..APP_START + rs as u32;
            let all: Vec<&Edit> = self
                .tweaks
                .iter()
                .flat_map(|t| {
                    t.edits.iter().chain(t.choices.iter().flat_map(|c| c.options.iter().flat_map(|o| &o.edits)))
                })
                .collect();
            for s in &ns.slots {
                for r in s.ranges() {
                    if r.start < app.start || r.end > app.end || (r.start < sums.end && sums.start < r.end) {
                        return Err(format!(
                            "name slot {} at {:#x} is outside what a tweak may change",
                            s.key, r.start
                        ));
                    }
                    if let Some(e) = all.iter().find(|e| e.addr < r.end && r.start < e.addr + e.size() as u32) {
                        return Err(format!("name slot {} at {:#x} overlaps the edit {}", s.key, r.start, e.name));
                    }
                }
                s.encode(&s.stock).map_err(|e| format!("name slot {}: {e}", s.key))?;
            }
            ns.check(ns.stock()).map_err(|e| format!("8BitDo's name: {e}"))?;
            let same =
                |s: &NameSlot| if s.key == "usb" { s.stock.starts_with(ns.stock()) } else { s.stock == ns.stock() };
            if !ns.slots.iter().all(same) {
                return Err("the name slots don't hold one name".into());
            }
        }
        for t in &self.tweaks {
            t.edits.iter().try_for_each(check)?;
            for c in &t.choices {
                if !c.options.iter().any(|o| o.key == c.default) {
                    return Err(format!("{}: the default {} isn't an option", c.key, c.default));
                }
                for o in &c.options {
                    o.edits.iter().try_for_each(check)?;
                    if let Some(s) = o.skip.iter().find(|s| !t.edits.iter().any(|e| &&e.name == s)) {
                        return Err(format!("{}: skips {s}, which isn't an edit of {}", o.key, t.key));
                    }
                }
            }
        }
        Ok(())
    }

    pub fn tweak(&self, key: &str) -> Option<&Tweak> {
        self.tweaks.iter().find(|t| t.key == key)
    }

    /// The image from 8BitDo's file, if it is the 1.10 this catalog is for (by SHA-256). An older one gets the text that
    /// 8BitDo's own updater installs 1.10; a 2C or adapter file is named as such.
    pub fn stock_from_dat(&self, dat: &[u8]) -> Result<Vec<u8>, String> {
        let sha = sha256_hex(dat);
        if let Some(o) = self.older.iter().find(|o| o.dat_sha256 == sha) {
            return Err(older_text(o.version));
        }
        if dat.len() < DAT_HEADER + 0x20 || le32(dat, 4) == 0 {
            return Err("This isn't 8BitDo's firmware file for the Ultimate 2 Wireless.".into());
        }
        match le32(dat, 12) as u16 {
            PRODUCT_ID => {}
            0x6013 => return Err("This is 8BitDo's firmware for the Ultimate 2's adapter. This app doesn't change the adapter: choose the controller's firmware.".into()),
            0x301B | 0x301C | 0x310A => return Err("This is 8BitDo's firmware for the Ultimate 2C or its dongle, not for the Ultimate 2 Wireless.".into()),
            _ => return Err("This is 8BitDo's firmware for another device, not for the Ultimate 2 Wireless controller.".into()),
        }
        if dat.len() != DAT_HEADER + IMAGE_SIZE || le32(dat, 4) != APP_START || le32(dat, 8) as usize != IMAGE_SIZE {
            return Err("This isn't 8BitDo's firmware file for the Ultimate 2 Wireless.".into());
        }
        let v = le32(dat, 0) as u16;
        if v < VERSION {
            return Err(older_text(v));
        }
        let img = &dat[DAT_HEADER..];
        if sha != self.stock.dat_sha256 || sha256_hex(img) != self.stock.image_sha256 {
            return Err(format!(
                "This file isn't 8BitDo's firmware {} for the Ultimate 2 Wireless: its SHA-256 doesn't match.",
                version_text(self.stock.version)
            ));
        }
        Ok(img.to_vec())
    }

    /// Whether an image is stock 1.10, by hash.
    pub fn is_stock(&self, img: &[u8]) -> bool {
        img.len() == IMAGE_SIZE && sha256_hex(img) == self.stock.image_sha256
    }

    /// The sectors (flash addresses) that hold nothing but the co-processor's firmware: never erased by this app.
    pub fn riscv_sectors(&self) -> std::ops::Range<u32> {
        let (rs, re) = self.stock.riscv;
        let a = (APP_START + rs as u32).div_ceil(SECTOR) * SECTOR;
        let b = (APP_START + re as u32) / SECTOR * SECTOR;
        a..b
    }

    /// Whether a region's co-processor part is stock 1.10's.
    pub fn riscv_is_stock(&self, region: &[u8]) -> bool {
        let (rs, re) = self.stock.riscv;
        region.len() == REGION_SIZE && sha256_hex(&region[rs..re]) == self.stock.riscv_sha256
    }

    /// Build the region (image and the rest of its last sector) for a pick, from stock 1.10's image.
    pub fn build(&self, stock: &[u8], pick: &Pick) -> Result<Vec<u8>, String> {
        if !self.is_stock(stock) {
            return Err(format!(
                "The original firmware given isn't 8BitDo's {} for this controller.",
                version_text(self.stock.version)
            ));
        }
        let none = Tweak::default();
        let t = if pick.tweak.is_empty() {
            if pick.name.is_empty() {
                return Err("Choose a tweak or a name.".into());
            }
            &none
        } else {
            self.tweak(&pick.tweak).ok_or_else(|| format!("There's no tweak {}.", pick.tweak))?
        };
        if let Some(k) = pick.choices.keys().find(|k| !t.choices.iter().any(|c| &&c.key == k)) {
            return Err(format!("{} has no choice {k}.", t.title));
        }
        let mut skip = BTreeSet::new();
        let mut extra = vec![];
        for c in &t.choices {
            let want = pick.choices.get(&c.key).unwrap_or(&c.default);
            let o =
                c.options.iter().find(|o| &o.key == want).ok_or_else(|| format!("{}: no option {want}.", c.title))?;
            skip.extend(o.skip.iter().cloned());
            extra.extend(o.edits.iter());
        }
        let mut img = stock.to_vec();
        let mut tail = vec![];
        for e in t.edits.iter().filter(|e| !skip.contains(&e.name)).chain(extra) {
            let b = e.resolve(stock)?;
            if e.addr >= APP_END {
                let o = (e.addr - APP_END) as usize;
                if tail.len() < o + b.len() {
                    tail.resize(o + b.len(), 0xFF);
                }
                tail[o..o + b.len()].copy_from_slice(&b);
            } else {
                let o = (e.addr - APP_START) as usize;
                img[o..o + b.len()].copy_from_slice(&b);
            }
        }
        if !pick.name.is_empty() {
            self.names.as_ref().ok_or("This catalog has no name slots.")?.put(&mut img, &pick.name)?;
        }
        fix_sums(&mut img);
        let r = region(&img, &tail);
        self.check_target(&r)?;
        Ok(r)
    }

    /// A region may be written only if its image passes the bootloader's checks, has stock 1.10's layout and keeps its
    /// co-processor part byte for byte.
    pub fn check_target(&self, region: &[u8]) -> Result<(), String> {
        if region.len() != REGION_SIZE {
            return Err(
                "The firmware to write doesn't have the size of the Ultimate 2 Wireless's. Nothing was written.".into(),
            );
        }
        let info = check_image(&region[..IMAGE_SIZE])?;
        if info.n != self.stock.n || info.riscv != self.stock.riscv || !self.riscv_is_stock(region) {
            if info.version < VERSION {
                return Err(older_text(info.version));
            }
            return Err(format!(
                "Its co-processor part isn't the one of 8BitDo's {}, and this app never writes that part.",
                version_text(self.stock.version)
            ));
        }
        Ok(())
    }

    /// What a region (read from the controller, or a backup) holds.
    pub fn what(&self, region: &[u8]) -> State {
        if region.len() != REGION_SIZE {
            return State::Broken("It isn't a copy of an Ultimate 2 Wireless's firmware.".into());
        }
        let img = &region[..IMAGE_SIZE];
        let info = match check_image(img) {
            Ok(i) => i,
            Err(e) => return State::Broken(e),
        };
        let sha = sha256_hex(region);
        if sha == self.stock.region_sha256 {
            return State::Stock;
        }
        let si = sha256_hex(img);
        if let Some(o) = self.older.iter().find(|o| o.image_sha256 == si) {
            return State::Older(o.version);
        }
        if let Some(b) = self.builds.iter().find(|b| b.region_sha256 == sha) {
            return State::Build(Pick { tweak: b.tweak.clone(), name: String::new(), choices: b.choices.clone() });
        }
        // A name of ours: the same region with 8BitDo's name back must be stock or a build.
        if let Some(ns) = &self.names {
            if let Some(name) = ns.read(img).filter(|n| n != ns.stock()) {
                let mut plain = region.to_vec();
                if ns.put_stock(&mut plain[..IMAGE_SIZE]).is_ok() {
                    fix_sums(&mut plain[..IMAGE_SIZE]);
                    let sha = sha256_hex(&plain);
                    if sha == self.stock.region_sha256 {
                        return State::Build(Pick { name, ..Pick::default() });
                    }
                    if let Some(b) = self.builds.iter().find(|b| b.region_sha256 == sha) {
                        return State::Build(Pick { tweak: b.tweak.clone(), name, choices: b.choices.clone() });
                    }
                }
            }
        }
        if info.version < VERSION {
            return State::Older(info.version);
        }
        State::Other(info.version)
    }
}

pub fn older_text(version: u16) -> String {
    format!(
        "This controller has firmware {}. The tweaks need 1.10: install it with 8BitDo's own updater (Ultimate Software, or 8BitDo's update page), then come back. Nothing was written.",
        version_text(version)
    )
}

/// The Ultimate 2 Wireless's catalog (catalog/u2w.json, made by tools/export_u2w_catalog.py).
pub fn catalog() -> &'static U2wCatalog {
    static C: OnceLock<U2wCatalog> = OnceLock::new();
    C.get_or_init(|| U2wCatalog::from_json(include_str!("../../../catalog/u2w.json")).expect("catalog/u2w.json"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_checksums_are_the_standard_ones() {
        assert_eq!(!crc32(b"123456789"), 0xCBF4_3926); // zlib's check value, before the inversion
        assert_eq!(crc16_modbus(b"123456789"), 0x4B37);
    }

    #[test]
    fn a_2c_sized_or_headerless_image_is_refused() {
        assert!(check_image(&[0u8; 0x12400]).unwrap_err().contains("bytes"));
        assert!(check_image(&vec![0xFFu8; IMAGE_SIZE]).unwrap_err().contains("header"));
    }

    #[test]
    fn the_update_record_stops_writes_unless_erased_or_idle() {
        assert_eq!(check_metadata(&[0xFF; METADATA_LEN]), Ok(()));
        let mut m = [0u8; METADATA_LEN];
        let crc = crc16_modbus(&m[..0x30]);
        m[0x30..0x32].copy_from_slice(&crc.to_le_bytes());
        assert_eq!(check_metadata(&m), Ok(()));
        m[0x18..0x1C].copy_from_slice(&PENDING_MAGIC.to_le_bytes());
        assert!(check_metadata(&m).unwrap_err().contains("damaged"), "the CRC no longer holds");
        let crc = crc16_modbus(&m[..0x30]);
        m[0x30..0x32].copy_from_slice(&crc.to_le_bytes());
        assert_eq!(check_metadata(&m), Err(PENDING.into()));
        m[0x18] = 1;
        let crc = crc16_modbus(&m[..0x30]);
        m[0x30..0x32].copy_from_slice(&crc.to_le_bytes());
        assert!(check_metadata(&m).unwrap_err().contains("doesn't know"));
        assert!(check_metadata(&m[..4]).is_err());
    }

    #[test]
    fn the_shipped_catalog_loads_and_stays_out_of_the_coprocessor() {
        let c = catalog();
        assert_eq!(c.stock.version, 110);
        let r = c.riscv_sectors();
        assert!(r.start >= APP_START && r.end <= APP_END && r.start < r.end);
        assert!(c.tweak("steam_bt").is_some() && c.tweak("pack").is_some());
        let s = &c.tweak("steam_bt").unwrap().edits;
        assert_eq!(s.len(), 1, "Steam over Bluetooth is one edit");
        assert_eq!(s[0].size(), 1, "of one byte");
    }
}
