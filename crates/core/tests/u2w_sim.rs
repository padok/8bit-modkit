// SPDX-License-Identifier: GPL-3.0-or-later
//! The Ultimate 2 Wireless's flows against a simulated controller in update mode, with a synthetic stock (no 8BitDo
//! bytes), and the mix-ups that must never write: every pair of the 2C, its dongle, the Ultimate 2 Wireless, its adapter,
//! the Ultimate 2 Bluetooth and an unknown device.
use modkit_core::model::{self, BootDevice};
use modkit_core::ops::{self, Mode, OpError};
use modkit_core::proto::Link;
use modkit_core::u2w::{
    region, Pick, State, APP_END, APP_START, IMAGE_SIZE, METADATA, REGION_END, REGION_SIZE, SECTOR,
};
use modkit_core::u2w_ops::{self, INTERRUPTED, NEED_BACKUP, RISCV_DIFFERS, UNKNOWN_BOOTLOADER};
use std::collections::{BTreeMap, VecDeque};

mod common;
use common::{rnd, u2w_image, u2w_synthetic};

const FLASH: usize = 0x80000;

/// The bootloader of a device in update mode (2dc8:3208): the 0x05 frames, with the identity it was given. It panics on
/// any erase or write outside the U2W's region, and on any command other than identity, read, erase, write and restart
/// (command 196 never answers on the real one).
struct Sim {
    flash: Vec<u8>,
    identity: Option<u16>,
    queue: VecDeque<Vec<u8>>,
    clock: f64,
    /// (cmd, addr, len) of every erase and write
    log: Vec<(u8, u32, u32)>,
    /// stop answering after this many writes (an unplugged cable)
    die_after_writes: Option<usize>,
    /// a write here is acknowledged but not kept
    lost: Option<u32>,
    /// erase this sector, then stop answering (unplugged right after the erase)
    die_after_erasing: Option<u32>,
    dead: bool,
    restarted: bool,
    /// whether writes outside the U2W's region panic (off for the 2C-protocol tests, which panic their own way)
    guard: bool,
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

fn u32le(b: &[u8]) -> u32 {
    u32::from_le_bytes([b[0], b[1], b[2], b[3]])
}

impl Sim {
    fn writes(&self) -> usize {
        self.log.len()
    }
    fn region(&self) -> Vec<u8> {
        self.flash[APP_START as usize..REGION_END as usize].to_vec()
    }
}

impl Link for Sim {
    async fn send(&mut self, r: &[u8]) -> bool {
        assert_eq!(r.len(), 64);
        let cmd = u16::from_le_bytes([r[1], r[2]]);
        let len = u16::from_le_bytes([r[5], r[6]]) as usize;
        let param = u32le(&r[9..13]);
        let addr = u32le(&r[13..17]);
        assert!(matches!(cmd, 3 | 4 | 5 | 7 | 8), "command {cmd} sent");
        if self.dead {
            return true;
        }
        if matches!(cmd, 3 | 4) {
            let end = addr + if cmd == 4 { param } else { len as u32 };
            if self.guard {
                assert!(
                    addr >= APP_START && end <= REGION_END,
                    "erase/write at {addr:#x}..{end:#x} outside the region"
                );
            }
            let n = self.log.iter().filter(|e| e.0 == 3).count();
            if self.die_after_writes.is_some_and(|k| cmd == 3 && n >= k) {
                return true;
            }
            self.log.push((cmd as u8, addr, end - addr));
        }
        match cmd {
            5 => {
                let d = self.flash[addr as usize..addr as usize + param as usize].to_vec();
                self.queue.push_back(reply(5, addr, len as u16, &d));
            }
            4 => {
                self.flash[addr as usize..(addr + param) as usize].fill(0xFF);
                if self.die_after_erasing == Some(addr) {
                    self.dead = true;
                    return true;
                }
                self.queue.push_back(reply(4, addr, 0, &[]));
            }
            3 => {
                if self.lost != Some(addr) {
                    for (i, b) in r[17..17 + len].iter().enumerate() {
                        self.flash[addr as usize + i] &= b;
                    }
                }
                self.queue.push_back(reply(3, addr, 0, &[]));
            }
            8 => {
                if let Some(id) = self.identity {
                    self.queue.push_back(reply(8, 0, 2, &id.to_le_bytes()));
                }
            }
            7 => self.restarted = true,
            _ => unreachable!(),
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

/// A U2W in update mode: bootloader, the region with `img`, the update record erased, pairing records and the pack's
/// settings sectors holding data.
fn u2w(boot: &[u8], img: &[u8]) -> Sim {
    let mut s = 0x5eed;
    let mut f = vec![0xFFu8; FLASH];
    f[..0x5000].copy_from_slice(boot);
    f[APP_START as usize..REGION_END as usize].copy_from_slice(&region(img, &[]));
    for a in [0x2b000usize, 0x2c000, 0x6e000, 0x70000, 0x72000, 0x74000, 0x76000, 0x77000] {
        f[a..a + 256].copy_from_slice(&rnd(&mut s, 256));
    }
    Sim {
        flash: f,
        identity: Some(0x6012),
        queue: VecDeque::new(),
        clock: 0.0,
        log: vec![],
        die_after_writes: None,
        lost: None,
        die_after_erasing: None,
        dead: false,
        restarted: false,
        guard: true,
    }
}

fn quiet() -> impl FnMut(&str, usize, usize) {
    |_, _, _| {}
}

fn run<T>(f: impl std::future::Future<Output = T>) -> T {
    pollster::block_on(f)
}

fn steam() -> Pick {
    Pick::new("steam_bt", &[])
}

#[test]
fn backup_is_the_region_read_twice() {
    let (_, img, boot) = u2w_synthetic(1);
    let mut d = u2w(&boot, &img);
    let b = run(u2w_ops::backup(&mut d, &mut quiet())).unwrap();
    assert_eq!(b.len(), REGION_SIZE);
    assert_eq!(b, d.region());
    assert_eq!(d.writes(), 0);
}

#[test]
fn install_writes_only_what_changes_header_last_and_reads_it_back() {
    let (cat, img, boot) = u2w_synthetic(2);
    let mut d = u2w(&boot, &img);
    let before = d.flash.clone();
    let b = run(u2w_ops::backup(&mut d, &mut quiet())).unwrap();
    let plan = run(u2w_ops::plan_install(&mut d, &cat, &img, &steam(), &b, &mut quiet())).unwrap();
    // one byte (and the main code's checksums) change: the sector of the byte, the checksums' sector, the header's
    assert!(plan.sectors.len() <= 3, "{:x?}", plan.sectors);
    assert_eq!(plan.sectors.last(), Some(&APP_START), "the header sector goes last");
    let mut wrote = false;
    run(u2w_ops::apply(&mut d, &cat, &plan, &mut quiet(), &mut wrote)).unwrap();
    assert!(wrote && d.restarted);
    assert_eq!(d.region(), plan.target);
    assert_eq!(cat.what(&d.region()), State::Other(110), "a synthetic build isn't in the catalog's list");
    // the first erase is the header's, the last write is in it
    assert_eq!(d.log.first().map(|e| (e.0, e.1)), Some((4, APP_START)));
    let last = d.log.iter().rev().find(|e| e.0 == 3).unwrap();
    assert!(last.1 < APP_START + 0x1000, "the last write is in the header sector");
    // nothing outside the region changed: bootloader, update record, pairing, the pack's settings
    for (a, (x, y)) in before.iter().zip(&d.flash).enumerate() {
        if x != y {
            assert!((APP_START as usize..REGION_END as usize).contains(&a), "{a:#x} changed");
        }
    }
}

#[test]
fn the_pack_writes_its_tail_and_never_the_coprocessor_part() {
    let (cat, img, boot) = u2w_synthetic(3);
    let mut d = u2w(&boot, &img);
    let b = run(u2w_ops::backup(&mut d, &mut quiet())).unwrap();
    for pick in [
        Pick::new("pack", &[]),
        Pick::new("pack", &[("xbox", "elite"), ("ring", "25")]),
        Pick::new("pack", &[("xbox", "elite-legacy"), ("ring", "stock")]),
    ] {
        let mut d = u2w(&boot, &img);
        let plan = run(u2w_ops::plan_install(&mut d, &cat, &img, &pick, &b, &mut quiet())).unwrap();
        let riscv = cat.riscv_sectors();
        assert!(plan.sectors.iter().all(|a| !riscv.contains(a)));
        let mut wrote = false;
        run(u2w_ops::apply(&mut d, &cat, &plan, &mut quiet(), &mut wrote)).unwrap();
        assert_eq!(d.region(), plan.target);
        assert!(d.log.iter().all(|e| !riscv.contains(&(e.1 & !0xFFF))), "a co-processor sector was erased or written");
        let r = d.region();
        let (rs, re) = cat.stock.riscv;
        assert_eq!(r[rs..re], region(&img, &[])[rs..re]);
        if pick.choices.get("ring").map(String::as_str) != Some("stock") {
            assert!(r[(APP_END - APP_START) as usize..].iter().any(|&b| b != 0xFF), "the pack's code after the image");
        }
    }
}

#[test]
fn an_install_needs_a_backup_of_the_controller_as_it_is() {
    let (cat, img, boot) = u2w_synthetic(4);
    let mut d = u2w(&boot, &img);
    let mut b = run(u2w_ops::backup(&mut d, &mut quiet())).unwrap();
    b[0x100] ^= 1;
    let e = run(u2w_ops::plan_install(&mut d, &cat, &img, &steam(), &b, &mut quiet())).unwrap_err();
    assert_eq!(e.0, NEED_BACKUP);
    assert_eq!(d.writes(), 0);
}

#[test]
fn the_wrong_stock_is_refused() {
    let (cat, img, boot) = u2w_synthetic(5);
    let mut d = u2w(&boot, &img);
    let b = run(u2w_ops::backup(&mut d, &mut quiet())).unwrap();
    let other = u2w_image(110, 99);
    assert!(run(u2w_ops::plan_install(&mut d, &cat, &other, &steam(), &b, &mut quiet())).is_err());
    assert!(run(u2w_ops::plan_install(&mut d, &cat, &img[..0x12400], &steam(), &b, &mut quiet())).is_err());
    assert_eq!(d.writes(), 0);
}

fn metadata(pending: u32) -> Vec<u8> {
    let mut m = vec![0u8; 0x34];
    m[0x18..0x1C].copy_from_slice(&pending.to_le_bytes());
    let crc = modkit_core::u2w::crc16_modbus(&m[..0x30]);
    m[0x30..0x32].copy_from_slice(&crc.to_le_bytes());
    m
}

#[test]
fn a_pending_or_damaged_update_record_stops_every_write() {
    let (cat, img, boot) = u2w_synthetic(6);
    for (m, ok) in [(metadata(0), true), (metadata(0xAEB1_4D6C), false), (vec![0u8; 0x34], false)] {
        let mut d = u2w(&boot, &img);
        d.flash[METADATA as usize..METADATA as usize + 0x34].copy_from_slice(&m);
        let b = run(u2w_ops::backup(&mut d, &mut quiet())).unwrap();
        let r = run(u2w_ops::plan_install(&mut d, &cat, &img, &steam(), &b, &mut quiet()));
        assert_eq!(r.is_ok(), ok, "{r:?}");
        assert!(run(u2w_ops::plan_restore(&mut d, &cat, &img, &mut quiet())).is_ok() == ok);
        assert_eq!(d.writes(), 0);
    }
}

#[test]
fn the_bootloader_check_reads_only_and_names_its_hash() {
    let (cat, img, boot) = u2w_synthetic(17);
    let mut d = u2w(&boot, &img);
    let (sha, known) = run(u2w_ops::bootloader(&mut d, &cat)).unwrap();
    assert_eq!(sha, modkit_core::u2w::sha256_hex(&boot[..APP_START as usize]));
    assert!(known);
    let mut other = boot.clone();
    other[0x100] ^= 1;
    let mut d2 = u2w(&other, &img);
    let (sha2, known2) = run(u2w_ops::bootloader(&mut d2, &cat)).unwrap();
    assert!(!known2 && sha2 != sha);
    assert_eq!(d.writes() + d2.writes(), 0);
    let mut c = u2w(&boot, &img);
    c.identity = Some(0x301B);
    assert!(run(u2w_ops::bootloader(&mut c, &cat)).is_err());
}

#[test]
fn an_unknown_bootloader_stops_every_write() {
    let (cat, img, boot) = u2w_synthetic(7);
    let mut other = boot.clone();
    other[0x3000] ^= 0x55;
    let mut d = u2w(&other, &img);
    let b = run(u2w_ops::backup(&mut d, &mut quiet())).unwrap();
    let e = run(u2w_ops::plan_install(&mut d, &cat, &img, &steam(), &b, &mut quiet())).unwrap_err();
    assert_eq!(e.0, UNKNOWN_BOOTLOADER);
    assert_eq!(run(u2w_ops::plan_restore(&mut d, &cat, &b, &mut quiet())).unwrap_err().0, UNKNOWN_BOOTLOADER);
    assert_eq!(d.writes(), 0);
}

#[test]
fn firmware_before_1_10_gets_the_updater_text_and_nothing_is_written() {
    let (cat, img, boot) = u2w_synthetic(8);
    let old = u2w_image(109, 8);
    let mut d = u2w(&boot, &old);
    let b = run(u2w_ops::backup(&mut d, &mut quiet())).unwrap();
    assert_eq!(cat.what(&b), State::Older(109));
    let e = run(u2w_ops::plan_install(&mut d, &cat, &img, &steam(), &b, &mut quiet())).unwrap_err();
    assert!(e.0.contains("1.09") && e.0.contains("8BitDo's own updater"), "{e}");
    // a 1.09 file is refused too, with the same text
    let dat = common::u2w_dat(&old, 109, 0x6012);
    assert!(cat.stock_from_dat(&dat).unwrap_err().contains("8BitDo's own updater"));
    assert_eq!(d.writes(), 0);
}

#[test]
fn a_coprocessor_part_other_than_stock_stops_every_write() {
    let (cat, img, boot) = u2w_synthetic(9);
    let mut cur = img.clone();
    let (rs, re) = cat.stock.riscv;
    // another co-processor firmware with a valid sum: the bootloader would flash it, this app never does
    cur[rs + 0x100] ^= 1;
    cur[rs + 0x101] ^= 1;
    let m = re - rs - 4;
    let sum = cur[rs..rs + m].iter().fold(0u32, |a, &b| a.wrapping_add(b as u32));
    cur[rs + m..re].copy_from_slice(&sum.to_le_bytes());
    let mut d = u2w(&boot, &cur);
    let b = run(u2w_ops::backup(&mut d, &mut quiet())).unwrap();
    let e = run(u2w_ops::plan_install(&mut d, &cat, &img, &steam(), &b, &mut quiet())).unwrap_err();
    assert_eq!(e.0, RISCV_DIFFERS);
    // restoring that backup isn't possible either: it would need the co-processor part written
    assert!(run(u2w_ops::plan_restore(&mut d, &cat, &b, &mut quiet())).is_err());
    assert_eq!(d.writes(), 0);
}

#[test]
fn an_interrupted_write_leaves_update_mode_and_restore_brings_it_back() {
    let (cat, img, boot) = u2w_synthetic(10);
    let mut d = u2w(&boot, &img);
    let b = run(u2w_ops::backup(&mut d, &mut quiet())).unwrap();
    let plan = run(u2w_ops::plan_install(&mut d, &cat, &img, &Pick::new("pack", &[]), &b, &mut quiet())).unwrap();
    d.die_after_writes = Some(40);
    let mut wrote = false;
    let e = run(u2w_ops::apply(&mut d, &cat, &plan, &mut quiet(), &mut wrote)).unwrap_err();
    assert!(wrote && e.0.ends_with(INTERRUPTED), "{e}");
    assert!(!d.restarted);
    // the header sector is blank: the bootloader won't start the firmware, so it stays in update mode
    assert!(d.flash[APP_START as usize..APP_START as usize + 0x1000].iter().all(|&b| b == 0xFF));
    assert!(matches!(cat.what(&d.region()), State::Broken(_)));
    // plugged back in (LB + RB): restore the backup
    d.die_after_writes = None;
    let r = run(u2w_ops::plan_restore(&mut d, &cat, &b, &mut quiet())).unwrap();
    run(u2w_ops::apply(&mut d, &cat, &r, &mut quiet(), &mut wrote)).unwrap();
    assert_eq!(d.region(), b);
    assert_eq!(cat.what(&d.region()), State::Stock);
}

/// The co-processor part's first and last sectors also hold what an install changes (the checksums before it, the pack's
/// tail after it). A write cut off right after erasing one of them must still be restorable.
#[test]
fn a_write_cut_off_in_a_sector_shared_with_the_coprocessor_part_can_be_restored() {
    let (cat, img, boot) = u2w_synthetic(13);
    let riscv = cat.riscv_sectors();
    let shared = [riscv.start - SECTOR, riscv.end];
    for &at in &shared {
        let mut d = u2w(&boot, &img);
        let b = run(u2w_ops::backup(&mut d, &mut quiet())).unwrap();
        let plan = run(u2w_ops::plan_install(&mut d, &cat, &img, &Pick::new("pack", &[]), &b, &mut quiet())).unwrap();
        assert!(plan.sectors.contains(&at), "the pack writes {at:#x}");
        d.die_after_erasing = Some(at);
        let mut wrote = false;
        let e = run(u2w_ops::apply(&mut d, &cat, &plan, &mut quiet(), &mut wrote)).unwrap_err();
        assert!(wrote && e.0.ends_with(INTERRUPTED), "{e}");
        assert!(!cat.riscv_is_stock(&d.region()), "{at:#x}: part of the co-processor part is erased");
        // plugged back in with LB + RB
        d.dead = false;
        d.die_after_erasing = None;
        let r = run(u2w_ops::plan_restore(&mut d, &cat, &b, &mut quiet())).unwrap_or_else(|e| panic!("{at:#x}: {e}"));
        run(u2w_ops::apply(&mut d, &cat, &r, &mut quiet(), &mut wrote)).unwrap();
        assert_eq!(d.region(), b, "{at:#x}");
        // and an install from there is refused until it is (the backup must be what's on it)
    }
    // an install on a controller cut off like that is refused: Restore comes first
    let mut d = u2w(&boot, &img);
    let b = run(u2w_ops::backup(&mut d, &mut quiet())).unwrap();
    let plan = run(u2w_ops::plan_install(&mut d, &cat, &img, &Pick::new("pack", &[]), &b, &mut quiet())).unwrap();
    d.die_after_erasing = Some(shared[0]);
    let mut wrote = false;
    assert!(run(u2w_ops::apply(&mut d, &cat, &plan, &mut quiet(), &mut wrote)).is_err());
    d.dead = false;
    let now = d.region();
    assert!(run(u2w_ops::plan_install(&mut d, &cat, &img, &steam(), &now, &mut quiet())).is_err());
}

#[test]
fn a_write_that_doesnt_read_back_is_reported_as_interrupted() {
    let (cat, img, boot) = u2w_synthetic(11);
    let mut d = u2w(&boot, &img);
    let b = run(u2w_ops::backup(&mut d, &mut quiet())).unwrap();
    let plan = run(u2w_ops::plan_install(&mut d, &cat, &img, &Pick::new("pack", &[]), &b, &mut quiet())).unwrap();
    d.lost = Some(plan.sectors[0] + 0x40);
    let mut wrote = false;
    let e = run(u2w_ops::apply(&mut d, &cat, &plan, &mut quiet(), &mut wrote)).unwrap_err();
    assert!(e.0.contains("read back") && e.0.ends_with(INTERRUPTED), "{e}");
}

#[test]
fn restore_from_8bitdos_file_and_refusals_of_what_isnt_a_u2w_backup() {
    let (cat, img, boot) = u2w_synthetic(12);
    let mut d = u2w(&boot, &img);
    let b = run(u2w_ops::backup(&mut d, &mut quiet())).unwrap();
    let plan = run(u2w_ops::plan_install(&mut d, &cat, &img, &Pick::new("pack", &[]), &b, &mut quiet())).unwrap();
    let mut wrote = false;
    run(u2w_ops::apply(&mut d, &cat, &plan, &mut quiet(), &mut wrote)).unwrap();
    // 8BitDo's 1.10 from its file
    let dat = common::u2w_dat(&img, 110, 0x6012);
    let stock = cat.stock_from_dat(&dat).unwrap();
    let r = run(u2w_ops::plan_restore(&mut d, &cat, &stock, &mut quiet())).unwrap();
    run(u2w_ops::apply(&mut d, &cat, &r, &mut quiet(), &mut wrote)).unwrap();
    assert_eq!(d.region(), b);
    let n = d.writes();
    // a 2C backup or bank, a partial backup, a broken one, one of another model
    for bad in [vec![0u8; 0x80000], vec![0u8; 0x12400], b[..REGION_SIZE - 0x1000].to_vec()] {
        assert!(run(u2w_ops::plan_restore(&mut d, &cat, &bad, &mut quiet())).is_err());
    }
    let mut broken = b.clone();
    broken[0x2000] ^= 1;
    assert!(run(u2w_ops::plan_restore(&mut d, &cat, &broken, &mut quiet())).unwrap_err().0.contains("checksum"));
    let mut other = b.clone();
    other[0x1C] = 0x13; // 0x6013, the adapter's
    assert!(run(u2w_ops::plan_restore(&mut d, &cat, &other, &mut quiet())).is_err());
    let mut header_only = vec![0xFFu8; REGION_SIZE];
    header_only[..0x1000].copy_from_slice(&b[..0x1000]);
    assert!(run(u2w_ops::plan_restore(&mut d, &cat, &header_only, &mut quiet())).is_err());
    assert_eq!(d.writes(), n);
}

#[test]
fn a_plan_is_written_only_to_the_controller_it_was_made_on() {
    let (cat, img, boot) = u2w_synthetic(13);
    let mut d = u2w(&boot, &img);
    let b = run(u2w_ops::backup(&mut d, &mut quiet())).unwrap();
    let plan = run(u2w_ops::plan_install(&mut d, &cat, &img, &steam(), &b, &mut quiet())).unwrap();
    // another U2W (other firmware) plugged in before writing
    let mut e = u2w(&boot, &u2w_image(110, 77));
    let mut wrote = false;
    let err = run(u2w_ops::apply(&mut e, &cat, &plan, &mut quiet(), &mut wrote)).unwrap_err();
    assert!(err.0.contains("changed since the plan"), "{err}");
    assert!(!wrote && e.writes() == 0);
    // a tampered plan: a sector outside the region, or the header not last
    let mut p = plan.clone();
    p.sectors.insert(0, 0x4000);
    assert!(run(u2w_ops::apply(&mut d, &cat, &p, &mut quiet(), &mut wrote)).is_err());
    let mut p = plan.clone();
    p.sectors.push(0x6000);
    assert!(run(u2w_ops::apply(&mut d, &cat, &p, &mut quiet(), &mut wrote)).is_err());
    let mut p = plan.clone();
    p.sectors.insert(0, cat.riscv_sectors().start);
    assert!(run(u2w_ops::apply(&mut d, &cat, &p, &mut quiet(), &mut wrote)).is_err());
    assert_eq!(d.writes(), 0);
}

// ---- mix-ups: every device that shares 2dc8:3208, against every write path ----

/// What each device's bootloader answers to the identity command.
const DEVICES: [(&str, Option<u16>); 8] = [
    ("Ultimate 2C", Some(0x301B)),
    ("2C dongle", Some(0x301C)),
    ("Ultimate 2 Wireless", Some(0x6012)),
    ("Ultimate 2 adapter", Some(0x6013)),
    ("Ultimate 2 Bluetooth (Switch)", Some(0x6011)),
    ("Ultimate 2 Bluetooth", Some(0x600F)),
    ("unknown", Some(0x1234)),
    ("no answer", None),
];

#[test]
fn the_identity_names_the_device_and_refuses_the_others() {
    for (name, id) in DEVICES {
        let r = model::boot_device(id);
        match id {
            None | Some(0x301B) => assert_eq!(r, Ok(BootDevice::U2c), "{name}"),
            Some(0x301C) => assert_eq!(r, Ok(BootDevice::U2cDongle), "{name}"),
            Some(0x6012) => assert_eq!(r, Ok(BootDevice::U2w), "{name}"),
            _ => assert!(r.is_err(), "{name}"),
        }
    }
    let adapter = model::boot_device(Some(0x6013)).unwrap_err();
    assert!(adapter.contains("adapter"), "{adapter}");
}

#[test]
fn no_u2w_write_reaches_any_other_device() {
    let (cat, img, boot) = u2w_synthetic(14);
    let mut d = u2w(&boot, &img);
    let b = run(u2w_ops::backup(&mut d, &mut quiet())).unwrap();
    let plan = run(u2w_ops::plan_install(&mut d, &cat, &img, &steam(), &b, &mut quiet())).unwrap();
    for (name, id) in DEVICES.iter().filter(|d| d.1 != Some(0x6012)) {
        let mut x = u2w(&boot, &img);
        x.identity = *id;
        let mut wrote = false;
        let e: Vec<Result<(), OpError>> = vec![
            run(u2w_ops::backup(&mut x, &mut quiet())).map(|_| ()),
            run(u2w_ops::read_firmware(&mut x, &cat, &mut quiet())).map(|_| ()),
            run(u2w_ops::plan_install(&mut x, &cat, &img, &steam(), &b, &mut quiet())).map(|_| ()),
            run(u2w_ops::plan_restore(&mut x, &cat, &b, &mut quiet())).map(|_| ()),
            run(u2w_ops::apply(&mut x, &cat, &plan, &mut quiet(), &mut wrote)),
        ];
        assert!(e.iter().all(|r| r.is_err()), "{name}: {e:?}");
        assert!(!wrote && x.writes() == 0, "{name}");
    }
}

/// The 2C's flows on a U2W in update mode (and the other non-2C devices): refused before any write, including a 2C plan
/// made by cable and written after the page reconnected to whatever was in update mode.
#[test]
fn no_2c_write_reaches_a_u2w_or_any_other_device() {
    let lay = &modkit_core::u2c().layout;
    let (_, img, boot) = u2w_synthetic(15);
    let mut image = vec![0xFFu8; lay.FLASH_SIZE as usize];
    image[lay.BASE as usize..lay.BASE as usize + 0x100].fill(0x11);
    let plan = ops::Plan {
        image,
        bank_a: true,
        other_sectors: vec![],
        diff_bytes: 0x100,
        summary: String::new(),
        names: BTreeMap::new(),
    };
    for (name, id) in DEVICES.iter().filter(|d| !matches!(d.1, Some(0x301B) | None)) {
        let mut x = u2w(&boot, &img);
        x.identity = *id;
        x.guard = false;
        let mut wrote = false;
        assert!(run(ops::backup(&mut x, lay, Mode::Boot, &mut quiet())).is_err(), "{name}: 2C backup");
        let r = run(ops::apply(&mut x, lay, &plan, &mut quiet(), &mut wrote));
        assert!(r.is_err(), "{name}: a 2C plan was written");
        assert!(!wrote && x.writes() == 0, "{name}: {:x?}", &x.log[..x.log.len().min(4)]);
    }
}

/// The 2C dongle's write path on a U2W and the others: refused (it asks for 0x301C).
#[test]
fn no_dongle_write_reaches_a_u2w() {
    let cat = modkit_core::u2c_dongle();
    let d = modkit_core::dongle::Dongle::new(cat);
    let (_, img, boot) = u2w_synthetic(16);
    let backup = vec![0x33u8; cat.layout.FLASH as usize];
    let bank = vec![0x22u8; cat.layout.SIZE as usize];
    for (name, id) in DEVICES.iter().filter(|d| d.1 != Some(0x301C)) {
        let mut x = u2w(&boot, &img);
        x.identity = *id;
        x.guard = false;
        let r = run(modkit_core::dongle::write_in_boot(&mut x, &d, &backup, &bank, false, &mut quiet()));
        assert!(r.is_err(), "{name}");
        assert_eq!(x.writes(), 0, "{name}");
    }
}

#[test]
fn the_image_checks_refuse_a_2c_image_a_partial_one_and_another_models() {
    use modkit_core::u2w::check_image;
    let img = u2w_image(110, 17);
    assert!(check_image(&img).is_ok());
    assert!(check_image(&img[..IMAGE_SIZE - 1]).is_err());
    assert!(check_image(&vec![0u8; 0x12400]).is_err(), "a 2C bank A");
    let mut half = img.clone();
    half[0x10000..].fill(0xFF);
    assert!(check_image(&half).is_err(), "an image written half");
    let mut adapter = img.clone();
    adapter[0x1C] = 0x13;
    assert!(check_image(&adapter).unwrap_err().contains("0x6013"));
    let mut sum = img.clone();
    let n = u32le(&img[0x18..]) as usize;
    sum[n] ^= 1;
    assert!(check_image(&sum).is_err(), "the byte sum");
}

#[test]
fn installing_a_name_writes_it_and_restoring_the_backup_takes_it_away() {
    let (cat, img, boot) = u2w_synthetic(8);
    let mut d = u2w(&boot, &img);
    let b = run(u2w_ops::backup(&mut d, &mut quiet())).unwrap();
    let pick = Pick::new("steam_bt", &[]).named("Deck Pad");
    let plan = run(u2w_ops::plan_install(&mut d, &cat, &img, &pick, &b, &mut quiet())).unwrap();
    let mut wrote = false;
    run(u2w_ops::apply(&mut d, &cat, &plan, &mut quiet(), &mut wrote)).unwrap();
    assert!(wrote);
    let now = d.region();
    assert_eq!(cat.names.as_ref().unwrap().read(&now[..modkit_core::u2w::IMAGE_SIZE]).as_deref(), Some("Deck Pad"));
    let plan = run(u2w_ops::plan_restore(&mut d, &cat, &b, &mut quiet())).unwrap();
    run(u2w_ops::apply(&mut d, &cat, &plan, &mut quiet(), &mut wrote)).unwrap();
    assert_eq!(cat.what(&d.region()), State::Stock);
}
