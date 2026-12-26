// SPDX-License-Identifier: GPL-3.0-or-later
//! The Ultimate 2 Wireless's builds against sibwase's patcher (tools/make_u2w_golden.py): every tweak and option, built
//! from the developer's own 8BitDo 1.10, must give the region the patcher gives, byte for byte (by SHA-256). And the
//! catalog holds no 8BitDo bytes: no hex piece repeats 16 bytes in a row of stock 1.10 (runs of one or two byte values,
//! such as padding, don't count). Both need the developer's own copy of 8BitDo's file (`MODKIT_U2W_STOCK` or
//! web/dev/u2w-stock.bin.local, git-ignored: the .dat or its image) and are skipped without it.
use modkit_core::u2w::{catalog, check_image, region, sha256_hex, Pick, State, APP_START, DAT_HEADER, IMAGE_SIZE};
use std::collections::BTreeMap;

fn stock() -> Option<Vec<u8>> {
    if std::env::var_os("MODKIT_NO_STOCK").is_some() {
        return None;
    }
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let path = match std::env::var_os("MODKIT_U2W_STOCK") {
        Some(p) => p.into(),
        None => Some(root.join("web/dev/u2w-stock.bin.local")).filter(|p| p.exists())?,
    };
    let raw = std::fs::read(&path).unwrap_or_else(|e| panic!("MODKIT_U2W_STOCK {}: {e}", path.display()));
    Some(if raw.len() == DAT_HEADER + IMAGE_SIZE { catalog().stock_from_dat(&raw).unwrap() } else { raw })
}

#[derive(serde::Deserialize)]
struct Golden {
    stock_image_sha256: String,
    builds: Vec<GoldenBuild>,
}

#[derive(serde::Deserialize)]
struct GoldenBuild {
    tweak: String,
    choices: BTreeMap<String, String>,
    region_sha256: String,
}

fn golden() -> Golden {
    serde_json::from_str(include_str!("u2w_golden.json")).unwrap()
}

#[test]
fn every_build_is_the_patchers_byte_for_byte() {
    let Some(stock) = stock() else {
        eprintln!("skipped: no stock 1.10 of the Ultimate 2 Wireless");
        return;
    };
    let cat = catalog();
    let g = golden();
    assert_eq!(sha256_hex(&stock), g.stock_image_sha256);
    assert!(cat.is_stock(&stock));
    assert_eq!(cat.what(&region(&stock, &[])), State::Stock);
    assert_eq!(g.builds.len(), cat.builds.len(), "the catalog lists every golden build");
    for b in &g.builds {
        let pick = Pick { tweak: b.tweak.clone(), choices: b.choices.clone(), ..Pick::default() };
        let r = cat.build(&stock, &pick).unwrap_or_else(|e| panic!("{pick:?}: {e}"));
        assert_eq!(sha256_hex(&r), b.region_sha256, "{pick:?} differs from the patcher's build");
        assert!(check_image(&r[..IMAGE_SIZE]).is_ok());
        let full = cat.tweak(&b.tweak).unwrap();
        let mut all = pick.choices.clone();
        for c in &full.choices {
            all.entry(c.key.clone()).or_insert(c.default.clone());
        }
        let want = Pick { tweak: b.tweak.clone(), choices: all, ..Pick::default() };
        assert_eq!(cat.what(&r), State::Build(want.clone()), "{pick:?}");
        // ours: with a name, the same build is recognised, with the name
        let named = cat.build(&stock, &pick.clone().named("Deck Pad")).unwrap();
        assert_eq!(cat.what(&named), State::Build(want.named("Deck Pad")), "{pick:?} with a name");
    }
}

/// The name slots as the catalog has them are where stock 1.10 keeps its names: writing 8BitDo's names back into stock
/// changes no byte, and a name alone is recognised on stock.
#[test]
fn the_name_slots_hold_8bitdos_names_in_stock() {
    let Some(stock) = stock() else {
        eprintln!("skipped: no stock 1.10 of the Ultimate 2 Wireless");
        return;
    };
    let cat = catalog();
    let ns = cat.names.as_ref().expect("names");
    let mut img = stock.clone();
    ns.put_stock(&mut img).unwrap();
    assert!(img == stock, "8BitDo's names, encoded as this app writes them, are stock's bytes");
    assert_eq!(ns.read(&stock).as_deref(), None, "stock's USB name is longer, so it isn't a name of ours");
    let r = cat.build(&stock, &Pick::default().named("Deck Pad")).unwrap();
    assert_eq!(cat.what(&r), State::Build(Pick::default().named("Deck Pad")));
}

#[test]
fn steam_over_bluetooth_changes_one_byte_and_the_checksums() {
    let Some(stock) = stock() else {
        eprintln!("skipped: no stock 1.10 of the Ultimate 2 Wireless");
        return;
    };
    let cat = catalog();
    let r = cat.build(&stock, &Pick::new("steam_bt", &[])).unwrap();
    let n = cat.stock.n;
    let diff: Vec<usize> = (0..IMAGE_SIZE).filter(|&i| r[i] != stock[i]).collect();
    let pnp = (cat.tweak("steam_bt").unwrap().edits[0].addr - APP_START) as usize;
    assert!(diff.contains(&pnp) && r[pnp] == 0x02 && stock[pnp] == 0x12);
    assert!(diff.iter().all(|&i| i == pnp || (n - 4..n + 4).contains(&i)), "{diff:x?}");
}

/// Runs of 16 bytes of stock in a byte string, ignoring runs of one or two byte values.
fn stock_runs(stock: &[u8], b: &[u8]) -> usize {
    use std::collections::HashSet;
    let windows: HashSet<&[u8]> = stock.windows(16).collect();
    b.windows(16).filter(|w| windows.contains(w) && w.iter().collect::<HashSet<_>>().len() > 2).count()
}

#[test]
fn the_catalog_holds_no_run_of_stock() {
    let Some(stock) = stock() else {
        eprintln!("skipped: no stock 1.10 of the Ultimate 2 Wireless");
        return;
    };
    let raw: serde_json::Value = serde_json::from_str(include_str!("../../../catalog/u2w.json")).unwrap();
    let mut hexes = vec![];
    fn walk(v: &serde_json::Value, out: &mut Vec<String>) {
        match v {
            serde_json::Value::String(s) if s.len() >= 32 && s.len() % 2 == 0 && hex::decode(s).is_ok() => {
                out.push(s.clone())
            }
            serde_json::Value::Array(a) => a.iter().for_each(|x| walk(x, out)),
            serde_json::Value::Object(o) => {
                o.iter().filter(|(k, _)| !k.ends_with("sha256")).for_each(|(_, x)| walk(x, out))
            }
            _ => {}
        }
    }
    walk(&raw, &mut hexes);
    assert!(!hexes.is_empty());
    for h in &hexes {
        let n = stock_runs(&stock, &hex::decode(h).unwrap());
        assert_eq!(n, 0, "a hex piece holds {n} run(s) of 16 bytes of stock 1.10");
    }
}
