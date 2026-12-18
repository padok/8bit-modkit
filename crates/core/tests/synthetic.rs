// SPDX-License-Identifier: GPL-3.0-or-later
//! The same round trips on a synthetic stock image, as the toolkit's tests/test_ops.py does: random bytes with the
//! tail zeroed from 0x18274, constants computed from it. Runs everywhere, CI included, with no 8BitDo bytes.
use serde_json::Value;
use std::collections::BTreeMap;

mod common;

fn strs(v: &Value) -> Vec<String> {
    v.as_array().unwrap().iter().map(|s| s.as_str().unwrap().to_string()).collect()
}

fn names(v: &Value) -> BTreeMap<String, String> {
    v.as_object().unwrap().iter().map(|(k, s)| (k.clone(), s.as_str().unwrap().to_string())).collect()
}

#[test]
fn builds_identify_as_what_was_installed() {
    let (stock, fw) = common::synthetic();

    let st = fw.identify(&stock);
    assert!(st.known && st.recipes.is_empty(), "stock: {st:?}");
    let g: Value = serde_json::from_str(include_str!("golden.json")).unwrap();
    for case in g["builds"].as_array().unwrap() {
        let keys = strs(&case["keys"]);
        if keys.iter().any(|k| k == "cable_name") && case["names"].get("cable_name").is_none() {
            continue; // 8BitDo's name by cable changes nothing on the real stock only: random bytes here
        }
        let img = fw.build(&stock, &keys, &names(&case["names"])).unwrap_or_else(|e| panic!("{keys:?}: {}", e.0));
        let st = fw.identify(&img);
        assert!(st.known && !st.outdated && !st.older, "{keys:?}: {st:?}");
        assert_eq!(st.recipes, strs(&case["identify"]["recipes"]), "{keys:?}");
        assert_eq!(st.names, names(&case["identify"]["names"]), "{keys:?}");
    }
    // a byte changed outside every edit: no longer recognised
    let mut img = fw.build(&stock, &["cable_360".to_string()], &BTreeMap::new()).unwrap();
    img[0x100] ^= 1;
    assert!(!fw.identify(&img).known);
}

#[test]
fn a_name_by_cable_stays_on_reinstall() {
    // as the toolkit's patch.py: the name over cable without the Xbox 360 identity (cable_name) chosen before stays when
    // the tweaks change, as the other names do; the Xbox 360 tweak takes its place, with its own name slot. Unlike the
    // toolkit (8BitDo's name there unless one is sent), the name goes with it, with the ending " (XUSB)" (Louis
    // 2026-12-17), or as it is if that doesn't fit; one sent wins
    let (stock, fw) = common::synthetic();
    let k = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
    let named = BTreeMap::from([("cable_name".to_string(), "Mariah's 2C".to_string())]);
    let cur = fw.build(&stock, &k(&["cable_name"]), &named).unwrap();
    let st = fw.identify(&cur);
    assert_eq!((st.recipes.clone(), st.names.clone()), (k(&["cable_name"]), named.clone()));
    let p = modkit_core::plan::plan_install(&fw, &cur, None, &stock, &k(&["dim_leds"]), &BTreeMap::new()).unwrap();
    let st = fw.identify(&p.app);
    assert_eq!((st.recipes, st.names), (k(&["cable_name", "dim_leds"]), named));
    let p = modkit_core::plan::plan_install(&fw, &cur, None, &stock, &k(&["cable_360"]), &BTreeMap::new()).unwrap();
    let st = fw.identify(&p.app);
    assert_eq!(st.recipes, k(&["cable_360"]));
    assert_eq!(st.names.get("cable_360").map(String::as_str), Some("Mariah's 2C (XUSB)"), "the name goes along");
    // one sent wins; "" is 8BitDo's
    for (sent, got) in [("Pad", "Pad"), ("", "8BitDo Ultimate 2C Wireless Controller")] {
        let n = BTreeMap::from([("cable_360".to_string(), sent.to_string())]);
        let p = modkit_core::plan::plan_install(&fw, &cur, None, &stock, &k(&["cable_360"]), &n).unwrap();
        assert_eq!(fw.identify(&p.app).names.get("cable_360").map(String::as_str), Some(got), "{sent:?}");
    }
    // 38 characters, the slot's room: no room for the ending, so the name as it is
    let long = "L".repeat(38);
    let cur =
        fw.build(&stock, &k(&["cable_name"]), &BTreeMap::from([("cable_name".to_string(), long.clone())])).unwrap();
    let p = modkit_core::plan::plan_install(&fw, &cur, None, &stock, &k(&["cable_360"]), &BTreeMap::new()).unwrap();
    assert_eq!(fw.identify(&p.app).names.get("cable_360"), Some(&long));
}
