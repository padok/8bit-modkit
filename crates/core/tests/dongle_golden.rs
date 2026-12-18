// SPDX-License-Identifier: GPL-3.0-or-later
//! Parity with the toolkit's dongle code (ops/dongle.py): every bank A that target() makes must hash the same as the
//! toolkit's, the analysis must read it back the same, and the refusals must say the same. dongle_golden.json comes from
//! tools/make_dongle_golden.py (hashes only). The builds need 8BitDo's dongle 1.03, which this repo doesn't carry: your
//! own 128 KB backup or its bank A at MODKIT_DONGLE_STOCK, or else web/dev/dongle-stock.bin.local (git-ignored).
//! Without it the test says so and passes.
use modkit_core::dongle::{Dongle, DongleState};
use modkit_core::firmware::sha256_hex;
use serde_json::Value;
use std::collections::BTreeMap;
use std::path::PathBuf;

fn golden() -> Value {
    serde_json::from_str(include_str!("dongle_golden.json")).unwrap()
}

fn strs(v: &Value) -> Vec<String> {
    v.as_array().unwrap().iter().map(|s| s.as_str().unwrap().to_string()).collect()
}

fn names(v: &Value) -> BTreeMap<String, String> {
    v.as_object().unwrap().iter().map(|(k, s)| (k.clone(), s.as_str().unwrap().to_string())).collect()
}

fn stock() -> Option<Vec<u8>> {
    let path = std::env::var_os("MODKIT_DONGLE_STOCK")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../web/dev/dongle-stock.bin.local"));
    let raw = std::fs::read(&path).ok()?;
    let lay = &modkit_core::u2c_dongle().layout;
    Some(if raw.len() == lay.FLASH as usize {
        raw[lay.BASE as usize..(lay.BASE + lay.SIZE) as usize].to_vec()
    } else {
        raw
    })
}

fn same_state(got: &DongleState, want: &Value, what: &str) {
    assert_eq!(got.known, want["known"].as_bool().unwrap(), "{what}: known");
    assert_eq!(got.tweaks, strs(&want["tweaks"]), "{what}: tweaks");
    let want_names: BTreeMap<String, Option<String>> =
        want["names"].as_object().unwrap().iter().map(|(k, v)| (k.clone(), v.as_str().map(str::to_string))).collect();
    assert_eq!(got.names, want_names, "{what}: names");
}

#[test]
fn dongle_builds_match_the_toolkit() {
    let Some(stock) = stock() else {
        eprintln!(
            "no dongle 1.03 (MODKIT_DONGLE_STOCK or web/dev/dongle-stock.bin.local), skipping the dongle parity check"
        );
        return;
    };
    let cat = modkit_core::u2c_dongle();
    assert_eq!(sha256_hex(&stock), cat.stock_sha256, "not 8BitDo's dongle 1.03 bank A");
    let mut d = Dongle::new(cat);
    assert!(d.learn(&stock), "the owner's own 1.03 holds the bytes the catalog doesn't carry"); // as the page does
    let g = golden();

    let mut banks: Vec<Vec<u8>> = vec![];
    for (i, case) in g["builds"].as_array().unwrap().iter().enumerate() {
        let base = case["base"].as_u64().map_or(&stock, |b| &banks[b as usize]);
        let (tweaks, chosen) = (strs(&case["tweaks"]), names(&case["chosen"]));
        let what = format!("build {i} {tweaks:?} {chosen:?}");
        let new = d.target(base, &tweaks, &chosen).unwrap_or_else(|e| panic!("{what}: {}", e.0));
        assert_eq!(sha256_hex(&new), case["sha256"].as_str().unwrap(), "{what}: hash");
        same_state(&d.analyse(&new), &case["analyse"], &what);
        banks.push(new);
    }

    for case in g["errors"].as_array().unwrap() {
        let (tweaks, chosen) = (strs(&case["tweaks"]), names(&case["chosen"]));
        let got = d.target(&stock, &tweaks, &chosen).err().map(|e| e.0);
        assert_eq!(got.as_deref(), case["error"].as_str(), "refusal for {tweaks:?} {chosen:?}");
    }

    for case in g["partial"].as_array().unwrap() {
        let key = case["tweak"].as_str().unwrap();
        let edit = &cat.tweaks.iter().find(|t| t.key == key).unwrap().edits[case["edit"].as_u64().unwrap() as usize];
        let mut bank = stock.clone();
        let at = (edit.addr - cat.layout.BASE) as usize;
        bank[at..at + edit.new.len()].copy_from_slice(&edit.new);
        same_state(&d.analyse(&bank), &case["analyse"], key);
        let got = d.target(&bank, &[], &BTreeMap::new()).err().map(|e| e.0);
        assert_eq!(got.as_deref(), case["error"].as_str(), "{key}: target on a partial bank");
    }
}

/// The catalog doesn't carry the dongle's own USB device descriptor (8BitDo's bytes, dongle_360's edit), only its hash:
/// a dongle with the tweak is still recognised, and taking the tweak off copies the descriptor from the owner's own
/// firmware: the bank being changed, a backup's bank A, or its bank B (the second copy). Checked by hash; none of
/// them, nothing is built.
#[test]
fn the_dongles_own_descriptor_comes_from_its_own_firmware() {
    let Some(stock) = stock() else {
        eprintln!("no dongle 1.03: skipped");
        return;
    };
    let cat = modkit_core::u2c_dongle();
    let edit = &cat.tweaks.iter().find(|t| t.key == "dongle_360").unwrap().edits[0];
    assert!(edit.stock.is_empty() && edit.stock_sha256.is_some(), "the descriptor is carried as a hash only");
    let lay = &cat.layout;
    let (base, size, bank_b) = (lay.BASE as usize, lay.SIZE as usize, lay.BANK_B as usize);
    let three60 = Dongle::new(cat).target(&stock, &["dongle_360".to_string()], &BTreeMap::new()).unwrap();
    let mut d = Dongle::new(cat);
    assert!(d.analyse(&three60).known, "recognised without 8BitDo's descriptor");
    let none = BTreeMap::new();
    let refused = d.target(&three60, &[], &none).unwrap_err().0;
    assert!(refused.contains("Nothing was written"), "{refused}");
    assert!(!d.learn(&three60), "a bank with the tweak doesn't hold the descriptor");

    // a 128 KB backup taken after the tweak: bank A has it, bank B (8BitDo's second copy) still holds the original
    let mut flash = vec![0xFFu8; lay.FLASH as usize];
    flash[base..base + size].copy_from_slice(&three60);
    flash[bank_b..bank_b + size].copy_from_slice(&stock);
    let mut from_b = Dongle::new(cat);
    assert!(from_b.learn(&flash));
    assert_eq!(from_b.target(&three60, &[], &none).unwrap(), stock);

    // a tampered copy is no source
    let mut bad = stock.clone();
    let at = (edit.addr - lay.BASE) as usize;
    bad[at + 9] ^= 1;
    let mut d2 = Dongle::new(cat);
    assert!(!d2.learn(&bad));
    assert!(d2.target(&three60, &[], &none).is_err());

    // the 40 KB bank A of an older backup
    assert!(d.learn(&stock));
    assert_eq!(d.target(&three60, &[], &none).unwrap(), stock);
}
