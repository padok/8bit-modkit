// SPDX-License-Identifier: GPL-3.0-or-later
//! Parity with the Python toolkit: every image built here must hash the same as the toolkit's, and identify must
//! answer the same. The real-stock part needs 8BitDo's v1.09 bank A, which this repo doesn't carry: point
//! MODKIT_STOCK_PAYLOAD at your own copy (the stock .dat works too), or put it at web/dev/stock.bin.local. Without it
//! only the hash-free checks run.
use modkit_core::firmware::{sha256_hex, Firmware};
use modkit_core::plan::with_hidden;
use serde_json::Value;
use std::collections::BTreeMap;

fn golden() -> Value {
    serde_json::from_str(include_str!("golden.json")).unwrap()
}

fn strs(v: &Value) -> Vec<String> {
    v.as_array().unwrap().iter().map(|s| s.as_str().unwrap().to_string()).collect()
}

fn names(v: &Value) -> BTreeMap<String, String> {
    v.as_object().unwrap().iter().map(|(k, s)| (k.clone(), s.as_str().unwrap().to_string())).collect()
}

/// MODKIT_STOCK_PAYLOAD (relative paths from the repository root), else web/dev/stock.bin.local as the node tests use;
/// MODKIT_NO_STOCK=1 runs as CI without the secrets does.
fn stock() -> Option<Vec<u8>> {
    if std::env::var_os("MODKIT_NO_STOCK").is_some() {
        return None;
    }
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let path = match std::env::var_os("MODKIT_STOCK_PAYLOAD") {
        Some(p) => root.join(p), // an absolute path replaces root
        None => Some(root.join("web/dev/stock.bin.local")).filter(|p| p.exists())?,
    };
    let raw = std::fs::read(&path).unwrap_or_else(|e| panic!("MODKIT_STOCK_PAYLOAD {}: {e}", path.display()));
    Some(if raw.len() == 0x12400 + 0x1C { raw[0x1C..].to_vec() } else { raw })
}

#[test]
fn hidden_recipes_match_the_toolkit() {
    let fw = Firmware::new(modkit_core::u2c());
    for case in golden()["builds"].as_array().unwrap() {
        assert_eq!(with_hidden(&fw, &strs(&case["chosen"])), strs(&case["keys"]), "{}", case["chosen"]);
    }
}

#[test]
fn builds_and_identify_match_the_toolkit() {
    let Some(stock) = stock() else {
        eprintln!("MODKIT_STOCK_PAYLOAD not set, skipping the real-stock parity check");
        return;
    };
    let fw = Firmware::new(modkit_core::u2c());
    assert_eq!(sha256_hex(&stock), fw.cat.stock_sha256, "not 8BitDo's v1.09 bank A");
    let g = golden();
    for case in g["builds"].as_array().unwrap() {
        let keys = strs(&case["keys"]);
        let img = fw.build(&stock, &keys, &names(&case["names"])).unwrap_or_else(|e| panic!("{keys:?}: {}", e.0));
        assert_eq!(sha256_hex(&img), case["sha256"].as_str().unwrap(), "image for {keys:?}");
        let st = fw.identify(&img);
        let want = &case["identify"];
        assert_eq!(st.known, want["known"].as_bool().unwrap(), "known {keys:?}");
        assert_eq!(st.recipes, strs(&want["recipes"]), "recipes {keys:?}");
        assert_eq!(st.outdated, want["outdated"].as_bool().unwrap(), "outdated {keys:?}");
        assert_eq!(st.older, want["older"].as_bool().unwrap(), "older {keys:?}");
        assert_eq!(st.names, names(&want["names"]), "names {keys:?}");
    }
    for case in g["errors"].as_array().unwrap() {
        let keys = strs(&case["keys"]);
        let got = fw.build(&stock, &keys, &names(&case["names"])).err().map(|e| e.0);
        assert_eq!(got.as_deref(), case["error"].as_str(), "error for {keys:?}");
    }
    // named before the advertised short name followed the name: still named, older
    let o = &g["older_name"];
    let keys = strs(&o["keys"]);
    let mut img = fw.build(&stock, &keys, &names(&o["names"])).unwrap();
    let default = fw.build(&stock, &keys, &BTreeMap::new()).unwrap();
    for r in o["copy_default"].as_array().unwrap() {
        let (a, n) = (r[0].as_u64().unwrap() as usize - 0x6000, r[1].as_u64().unwrap() as usize);
        img[a..a + n].copy_from_slice(&default[a..a + n]);
    }
    assert_eq!(sha256_hex(&img), o["sha256"].as_str().unwrap());
    let st = fw.identify(&img);
    let want = &o["identify"];
    assert_eq!(
        (st.known, st.older, st.recipes.clone()),
        (want["known"].as_bool().unwrap(), want["older"].as_bool().unwrap(), strs(&want["recipes"]))
    );
    assert_eq!(st.names, names(&want["names"]));
    // SInput as the sinput branch installed it before the Vibration strength and the paddles: its accepted forms, and
    // 8BitDo's Report Map where sinput_rumble goes (an added edit): known, older
    let o = &g["older_sinput"];
    let keys = strs(&o["keys"]);
    let mut img = fw.build(&stock, &keys, &BTreeMap::new()).unwrap();
    let cat = fw.cat.resolved(&fw.whole(&stock)); // the catalog's copy steps filled from stock
    for at in o["accepted_at"].as_array().unwrap() {
        let at = at.as_u64().unwrap() as u32;
        let e = keys
            .iter()
            .flat_map(|k| cat.recipe(k).unwrap().edits.iter())
            .find(|e| e.addr == at && !e.accepts.is_empty())
            .unwrap();
        let a = at as usize - 0x6000;
        img[a..a + e.size()].copy_from_slice(e.accepts.last().unwrap());
    }
    let (a, n) = (o["stock_at"][0].as_u64().unwrap() as usize - 0x6000, o["stock_at"][1].as_u64().unwrap() as usize);
    img[a..a + n].copy_from_slice(&stock[a..a + n]);
    assert_eq!(sha256_hex(&img), o["sha256"].as_str().unwrap());
    let st = fw.identify(&img);
    let want = &o["identify"];
    assert_eq!(
        (st.known, st.older, st.recipes.clone()),
        (want["known"].as_bool().unwrap(), want["older"].as_bool().unwrap(), strs(&want["recipes"]))
    );
    // Finer stick movement as 1.3.1 and 0.1.0-0.1.2 installed it: stock's filter with threshold 14, known, older
    let o = &g["older_sticks"];
    let keys = strs(&o["keys"]);
    let mut img = fw.build(&stock, &keys, &BTreeMap::new()).unwrap();
    let (a, n) = (o["stock_at"][0].as_u64().unwrap() as usize - 0x6000, o["stock_at"][1].as_u64().unwrap() as usize);
    img[a..a + n].copy_from_slice(&stock[a..a + n]);
    for b in o["byte_at"].as_array().unwrap() {
        img[b[0].as_u64().unwrap() as usize - 0x6000] = b[1].as_u64().unwrap() as u8;
    }
    assert_eq!(sha256_hex(&img), o["sha256"].as_str().unwrap());
    let st = fw.identify(&img);
    let want = &o["identify"];
    assert_eq!(
        (st.known, st.older, st.outdated, st.recipes.clone()),
        (
            want["known"].as_bool().unwrap(),
            want["older"].as_bool().unwrap(),
            want["outdated"].as_bool().unwrap(),
            strs(&want["recipes"])
        ),
        "Finer stick movement as 1.3.1 installed it"
    );
    // the Home ring's code as earlier releases installed it (upstream 1.3.1's, the blinking battery alerts that
    // 8bit-modkit 0.1.0 shipped): one of the ring edit's accepted forms, still known, older
    let older = g["older_ring"].as_array().expect("older_ring: a list of cases");
    assert!(older.len() >= 2, "older_ring: 1.3.1's and the blinking ring code");
    for o in older {
        let keys = strs(&o["keys"]);
        let mut img = fw.build(&stock, &keys, &BTreeMap::new()).unwrap();
        let cat = fw.cat.resolved(&fw.whole(&stock));
        let at = o["at"].as_u64().unwrap() as u32;
        let e = keys
            .iter()
            .flat_map(|k| cat.recipe(k).unwrap().edits.iter())
            .find(|e| e.addr == at && !e.accepts.is_empty())
            .unwrap();
        let a = at as usize - 0x6000;
        img[a..a + e.size()].copy_from_slice(&e.accepts[o["accepted"].as_u64().unwrap() as usize]);
        assert_eq!(sha256_hex(&img), o["sha256"].as_str().unwrap(), "older ring code {}", o["from"]);
        let st = fw.identify(&img);
        let want = &o["identify"];
        assert_eq!(
            (st.known, st.older, st.outdated, st.recipes.clone()),
            (
                want["known"].as_bool().unwrap(),
                want["older"].as_bool().unwrap(),
                want["outdated"].as_bool().unwrap(),
                strs(&want["recipes"])
            ),
            "older ring code {}",
            o["from"]
        );
    }
}
