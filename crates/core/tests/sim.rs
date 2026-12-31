// SPDX-License-Identifier: GPL-3.0-or-later
//! The flashing flow against a simulated controller (the toolkit's sim.py): its bootloader and, by cable, the running
//! firmware's update channel, on synthetic stock.
use modkit_core::ops::{self, Mode, RestoreSource, INTERRUPTED, PENDING};
use modkit_core::proto::Link;
use std::collections::{BTreeMap, VecDeque};

mod common;

const FLASH: usize = 0x80000;

struct Sim {
    flash: Vec<u8>,
    boot: bool,
    queue: VecDeque<Vec<u8>>,
    clock: f64,
    /// writes at these addresses are acknowledged but not kept
    lost: Vec<u32>,
    sent: Vec<Vec<u8>>,
    /// what the bootloader answers to cmd 8: 0x301B the controller, 0x301C the dongle
    identity: u16,
    /// unplugged: nothing goes out and nothing answers
    gone: bool,
}

fn rnd(seed: &mut u64, n: usize) -> Vec<u8> {
    (0..n)
        .map(|_| {
            *seed ^= *seed << 13;
            *seed ^= *seed >> 7;
            *seed ^= *seed << 17;
            *seed as u8
        })
        .collect()
}

/// As make_stock's controller_flash: bootloader, bank A, bank B, an update record for 1.09, config.
fn controller_flash(bank_a: &[u8], seed: u64) -> Vec<u8> {
    let mut s = seed;
    let mut f = vec![0xFFu8; FLASH];
    f[0..0x5000].copy_from_slice(&rnd(&mut s, 0x5000));
    f[0x6000..0x6000 + bank_a.len()].copy_from_slice(bank_a);
    f[0x40000..0x40000 + bank_a.len()].copy_from_slice(bank_a);
    f[0x3F000..0x3F034].copy_from_slice(&rnd(&mut s, 0x34));
    f[0x3F00C] = 0x6D;
    f[0x3F018..0x3F01C].fill(0);
    f[0x3F020..0x3F024].fill(0);
    for a in (0x73000..FLASH).step_by(0x1000) {
        f[a..a + 64].copy_from_slice(&rnd(&mut s, 64));
    }
    f
}

impl Sim {
    fn new(flash: Vec<u8>, boot: bool) -> Self {
        Sim {
            flash,
            boot,
            queue: VecDeque::new(),
            clock: 0.0,
            lost: vec![],
            sent: vec![],
            identity: 0x301B,
            gone: false,
        }
    }

    fn reply(cmd: u8, addr: u32, len: u16, data: &[u8]) -> Vec<u8> {
        let mut a = vec![0u8; 64];
        a[1] = 5;
        a[4] = cmd;
        a[6..8].copy_from_slice(&len.to_le_bytes());
        a[14..18].copy_from_slice(&addr.to_le_bytes());
        a[18..18 + data.len()].copy_from_slice(data);
        a
    }
}

fn u32le(b: &[u8]) -> u32 {
    u32::from_le_bytes([b[0], b[1], b[2], b[3]])
}

impl Link for Sim {
    async fn send(&mut self, r: &[u8]) -> bool {
        assert_eq!(r.len(), 64);
        if self.gone {
            return false;
        }
        self.sent.push(r.to_vec());
        if self.boot {
            let cmd = r[1];
            let len = u16::from_le_bytes([r[5], r[6]]) as usize;
            let param = u32le(&r[9..13]);
            let addr = u32le(&r[13..17]);
            match cmd {
                5 => {
                    let d = self.flash[addr as usize..addr as usize + param as usize].to_vec();
                    self.queue.push_back(Sim::reply(5, addr, len as u16, &d));
                }
                4 => {
                    self.flash[addr as usize..(addr + param) as usize].fill(0xFF);
                    self.queue.push_back(Sim::reply(4, addr, 0, &[]));
                }
                3 => {
                    assert!(addr >= 0x6000, "write into the bootloader");
                    if !self.lost.contains(&addr) {
                        for (i, b) in r[17..17 + len].iter().enumerate() {
                            self.flash[addr as usize + i] &= b;
                        }
                    }
                    self.queue.push_back(Sim::reply(3, addr, 0, &[]));
                }
                8 => self.queue.push_back(Sim::reply(8, 0, 2, &self.identity.to_le_bytes())),
                7 => self.boot = false,
                _ => {}
            }
        } else if r[0..3] == [0x81, 0x05, 0x05] {
            let n = u16::from_le_bytes([r[6], r[7]]) as usize;
            let addr = u32le(&r[14..18]);
            let mut a = Sim::reply(5, addr, n as u16, &self.flash[addr as usize..addr as usize + n]);
            a[0] = 0x02;
            self.queue.push_back(a);
        } else if r[0..5] == [0x81, 0x05, 0x00, 0x51, 0x00] {
            self.boot = true;
        }
        true
    }

    async fn recv(&mut self, timeout_ms: u32) -> Option<Vec<u8>> {
        let r = self.queue.pop_front();
        if r.is_none() {
            self.clock += timeout_ms as f64;
        }
        r
    }

    fn now_ms(&self) -> f64 {
        self.clock
    }

    async fn sleep(&mut self, ms: u32) {
        self.clock += ms as f64;
    }
}

fn keys(k: &[&str]) -> Vec<String> {
    k.iter().map(|s| s.to_string()).collect()
}

#[test]
fn backup_install_restore() {
    let (stock, fw) = common::synthetic();
    let lay = &fw.cat.layout;
    let mut sim = Sim::new(controller_flash(&stock, 1), false);
    pollster::block_on(async {
        let p = ops::read_firmware(&mut sim, &fw, Mode::Cable).await.unwrap();
        assert!(p.state.known && p.state.recipes.is_empty() && !p.pending);
        assert_eq!((p.version, p.version_from), (Some(1.09), "update record"));
        assert_eq!(p.ring_level, None, "stock has no Home ring code");
        let backup = ops::backup(&mut sim, lay, Mode::Cable, &mut |_, _, _| {}).await.unwrap();
        assert_eq!(backup, sim.flash);

        modkit_core::proto::app::enter_update_mode(&mut sim).await;
        assert!(sim.boot);
        let p = ops::read_firmware(&mut sim, &fw, Mode::Boot).await.unwrap();
        assert_eq!(p.boot_identity, Some(0x301B));

        let want = keys(&["cable_360", "ring_normal", "ble_interval", "battery_table"]);
        let mut names = BTreeMap::new();
        names.insert("cable_360".to_string(), "Test Pad".to_string());
        let plan = ops::plan_patch(&mut sim, &fw, &backup, &stock, &want, &names, Mode::Boot).await.unwrap();
        assert!(plan.bank_a && plan.diff_bytes > 0, "{}", plan.summary);
        assert!(plan.summary.starts_with("Installing changes "), "{}", plan.summary);
        let mut wrote = false;
        ops::apply(&mut sim, lay, &plan, &mut |_, _, _| {}, &mut wrote).await.unwrap();
        assert!(wrote);
        let st = fw.identify(&sim.flash[0x6000..0x19000]);
        assert!(st.known, "{st:?}");
        let mut got = st.recipes.clone();
        got.sort();
        let mut w = want.clone();
        w.sort();
        assert_eq!(got, w);
        assert_eq!(st.names.get("cable_360").map(String::as_str), Some("Test Pad"));
        // the Home ring starts where the firmware's ring_init puts it: the saved level while it was saved under the
        // level installed (stock's record, 0x73000 + 25), else the installed one
        let saved = 0x73000 + 25;
        for (byte, want_level) in [(0xFF, 0), (0x03, 3), (0x13, 0), (0x09, 0)] {
            sim.flash[saved] = byte;
            let p = ops::read_firmware(&mut sim, &fw, Mode::Boot).await.unwrap();
            assert_eq!(p.ring_level, Some(want_level), "saved byte {byte:#x}");
        }
        let restored = backup[saved];
        sim.flash[saved] = restored;
        // outside the app area nothing moved
        assert_eq!(sim.flash[..0x6000], backup[..0x6000]);
        assert_eq!(sim.flash[0x19000..], backup[0x19000..]);

        // reinstalling without naming it keeps the name the controller holds
        let plan = ops::plan_patch(&mut sim, &fw, &backup, &stock, &want, &BTreeMap::new(), Mode::Boot).await.unwrap();
        assert!(!plan.bank_a, "{}", plan.summary);

        let plan = ops::plan_restore(
            &mut sim,
            &fw,
            &backup,
            RestoreSource::Backup { what: "“controller-x.bin”" },
            false,
            Mode::Boot,
        )
        .await
        .unwrap();
        assert!(plan.summary.contains("the original firmware 1.09"), "{}", plan.summary);
        ops::apply(&mut sim, lay, &plan, &mut |_, _, _| {}, &mut wrote).await.unwrap();
        assert_eq!(sim.flash, backup);
    });
}

#[test]
fn refuses_another_unit_and_pending_updates() {
    let (stock, fw) = common::synthetic();
    let lay = &fw.cat.layout;
    let mut sim = Sim::new(controller_flash(&stock, 1), true);
    let other = controller_flash(&stock, 2);
    pollster::block_on(async {
        let e = ops::plan_patch(&mut sim, &fw, &other, &stock, &[], &BTreeMap::new(), Mode::Boot).await.unwrap_err();
        assert!(e.0.contains("doesn't match the backup"), "{e}");
        let mut moved = sim.flash.clone();
        moved[0x5000..0x6000].copy_from_slice(&sim.flash[0x5000..0x6000]);
        moved[0x76000 + 3] ^= 1;
        let e = ops::plan_patch(&mut sim, &fw, &moved, &stock, &[], &BTreeMap::new(), Mode::Boot).await.unwrap_err();
        assert!(e.0.contains("another controller"), "{e}");
        let backup = sim.flash.clone();
        sim.flash[0x3F018] = 0x6C;
        let e = ops::plan_patch(&mut sim, &fw, &backup, &stock, &[], &BTreeMap::new(), Mode::Boot).await.unwrap_err();
        assert_eq!(e.0, PENDING);
        let _ = lay;
    });
}

#[test]
fn a_lost_write_is_caught_by_the_read_back() {
    let (stock, fw) = common::synthetic();
    let lay = &fw.cat.layout;
    let mut sim = Sim::new(controller_flash(&stock, 1), true);
    let backup = sim.flash.clone();
    pollster::block_on(async {
        let plan = ops::plan_patch(&mut sim, &fw, &backup, &stock, &keys(&["cable_360"]), &BTreeMap::new(), Mode::Boot)
            .await
            .unwrap();
        sim.lost.push(0x6000 + 46 * 10);
        let mut wrote = false;
        let e = ops::apply(&mut sim, lay, &plan, &mut |_, _, _| {}, &mut wrote).await.unwrap_err();
        assert!(wrote && e.0.ends_with(INTERRUPTED), "{e}");
    });
}

/// A synthetic dongle bank A: random code with 8BitDo's bytes at every tweak and name, checked against its own hash.
fn dongle_bank(d: &modkit_core::dongle::DongleCatalog) -> Vec<u8> {
    let mut s = 7u64;
    let base = d.layout.BASE;
    let mut b = rnd(&mut s, d.layout.SIZE as usize);
    for t in &d.tweaks {
        for e in &t.edits {
            b[(e.addr - base) as usize..(e.addr - base) as usize + e.stock.len()].copy_from_slice(&e.stock);
        }
    }
    for n in d.names.values() {
        let mut slot = vec![(2 + 2 * n.stock.len()) as u8, 3];
        for u in n.stock.encode_utf16() {
            slot.extend_from_slice(&u.to_le_bytes());
        }
        slot.resize(n.size as usize, 0);
        b[(n.at - base) as usize..(n.at - base + n.size) as usize].copy_from_slice(&slot);
        b[(n.length_at - base) as usize] = (2 + 2 * n.stock.len()) as u8;
        for e in &n.code {
            b[(e.addr - base) as usize..(e.addr - base) as usize + e.stock.len()].copy_from_slice(&e.stock);
        }
    }
    b
}

/// The dongle catalog with the synthetic bank as its stock: the bytes it doesn't carry (the descriptor) are the bank's
/// random ones, named by their hash as the real catalog names 8BitDo's, so `learn` and the hash checks run here too.
fn dongle_synthetic() -> (modkit_core::dongle::DongleCatalog, Vec<u8>) {
    use modkit_core::firmware::sha256_hex;
    let mut cat = modkit_core::u2c_dongle().clone();
    let bank = dongle_bank(&cat);
    let base = cat.layout.BASE;
    let mut masked = bank.clone();
    for t in &mut cat.tweaks {
        for e in t.edits.iter_mut().filter(|e| e.stock_sha256.is_some()) {
            let at = (e.addr - base) as usize..(e.addr - base) as usize + e.new.len();
            e.stock_sha256 = Some(sha256_hex(&bank[at.clone()]));
            masked[at].fill(0);
        }
    }
    cat.stock_sha256 = sha256_hex(&bank);
    cat.base_sha256 = sha256_hex(&masked);
    (cat, bank)
}

#[test]
fn dongle_tweaks_and_names_round_trip() {
    use modkit_core::dongle::Dongle;
    let (cat, bank) = dongle_synthetic();
    let cat = &cat;
    let d = Dongle::new(cat);
    let st = d.analyse(&bank);
    assert!(st.known && st.tweaks.is_empty(), "{st:?}");
    let all = keys(&["dongle_360", "dongle_dinput"]);
    let none = BTreeMap::new();
    let t = d.target(&bank, &all, &none).unwrap();
    let st = d.analyse(&t);
    assert_eq!(st.tweaks, all);
    assert_eq!(st.names.get("dongle_360"), Some(&Some(cat.names["dongle_360"].stock.clone())));
    assert_eq!(st.names.get("dongle_dinput"), Some(&None));
    let mut named = BTreeMap::new();
    named.insert("dongle_dinput".to_string(), "My Pad (D)".to_string());
    let t2 = d.target(&t, &all, &named).unwrap();
    assert_eq!(d.analyse(&t2).names.get("dongle_dinput"), Some(&Some("My Pad (D)".to_string())));
    // taking dongle_360 off needs the descriptor the catalog doesn't carry: refused until the owner's backup is read
    assert!(d.target(&t2, &[], &none).unwrap_err().0.contains("Nothing was written"));
    let mut d = Dongle::new(cat);
    assert!(!d.learn(&t2), "a bank with the tweak doesn't hold it");
    assert!(d.learn(&bank));
    assert_eq!(d.target(&t2, &[], &none).unwrap(), bank);
    // letters beyond ASCII: one UTF-16 unit each, the length sent counts them
    named.insert("dongle_360".to_string(), "Jürgen’s 2C (2.4G)".to_string());
    let t3 = d.target(&t, &all, &named).unwrap();
    assert_eq!(d.analyse(&t3).names.get("dongle_360"), Some(&Some("Jürgen’s 2C (2.4G)".to_string())));
    let x = &cat.names["dongle_360"];
    assert_eq!(t3[(x.length_at - cat.layout.BASE) as usize], 2 + 2 * 18);
    named.insert("dongle_360".to_string(), "ä".repeat(38));
    assert!(d.target(&t, &all, &named).is_ok());
    named.insert("dongle_360".to_string(), "ä".repeat(39));
    assert!(d.target(&t, &all, &named).unwrap_err().0.contains("must be 1 to 38"));
    named.remove("dongle_360");
    named.insert("dongle_dinput".to_string(), " x".to_string());
    assert!(d.target(&t, &all, &named).unwrap_err().0.contains("must be 1 to"));
    let mut broken = t.clone();
    broken[100] ^= 1;
    assert!(!d.analyse(&broken).known);
}

/// A dongle in update mode: 128 KB of flash, random bootloader and unit data around a synthetic bank A.
fn dongle_sim(cat: &modkit_core::dongle::DongleCatalog, bank: &[u8], seed: u64) -> Sim {
    let lay = &cat.layout;
    let mut s = seed;
    let mut f = rnd(&mut s, lay.FLASH as usize);
    f[lay.BASE as usize..(lay.BASE + lay.SIZE) as usize].copy_from_slice(bank);
    f[lay.RECORD as usize..lay.RECORD as usize + 0x24].fill(0xFF);
    let mut sim = Sim::new(f, true);
    sim.identity = 0x301C;
    sim
}

/// The commands a run sent to the bootloader: (cmd, addr).
fn boot_cmds(sim: &Sim) -> Vec<(u8, u32)> {
    sim.sent.iter().map(|r| (r[1], u32le(&r[13..17]))).collect()
}

#[test]
fn dongle_write_is_header_last_and_checks_before_erasing() {
    use modkit_core::dongle::{self, Dongle, STAGED};
    let (cat, bank) = dongle_synthetic();
    let cat = &cat;
    let lay = &cat.layout;
    let d = Dongle::new(cat);
    let target = d.target(&bank, &keys(&["dongle_360", "dongle_dinput"]), &BTreeMap::new()).unwrap();
    pollster::block_on(async {
        // the write: everything but the 46-byte header first, the header last, then a restart
        let mut sim = dongle_sim(cat, &bank, 3);
        let unit = sim.flash.clone();
        dongle::write_in_boot(&mut sim, &d, &unit, &target, true, &mut |_, _, _| {}).await.unwrap();
        assert_eq!(sim.flash[lay.BASE as usize..(lay.BASE + lay.SIZE) as usize], target[..]);
        assert_eq!(sim.flash[..lay.BASE as usize], unit[..lay.BASE as usize], "the bootloader is never touched");
        assert_eq!(sim.flash[(lay.BASE + lay.SIZE) as usize..], unit[(lay.BASE + lay.SIZE) as usize..], "only bank A");
        let cmds = boot_cmds(&sim);
        let writes: Vec<u32> = cmds.iter().filter(|c| c.0 == 3).map(|c| c.1).collect();
        assert_eq!(writes.last(), Some(&lay.BASE), "the header goes last");
        assert_eq!(writes.iter().filter(|&&a| a == lay.BASE).count(), 1);
        assert_eq!(cmds.iter().filter(|c| c.0 == 4).count(), 1, "one erase");
        assert_eq!(cmds.last().map(|c| c.0), Some(7), "restarted after the read-back");
        assert!(!sim.boot);

        // another dongle's backup: nothing erased; restarted only when this app put it in update mode
        for entered in [true, false] {
            let mut sim = dongle_sim(cat, &bank, 3);
            let mut other = sim.flash.clone();
            other[lay.UNIT[0].0 as usize] ^= 1;
            let e = dongle::write_in_boot(&mut sim, &d, &other, &target, entered, &mut |_, _, _| {}).await.unwrap_err();
            assert!(e.0.contains("doesn't match the backup, so nothing was written"), "{e}");
            let cmds = boot_cmds(&sim);
            assert!(!cmds.iter().any(|c| c.0 == 3 || c.0 == 4), "nothing erased or written");
            assert_eq!(cmds.last().map(|c| c.0) == Some(7), entered);
        }

        // the controller's bootloader: refused, and never restarted by the dongle's flow
        let mut sim = dongle_sim(cat, &bank, 3);
        sim.identity = 0x301B;
        let unit = sim.flash.clone();
        let e = dongle::write_in_boot(&mut sim, &d, &unit, &target, true, &mut |_, _, _| {}).await.unwrap_err();
        assert!(e.0.contains("isn't the dongle"), "{e}");
        assert!(!boot_cmds(&sim).iter().any(|c| matches!(c.0, 3 | 4 | 7)));

        // a staged update in the record: the bootloader would install it over the new bank
        let mut sim = dongle_sim(cat, &bank, 3);
        let r = lay.RECORD as usize;
        sim.flash[r + 0x18..r + 0x1C].copy_from_slice(&0xAEB1_4D6Cu32.to_le_bytes());
        sim.flash[r + 0x20..r + 0x24].copy_from_slice(&0x1000u32.to_le_bytes());
        let unit = sim.flash.clone();
        let e = dongle::write_in_boot(&mut sim, &d, &unit, &target, true, &mut |_, _, _| {}).await.unwrap_err();
        assert_eq!(e.0, STAGED);
        assert!(!boot_cmds(&sim).iter().any(|c| c.0 == 3 || c.0 == 4));

        // a lost chunk: the read-back before the header stops it; the header stays erased, no restart (Restore works)
        let mut sim = dongle_sim(cat, &bank, 3);
        let unit = sim.flash.clone();
        sim.lost.push(lay.BASE + 46 * 20);
        let e = dongle::write_in_boot(&mut sim, &d, &unit, &target, true, &mut |_, _, _| {}).await.unwrap_err();
        assert!(e.0.ends_with(dongle::INTERRUPTED), "{e}");
        assert!(!boot_cmds(&sim).iter().any(|c| c.0 == 3 && c.1 == lay.BASE), "no header after a bad read-back");
        assert!(sim.flash[lay.BASE as usize..lay.BASE as usize + 46].iter().all(|&b| b == 0xFF));
        assert!(sim.boot, "stays in update mode");

        // a bank or backup of the wrong size: nothing sent at all
        let mut sim = dongle_sim(cat, &bank, 3);
        let unit = sim.flash.clone();
        let e = dongle::write_in_boot(&mut sim, &d, &unit, &target[1..], true, &mut |_, _, _| {}).await.unwrap_err();
        assert!(e.0.contains("doesn't have the dongle's size"), "{e}");
        assert!(sim.sent.is_empty());
    });
}

#[test]
fn dongle_idle_checks_and_a_lost_header() {
    use modkit_core::dongle::{self, Dongle, STAGED};
    let (cat, bank) = dongle_synthetic();
    let cat = &cat;
    let lay = &cat.layout;
    let d = Dongle::new(cat);
    pollster::block_on(async {
        // idle dongle (update channel, not yet in update mode): the backup matches, nothing staged: passes, sends no write
        let mut sim = dongle_sim(cat, &bank, 5);
        sim.boot = false;
        let unit = sim.flash.clone();
        dongle::check_idle(&mut sim, &d, &unit).await.unwrap();
        assert!(!sim.boot, "a check doesn't enter update mode");

        // another dongle's backup
        let mut other = unit.clone();
        other[lay.UNIT[0].0 as usize] ^= 1;
        let e = dongle::check_idle(&mut sim, &d, &other).await.unwrap_err();
        assert!(e.0.contains("doesn't match the backup, so nothing was written"), "{e}");

        // a backup of the wrong size
        let e = dongle::check_idle(&mut sim, &d, &unit[1..]).await.unwrap_err();
        assert!(e.0.contains("doesn't have the dongle's size"), "{e}");

        // a staged update
        let r = lay.RECORD as usize;
        sim.flash[r + 0x18..r + 0x1C].copy_from_slice(&0xAEB1_4D6Cu32.to_le_bytes());
        sim.flash[r + 0x20..r + 0x24].copy_from_slice(&0x1000u32.to_le_bytes());
        let unit2 = sim.flash.clone();
        let e = dongle::check_idle(&mut sim, &d, &unit2).await.unwrap_err();
        assert_eq!(e.0, STAGED);

        // the header is the write that is lost: the read-back after it fails; it stays in update mode, header blank
        let target = d.target(&bank, &keys(&["dongle_360"]), &BTreeMap::new()).unwrap();
        let mut sim = dongle_sim(cat, &bank, 5);
        let unit = sim.flash.clone();
        sim.lost.push(lay.BASE);
        let e = dongle::write_in_boot(&mut sim, &d, &unit, &target, true, &mut |_, _, _| {}).await.unwrap_err();
        assert!(e.0.ends_with(dongle::INTERRUPTED), "{e}");
        assert!(sim.boot, "no restart: the bootloader stays, Restore works");
        assert!(sim.flash[lay.BASE as usize..lay.BASE as usize + 46].iter().all(|&b| b == 0xFF), "header blank");
        assert!(!boot_cmds(&sim).iter().any(|c| c.0 == 7));
    });
}

#[test]
fn unplugged_by_cable_says_so_once() {
    // a 2C that stops answering by cable: the message is one sentence ending with "Nothing was written." once,
    // not the read error twice joined (audit modkit-46: "…didn't answer at 0x6000.. Nothing was written.")
    let (stock, fw) = common::synthetic();
    let lay = &fw.cat.layout;
    let mut sim = Sim::new(controller_flash(&stock, 1), false);
    pollster::block_on(async {
        let backup = ops::backup(&mut sim, lay, Mode::Cable, &mut |_, _, _| {}).await.unwrap();
        sim.gone = true;
        let want = keys(&["cable_360", "ring_normal", "ble_interval", "battery_table"]);
        let e =
            ops::plan_patch(&mut sim, &fw, &backup, &stock, &want, &BTreeMap::new(), Mode::Cable).await.unwrap_err().0;
        assert!(!e.contains(".."), "{e}");
        assert_eq!(e.matches("Nothing was written").count(), 1, "{e}");
        let e = ops::read_firmware(&mut sim, &fw, Mode::Cable).await.unwrap_err().0;
        assert!(!e.contains(".."), "{e}");
    });
}
