// SPDX-License-Identifier: GPL-3.0-or-later
//! The Ultimate 2 Wireless's name (ours, experimental): one name in the four places stock 1.10 keeps it (advertising
//! data, scan response, the Device Name attribute, the USB product string), alone or with a tweak, recognised again
//! when read back, and never touching the pack's edits. Synthetic stock (no 8BitDo bytes); the simulator for the flow.
mod common;
use common::*;
use modkit_core::u2w::{fix_sums, region, Pick, State, APP_START, IMAGE_SIZE};

fn slot<'a>(cat: &'a modkit_core::u2w::U2wCatalog, key: &str) -> &'a modkit_core::u2w::NameSlot {
    cat.names.as_ref().unwrap().slots.iter().find(|s| s.key == key).unwrap()
}

fn at(img: &[u8], a: u32, n: usize) -> &[u8] {
    &img[(a - APP_START) as usize..(a - APP_START) as usize + n]
}

#[test]
fn the_catalog_has_four_name_slots_with_8bitdos_name() {
    let (cat, _, _) = u2w_synthetic(1);
    let ns = cat.names.as_ref().expect("names");
    let keys: Vec<&str> = ns.slots.iter().map(|s| s.key.as_str()).collect();
    assert_eq!(keys, ["adv", "scan", "gap", "usb"]);
    assert_eq!(ns.stock(), "8BitDo Ultimate 2 Wireless");
    assert_eq!(ns.max, 26);
}

#[test]
fn a_name_alone_changes_only_its_slots_and_the_checksums() {
    let (cat, img, _) = u2w_synthetic(2);
    let r = cat.build(&img, &Pick::default().named("Deck Pad")).unwrap();
    assert_eq!(cat.what(&r), State::Build(Pick::default().named("Deck Pad")));
    let ns = cat.names.as_ref().unwrap();
    let n = img.len();
    let mut allowed = vec![false; n];
    for s in &ns.slots {
        let l = if s.key == "adv" || s.key == "scan" { 2 } else { 1 };
        for a in (s.addr..s.addr + s.size as u32).chain(s.len_addr..s.len_addr + l) {
            allowed[(a - APP_START) as usize] = true;
        }
    }
    let end = cat.stock.n;
    allowed[end - 4..end + 4].fill(true); // CRC-32 and byte sum
    for (o, (a, b)) in img.iter().zip(&r[..IMAGE_SIZE]).enumerate() {
        assert!(a == b || allowed[o], "{:#x} changed", o as u32 + APP_START);
    }
    assert!(r[IMAGE_SIZE..].iter().all(|&b| b == 0xFF), "nothing after the image");
    // what each slot holds
    assert_eq!(at(&r, slot(&cat, "gap").addr, 9), b"Deck Pad\0");
    assert_eq!(at(&r, slot(&cat, "gap").len_addr, 1), [8]);
    assert_eq!(at(&r, slot(&cat, "scan").addr, 11), b"\x09\x09Deck Pad\0");
    assert_eq!(at(&r, slot(&cat, "scan").len_addr, 2), [10, 0xA1]);
    let adv = at(&r, slot(&cat, "adv").addr, 24);
    assert_eq!(&adv[..10], b"\x09\x09Deck Pad", "a short name is the complete name");
    assert_eq!(&adv[10..23], [2, 1, 6, 3, 0x19, 0xC4, 3, 5, 2, 0x12, 0x18, 0x0F, 0x18]);
    assert_eq!(at(&r, slot(&cat, "adv").len_addr, 2), [23, 0xA1]);
    let usb = at(&r, slot(&cat, "usb").addr, 18);
    assert_eq!(&usb[..4], [18, 3, b'D', 0]);
    assert_eq!(at(&r, slot(&cat, "usb").len_addr, 1), [18]);
}

#[test]
fn a_long_name_is_advertised_by_its_first_words() {
    let (cat, img, _) = u2w_synthetic(3);
    let name = "Sam's Steam Deck Pad 2";
    let r = cat.build(&img, &Pick::default().named(name)).unwrap();
    let adv = at(&r, slot(&cat, "adv").addr, 32);
    assert_eq!(&adv[..2], [17, 8], "shortened name");
    assert_eq!(&adv[2..18], b"Sam's Steam Deck");
    assert_eq!(at(&r, slot(&cat, "adv").len_addr, 2), [16 + 2 + 13, 0xA1]);
    assert_eq!(cat.what(&r), State::Build(Pick::default().named(name)));
}

#[test]
fn eightbitdos_own_name_is_stock_again() {
    let (cat, img, _) = u2w_synthetic(4);
    let r = cat.build(&img, &Pick::default().named("8BitDo Ultimate 2 Wireless")).unwrap();
    assert_eq!(r, region(&img, &[]));
    assert_eq!(cat.what(&r), State::Stock);
}

#[test]
fn bad_names_are_refused_with_a_reason() {
    let (cat, img, _) = u2w_synthetic(5);
    let e = |n: &str| cat.build(&img, &Pick { name: n.into(), ..Pick::default() }).unwrap_err();
    assert!(e("A name that is far too long!").contains("too long"), "27 bytes");
    assert!(e("Pad ä ä ä ä ä ä ä ä ä ä ä").contains("counts as two"));
    assert!(e("Pad\u{7}").contains("U+0007"));
    assert!(e(" Pad").contains("space"));
    assert!(cat.build(&img, &Pick::default()).unwrap_err().contains("tweak or a name"));
    assert!(cat.build(&img, &Pick::default().named("26 bytes long, exactly OK!")).is_ok());
    assert!(cat.build(&img, &Pick::default().named("Pad für Mädchen")).is_ok(), "UTF-8 within 26 bytes");
}

#[test]
fn a_name_goes_with_every_tweak_and_option() {
    let (cat, img, _) = u2w_synthetic(6);
    for pick in [
        Pick::new("steam_bt", &[]),
        Pick::new("pack", &[]),
        Pick::new("pack", &[("xbox", "elite"), ("ring", "25")]),
        Pick::new("pack", &[("xbox", "elite-legacy"), ("ring", "stock")]),
    ] {
        let plain = cat.build(&img, &pick).unwrap();
        let named = cat.build(&img, &pick.clone().named("Pad")).unwrap();
        // the name changes nothing of the tweak: put 8BitDo's name back and it's the plain build
        let mut back = named.clone();
        cat.names.as_ref().unwrap().put(&mut back[..IMAGE_SIZE], "8BitDo Ultimate 2 Wireless").unwrap();
        fix_sums(&mut back[..IMAGE_SIZE]);
        assert_eq!(back, plain, "{pick:?}");
        assert_eq!(cat.names.as_ref().unwrap().read(&named[..IMAGE_SIZE]).as_deref(), Some("Pad"));
    }
}

#[test]
fn a_damaged_or_mixed_name_is_not_recognised() {
    let (cat, img, _) = u2w_synthetic(7);
    let mut r = cat.build(&img, &Pick::default().named("Pad")).unwrap();
    let g = slot(&cat, "usb").addr;
    r[(g - APP_START) as usize + 2] = b'Q'; // the USB name says "Qad"
    fix_sums(&mut r[..IMAGE_SIZE]);
    assert_eq!(cat.names.as_ref().unwrap().read(&r[..IMAGE_SIZE]), None);
    assert_eq!(cat.what(&r), State::Other(110));
}
