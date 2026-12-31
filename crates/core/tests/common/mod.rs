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

pub fn rnd(seed: &mut u64, n: usize) -> Vec<u8> {
    (0..n)
        .map(|_| {
            *seed ^= *seed << 13;
            *seed ^= *seed >> 7;
            *seed ^= *seed << 17;
            *seed as u8
        })
        .collect()
}

/// An Ultimate 2 Wireless image with the layout of 8BitDo's 1.10 (where its main code and co-processor part end) and
/// valid checksums, but random bytes: for tests without 8BitDo's files. The cave the pack fills is zero, as in stock.
pub fn u2w_image(version: u16, seed: u64) -> Vec<u8> {
    use modkit_core::u2w::{catalog, fix_sums, IMAGE_SIZE, PRODUCT_ID};
    let st = &catalog().stock;
    let (n, (rs, re)) = (st.n, st.riscv);
    let mut s = seed;
    let mut img = rnd(&mut s, IMAGE_SIZE);
    img[8..12].copy_from_slice(b"KNLT");
    img[2..4].copy_from_slice(&version.to_le_bytes());
    img[0x1C..0x1E].copy_from_slice(&PRODUCT_ID.to_le_bytes());
    img[0x18..0x1C].copy_from_slice(&(n as u32).to_le_bytes());
    img[0x5040..0x8000].fill(0);
    let m = re - rs - 4;
    img[rs + 0x14..rs + 0x18].copy_from_slice(&(m as u32).to_le_bytes());
    let sum = img[rs..rs + m].iter().fold(0u32, |a, &b| a.wrapping_add(b as u32));
    img[rs + m..re].copy_from_slice(&sum.to_le_bytes());
    img[re..].fill(0);
    if let Some(ns) = &catalog().names {
        ns.put_stock(&mut img).unwrap(); // 8BitDo's names in their slots, as in stock
    }
    fix_sums(&mut img);
    img
}

/// 8BitDo's .dat around an image: the 0x1C-byte header (version, load address, size, product ID, a checksum, 0, 0).
pub fn u2w_dat(img: &[u8], version: u16, pid: u16) -> Vec<u8> {
    let mut d = vec![];
    for w in [version as u32, 0x5000, img.len() as u32, pid as u32, 0x1234_5678, 0, 0] {
        d.extend_from_slice(&w.to_le_bytes());
    }
    d.extend_from_slice(img);
    d
}

/// The shipped U2W catalog with a synthetic stock 1.10 and bootloader in place of 8BitDo's (by hash), so the flows run
/// without 8BitDo's files. Its builds and older versions are 8BitDo-based, so they're dropped.
pub fn u2w_synthetic(seed: u64) -> (modkit_core::u2w::U2wCatalog, Vec<u8>, Vec<u8>) {
    use modkit_core::u2w::{catalog, region, sha256_hex};
    let img = u2w_image(110, seed);
    let mut s = seed ^ 0xB007;
    let boot = rnd(&mut s, 0x5000);
    let mut c = catalog().clone();
    let r = region(&img, &[]);
    let (rs, re) = c.stock.riscv;
    c.stock.dat_sha256 = sha256_hex(&u2w_dat(&img, 110, 0x6012));
    c.stock.image_sha256 = sha256_hex(&img);
    c.stock.region_sha256 = sha256_hex(&r);
    c.stock.riscv_sha256 = sha256_hex(&r[rs..re]);
    c.bootloader_sha256 = vec![sha256_hex(&boot)];
    c.builds.clear();
    c.older.clear();
    (c, img, boot)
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
