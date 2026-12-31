// SPDX-License-Identifier: GPL-3.0-or-later
//! The controller's operations over a [`Link`], as in the toolkit's ops/probe.py, backup.py, patch.py, restore.py and
//! plan.py. Finding the device and following it into update mode and back is the caller's: the page asks WebHID for it,
//! the command line polls hidapi. Backups are bytes here; where they are kept is the caller's too.
use crate::catalog::Layout;
use crate::firmware::{Firmware, RecipeError, State};
use crate::plan::{count, listed, plan_install, shown};
use crate::proto::{app, boot, Link, ProtocolError, CHUNK};
use std::collections::BTreeMap;
use std::fmt;

/// The battery log that Processor rest keeps (ops/battlog.py): newer than any backup, so a restore leaves it.
pub const BATTLOG: (u32, u32) = (0x53000, 0x73000);

pub const INTERRUPTED: &str = "The task was interrupted, and the controller may not start until it's finished. Use Restore to install your backup or 8BitDo's original firmware 1.09. Update mode isn't affected.";
pub const PENDING: &str = "A firmware update is pending on this controller, and it could replace the tweaks the next time the controller starts. Nothing was written. Start the controller normally once, then check again.";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OpError(pub String);

impl fmt::Display for OpError {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl From<RecipeError> for OpError {
    fn from(e: RecipeError) -> Self {
        OpError(e.0)
    }
}

impl From<ProtocolError> for OpError {
    fn from(e: ProtocolError) -> Self {
        OpError(e.0)
    }
}

/// How the controller is reached: through its bootloader, or by cable through the running firmware's update channel.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    Boot,
    Cable,
}

pub type Progress<'a> = &'a mut dyn FnMut(&str, usize, usize);

/// The error, then "Nothing was written." (one full stop between them, whether the error ends with one or not).
pub fn nothing_written_msg(e: &str) -> String {
    format!("{}. Nothing was written.", e.trim_end_matches('.'))
}

fn nothing_written(e: ProtocolError) -> OpError {
    OpError(nothing_written_msg(&e.0))
}

/// n bytes by either channel.
pub async fn read<L: Link>(
    l: &mut L,
    mode: Mode,
    addr: u32,
    n: usize,
    progress: &mut dyn FnMut(usize, usize),
) -> Result<Vec<u8>, OpError> {
    if mode == Mode::Boot {
        return Ok(boot::read(l, addr, n, progress).await?);
    }
    let mut out = Vec::with_capacity(n);
    let mut a = addr;
    while (a as usize) < addr as usize + n {
        let k = CHUNK.min(addr as usize + n - a as usize);
        let c =
            app::read(l, a, k, 3).await.ok_or_else(|| OpError(format!("The controller didn't answer at {a:#x}.")))?;
        out.extend_from_slice(&c);
        if out.len() % 0x4000 < CHUNK {
            progress(out.len(), n);
        }
        a += k as u32;
    }
    Ok(out)
}

async fn read_quiet<L: Link>(l: &mut L, mode: Mode, addr: u32, n: usize) -> Result<Vec<u8>, OpError> {
    read(l, mode, addr, n, &mut |_, _| {}).await
}

/// On an open update channel: a paired dongle has the controller's USB ID, but its 0x10000 is blank.
pub async fn check_not_dongle<L: Link>(l: &mut L) -> Result<(), OpError> {
    match app::read(l, 0x10000, 16, 3).await {
        None => Err(OpError("The controller isn't answering. Unplug it, plug it back in and try again.".into())),
        Some(h) if h == [0xFF; 16] => Err(OpError("This is the 2.4 GHz dongle with the controller connected through it. To change the dongle, turn the controller off.".into())),
        _ => Ok(()),
    }
}

pub async fn check_device<L: Link>(l: &mut L, mode: Mode, identity: Option<u16>) -> Result<(), OpError> {
    if mode == Mode::Boot {
        if boot::kind_from(l, identity).await? != Some("controller") {
            return Err(OpError(
                "The device in update mode isn't the controller, so nothing was written to it.".into(),
            ));
        }
        return Ok(());
    }
    if app::open_session(l).await.is_none() {
        return Err(OpError("The controller isn't answering. Unplug it, plug it back in and try again.".into()));
    }
    check_not_dongle(l).await
}

/// Whether the update record holds a staged update (+0x18 magic, +0x20 length; zero or blank means none).
pub async fn pending_update<L: Link>(l: &mut L, lay: &Layout, mode: Mode) -> Result<bool, OpError> {
    let r = read_quiet(l, mode, lay.UPDATE_RECORD, 0x24).await?;
    Ok([&r[0x18..0x1C], &r[0x20..0x24]].iter().any(|f| **f != [0; 4] && **f != [0xFF; 4]))
}

/// The version from the update record (byte +0x0c is the version times 100), or None if it is blank.
pub fn parse_version(record: &[u8]) -> Option<f64> {
    let v = *record.get(0x0C).unwrap_or(&0);
    (v != 0 && v != 0xFF).then(|| v as f64 / 100.0)
}

/// The version and where it was read from: the update record if it has one; otherwise 1.09 when bank A (or else bank
/// B, the second app copy) is, by hash, stock 1.09 or one of these builds; otherwise unknown.
pub async fn detect_version<L: Link>(
    l: &mut L,
    fw: &Firmware<'_>,
    mode: Mode,
    bank_a: Option<&[u8]>,
) -> Result<(Option<f64>, &'static str), OpError> {
    let lay = &fw.cat.layout;
    if let Some(v) = parse_version(&read_quiet(l, mode, lay.UPDATE_RECORD, 16).await?) {
        return Ok((Some(v), "update record"));
    }
    let own;
    let bank_a = match bank_a {
        Some(b) => b,
        None => {
            own = read_quiet(l, mode, lay.BASE, lay.APP_SIZE as usize).await?;
            &own
        }
    };
    if fw.identify(bank_a).known {
        return Ok((Some(fw.cat.supported_version), "bank A hash"));
    }
    if fw.identify(&read_quiet(l, mode, lay.BANK_B, lay.BANK_A_SIZE as usize).await?).known {
        return Ok((Some(fw.cat.supported_version), "bank B hash"));
    }
    Ok((None, "unknown"))
}

#[derive(Debug, Clone)]
pub struct Probe {
    pub state: State,
    pub version: Option<f64>,
    pub version_from: &'static str,
    pub pending: bool,
    pub boot_identity: Option<u16>,
    /// The level the Home ring starts at (an index into the catalog's `ring_order`), if its current form is installed.
    pub ring_level: Option<u8>,
}

/// Stock's settings record; the Home ring keeps its saved level in it (image.py's SETTINGS and RING_SAVED).
pub const STOCK_SETTINGS: u32 = 0x73000;
pub const RING_SAVED: u32 = STOCK_SETTINGS + 25;

/// As ring_init in the firmware (probe.py's _ring_level): a saved level counts while it was saved under the level
/// installed; otherwise the ring starts at the installed one.
async fn ring_level<L: Link>(l: &mut L, fw: &Firmware<'_>, mode: Mode, state: &State) -> Result<Option<u8>, OpError> {
    let order = &fw.cat.ring_order;
    let Some(installed) = order.iter().position(|k| state.recipes.contains(k)) else { return Ok(None) };
    if state.outdated {
        return Ok(None);
    }
    let saved = read_quiet(l, mode, STOCK_SETTINGS, 26).await?[(RING_SAVED - STOCK_SETTINGS) as usize] as usize;
    Ok(Some(if saved >> 4 == installed && (saved & 15) < order.len() { saved & 15 } else { installed } as u8))
}

/// Read-only: which firmware the controller holds, its version, and which recipes are installed.
pub async fn read_firmware<L: Link>(l: &mut L, fw: &Firmware<'_>, mode: Mode) -> Result<Probe, OpError> {
    let lay = &fw.cat.layout;
    let identity = if mode == Mode::Boot { boot::identify(l).await } else { None };
    check_device(l, mode, identity).await?;
    let bank_a = read_quiet(l, mode, lay.BASE, lay.APP_SIZE as usize).await?;
    let pending = pending_update(l, lay, mode).await?;
    let state = fw.identify(&bank_a);
    let ring_level = ring_level(l, fw, mode, &state).await?;
    let (version, version_from) = detect_version(l, fw, mode, Some(&bank_a)).await?;
    Ok(Probe { state, version, version_from, pending, boot_identity: identity, ring_level })
}

/// The whole flash, read twice and compared. Keeping it is the caller's.
pub async fn backup<L: Link>(l: &mut L, lay: &Layout, mode: Mode, progress: Progress<'_>) -> Result<Vec<u8>, OpError> {
    let identity = if mode == Mode::Boot { boot::identify(l).await } else { None };
    check_device(l, mode, identity).await?;
    let size = lay.FLASH_SIZE as usize;
    let a = read(l, mode, 0, size, &mut |d, t| progress("pass 1", d, t)).await?;
    let b = read(l, mode, 0, size, &mut |d, t| progress("pass 2", d, t)).await?;
    if a != b {
        let n = a.chunks(CHUNK).zip(b.chunks(CHUNK)).filter(|(x, y)| x != y).count();
        return Err(OpError(format!("The two reads of the controller's memory differ in {n} place(s), so nothing was saved. Try again with another cable.")));
    }
    Ok(a)
}

/// Whether two copies of the address sector come from one controller: pairing again moves the 24-bit address at its start
/// (by way of the flag at +6), and a new controller's sector holds only the address (image.same_unit).
pub fn same_unit(lay: &Layout, a: &[u8], b: &[u8]) -> bool {
    let addr = |s: &[u8]| u32::from_le_bytes([s[0], s[1], s[2], 0]);
    let moved = addr(a).wrapping_sub(addr(b)) & 0xFF_FFFF;
    let blank = |s: &[u8]| s.iter().all(|&x| x == 0xFF);
    moved.min(0x100_0000 - moved) <= lay.NEW_ADDRESSES
        && a[3..6] == b[3..6]
        && (a[7..] == b[7..] || blank(&a[7..]) || blank(&b[7..]))
}

/// The backup this controller was made from: its bootloader and its address must match.
pub async fn check_unit<L: Link>(l: &mut L, lay: &Layout, backup: &[u8], mode: Mode) -> Result<(), OpError> {
    if backup.len() != lay.FLASH_SIZE as usize {
        return Err(OpError("This isn't a full backup of the controller.".into()));
    }
    let run = async {
        if mode == Mode::Boot && {
            let who = boot::identify(l).await;
            boot::kind_from(l, who).await?
        } != Some("controller")
        {
            return Err(OpError(
                "The device in update mode isn't the controller, so nothing was written to it.".into(),
            ));
        }
        if read_quiet(l, mode, 0, lay.BOOT_END as usize).await? != backup[..lay.BOOT_END as usize] {
            return Err(OpError(
                "This device doesn't match the backup, because its update-mode code is different. Nothing was written."
                    .into(),
            ));
        }
        let (m, s) = (lay.MAC_SECTOR as usize, lay.SECTOR as usize);
        if !same_unit(lay, &read_quiet(l, mode, lay.MAC_SECTOR, s).await?, &backup[m..m + s]) {
            return Err(OpError(
                "This backup is from another controller, because the address is different. Nothing was written.".into(),
            ));
        }
        Ok(())
    };
    run.await.map_err(|e: OpError| {
        if e.0.ends_with("Nothing was written.") || e.0.ends_with("written to it.") {
            e
        } else {
            OpError(nothing_written_msg(&e.0))
        }
    })
}

pub async fn check_no_pending_update<L: Link>(
    l: &mut L,
    lay: &Layout,
    message: &str,
    mode: Mode,
) -> Result<(), OpError> {
    if pending_update(l, lay, mode).await? {
        return Err(OpError(message.into()));
    }
    Ok(())
}

async fn current_app<L: Link>(l: &mut L, lay: &Layout, mode: Mode) -> Result<Vec<u8>, OpError> {
    match mode {
        Mode::Boot => boot::read(l, lay.BASE, lay.APP_SIZE as usize, &mut |_, _| {}).await.map_err(nothing_written),
        Mode::Cable => {
            read_quiet(l, mode, lay.BASE, lay.APP_SIZE as usize).await.map_err(|e| OpError(nothing_written_msg(&e.0)))
        }
    }
}

/// What a write will do: the target flash image (only BASE..CONFIG_START is used), whether bank A is rewritten, and the
/// 4 KB sectors outside it to rewrite.
#[derive(Debug, Clone)]
pub struct Plan {
    pub image: Vec<u8>,
    pub bank_a: bool,
    pub other_sectors: Vec<u32>,
    pub diff_bytes: usize,
    pub summary: String,
    pub names: BTreeMap<String, String>,
}

/// Install: stock 1.09 bank A plus these recipes (with the hidden ones already added), checked against this unit's backup.
pub async fn plan_patch<L: Link>(
    l: &mut L,
    fw: &Firmware<'_>,
    backup: &[u8],
    stock: &[u8],
    keys: &[String],
    names: &BTreeMap<String, String>,
    mode: Mode,
) -> Result<Plan, OpError> {
    let lay = &fw.cat.layout;
    check_unit(l, lay, backup, mode).await?;
    check_no_pending_update(l, lay, PENDING, mode).await?;
    let cur = current_app(l, lay, mode).await?;
    let version = if fw.identify(&cur).known { None } else { detect_version(l, fw, mode, Some(&cur)).await?.0 };
    let p = plan_install(fw, &cur, version, stock, keys, names)?;
    let mut image = vec![0u8; lay.FLASH_SIZE as usize];
    image[lay.BASE as usize..lay.APP_END as usize].copy_from_slice(&p.app);
    Ok(Plan {
        image,
        bank_a: p.changes,
        other_sectors: vec![],
        diff_bytes: p.diff_bytes,
        summary: p.summary,
        names: p.names,
    })
}

/// The firmware in words: "the original firmware 1.09", "firmware 1.09 with A and B", or that it isn't recognised.
pub fn describe(fw: &Firmware, state: &State) -> String {
    if !state.known {
        return "firmware this app doesn't recognise".into();
    }
    let titles: Vec<String> =
        shown(&state.recipes).iter().filter_map(|k| fw.cat.recipe(k).map(|r| r.title.clone())).collect();
    if titles.is_empty() {
        "the original firmware 1.09".into()
    } else {
        format!("firmware 1.09 with {}", listed(&titles))
    }
}

/// The original firmware from any of these backups, in bank A or bank B: it's the same for every controller.
pub fn find_original(fw: &Firmware, backups: &[&[u8]]) -> Option<Vec<u8>> {
    let lay = &fw.cat.layout;
    for b in backups {
        if b.len() != lay.FLASH_SIZE as usize {
            continue;
        }
        for start in [lay.BASE, lay.BANK_B] {
            let bank = &b[start as usize..(start + lay.BANK_A_SIZE) as usize];
            let s = fw.identify(bank);
            if s.known && s.recipes.is_empty() {
                return Some(bank.to_vec());
            }
        }
    }
    None
}

pub enum RestoreSource<'a> {
    /// a backup of this unit, described as `what` (its name and date, as the caller keeps them)
    Backup { what: &'a str },
    /// 8BitDo's 1.09 bank A
    Stock(&'a [u8]),
}

/// Restore: put back this unit's backup, or 8BitDo's stock bank A. Bank A may be in any state; the unit checks still
/// apply. force_unknown lets a stock restore go ahead when the version can't be determined (never when it's another).
pub async fn plan_restore<L: Link>(
    l: &mut L,
    fw: &Firmware<'_>,
    backup: &[u8],
    source: RestoreSource<'_>,
    force_unknown: bool,
    mode: Mode,
) -> Result<Plan, OpError> {
    let lay = &fw.cat.layout;
    check_unit(l, lay, backup, mode).await?;
    let cur = current_app(l, lay, mode).await?;
    let mut target = backup.to_vec();
    let (base, end) = (lay.BASE as usize, lay.APP_END as usize);
    if let RestoreSource::Stock(stock) = &source {
        check_no_pending_update(l, lay, "A firmware update is pending on this controller, and it could replace the restored firmware the next time the controller starts. Nothing was written. Restoring your backup still works.", mode).await?;
        let (v, _) = detect_version(l, fw, mode, Some(&cur)).await?;
        let supported = fw.cat.supported_version;
        match v {
            None if !force_unknown => return Err(OpError("This controller's firmware version can't be identified, so nothing was written. Restoring your own backup still works, or you can install firmware 1.09 anyway from Diagnostics if you accept the risk.".into())),
            Some(v) if (v - supported).abs() > 1e-6 => return Err(OpError(format!("This controller has firmware {v:.2}, and this app only supports {supported:.2}. Update it with 8BitDo's own updater first. Restoring your own backup still works."))),
            _ => {}
        }
        if stock.len() != lay.BANK_A_SIZE as usize {
            return Err(OpError("There's no original firmware 1.09 to restore.".into()));
        }
        let built = fw.build(stock, &[], &BTreeMap::new()).map_err(|_| {
            OpError("The original firmware 1.09 doesn't match its known checksum. Nothing was written.".into())
        })?;
        target[base..end].copy_from_slice(&built);
    }
    let want = target[base..end].to_vec();
    let mut others = vec![];
    if matches!(source, RestoreSource::Backup { .. }) {
        let (lo, hi) = (lay.BANK_A_ERASE_END, lay.CONFIG_START);
        let now = read_quiet(l, mode, lo, (hi - lo) as usize).await.map_err(|e| OpError(nothing_written_msg(&e.0)))?;
        for a in (lo..hi).step_by(lay.SECTOR as usize) {
            if (BATTLOG.0..BATTLOG.1).contains(&a) {
                continue;
            }
            let o = (a - lo) as usize;
            if now[o..o + lay.SECTOR as usize] != target[a as usize..(a + lay.SECTOR) as usize] {
                others.push(a);
            }
        }
    }
    let diff = cur.iter().zip(want.iter()).filter(|(a, b)| a != b).count();
    let what = match &source {
        RestoreSource::Backup { what } => {
            format!("This restores the backup {what}, which has {}.", describe(fw, &fw.identify(&want)))
        }
        RestoreSource::Stock(_) => "This installs 8BitDo's original firmware 1.09.".to_string(),
    };
    let blocks = if others.is_empty() {
        String::new()
    } else {
        format!(" and {} of the controller's memory", count(others.len(), "other block"))
    };
    let summary = format!("{what} It changes {} of the firmware{blocks}.", count(diff, "byte"));
    Ok(Plan {
        image: target,
        bank_a: cur != want,
        other_sectors: others,
        diff_bytes: diff,
        summary,
        names: BTreeMap::new(),
    })
}

fn check_ranges(lay: &Layout, plan: &Plan) -> Result<(), OpError> {
    if plan.image.len() != lay.FLASH_SIZE as usize {
        return Err(OpError("The firmware to write doesn't have the controller's size. Nothing was written.".into()));
    }
    for &a in &plan.other_sectors {
        if !(lay.BANK_A_ERASE_END..lay.CONFIG_START).contains(&a) || a % lay.SECTOR != 0 {
            return Err(OpError(format!("The app won't write to the memory at {a:#x}.")));
        }
    }
    Ok(())
}

fn runs(sector: u32, sectors: &[u32]) -> Vec<(u32, u32)> {
    let mut out: Vec<(u32, u32)> = vec![];
    for &a in sectors {
        match out.last_mut() {
            Some(last) if last.1 == a => last.1 = a + sector,
            _ => out.push((a, a + sector)),
        }
    }
    out
}

/// Write a plan through the bootloader: bank A is erased, written in 46-byte chunks and read back; then each run of other
/// sectors. `wrote` is set before the first erase, so the caller knows whether the controller may need Restore.
pub async fn apply<L: Link>(
    l: &mut L,
    lay: &Layout,
    plan: &Plan,
    progress: Progress<'_>,
    wrote: &mut bool,
) -> Result<(), OpError> {
    check_ranges(lay, plan)?;
    // The plan may have been made by cable, and the page reconnects to whatever is in update mode: the 2C's dongle and
    // the Ultimate 2 Wireless show up there with the same 2dc8:3208. Ask before the first erase.
    let who = boot::identify(l).await;
    check_device(l, Mode::Boot, who).await?;
    let mut sectors = plan.other_sectors.clone();
    sectors.sort_unstable();
    sectors.dedup();
    let total = if plan.bank_a { lay.APP_SIZE as usize } else { 0 } + sectors.len() * lay.SECTOR as usize;
    let mut done = 0;
    let img = &plan.image;
    let interrupted = |e: ProtocolError| OpError(format!("{e}. {INTERRUPTED}"));
    let blank = |b: &[u8]| b.iter().all(|&x| x == 0xFF);
    if plan.bank_a {
        *wrote = true;
        boot::erase(l, lay.BASE, lay.BANK_A_ERASE_END - lay.BASE).await.map_err(interrupted)?;
        let mut a = lay.BASE;
        while a < lay.BANK_A_END {
            let e = (a + CHUNK as u32).min(lay.BANK_A_END);
            boot::write_chunk(l, a, lay.BANK_A_SIZE, &img[a as usize..e as usize]).await.map_err(interrupted)?;
            done += (e - a) as usize;
            progress("write", done, total);
            a = e;
        }
        while a < lay.APP_END {
            // the same param worked here on hardware
            let e = (a + CHUNK as u32).min(lay.APP_END);
            let blk = &img[a as usize..e as usize];
            if !blank(blk) {
                boot::write_chunk(l, a, lay.BANK_A_SIZE, blk).await.map_err(interrupted)?;
            }
            done += (e - a) as usize;
            progress("write", done, total);
            a = e;
        }
        let back = boot::read(l, lay.BASE, lay.APP_SIZE as usize, &mut |d, t| progress("verify", d, t))
            .await
            .map_err(interrupted)?;
        if back != img[lay.BASE as usize..lay.APP_END as usize] {
            return Err(OpError(format!(
                "The firmware read back from the controller doesn't match what was written. {INTERRUPTED}"
            )));
        }
    }
    for (lo, hi) in runs(lay.SECTOR, &sectors) {
        *wrote = true;
        boot::erase(l, lo, hi - lo).await.map_err(interrupted)?;
        let mut a = lo;
        while a < hi {
            let e = (a + CHUNK as u32).min(hi);
            let blk = &img[a as usize..e as usize];
            if !blank(blk) {
                boot::write_chunk(l, a, hi - lo, blk).await.map_err(interrupted)?;
            }
            done += (e - a) as usize;
            progress("write", done, total);
            a = e;
        }
        if boot::read(l, lo, (hi - lo) as usize, &mut |_, _| {}).await.map_err(interrupted)?
            != img[lo as usize..hi as usize]
        {
            return Err(OpError(format!(
                "The memory read back at {lo:#x}-{hi:#x} doesn't match what was written. {INTERRUPTED}"
            )));
        }
    }
    Ok(())
}
