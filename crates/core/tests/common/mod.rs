// SPDX-License-Identifier: GPL-3.0-or-later
#![allow(dead_code)]
use modkit_core::firmware::{sha256_hex, Constants, Firmware};

/// A random bank A with the tail zeroed from 0x18274, as the toolkit's tests make theirs.
pub fn synthetic_stock(base: usize, size: usize, end: usize) -> Vec<u8> {
    let mut x: u64 = 0x9E37_79B9_7F4A_7C15;
    let mut s: Vec<u8> = (0..size)
        .map(|_| {
            x ^= x << 13;
            x ^= x >> 7;
            x ^= x << 17;
            x as u8
        })
        .collect();
    s[0x18274 - base..].fill(0);
    s.truncate(end - base);
    s
}

/// Firmware checked against a synthetic stock instead of 8BitDo's.
pub fn synthetic() -> (Vec<u8>, Firmware<'static>) {
    let cat = modkit_core::u2c();
    let base = cat.layout.BASE as usize;
    let stock = synthetic_stock(base, cat.layout.BANK_A_SIZE as usize, cat.layout.BANK_A_END as usize);
    let real = Firmware::new(cat);
    let whole = real.whole(&stock);
    let regions = cat
        .recipes
        .iter()
        .flat_map(|r| r.edits.iter())
        .map(|e| ((e.addr, e.size()), sha256_hex(&whole[e.addr as usize - base..e.addr as usize - base + e.size()])))
        .collect();
    let k = Constants { stock_sha256: sha256_hex(&stock), regions, remainder_sha256: sha256_hex(&real.masked(&whole)) };
    (stock, Firmware::with_constants(cat, k))
}
