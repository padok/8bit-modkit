// SPDX-License-Identifier: GPL-3.0-or-later
//! The Ultimate 2 Wireless's operations over a [`Link`] (experimental): identify, back up, install and restore, all in
//! update mode (2dc8:3208, entered by holding LB + RB while plugging the controller in). The frames are the 2C's
//! ([`crate::proto::boot`]); what differs is checked here, as strictly as on the 2C:
//!
//! - nothing is read for a write, and nothing written, before the bootloader has said it is the Ultimate 2 Wireless's
//!   (identity 0x6012); the 2C, its dongle, the Ultimate 2's adapter, the Ultimate 2 Bluetooth and anything unknown are
//!   refused with a plain text, and no write path exists for them here;
//! - a pending staged update, a bootloader none of the tools was checked with, firmware older than 1.10, or a co-processor
//!   part that isn't 1.10's stops every write; the co-processor part is never written (its sectors are never erased);
//! - an install needs a backup of the controller as it is, and the user's own stock 1.10 (by hash);
//! - only 0x5000-0x29000 is ever erased or written, sector by sector, and only sectors that change. The header sector
//!   (0x5000) is erased first and written last, so an interrupted write leaves no valid firmware header and the
//!   bootloader stays in update mode; every written sector is read back;
//! - the controller is restarted with command 7. Command 196 (8BitDo's updater's last step) never answers on this
//!   bootloader (Afterlight0338) and is never sent.

use crate::model::{self, BootDevice};
use crate::ops::{OpError, Progress};
use crate::proto::{boot, Link, ProtocolError};
use crate::u2w::{
    check_image, check_metadata, older_text, region, sha256_hex, Pick, State, U2wCatalog, APP_START, BOOT_END,
    IMAGE_SIZE, METADATA, METADATA_LEN, REGION_END, REGION_SIZE, SECTOR, VERSION,
};

/// Bytes per write, as sibwase's flasher sends them (a sector is 128 of them).
pub const WRITE_CHUNK: usize = 32;

pub const INTERRUPTED: &str = "The write was interrupted, so the controller won't start its firmware until it's finished. It stays in update mode; if it's unplugged, hold LB + RB while you plug it back in. Then use Restore to install your backup or 8BitDo's firmware 1.10 (or 8BitDo's own updater).";
pub const UNKNOWN_BOOTLOADER: &str = "This controller's update mode isn't the one this app was checked with, so nothing was written. Tell us its firmware version; 8BitDo's own updater still works.";
pub const RISCV_DIFFERS: &str = "The co-processor's firmware on this controller isn't 8BitDo's 1.10, and this app never changes it, so nothing was written. Install 1.10 with 8BitDo's own updater first.";
pub const NEED_BACKUP: &str =
    "Back up this controller first: the backup given isn't a copy of what's on it now. Nothing was written.";

fn nothing_written(e: ProtocolError) -> OpError {
    OpError(crate::ops::nothing_written_msg(&e.0))
}

/// Go on only with the Ultimate 2 Wireless's bootloader: its identity is asked, never assumed.
pub async fn check_device<L: Link>(l: &mut L) -> Result<(), OpError> {
    match model::boot_device(boot::identify(l).await) {
        Ok(BootDevice::U2w) => Ok(()),
        Ok(BootDevice::U2c) => Err(OpError("The device in update mode isn't an Ultimate 2 Wireless (it's an Ultimate 2C, or it didn't say what it is), so nothing was written to it.".into())),
        Ok(BootDevice::U2cDongle) => Err(OpError("This is the Ultimate 2C's dongle, not an Ultimate 2 Wireless, so nothing was written to it.".into())),
        Err(t) => Err(OpError(t)),
    }
}

async fn read_region<L: Link>(l: &mut L, label: &str, progress: Progress<'_>) -> Result<Vec<u8>, ProtocolError> {
    boot::read(l, APP_START, REGION_SIZE, &mut |d, t| progress(label, d, t)).await
}

/// What the controller has: its region (the firmware and the rest of its last sector) and what that is.
pub async fn read_firmware<L: Link>(
    l: &mut L,
    cat: &U2wCatalog,
    progress: Progress<'_>,
) -> Result<(State, Vec<u8>), OpError> {
    check_device(l).await?;
    let r = read_region(l, "read", progress).await.map_err(|e| OpError(e.0))?;
    Ok((cat.what(&r), r))
}

/// The bootloader's SHA-256 (0-0x5000, read only) and whether it is one this app writes with. Nothing is written.
pub async fn bootloader<L: Link>(l: &mut L, cat: &U2wCatalog) -> Result<(String, bool), OpError> {
    check_device(l).await?;
    let bl = boot::read(l, 0, BOOT_END as usize, &mut |_, _| {}).await.map_err(nothing_written)?;
    let sha = sha256_hex(&bl);
    let known = cat.bootloader_sha256.contains(&sha);
    Ok((sha, known))
}

/// The backup: the region 0x5000-0x29000, read twice. That is everything this app ever writes, so it restores everything
/// this app can change. The pairing records (0x6e000 and up) and the pack's settings (0x2b000, 0x2c000) aren't in it.
pub async fn backup<L: Link>(l: &mut L, progress: Progress<'_>) -> Result<Vec<u8>, OpError> {
    check_device(l).await?;
    let a = read_region(l, "pass 1", progress).await.map_err(|e| OpError(e.0))?;
    let b = read_region(l, "pass 2", progress).await.map_err(|e| OpError(e.0))?;
    if a != b {
        let n = a.chunks(SECTOR as usize).zip(b.chunks(SECTOR as usize)).filter(|(x, y)| x != y).count();
        return Err(OpError(format!("The two reads of the controller's memory differ in {n} sector(s), so nothing was saved. Try again with another cable.")));
    }
    Ok(a)
}

/// A write, worked out: what goes on the controller and which sectors change.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Plan {
    pub target: Vec<u8>,
    /// The sectors to write (flash addresses), in the order they are written: the header sector last.
    pub sectors: Vec<u32>,
    /// What the controller has now, in the sectors to write, by SHA-256: checked again just before writing.
    pub before_sha256: String,
    pub summary: String,
}

/// The checks every write starts with: the device, the update record, the bootloader, the firmware on it, its
/// co-processor part. Returns what the controller has now.
async fn preflight<L: Link>(
    l: &mut L,
    cat: &U2wCatalog,
    target: &[u8],
    progress: Progress<'_>,
) -> Result<Vec<u8>, OpError> {
    check_device(l).await?;
    cat.check_target(target).map_err(OpError)?;
    let meta = boot::read(l, METADATA, METADATA_LEN, &mut |_, _| {}).await.map_err(nothing_written)?;
    check_metadata(&meta).map_err(OpError)?;
    let bl = boot::read(l, 0, BOOT_END as usize, &mut |d, t| progress("check", d, t)).await.map_err(nothing_written)?;
    if !cat.bootloader_sha256.contains(&sha256_hex(&bl)) {
        return Err(OpError(UNKNOWN_BOOTLOADER.into()));
    }
    let cur = read_region(l, "read", progress).await.map_err(nothing_written)?;
    match cat.what(&cur) {
        State::Older(v) => return Err(OpError(older_text(v))),
        State::Other(v) if v != VERSION => {
            return Err(OpError(format!(
                "This controller has firmware {}.{:02}, which this app doesn't know, so nothing was written.",
                v / 100,
                v % 100
            )))
        }
        _ => {}
    }
    // The co-processor part is never written as such: the sectors wholly inside it must already be the target's (stock
    // 1.10's, see check_target), or a write would leave two co-processor firmwares mixed. Its first and last bytes share
    // a sector with what a tweak changes; those two sectors are written whole from the target, so they may differ here
    // (a write cut off there). An install also wants them stock: see plan_install.
    for s in cat.riscv_sectors().step_by(SECTOR as usize) {
        let o = (s - APP_START) as usize..(s - APP_START + SECTOR) as usize;
        if cur[o.clone()] != target[o] {
            return Err(OpError(RISCV_DIFFERS.into()));
        }
    }
    Ok(cur)
}

fn plan_of(cat: &U2wCatalog, cur: &[u8], target: Vec<u8>, summary: String) -> Result<Plan, OpError> {
    let riscv = cat.riscv_sectors();
    let mut sectors: Vec<u32> = (APP_START..REGION_END)
        .step_by(SECTOR as usize)
        .filter(|&a| {
            let o = (a - APP_START) as usize..(a - APP_START + SECTOR) as usize;
            cur[o.clone()] != target[o]
        })
        .collect();
    if sectors.iter().any(|a| riscv.contains(a)) {
        return Err(OpError(RISCV_DIFFERS.into()));
    }
    // The header sector goes last; it's erased first whenever anything changes (see apply).
    if !sectors.is_empty() {
        if sectors[0] != APP_START {
            sectors.insert(0, APP_START);
        }
        sectors.rotate_left(1);
    }
    let before: Vec<u8> =
        sectors.iter().flat_map(|&a| cur[(a - APP_START) as usize..][..SECTOR as usize].to_vec()).collect();
    Ok(Plan { target, sectors, before_sha256: sha256_hex(&before), summary })
}

/// Plan an install of a tweak: `stock` is the user's own 8BitDo 1.10 image (from a backup or 8BitDo's file, by hash),
/// `backup` the backup of this controller as it is now.
pub async fn plan_install<L: Link>(
    l: &mut L,
    cat: &U2wCatalog,
    stock: &[u8],
    pick: &Pick,
    backup: &[u8],
    progress: Progress<'_>,
) -> Result<Plan, OpError> {
    let target = cat.build(stock, pick).map_err(OpError)?;
    let cur = preflight(l, cat, &target, progress).await?;
    if backup != cur.as_slice() {
        return Err(OpError(NEED_BACKUP.into()));
    }
    if let State::Broken(_) = cat.what(&cur) {
        return Err(OpError("The firmware on the controller is incomplete or damaged. Use Restore first (your backup or 8BitDo's firmware 1.10).".into()));
    }
    if !cat.riscv_is_stock(&cur) {
        return Err(OpError(RISCV_DIFFERS.into()));
    }
    plan_of(
        cat,
        &cur,
        target,
        format!("This installs {} (experimental) on 8BitDo's firmware 1.10.", what_of(cat, pick)),
    )
}

/// A pick in words: the tweak's title and the name, as "Steam over Bluetooth and the name “Deck Pad”".
pub fn what_of(cat: &U2wCatalog, pick: &Pick) -> String {
    let t = cat.tweak(&pick.tweak).map(|t| t.title.clone()).unwrap_or_default();
    match (t.is_empty(), pick.name.is_empty()) {
        (_, true) => t,
        (true, false) => format!("the name \u{201c}{}\u{201d}", pick.name),
        (false, false) => format!("{t} and the name \u{201c}{}\u{201d}", pick.name),
    }
}

/// Plan a restore from a backup (a region) or from 8BitDo's 1.10 (its image, from the user's file). Any backup of 1.10
/// works, from this controller or another Ultimate 2 Wireless: the region holds no data of a single controller.
pub async fn plan_restore<L: Link>(
    l: &mut L,
    cat: &U2wCatalog,
    source: &[u8],
    progress: Progress<'_>,
) -> Result<Plan, OpError> {
    let target = match source.len() {
        IMAGE_SIZE if cat.is_stock(source) => region(source, &[]),
        IMAGE_SIZE => {
            return Err(OpError(
                "This isn't 8BitDo's firmware 1.10 for the Ultimate 2 Wireless. Nothing was written.".into(),
            ))
        }
        REGION_SIZE => source.to_vec(),
        _ => return Err(OpError("This isn't a backup of an Ultimate 2 Wireless. Nothing was written.".into())),
    };
    let what = cat.what(&target);
    if let State::Broken(e) = &what {
        return Err(OpError(format!("This backup can't be restored: {e} Nothing was written.")));
    }
    check_image(&target[..IMAGE_SIZE]).map_err(OpError)?;
    let cur = preflight(l, cat, &target, progress).await?;
    let summary = match what {
        State::Stock => "This installs 8BitDo's firmware 1.10.".to_string(),
        State::Build(p) => {
            format!("This installs the backup ({}).", what_of(cat, &p))
        }
        _ => "This installs the backup.".to_string(),
    };
    plan_of(cat, &cur, target, summary)
}

/// Write a plan. `wrote` turns true with the first erase: from then on an error means the write was interrupted.
pub async fn apply<L: Link>(
    l: &mut L,
    cat: &U2wCatalog,
    plan: &Plan,
    progress: Progress<'_>,
    wrote: &mut bool,
) -> Result<(), OpError> {
    let riscv = cat.riscv_sectors();
    let ok_sector = |a: &u32| (APP_START..REGION_END).contains(a) && a.is_multiple_of(SECTOR) && !riscv.contains(a);
    if plan.target.len() != REGION_SIZE
        || !plan.sectors.iter().all(ok_sector)
        || (!plan.sectors.is_empty() && plan.sectors.last() != Some(&APP_START))
    {
        return Err(OpError("The app won't write this plan. Nothing was written.".into()));
    }
    cat.check_target(&plan.target).map_err(OpError)?;
    if plan.sectors.is_empty() {
        boot::restart(l).await;
        return Ok(());
    }
    // The same controller, in the same state, as when the plan was made.
    check_device(l).await?;
    let meta = boot::read(l, METADATA, METADATA_LEN, &mut |_, _| {}).await.map_err(nothing_written)?;
    check_metadata(&meta).map_err(OpError)?;
    let mut before = vec![];
    for &a in &plan.sectors {
        before.extend(boot::read(l, a, SECTOR as usize, &mut |_, _| {}).await.map_err(nothing_written)?);
    }
    if sha256_hex(&before) != plan.before_sha256 {
        return Err(OpError("The controller changed since the plan was made (another controller, or another write). Nothing was written; start again.".into()));
    }
    let interrupted = |e: String| OpError(format!("{e}. {INTERRUPTED}"));
    let total = plan.sectors.len() * SECTOR as usize;
    // The header sector first goes blank, so the firmware can't start until everything is written.
    *wrote = true;
    boot::erase(l, APP_START, SECTOR).await.map_err(|e| interrupted(e.0))?;
    for (i, &a) in plan.sectors.iter().enumerate() {
        if a != APP_START {
            boot::erase(l, a, SECTOR).await.map_err(|e| interrupted(e.0))?;
        }
        let o = (a - APP_START) as usize;
        let want = &plan.target[o..o + SECTOR as usize];
        for (k, c) in want.chunks(WRITE_CHUNK).enumerate() {
            if c.iter().all(|&b| b == 0xFF) {
                continue;
            }
            let at = a + (k * WRITE_CHUNK) as u32;
            boot::write_chunk(l, at, c.len() as u32, c).await.map_err(|e| interrupted(e.0))?;
        }
        let back = boot::read(l, a, SECTOR as usize, &mut |_, _| {}).await.map_err(|e| interrupted(e.0))?;
        if back != want {
            return Err(interrupted(format!("The controller's memory at {a:#x} doesn't read back as written")));
        }
        progress("write", (i + 1) * SECTOR as usize, total);
    }
    boot::restart(l).await;
    Ok(())
}
