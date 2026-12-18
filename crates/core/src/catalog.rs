// SPDX-License-Identifier: GPL-3.0-or-later
//! A controller model's catalog: its flash layout, the stock hashes and the recipes, loaded from the JSON that
//! `tools/export_catalog.py` makes from the toolkit. No 8BitDo bytes: stock is known only by SHA-256.

use serde::{Deserialize, Deserializer};
use std::collections::BTreeMap;

pub(crate) fn hexbytes<'de, D: Deserializer<'de>>(d: D) -> Result<Vec<u8>, D::Error> {
    let s = String::deserialize(d)?;
    hex::decode(s).map_err(serde::de::Error::custom)
}

/// How a name edit turns the chosen text into bytes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TextKind {
    BtName,
    U32Len,
    ScanName,
    ScanLen,
    UsbString,
    UsbLen,
    HomeHold,
    AdvData,
    AdvLen,
}

/// How a name slot reads its text back from the firmware.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ReadKind {
    BtName,
    UsbString,
    HomeHold,
}

/// A byte field as the catalog writes it: hex, or pieces: hex, `{"copy": addr, "len": n}` (n bytes from addr of the
/// firmware at hand: 8BitDo's own code the recipe relocates, which the catalog doesn't carry) or `{"text": name}` (the
/// whole field: the name, encoded as the edit's text kind).
#[derive(Deserialize)]
#[serde(untagged)]
enum RawBytes {
    Hex(String),
    Parts(Vec<RawPiece>),
}

#[derive(Deserialize)]
#[serde(untagged)]
enum RawPiece {
    Hex(String),
    Copy { copy: u32, len: usize },
    Text { text: String },
}

#[derive(Deserialize)]
struct RawEdit {
    addr: u32,
    new: RawBytes,
    #[serde(default)]
    size: Option<usize>,
    #[serde(default)]
    superseded_by: Option<String>,
    #[serde(default)]
    accepts: Vec<RawBytes>,
    #[serde(default)]
    text: Option<TextKind>,
    #[serde(default)]
    unnamed: Vec<RawBytes>,
    #[serde(default)]
    added: bool,
}

/// Which of an edit's byte fields a copy step fills.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Field {
    New,
    Accepts(usize),
    Unnamed(usize),
}

/// `len` bytes from `src` of the firmware at hand into `field` at offset `at`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CopyStep {
    pub field: Field,
    pub at: usize,
    pub src: u32,
    pub len: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(try_from = "RawEdit")]
pub struct Edit {
    pub addr: u32,
    /// With `copies` not yet filled (zeros there) until the catalog is `resolved` against a firmware.
    pub new: Vec<u8>,
    pub superseded_by: Option<String>,
    pub accepts: Vec<Vec<u8>>,
    pub text: Option<TextKind>,
    /// A name edit added later: what firmware named before it holds there, with any name.
    pub unnamed: Vec<Vec<u8>>,
    /// An edit added later: 8BitDo's bytes there are the tweak's earlier version (reads as its other edits, older).
    pub added: bool,
    pub copies: Vec<CopyStep>,
}

impl TryFrom<RawEdit> for Edit {
    type Error = String;
    fn try_from(r: RawEdit) -> Result<Self, String> {
        let mut copies = vec![];
        let mut bytes = |raw: RawBytes, field: Field, size: Option<usize>| -> Result<Vec<u8>, String> {
            let parts = match raw {
                RawBytes::Hex(h) => return hex::decode(h).map_err(|e| e.to_string()),
                RawBytes::Parts(p) => p,
            };
            let mut out = vec![];
            for p in parts {
                match p {
                    RawPiece::Hex(h) => out.extend(hex::decode(h).map_err(|e| e.to_string())?),
                    RawPiece::Copy { copy, len } => {
                        copies.push(CopyStep { field, at: out.len(), src: copy, len });
                        out.resize(out.len() + len, 0);
                    }
                    RawPiece::Text { text } => {
                        let kind = r
                            .text
                            .ok_or_else(|| format!("{:#x}: a name piece in an edit without a text kind", r.addr))?;
                        let size =
                            size.ok_or_else(|| format!("{:#x}: a name piece without the edit's size", r.addr))?;
                        out.extend(crate::names::encode(kind, &text, size)?);
                    }
                }
            }
            Ok(out)
        };
        let new = bytes(r.new, Field::New, r.size)?;
        if r.size.is_some_and(|s| s != new.len()) {
            return Err(format!("{:#x}: the edit's size doesn't match its bytes", r.addr));
        }
        let size = Some(new.len());
        let accepts = r
            .accepts
            .into_iter()
            .enumerate()
            .map(|(i, a)| bytes(a, Field::Accepts(i), size))
            .collect::<Result<_, _>>()?;
        let unnamed = r
            .unnamed
            .into_iter()
            .enumerate()
            .map(|(i, a)| bytes(a, Field::Unnamed(i), size))
            .collect::<Result<_, _>>()?;
        Ok(Edit {
            addr: r.addr,
            new,
            superseded_by: r.superseded_by,
            accepts,
            text: r.text,
            unnamed,
            added: r.added,
            copies,
        })
    }
}

impl Edit {
    pub fn size(&self) -> usize {
        self.new.len()
    }
    pub fn key(&self) -> (u32, usize) {
        (self.addr, self.size())
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct NameSlot {
    pub label: String,
    pub default: String,
    pub max_len: usize,
    pub at: (u32, usize),
    pub read: ReadKind,
    #[serde(default)]
    pub suggestion: String,
    /// The name is UTF-8 and `max_len` counts its bytes (Bluetooth); else characters, one UTF-16 unit each.
    #[serde(default)]
    pub utf8: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Recipe {
    pub key: String,
    pub title: String,
    #[serde(default)]
    pub requires: Vec<String>,
    pub edits: Vec<Edit>,
    #[serde(default)]
    pub group: Option<String>,
    #[serde(default)]
    pub requires_group: Option<String>,
    #[serde(default)]
    pub earlier_form_of: Option<String>,
    #[serde(default)]
    pub experimental: bool,
    #[serde(default)]
    pub name: Option<NameSlot>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Region {
    pub addr: u32,
    pub size: usize,
    pub sha256: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Source {
    pub repo: String,
    pub commit: String,
}

/// The flash layout, with the toolkit's names (image.py).
#[derive(Debug, Clone, Deserialize)]
#[allow(non_snake_case)]
pub struct Layout {
    pub FLASH_SIZE: u32,
    pub BOOT_END: u32,
    pub BASE: u32,
    pub BANK_A_SIZE: u32,
    pub BANK_A_END: u32,
    pub BANK_A_ERASE_END: u32,
    pub APP_END: u32,
    pub APP_SIZE: u32,
    pub BANK_B: u32,
    pub CONFIG_START: u32,
    pub MAC_SECTOR: u32,
    pub SECTOR: u32,
    pub UPDATE_RECORD: u32,
    pub NEW_ADDRESSES: u32,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Catalog {
    pub source: Source,
    pub layout: Layout,
    pub supported_version: f64,
    pub stock_sha256: String,
    pub stock_dat_sha256: String,
    pub remainder_sha256: String,
    pub regions: Vec<Region>,
    pub ring_order: Vec<String>,
    pub recipes: Vec<Recipe>,
}

impl Catalog {
    /// The catalog, with each copy step checked: its source lies in the app area and outside every edit region, so
    /// stock and every firmware the app recognises (whose rest is checked by hash) hold the same bytes there.
    pub fn from_json(s: &str) -> Result<Self, serde_json::Error> {
        let cat: Catalog = serde_json::from_str(s)?;
        let edits: Vec<(u32, usize)> = cat.recipes.iter().flat_map(|r| r.edits.iter()).map(Edit::key).collect();
        let (base, end) = (cat.layout.BASE as usize, cat.layout.BANK_A_END as usize);
        for e in cat.recipes.iter().flat_map(|r| r.edits.iter()) {
            for c in &e.copies {
                let (a, n) = (c.src as usize, c.len);
                if a < base || a + n > end || edits.iter().any(|&(r, s)| a < r as usize + s && (r as usize) < a + n) {
                    return Err(<serde_json::Error as serde::de::Error>::custom(format!(
                        "{:#x}: copies from {:#x}, which isn't untouched stock",
                        e.addr, c.src
                    )));
                }
            }
        }
        Ok(cat)
    }

    pub fn has_copies(&self) -> bool {
        self.recipes.iter().flat_map(|r| r.edits.iter()).any(|e| !e.copies.is_empty())
    }

    /// The catalog with every copy step filled from `app` (the whole app area, from BASE), which must be stock or
    /// firmware whose untouched rest was checked by hash.
    pub fn resolved(&self, app: &[u8]) -> Catalog {
        let mut cat = self.clone();
        let base = cat.layout.BASE as usize;
        for e in cat.recipes.iter_mut().flat_map(|r| r.edits.iter_mut()) {
            for c in std::mem::take(&mut e.copies) {
                let from = &app[c.src as usize - base..c.src as usize - base + c.len];
                let to = match c.field {
                    Field::New => &mut e.new,
                    Field::Accepts(i) => &mut e.accepts[i],
                    Field::Unnamed(i) => &mut e.unnamed[i],
                };
                to[c.at..c.at + c.len].copy_from_slice(from);
            }
        }
        cat
    }

    pub fn recipe(&self, key: &str) -> Option<&Recipe> {
        self.recipes.iter().find(|r| r.key == key)
    }

    /// The stock hash of every edit region, by (address, size).
    pub fn region_map(&self) -> BTreeMap<(u32, usize), String> {
        self.regions.iter().map(|r| ((r.addr, r.size), r.sha256.clone())).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn edit(json: &str) -> Result<Edit, serde_json::Error> {
        serde_json::from_str(json)
    }

    #[test]
    fn pieces_make_the_bytes_with_copy_steps_left_to_fill() {
        let e = edit(r#"{"addr": 4096, "new": ["aabb", {"copy": 8192, "len": 3}, "cc"], "accepts": [["01", {"copy": 8200, "len": 2}, "0203"]]}"#).unwrap();
        assert_eq!(e.new, [0xaa, 0xbb, 0, 0, 0, 0xcc]);
        assert_eq!(e.accepts, [vec![1, 0, 0, 2, 3]]);
        assert_eq!(
            e.copies,
            [
                CopyStep { field: Field::New, at: 2, src: 8192, len: 3 },
                CopyStep { field: Field::Accepts(0), at: 1, src: 8200, len: 2 }
            ]
        );
        assert_eq!(edit(r#"{"addr": 1, "new": "0102"}"#).unwrap().new, [1, 2]);
    }

    #[test]
    fn a_name_piece_is_the_name_encoded_as_the_edits_text_kind() {
        let e = edit(
            r#"{"addr": 1, "size": 27, "text": "bt_name", "new": [{"text": "Ab"}], "unnamed": [[{"text": "Cd"}]]}"#,
        )
        .unwrap();
        assert_eq!(e.new, crate::names::encode(TextKind::BtName, "Ab", 27).unwrap());
        assert_eq!(e.unnamed, [crate::names::encode(TextKind::BtName, "Cd", 27).unwrap()]);
        assert!(edit(r#"{"addr": 1, "size": 27, "new": [{"text": "Ab"}]}"#).is_err(), "no text kind");
        assert!(
            edit(r#"{"addr": 1, "size": 26, "text": "bt_name", "new": [{"text": "Ab"}]}"#).is_err(),
            "size differs"
        );
    }

    #[test]
    fn copy_steps_read_untouched_stock_only() {
        let cat = crate::u2c();
        assert!(cat.has_copies());
        let mut json: serde_json::Value = serde_json::from_str(include_str!("../../../catalog/u2c.json")).unwrap();
        let e = &mut json["recipes"][0]["edits"][0];
        let at = e["addr"].as_u64().unwrap();
        e["new"] = serde_json::json!(["00", {"copy": at, "len": 1}]); // from inside an edit region
        assert!(Catalog::from_json(&json.to_string()).unwrap_err().to_string().contains("isn't untouched stock"));
        let app: Vec<u8> = (0..cat.layout.APP_SIZE).map(|i| i as u8).collect();
        let r = cat.resolved(&app);
        assert!(!r.has_copies());
        let (e, c) =
            cat.recipes.iter().flat_map(|r| r.edits.iter()).find_map(|e| e.copies.first().map(|c| (e, c))).unwrap();
        let filled = r
            .recipes
            .iter()
            .flat_map(|r| r.edits.iter())
            .find(|x| x.addr == e.addr && x.new.len() == e.new.len())
            .unwrap();
        let src = c.src as usize - cat.layout.BASE as usize;
        assert_eq!(filled.new[c.at..c.at + c.len], app[src..src + c.len]);
    }
}
