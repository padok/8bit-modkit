// SPDX-License-Identifier: GPL-3.0-or-later
//! Name slots: the chosen text as each name edit's bytes, and the text read back from firmware. As the toolkit's
//! recipes.py (bt_name, scan_name, adv_data, _usb_string, home_hold_byte and the _read_* functions). Ours, added: one
//! name for every slot (`name_for_slot`), each with its mode's suffix.

use crate::catalog::{ReadKind, TextKind};
use std::collections::BTreeMap;

pub const OLD_NAME_LEN: usize = 27;
pub const HOME_STOCK: &str = "2.5 s";

/// A character a name may have: any of the Basic Multilingual Plane but controls, so one UTF-16 unit each (the
/// toolkit's `printable`).
pub fn printable(c: char) -> bool {
    (' '..='~').contains(&c) || ('\u{a0}'..='\u{d7ff}').contains(&c) || ('\u{e000}'..='\u{fffd}').contains(&c)
}

/// 1 to `max_len` characters (UTF-8 bytes with `utf8`, as a Bluetooth name counts) of printable text, without
/// spaces at either end.
pub fn valid_name(text: &str, max_len: usize, utf8: bool) -> bool {
    let n = if utf8 { text.len() } else { text.chars().count() };
    n > 0 && n <= max_len && text.chars().all(printable) && text == text.trim()
}

/// The advertising data's room for a name: 31 bytes, 13 of them the flags, appearance and services.
pub const SHORT_NAME_MAX: usize = 16;
/// The advertising data after the name: flags, appearance (gamepad), HID and Battery services.
pub const ADV_REST: [u8; 13] = [2, 1, 6, 3, 0x19, 0xC4, 3, 5, 2, 0x12, 0x18, 0x0F, 0x18];

/// The name advertised before a host asks for the full one (the toolkit's `short_name`): the name if it fits in 16
/// bytes, else its first words that do (as 8BitDo's "8BitDo Ultimate"), else its first characters that do.
pub fn short_name(name: &str) -> &str {
    if name.len() <= SHORT_NAME_MAX {
        return name;
    }
    let cut = name
        .char_indices()
        .filter(|&(i, c)| c == ' ' && !name[..i].trim_end().is_empty() && i <= SHORT_NAME_MAX)
        .map(|(i, _)| i)
        .next_back();
    match cut {
        Some(i) => name[..i].trim_end(),
        None => {
            let mut i = SHORT_NAME_MAX;
            while !name.is_char_boundary(i) {
                i -= 1;
            }
            &name[..i]
        }
    }
}

/// Each name slot's mode, after the one name typed in the page: the toolkit's own suffixes where its default name has
/// one ("(X/S)", "(SInput)", "(U2)"), short readable ones for the rest. By cable without the Xbox 360 identity (cable_name) the
/// name alone, as the toolkit's ENDINGS.
pub fn slot_suffix(key: &str) -> Option<&'static str> {
    Some(match key {
        "bt_xbox" => " (X/S)",
        "bt_sinput" => " (SInput)",
        "bt_u2" => " (U2)",
        "cable_360" => " (XUSB)",
        "cable_name" => "",
        "dongle_360" => " (2.4G)",
        "dongle_dinput" => " (D-input)",
        _ => return None,
    })
}

/// The name a slot gets from the one name typed in the page, or None for "" (8BitDo's or the tweak's own) or a key
/// without a name.
pub fn name_for_slot(name: &str, key: &str) -> Option<String> {
    let name = name.trim();
    let suffix = slot_suffix(key)?;
    (!name.is_empty()).then(|| format!("{name}{suffix}"))
}

/// The slots one name sets, in the page's order, with what a person reads for each.
pub const SLOTS: [(&str, &str); 7] = [
    ("bt_xbox", "Bluetooth, Xbox mode"),
    ("bt_sinput", "Bluetooth, SInput mode"),
    ("bt_u2", "Bluetooth, Ultimate 2 mode"),
    ("cable_360", "Cable, Xbox 360 mode"),
    ("cable_name", "Cable, normal mode"),
    ("dongle_360", "Dongle, X-input"),
    ("dongle_dinput", "Dongle, D-input"),
];

/// One slot's string for a name, as the page previews it.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct SlotName {
    pub key: String,
    pub title: String,
    /// What the slot will hold: the name and the slot's suffix, or for no name the tweak's own (8BitDo's).
    pub text: String,
    /// Bluetooth only: what the controller advertises before a host reads the full name.
    pub short: Option<String>,
    /// The text's length as the slot counts it (`bytes`: UTF-8 bytes, else characters) and the slot's room.
    pub len: usize,
    pub max: usize,
    pub bytes: bool,
    pub fits: bool,
}

/// Every slot's string for `name` ("" for 8BitDo's), from the controller's and the dongle's catalogs.
pub fn preview(name: &str) -> Vec<SlotName> {
    let name = name.trim();
    let (cat, dongle) = (crate::u2c(), crate::u2c_dongle());
    SLOTS
        .iter()
        .map(|(key, title)| {
            let (default, max, bytes) = match cat.recipe(key).and_then(|r| r.name.as_ref()) {
                Some(s) => (s.default.clone(), s.max_len, s.utf8),
                None => {
                    let n = &dongle.names[*key];
                    (n.default.clone(), n.max_len(), false)
                }
            };
            let text = name_for_slot(name, key).unwrap_or(default);
            let len = if bytes { text.len() } else { text.chars().count() };
            SlotName {
                key: key.to_string(),
                title: title.to_string(),
                short: bytes.then(|| short_name(&text).to_string()),
                // no name: the tweak's own, which fits (D-input's then sends the X-input string, not its own slot)
                fits: name.is_empty() || valid_name(&text, max, bytes),
                text,
                len,
                max,
                bytes,
            }
        })
        .collect()
}

/// Whether `name` fits every slot; the error names the first that it doesn't and that slot's limit.
pub fn check(name: &str) -> Result<(), String> {
    let name = name.trim();
    if let Some(c) = name.chars().find(|&c| !printable(c)) {
        let shown = if c.is_control() { format!("U+{:04X}", c as u32) } else { c.to_string() };
        return Err(format!("A name can have letters, digits, spaces and punctuation, not \u{201c}{shown}\u{201d}."));
    }
    match preview(name).into_iter().find(|s| !s.fits) {
        None => Ok(()),
        Some(s) => Err(format!(
            "The name is too long for {}: \u{201c}{}\u{201d} is {} {}, and it holds {}{}.",
            s.title,
            s.text,
            s.len,
            if s.bytes { "bytes" } else { "characters" },
            s.max,
            if s.bytes && !s.text.is_ascii() { " (a letter such as \u{e4} counts as two)" } else { "" }
        )),
    }
}

/// The name typed in the page that gave a slot's text: the text without the slot's suffix, or the whole text (a name
/// chosen for one slot before there was one name).
pub fn name_from_slot<'a>(text: &'a str, key: &str) -> &'a str {
    slot_suffix(key).and_then(|s| text.strip_suffix(s)).map(str::trim_end).filter(|n| !n.is_empty()).unwrap_or(text)
}

/// The name the firmware holds, for the page's field: from the first slot holding a name someone chose (not the
/// tweak's own nor 8BitDo's), in the order of SLOTS.
pub fn name_held(held: &BTreeMap<String, Option<String>>) -> Option<String> {
    let defaults = preview("");
    SLOTS.iter().zip(defaults).find_map(|((key, _), d)| {
        let text = held.get(*key)?.as_deref()?;
        let dongle_stock = crate::u2c_dongle().names.get(*key).map(|n| n.stock.as_str());
        (text != d.text && Some(text) != dongle_stock).then(|| name_from_slot(text, key).to_string())
    })
}

/// Whether the names chosen in the firmware aren't one name with each mode's ending: chosen per mode, as the toolkit's
/// 1.3.1 or a name for one mode before there was one name left them. The page then keeps them on an update, until a
/// name is typed (as the toolkit's review fix 22f4c49 keeps 1.3.1's per mode).
pub fn names_per_mode(held: &BTreeMap<String, Option<String>>) -> bool {
    let defaults = preview("");
    let chosen: Vec<(&str, &str)> = SLOTS
        .iter()
        .zip(defaults)
        .filter_map(|((key, _), d)| {
            let text = held.get(*key)?.as_deref()?;
            let dongle_stock = crate::u2c_dongle().names.get(*key).map(|n| n.stock.as_str());
            (text != d.text && Some(text) != dongle_stock).then_some((*key, text))
        })
        .collect();
    let Some(&(k0, t0)) = chosen.first() else { return false };
    let one = name_from_slot(t0, k0);
    chosen.iter().any(|&(k, t)| name_for_slot(one, k).as_deref() != Some(t))
}

fn pad(mut v: Vec<u8>, n: usize) -> Vec<u8> {
    if v.len() < n {
        v.resize(n, 0);
    }
    v
}

fn usb_string(text: &str) -> Vec<u8> {
    let mut v = vec![(2 + 2 * text.encode_utf16().count()) as u8, 3];
    for u in text.encode_utf16() {
        v.extend_from_slice(&u.to_le_bytes());
    }
    v
}

/// The Home hold choice as home_task's byte: "6.0 s" or "6.0 s, restart", 1.0 to 6.3 s. Stock's 2.5 s is 0.
pub fn home_hold_byte(text: &str) -> Result<u8, String> {
    let err = || {
        format!("The Home hold must be 1.0 s to 6.3 s, as \u{201c}6.0 s\u{201d} or \u{201c}6.0 s, restart\u{201d}, not '{text}'.")
    };
    let (time, restart) = match text.strip_suffix(", restart") {
        Some(t) => (t, true),
        None => (text, false),
    };
    let b = time.as_bytes();
    if b.len() != 5 || !b[0].is_ascii_digit() || b[1] != b'.' || !b[2].is_ascii_digit() || &b[3..] != b" s" {
        return Err(err());
    }
    let tenths = (b[0] - b'0') as u32 * 10 + (b[2] - b'0') as u32;
    if !(10..=63).contains(&tenths) {
        return Err(err());
    }
    Ok((((if tenths == 25 { 0 } else { tenths }) << 2) | if restart { 2 } else { 0 }) as u8)
}

/// The bytes a name edit of `kind` and `size` holds for `text`.
pub fn encode(kind: TextKind, text: &str, size: usize) -> Result<Vec<u8>, String> {
    let n = text.len(); // UTF-8 bytes, as Bluetooth counts
    Ok(match kind {
        TextKind::BtName => pad(text.as_bytes().to_vec(), OLD_NAME_LEN),
        TextKind::U32Len => (n as u32).to_le_bytes().to_vec(),
        TextKind::ScanName => {
            let mut v = vec![(n + 1) as u8, 9];
            v.extend(pad(text.as_bytes().to_vec(), OLD_NAME_LEN));
            v
        }
        TextKind::ScanLen => vec![(n + 2) as u8, 0xA1],
        TextKind::UsbString => pad(usb_string(text), size),
        TextKind::UsbLen => vec![(2 + 2 * text.encode_utf16().count()) as u8],
        TextKind::HomeHold => vec![home_hold_byte(text)?],
        TextKind::AdvData => {
            let s = short_name(text);
            let mut v = vec![(s.len() + 1) as u8, if s == text { 9 } else { 8 }];
            v.extend(s.as_bytes());
            v.extend(ADV_REST);
            pad(v, size)
        }
        TextKind::AdvLen => vec![(short_name(text).len() + 2 + ADV_REST.len()) as u8, 0xA1],
    })
}

fn read_bt_name(region: &[u8]) -> Option<String> {
    let end = region.iter().position(|&b| b == 0).unwrap_or(region.len());
    if region[end..].iter().any(|&b| b != 0) {
        return None;
    }
    let text = String::from_utf8(region[..end].to_vec()).ok()?;
    valid_name(&text, OLD_NAME_LEN, true).then_some(text)
}

fn read_usb_string(region: &[u8]) -> Option<String> {
    if region.len() < 2 {
        return None;
    }
    let n = region[0] as usize;
    if region[1] != 3 || !n.is_multiple_of(2) || !(4..=region.len()).contains(&n) || region[n..].iter().any(|&b| b != 0)
    {
        return None;
    }
    let units: Vec<u16> = region[2..n].chunks(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
    let text = String::from_utf16(&units).ok()?;
    valid_name(&text, (region.len() - 2) / 2, false).then_some(text)
}

fn read_home_hold(region: &[u8]) -> Option<String> {
    let b = region[0];
    let t = b >> 2;
    if b & 1 != 0 || (t > 0 && t < 10) {
        return None;
    }
    let tenths = if t == 0 { 25 } else { t };
    Some(format!("{}.{} s{}", tenths / 10, tenths % 10, if b & 2 != 0 { ", restart" } else { "" }))
}

pub fn read(kind: ReadKind, region: &[u8]) -> Option<String> {
    match kind {
        ReadKind::BtName => read_bt_name(region),
        ReadKind::UsbString => read_usb_string(region),
        ReadKind::HomeHold => read_home_hold(region),
    }
}

/// The text for a hold time in tenths and the restart, as the page composes it.
pub fn home_hold_text(tenths: u32, restart: bool) -> String {
    format!("{}.{} s{}", tenths / 10, tenths % 10, if restart { ", restart" } else { "" })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn home_hold_bits() {
        assert_eq!(home_hold_byte("2.5 s"), Ok(0));
        assert_eq!(home_hold_byte("6.0 s, restart"), Ok(60 << 2 | 2));
        assert_eq!(home_hold_byte("2.5 s, restart"), Ok(2));
        assert_eq!(home_hold_byte("1.0 s"), Ok(10 << 2));
        assert_eq!(home_hold_byte("6.3 s"), Ok(63 << 2));
        for bad in ["0.9 s", "6.4 s", "6 s", "6.0", "6.0 s restart", "", "6.0 s, restart, x"] {
            assert!(home_hold_byte(bad).is_err(), "{bad}");
        }
        for t in ["2.5 s", "6.0 s", "4.0 s, restart", "1.0 s", "6.3 s, restart"] {
            assert_eq!(read_home_hold(&[home_hold_byte(t).unwrap()]).as_deref(), Some(t));
        }
        assert_eq!(read_home_hold(&[1]), None);
        assert_eq!(read_home_hold(&[5 << 2]), None);
    }

    #[test]
    fn names_round_trip() {
        let n = "Steam's 2C";
        assert_eq!(read_bt_name(&encode(TextKind::BtName, n, 27).unwrap()).as_deref(), Some(n));
        assert_eq!(read_usb_string(&encode(TextKind::UsbString, n, 0x4E).unwrap()).as_deref(), Some(n));
        assert!(!valid_name(" x", 27, false) && !valid_name("", 27, false) && valid_name("A b", 3, false));
    }

    #[test]
    fn names_beyond_ascii_are_utf8_over_bluetooth_and_utf16_by_cable() {
        let n = "Jürgen’s 2C"; // ü 2 bytes, ’ 3 bytes: 11 characters, 14 bytes
        assert_eq!(encode(TextKind::BtName, n, 27).unwrap(), [n.as_bytes(), &[0; 13]].concat());
        assert_eq!(encode(TextKind::U32Len, n, 4).unwrap(), 14u32.to_le_bytes());
        assert_eq!(encode(TextKind::ScanName, n, 29).unwrap()[..2], [15, 9]);
        assert_eq!(encode(TextKind::ScanLen, n, 2).unwrap(), [16, 0xA1]);
        assert_eq!(encode(TextKind::UsbString, n, 0x4E).unwrap()[..2], [24, 3]);
        assert_eq!(encode(TextKind::UsbLen, n, 1).unwrap(), [24]);
        assert_eq!(read_bt_name(&encode(TextKind::BtName, n, 27).unwrap()).as_deref(), Some(n));
        assert_eq!(read_usb_string(&encode(TextKind::UsbString, n, 0x4E).unwrap()).as_deref(), Some(n));
        assert!(valid_name(&"ä".repeat(13), 27, true) && !valid_name(&"ä".repeat(14), 27, true));
        assert!(valid_name(&"ä".repeat(27), 27, false) && !valid_name(&"ä".repeat(28), 27, false));
        for bad in ["a\u{85}b", "pad \u{1f3ae}", "tab\there", "\u{a0}x", "x\u{a0}"] {
            assert!(!valid_name(bad, 27, true) && !valid_name(bad, 27, false), "{bad:?}");
        }
        assert_eq!(read_bt_name(&[0xC3, 0x28, 0, 0]), None); // not UTF-8
    }

    #[test]
    fn the_advertised_short_name() {
        assert_eq!(short_name("8BitDo Ultimate 2C (X/S)"), "8BitDo Ultimate"); // as 8BitDo's
        assert_eq!(short_name("Mariah's 2C (X/S)"), "Mariah's 2C");
        assert_eq!(short_name("Sixteen bytes ok"), "Sixteen bytes ok");
        assert_eq!(short_name("Abcdefghijklmnopqrstuvwxyz"), "Abcdefghijklmnop");
        assert_eq!(short_name("Jürgen's 2C (X/S)"), "Jürgen's 2C");
        assert_eq!(short_name("ääääääää ä"), "ääääääää"); // 16 bytes, then a word that doesn't fit
        assert_eq!(short_name("äääääääää"), "ääääääää"); // never half a character
        let rest = [2, 1, 6, 3, 0x19, 0xC4, 3, 5, 2, 0x12, 0x18, 0x0F, 0x18];
        let mut want = vec![16, 8];
        want.extend(b"8BitDo Ultimate");
        want.extend(rest);
        want.resize(32, 0);
        assert_eq!(encode(TextKind::AdvData, "8BitDo Ultimate 2C (SInput)", 32).unwrap(), want);
        assert_eq!(encode(TextKind::AdvLen, "8BitDo Ultimate 2C (SInput)", 2).unwrap(), [30, 0xA1]);
        let whole = encode(TextKind::AdvData, "My Pad", 32).unwrap();
        assert_eq!((&whole[..8], whole[8]), (&[7, 9, b'M', b'y', b' ', b'P', b'a', b'd'][..], 2));
        assert_eq!(encode(TextKind::AdvLen, "My Pad", 2).unwrap(), [21, 0xA1]);
    }

    #[test]
    fn one_name_for_every_slot() {
        assert_eq!(slot_suffix("cable_360"), Some(" (XUSB)"));
        assert_eq!(slot_suffix("bt_xbox"), Some(" (X/S)"));
        assert_eq!(slot_suffix("bt_sinput"), Some(" (SInput)"));
        assert_eq!(slot_suffix("bt_u2"), Some(" (U2)"));
        assert_eq!(name_from_slot("Mariah's 2C (U2)", "bt_u2"), "Mariah's 2C");
        assert_eq!(slot_suffix("dongle_360"), Some(" (2.4G)"));
        assert_eq!(slot_suffix("dongle_dinput"), Some(" (D-input)"));
        assert_eq!(slot_suffix("home_hold"), None);
        assert_eq!(name_for_slot("Mariah's 2C", "cable_360"), Some("Mariah's 2C (XUSB)".to_string()));
        assert_eq!(name_for_slot("  Mariah's 2C ", "bt_xbox"), Some("Mariah's 2C (X/S)".to_string()));
        assert_eq!(name_for_slot("", "bt_xbox"), None);
        assert_eq!(name_for_slot("x", "home_hold"), None);
        assert_eq!(slot_suffix("cable_name"), Some(""));
        assert_eq!(name_for_slot(" Mariah's 2C ", "cable_name"), Some("Mariah's 2C".to_string()));
        assert_eq!(name_for_slot("", "cable_name"), None);
        assert_eq!(name_from_slot("Mariah's 2C", "cable_name"), "Mariah's 2C");
    }

    #[test]
    fn the_preview_shows_every_slot_and_refuses_with_the_slot_and_its_limit() {
        let p = preview("Mariah's 2C");
        let keys: Vec<&str> = p.iter().map(|s| s.key.as_str()).collect();
        assert_eq!(keys, ["bt_xbox", "bt_sinput", "bt_u2", "cable_360", "cable_name", "dongle_360", "dongle_dinput"]);
        let u2 = &p[2];
        assert_eq!(
            (u2.title.as_str(), u2.text.as_str(), u2.max, u2.bytes),
            ("Bluetooth, Ultimate 2 mode", "Mariah's 2C (U2)", 27, true)
        );
        let sinput = &p[1];
        assert_eq!(
            (sinput.text.as_str(), sinput.short.as_deref(), sinput.len, sinput.max, sinput.bytes, sinput.fits),
            ("Mariah's 2C (SInput)", Some("Mariah's 2C"), 20, 27, true, true)
        );
        assert_eq!(
            (p[3].text.as_str(), p[3].max, p[3].bytes, p[3].short.as_deref()),
            ("Mariah's 2C (XUSB)", 38, false, None)
        );
        // by cable without the Xbox 360 identity: the name alone, in the same 38 characters
        assert_eq!((p[4].text.as_str(), p[4].max, p[4].bytes), ("Mariah's 2C", 38, false));
        assert_eq!(p[6].text, "Mariah's 2C (D-input)");
        assert!(check("Mariah's 2C").is_ok());
        // empty: 8BitDo's own strings, or the tweak's
        let d = preview("");
        assert_eq!(d[0].text, "8BitDo Ultimate 2C (X/S)");
        assert_eq!(d[0].short.as_deref(), Some("8BitDo Ultimate"));
        assert_eq!(d[2].text, "8BitDo Ultimate 2C (U2)");
        assert_eq!(d[3].text, "8BitDo Ultimate 2C Wireless Controller");
        assert!(check("").is_ok());
        // the longest that fits: SInput's 27 bytes less " (SInput)"
        assert!(check(&"x".repeat(18)).is_ok());
        let e = check(&"x".repeat(19)).unwrap_err();
        assert!(e.contains("Bluetooth, SInput") && e.contains("28 bytes") && e.contains("27"), "{e}");
        let e = check(&"ü".repeat(10)).unwrap_err(); // 20 bytes + 9
        assert!(e.contains("counts as two"), "{e}");
        assert!(check(&"ü".repeat(9)).is_ok());
        let e = check("pad \u{1f3ae}").unwrap_err();
        assert!(e.contains("\u{1f3ae}"), "{e}");
        assert!(check("tab\there").is_err());
    }

    #[test]
    fn names_chosen_per_mode_are_not_one_name() {
        // as 1.3.1 (or a name chosen for one mode before there was one name) left them: an update keeps them
        let held = |pairs: &[(&str, &str)]| {
            pairs.iter().map(|(k, v)| (k.to_string(), Some(v.to_string()))).collect::<BTreeMap<_, _>>()
        };
        assert!(names_per_mode(&held(&[("bt_xbox", "Couch"), ("cable_360", "Desk (XUSB)")])));
        assert!(names_per_mode(&held(&[("bt_xbox", "Mariah's 2C")])), "no ending: chosen for that mode");
        assert!(names_per_mode(&held(&[("bt_sinput", "A (SInput)"), ("cable_name", "B")])));
        // one name with each mode's ending, or none chosen: not per mode
        assert!(!names_per_mode(&held(&[("bt_sinput", "Louis's 2C (SInput)"), ("cable_name", "Louis's 2C")])));
        assert!(!names_per_mode(&held(&[
            ("bt_sinput", "8BitDo Ultimate 2C (SInput)"),
            ("cable_360", "Louis's 2C (XUSB)")
        ])));
        assert!(!names_per_mode(&held(&[("cable_name", "Desk pad")])));
        assert!(!names_per_mode(&held(&[("bt_xbox", "8BitDo Ultimate 2C (X/S)"), ("home_hold", "6.0 s")])));
        assert!(!names_per_mode(&BTreeMap::new()));
    }

    #[test]
    fn the_name_back_from_a_slot() {
        assert_eq!(name_from_slot("Louis's 2C (SInput)", "bt_sinput"), "Louis's 2C");
        assert_eq!(name_from_slot("Louis's 2C (XUSB)", "cable_360"), "Louis's 2C");
        assert_eq!(name_from_slot("Mariah's 2C", "bt_xbox"), "Mariah's 2C"); // a name from before, without the suffix
        assert_eq!(name_from_slot("My Pad (X/S)", "bt_sinput"), "My Pad (X/S)");
        let held = |pairs: &[(&str, &str)]| {
            pairs.iter().map(|(k, v)| (k.to_string(), Some(v.to_string()))).collect::<BTreeMap<_, _>>()
        };
        assert_eq!(
            name_held(&held(&[("bt_sinput", "8BitDo Ultimate 2C (SInput)"), ("cable_360", "Louis's 2C (XUSB)")]))
                .as_deref(),
            Some("Louis's 2C")
        );
        assert_eq!(
            name_held(&held(&[("bt_xbox", "Mariah's 2C"), ("cable_360", "8BitDo Ultimate 2C Wireless Controller")]))
                .as_deref(),
            Some("Mariah's 2C")
        );
        assert_eq!(name_held(&held(&[("bt_xbox", "8BitDo Ultimate 2C (X/S)"), ("home_hold", "6.0 s")])), None);
        assert_eq!(
            name_held(&held(&[
                ("dongle_360", "8BitDo Ultimate 2C Wireless Controller"),
                ("dongle_dinput", "Louis's 2C (D-input)")
            ]))
            .as_deref(),
            Some("Louis's 2C")
        );
    }
}
