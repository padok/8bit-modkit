// SPDX-License-Identifier: GPL-3.0-or-later
//! No 8BitDo bytes in the controller catalog (Louis 2026-12-16): no byte field of catalog/u2c.json holds 16 bytes in a
//! row of stock 1.09 (runs of one or two byte values, such as zero padding, aren't 8BitDo's and don't count). The
//! export turns such runs into steps that copy them from the person's own firmware. Needs your own 1.09 bank A, as
//! golden.rs; skips without it.
use serde_json::Value;

const WINDOW: usize = 16;

fn stock() -> Option<Vec<u8>> {
    if std::env::var_os("MODKIT_NO_STOCK").is_some() {
        return None;
    }
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let path = match std::env::var_os("MODKIT_STOCK_PAYLOAD") {
        Some(p) => root.join(p),
        None => Some(root.join("web/dev/stock.bin.local")).filter(|p| p.exists())?,
    };
    let raw = std::fs::read(&path).unwrap_or_else(|e| panic!("MODKIT_STOCK_PAYLOAD {}: {e}", path.display()));
    Some(if raw.len() == 0x12400 + 0x1C { raw[0x1C..].to_vec() } else { raw })
}

fn hex_fields(v: &Value, path: String, out: &mut Vec<(String, Vec<u8>)>) {
    match v {
        Value::String(s) if s.len() >= 2 * WINDOW && s.len() % 2 == 0 => {
            if let Ok(b) = hex::decode(s) {
                out.push((path, b));
            }
        }
        Value::Array(a) => a.iter().enumerate().for_each(|(i, x)| hex_fields(x, format!("{path}[{i}]"), out)),
        Value::Object(o) => o.iter().for_each(|(k, x)| hex_fields(x, format!("{path}.{k}"), out)),
        _ => {}
    }
}

#[test]
fn the_controller_catalog_holds_no_run_of_stock() {
    let Some(stock) = stock() else {
        eprintln!("no stock 1.09: skipped");
        return;
    };
    let windows: std::collections::HashSet<&[u8]> = stock.windows(WINDOW).collect();
    let cat: Value = serde_json::from_str(include_str!("../../../catalog/u2c.json")).unwrap();
    let mut fields = vec![];
    hex_fields(&cat, "u2c".into(), &mut fields);
    assert!(fields.len() > 50, "the catalog's byte fields weren't found");
    let hits: Vec<&String> = fields
        .iter()
        .filter(|(_, b)| {
            b.windows(WINDOW)
                .any(|w| windows.contains(w) && w.iter().collect::<std::collections::BTreeSet<_>>().len() > 2)
        })
        .map(|(p, _)| p)
        .collect();
    assert!(hits.is_empty(), "{} fields hold 16 bytes of stock in a row, first {:?}", hits.len(), hits.first());
}

/// Your own dongle 1.03 (bank A or a 128 KB backup), as dongle_golden.rs; None without it.
fn dongle_stock() -> Option<Vec<u8>> {
    if std::env::var_os("MODKIT_NO_STOCK").is_some() {
        return None;
    }
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let path = match std::env::var_os("MODKIT_DONGLE_STOCK") {
        Some(p) => root.join(p),
        None => Some(root.join("web/dev/dongle-stock.bin.local")).filter(|p| p.exists())?,
    };
    let raw = std::fs::read(&path).unwrap_or_else(|e| panic!("MODKIT_DONGLE_STOCK {}: {e}", path.display()));
    let lay = &modkit_core::u2c_dongle().layout;
    Some(if raw.len() == lay.FLASH as usize {
        raw[lay.BASE as usize..(lay.BASE + lay.SIZE) as usize].to_vec()
    } else {
        raw
    })
}

/// The same for catalog/u2c-dongle.json against the dongle's 1.03 (manager 2026-12-17): its USB device descriptor is
/// taken from the owner's own dongle firmware, checked by hash, not carried.
#[test]
fn the_dongle_catalog_holds_no_run_of_stock() {
    let Some(stock) = dongle_stock() else {
        eprintln!("no dongle 1.03: skipped");
        return;
    };
    let windows: std::collections::HashSet<&[u8]> = stock.windows(WINDOW).collect();
    let cat: Value = serde_json::from_str(include_str!("../../../catalog/u2c-dongle.json")).unwrap();
    let mut fields = vec![];
    hex_fields(&cat, "u2c-dongle".into(), &mut fields);
    assert!(fields.len() >= 2, "the dongle catalog's byte fields weren't found");
    let hits: Vec<&String> = fields
        .iter()
        .filter(|(_, b)| {
            b.windows(WINDOW)
                .any(|w| windows.contains(w) && w.iter().collect::<std::collections::BTreeSet<_>>().len() > 2)
        })
        .map(|(p, _)| p)
        .collect();
    assert!(hits.is_empty(), "{} fields hold 16 bytes of stock in a row, first {:?}", hits.len(), hits.first());
}
