// SPDX-License-Identifier: GPL-3.0-or-later
//! Build an app area from stock and chosen recipes, and identify which recipes an app area holds. A line-for-line port
//! of the toolkit's recipes.py `build`, `identify` and their helpers, so both give the same bytes and the same answers.

use crate::catalog::{Catalog, Edit, Recipe};
use crate::names;
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecipeError(pub String);

impl std::fmt::Display for RecipeError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}
impl std::error::Error for RecipeError {}

/// What an app area holds.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct State {
    pub known: bool,
    pub recipes: Vec<String>,
    /// has a recipe in the form an earlier version installed it
    pub outdated: bool,
    /// a recipe's code is an earlier version's (an accepted form): installing again updates it
    pub older: bool,
    /// recipe -> the name it holds, for the recipes with a name slot
    pub names: BTreeMap<String, String>,
}

/// The hashes stock is checked against: the catalog's, or a synthetic stock's in tests.
#[derive(Debug, Clone)]
pub struct Constants {
    pub stock_sha256: String,
    pub regions: BTreeMap<(u32, usize), String>,
    pub remainder_sha256: String,
}

pub fn sha256_hex(b: &[u8]) -> String {
    hex::encode(Sha256::digest(b))
}

pub struct Firmware<'c> {
    pub cat: &'c Catalog,
    pub k: Constants,
}

impl<'c> Firmware<'c> {
    pub fn new(cat: &'c Catalog) -> Self {
        let k = Constants {
            stock_sha256: cat.stock_sha256.clone(),
            regions: cat.region_map(),
            remainder_sha256: cat.remainder_sha256.clone(),
        };
        Firmware { cat, k }
    }

    pub fn with_constants(cat: &'c Catalog, k: Constants) -> Self {
        Firmware { cat, k }
    }

    fn base(&self) -> usize {
        self.cat.layout.BASE as usize
    }

    /// The whole app area: a bare payload gets its blank tail.
    pub fn whole(&self, img: &[u8]) -> Vec<u8> {
        let mut v = img.to_vec();
        if v.len() == self.cat.layout.BANK_A_SIZE as usize {
            v.resize(self.cat.layout.APP_SIZE as usize, 0xFF);
        }
        v
    }

    fn region<'a>(&self, img: &'a [u8], e: &Edit) -> &'a [u8] {
        let a = e.addr as usize - self.base();
        &img[a..a + e.size()]
    }

    /// The app area with every edit region zeroed: what no recipe touches.
    pub fn masked(&self, img: &[u8]) -> Vec<u8> {
        let mut out = img.to_vec();
        for r in &self.cat.recipes {
            for e in &r.edits {
                let a = e.addr as usize - self.base();
                out[a..a + e.size()].fill(0);
            }
        }
        out
    }

    fn get(&self, key: &str) -> Result<&'c Recipe, RecipeError> {
        self.cat.recipe(key).ok_or_else(|| RecipeError(format!("unknown tweak '{key}'")))
    }

    /// Stock plus the chosen recipes, each name slot with its default or the name in `names` ("" is the default too).
    pub fn build(
        &self,
        stock: &[u8],
        keys: &[String],
        names: &BTreeMap<String, String>,
    ) -> Result<Vec<u8>, RecipeError> {
        let names: BTreeMap<&str, &str> =
            names.iter().filter(|(_, v)| !v.is_empty()).map(|(k, v)| (k.as_str(), v.as_str())).collect();
        if stock.len() != self.cat.layout.BANK_A_SIZE as usize || sha256_hex(stock) != self.k.stock_sha256 {
            return Err(RecipeError("the base image is not stock v1.09 bank A".into()));
        }
        if self.cat.has_copies() {
            // the recipes' copy steps take 8BitDo's bytes from this stock, checked by hash above
            let cat = self.cat.resolved(&self.whole(stock));
            let names = names.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
            return Firmware::with_constants(&cat, self.k.clone()).build(stock, keys, &names);
        }
        for k in keys {
            let r = self.get(k)?;
            if r.earlier_form_of.is_some() {
                return Err(RecipeError(format!("unknown tweak '{k}'")));
            }
        }
        let has = |k: &str| keys.iter().any(|x| x == k);
        for k in keys {
            let r = self.get(k)?;
            for need in &r.requires {
                if !has(need) {
                    return Err(RecipeError(format!("{k} needs {need}")));
                }
            }
            if let Some(g) = &r.requires_group {
                if !keys.iter().any(|o| self.get(o).map(|x| x.group.as_ref() == Some(g)).unwrap_or(false)) {
                    return Err(RecipeError(format!("{k} needs a Home ring level")));
                }
            }
        }
        let groups: Vec<&String> =
            keys.iter().filter_map(|k| self.get(k).ok().and_then(|r| r.group.as_ref())).collect();
        if let Some(dup) = groups.iter().find(|g| groups.iter().filter(|h| h == g).count() > 1) {
            return Err(RecipeError(match dup.as_str() {
                "ring" => "choose only one Home ring level",
                "idle" => "choose Fixes or one of its parts, not both",
                "sticks" => "choose Finer stick movement or Unfiltered stick movement, not both",
                "cable" => "choose the Xbox 360 controller over cable or the name over cable, not both: the first has the name too",
                _ => "choose only one Bluetooth mode",
            }
            .into()));
        }
        for (k, text) in &names {
            let slot = self.cat.recipe(k).and_then(|r| r.name.as_ref());
            match slot {
                Some(slot) if has(k) => {
                    if !names::valid_name(text, slot.max_len, slot.utf8) {
                        return Err(RecipeError(format!(
                            "The {} must be 1 to {} characters of letters, digits, spaces and punctuation, without spaces at either end{}",
                            slot.label.to_lowercase(),
                            slot.max_len,
                            if slot.utf8 { " (a letter such as \u{e4} counts as two)." } else { "." }
                        )));
                    }
                }
                _ => return Err(RecipeError(format!("a name for {k}, which isn't being installed or has no name"))),
            }
        }
        let base = self.whole(stock);
        let mut img = base.clone();
        for r in &self.cat.recipes {
            // recipe order: a dependent's edit lands over the one it supersedes
            if !has(&r.key) {
                continue;
            }
            for e in &r.edits {
                let want = self.k.regions.get(&e.key()).map(String::as_str).unwrap_or("");
                if sha256_hex(self.region(&base, e)) != want {
                    return Err(RecipeError(format!("{}: stock bytes at {:#x} are not as expected", r.key, e.addr)));
                }
                let bytes = match (e.text, names.get(r.key.as_str())) {
                    (Some(kind), Some(text)) => names::encode(kind, text, e.size()).map_err(RecipeError)?,
                    _ => e.new.clone(),
                };
                let a = e.addr as usize - self.base();
                img[a..a + e.size()].copy_from_slice(&bytes);
            }
        }
        Ok(img)
    }

    /// Whether e's recipe takes o's region over, itself or through the recipes that take it over in turn.
    fn taken_over_by(&self, o: &Edit, e: &Edit) -> bool {
        let mut k = o.superseded_by.clone();
        while let Some(key) = k {
            let Some(r) = self.cat.recipe(&key) else { return false };
            if r.edits.iter().any(|x| x == e) {
                return true;
            }
            k = r.edits.iter().find(|x| x.addr == o.addr).and_then(|x| x.superseded_by.clone());
        }
        false
    }

    /// Which recipes an app area holds, or unknown if any edit region is neither stock nor a recipe's, or the rest differs.
    pub fn identify(&self, bank_a: &[u8]) -> State {
        let bank = self.whole(bank_a);
        if bank.len() != self.cat.layout.APP_SIZE as usize || sha256_hex(&self.masked(&bank)) != self.k.remainder_sha256
        {
            return State::default();
        }
        if self.cat.has_copies() {
            // everything outside the edit regions is stock (checked above), so the copy steps read it from this bank
            let cat = self.cat.resolved(&bank);
            return Firmware::with_constants(&cat, self.k.clone()).identify(bank_a);
        }
        let base = self.base();
        let mut held: BTreeMap<(u32, usize), String> = BTreeMap::new();
        let accepted = std::cell::RefCell::new(BTreeSet::<(u32, usize)>::new());
        for r in &self.cat.recipes {
            let Some(slot) = &r.name else { continue };
            let a = slot.at.0 as usize - base;
            let Some(text) = names::read(slot.read, &bank[a..a + slot.at.1]) else { continue };
            // a name edit added later may still hold what firmware named before it has there (older)
            let as_named = |e: &Edit| {
                names::encode(e.text.unwrap(), &text, e.size()).map(|b| b == self.region(&bank, e)).unwrap_or(false)
            };
            let all = r
                .edits
                .iter()
                .filter(|e| e.text.is_some())
                .all(|e| as_named(e) || e.unnamed.iter().any(|u| u.as_slice() == self.region(&bank, e)));
            if all {
                for e in r.edits.iter().filter(|e| e.text.is_some()) {
                    held.insert(e.key(), text.clone());
                    if !as_named(e) {
                        accepted.borrow_mut().insert(e.key());
                    }
                }
            }
        }

        let edit_state = |e: &Edit| -> &'static str {
            let got = self.region(&bank, e);
            let stock_hash = self.k.regions.get(&e.key()).map(String::as_str).unwrap_or("");
            if e.text.is_some() && held.contains_key(&e.key()) {
                return if sha256_hex(got) == stock_hash { "any" } else { "new" };
            }
            if got == e.new.as_slice() || e.accepts.iter().any(|a| a.as_slice() == got) {
                if got != e.new.as_slice() {
                    accepted.borrow_mut().insert(e.key());
                }
                return "new";
            }
            if sha256_hex(got) == stock_hash {
                return if e.added { "any" } else { "stock" }; // an added edit's earlier version: as its recipe's other edits
            }
            // the region a tweak takes over from another's reads as untouched while the other is present
            let taken = self.cat.recipes.iter().flat_map(|r| r.edits.iter()).any(|o| {
                o.addr == e.addr && self.taken_over_by(o, e) && {
                    let mut n = o.new.clone();
                    n.resize(n.len().max(e.size()), 0);
                    n.as_slice() == got
                }
            });
            if taken {
                "stock"
            } else {
                "other"
            }
        };

        // a region a tweak takes over (bt_xbox's report by bt_elite's) still tells its recipe apart: it is its own,
        // stock, or one of the takers' (down the chain), else another mode's (SInput's). As the toolkit's own_state.
        let own_state = |e: &Edit| -> &'static str {
            let s = edit_state(e);
            let got = self.region(&bank, e);
            let fits = |b: &Vec<u8>| {
                let mut n = b.clone();
                n.resize(e.size(), 0);
                n.as_slice() == got
            };
            if s != "other" {
                return s;
            }
            let mut k = e.superseded_by.clone();
            while let Some(key) = k {
                let Some(x) = self.cat.recipe(&key).and_then(|r| r.edits.iter().find(|x| x.addr == e.addr)) else {
                    break;
                };
                if fits(&x.new) || x.accepts.iter().any(&fits) {
                    return "any";
                }
                k = x.superseded_by.clone();
            }
            s
        };
        let plain: BTreeMap<&str, Vec<&str>> = self
            .cat
            .recipes
            .iter()
            .map(|r| {
                let s = r.edits.iter().map(&own_state).filter(|x| *x != "any").collect();
                (r.key.as_str(), s)
            })
            .collect();
        // without a recipe whose edits are all at regions of another present recipe of its group: those bytes are that
        // one's (cable_name's two name edits are cable_360's too). As the toolkit's _covered_out.
        fn covered_out<'x>(fw: &Firmware, present: BTreeSet<&'x str>) -> BTreeSet<&'x str> {
            let regions = |k: &str| -> BTreeSet<(u32, usize)> {
                fw.cat.recipe(k).unwrap().edits.iter().map(|e| e.key()).collect()
            };
            let group = |k: &str| fw.cat.recipe(k).unwrap().group.clone();
            present
                .iter()
                .copied()
                .filter(|k| {
                    let mine = regions(k);
                    !present.iter().any(|o| {
                        let theirs = regions(o);
                        o != k
                            && group(k).is_some()
                            && group(o) == group(k)
                            && mine.is_subset(&theirs)
                            && mine.len() < theirs.len()
                    })
                })
                .collect()
        }
        let present: BTreeSet<&str> = covered_out(
            self,
            plain.iter().filter(|(_, s)| !s.is_empty() && s.iter().all(|x| *x == "new")).map(|(k, _)| *k).collect(),
        );
        let chosen: BTreeSet<&str> =
            present.iter().filter_map(|k| self.cat.recipe(k).and_then(|r| r.group.as_deref())).collect();
        fn excluded(fw: &Firmware, k: &str, chosen: &BTreeSet<&str>, present: &BTreeSet<&str>) -> bool {
            let Some(r) = fw.cat.recipe(k) else { return false };
            (r.group.as_deref().map(|g| chosen.contains(g)).unwrap_or(false) && !present.contains(k))
                || r.requires.iter().any(|n| excluded(fw, n, chosen, present))
        }
        let owned: Vec<(u32, u32)> = present
            .iter()
            .flat_map(|k| self.cat.recipe(k).unwrap().edits.iter().map(|e| (e.addr, e.addr + e.size() as u32)))
            .collect();
        let free = |e: &Edit| !owned.iter().any(|&(a, b)| a < e.addr + e.size() as u32 && e.addr < b);
        let not_present = |s: &Option<String>| s.as_deref().map(|k| !present.contains(k)).unwrap_or(true);
        for r in &self.cat.recipes {
            if excluded(self, &r.key, &chosen, &present) {
                if r.edits.iter().filter(|e| free(e)).any(|e| !matches!(edit_state(e), "stock" | "any")) {
                    return State::default();
                }
                continue;
            }
            let mut s = plain[r.key.as_str()].clone();
            s.extend(
                r.edits
                    .iter()
                    .filter(|e| e.superseded_by.is_some() && not_present(&e.superseded_by))
                    .map(&edit_state)
                    .filter(|x| *x != "any"),
            );
            if s.contains(&"other") || (s.contains(&"new") && s.contains(&"stock")) {
                return State::default();
            }
        }
        let holds = |r: &Recipe| {
            let s: Vec<&str> = r.edits.iter().filter(|e| not_present(&e.superseded_by)).map(&edit_state).collect();
            s.iter().all(|x| matches!(*x, "new" | "any")) && !(!s.is_empty() && s.iter().all(|x| *x == "any"))
        };
        // a tweak that needs one another of its group's options rules out isn't there either: bt_u2_jobs's code is
        // bt_sinput_jobs's too, at the same place
        let present: BTreeSet<&str> = covered_out(
            self,
            self.cat
                .recipes
                .iter()
                .filter(|r| holds(r) && !excluded(self, &r.key, &chosen, &present))
                .map(|r| r.key.as_str())
                .collect(),
        );
        for k in &present {
            let r = self.cat.recipe(k).unwrap();
            if r.requires.iter().any(|n| !present.contains(n.as_str())) {
                return State::default();
            }
            if let Some(g) = &r.requires_group {
                if !present.iter().any(|o| self.cat.recipe(o).and_then(|x| x.group.as_ref()) == Some(g)) {
                    return State::default();
                }
            }
        }
        let not_present2 = |s: &Option<String>| s.as_deref().map(|k| !present.contains(k)).unwrap_or(true);
        let keys: BTreeSet<String> = present
            .iter()
            .map(|k| self.cat.recipe(k).unwrap().earlier_form_of.clone().unwrap_or_else(|| k.to_string()))
            .collect();
        let mut names_held = BTreeMap::new();
        for k in &present {
            for e in &self.cat.recipe(k).unwrap().edits {
                if e.text.is_some() {
                    if let Some(t) = held.get(&e.key()) {
                        names_held.insert(k.to_string(), t.clone());
                    }
                }
            }
        }
        let acc = accepted.borrow();
        let older = present.iter().any(|k| {
            self.cat.recipe(k).unwrap().edits.iter().any(|e| {
                (e.text.is_none() || !e.unnamed.is_empty())
                    && not_present2(&e.superseded_by)
                    && (acc.contains(&e.key())
                        || (e.added
                            && self.k.regions.get(&e.key()).map(String::as_str)
                                == Some(sha256_hex(self.region(&bank, e)).as_str())))
            })
        });
        // an earlier form of the Home ring is "outdated" (the page says so); one of any other group (1.3.1's Finer
        // stick movement) is just older: installing again updates it
        let earlier: BTreeSet<Option<String>> = present
            .iter()
            .map(|k| self.cat.recipe(k).unwrap())
            .filter(|r| r.earlier_form_of.is_some())
            .map(|r| r.group.clone())
            .collect();
        let ring = Some("ring".to_string());
        let outdated = earlier.contains(&ring);
        let older = older || earlier.iter().any(|g| *g != ring);
        State { known: true, recipes: keys.into_iter().collect(), outdated, older, names: names_held }
    }
}
