// SPDX-License-Identifier: GPL-3.0-or-later
//! The core for the page: pure functions, and the device flows over a JS link object, which the page builds on WebHID:
//!
//! ```js
//! { send(Uint8Array /* 64 bytes, report ID first if any */) -> Promise<bool>,
//!   recv(ms) -> Promise<Uint8Array | null>,
//!   sleep(ms) -> Promise<void> }
//! ```
//!
//! Finding the device, following it into update mode and back, and keeping backups are the page's.
use js_sys::{Function, Promise, Reflect, Uint8Array};
use modkit_core::dongle::{self, Dongle};
use modkit_core::ops::{self, Mode, RestoreSource};
use modkit_core::plan;
use modkit_core::proto::{self, Link};
use modkit_core::{u2c, u2c_dongle, Firmware};
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::BTreeMap;
use wasm_bindgen::prelude::*;
use wasm_bindgen_futures::JsFuture;

/// The Ultimate 2 Wireless (experimental): off in the normal build, on only with the feature `u2w`
/// (`python tools/build_web.py --u2w`, for a test version). Nothing at run time changes it.
pub const U2W: bool = cfg!(feature = "u2w");

/// Which build this is, as tools/build_site.py checks it in the .wasm: only the test builds carry "u2w-on", and only the
/// simulator's build "sim-boot".
#[cfg(feature = "sim")]
const BUILD: &str = "u2w-on sim-boot";
#[cfg(all(feature = "u2w", not(feature = "sim")))]
const BUILD: &str = "u2w-on";
#[cfg(not(feature = "u2w"))]
const BUILD: &str = "normal";

/// The Ultimate 2 Wireless's catalog. The simulator's build (feature `sim`, node tests and the local check of the page
/// against web/dev/u2w-sim.js only; tools/build_site.py refuses it) also accepts the simulator's made-up bootloader
/// (0x5000 bytes, byte i = 7i + 3), so that the write flows can run end to end against it; no controller has it.
fn u2w_cat() -> &'static modkit_core::u2w::U2wCatalog {
    #[cfg(feature = "sim")]
    {
        static C: std::sync::OnceLock<modkit_core::u2w::U2wCatalog> = std::sync::OnceLock::new();
        C.get_or_init(|| {
            let mut c = modkit_core::u2w::catalog().clone();
            c.bootloader_sha256.push("27b7b74e37d8ba8fd6a7f6fa8d5d3bd46b1ded9c4d98cff81ba7255e1db68487".into());
            c
        })
    }
    #[cfg(not(feature = "sim"))]
    modkit_core::u2w::catalog()
}

/// The MIT notices of the code the Ultimate 2 Wireless's tweaks carry (catalog/u2w-NOTICE.md), for Credits; null in the
/// normal build, which carries none of it.
#[wasm_bindgen]
pub fn u2w_notice() -> Option<String> {
    #[cfg(feature = "u2w")]
    return Some(include_str!("../../../catalog/u2w-NOTICE.md").into());
    #[cfg(not(feature = "u2w"))]
    None
}

/// "normal", or "u2w-on" for the test build with the Ultimate 2 Wireless (in the problem report).
#[wasm_bindgen]
pub fn build() -> String {
    BUILD.into()
}

/// Whether this build supports the Ultimate 2 Wireless.
#[wasm_bindgen]
pub fn u2w_enabled() -> bool {
    U2W
}

/// An Ultimate 2 Wireless reached through a call of the 2C or its dongle, in a build with it.
const U2W_NOT_2C: &str = "This is the 8BitDo Ultimate 2 Wireless, not the Ultimate 2C, so nothing was read from it or written to it. Check again: the page shows what it can do with it.";

/// The 2C's and the dongle's calls in update mode ask the device who it is before anything is read from or written to
/// it, and refuse the Ultimate 2 Wireless, which shows the same 2dc8:3208 there: in a build without it, as not
/// supported; in a build with it, as the wrong model. The 2C's own checks follow as before.
async fn boot_guard(link: &JsValue, in_boot: bool) -> Result<(), JsValue> {
    if in_boot && proto::boot::identify(&mut JsLink(link.clone())).await == Some(modkit_core::model::U2W_ID) {
        return Err(err(if U2W { U2W_NOT_2C } else { modkit_core::model::U2W_OFF_TEXT }));
    }
    Ok(())
}

/// Every Ultimate 2 Wireless call refuses in a build without it.
fn u2w_on() -> Result<(), JsValue> {
    if U2W {
        Ok(())
    } else {
        Err(err(modkit_core::model::U2W_OFF_TEXT))
    }
}

fn to_js<T: Serialize>(v: &T) -> JsValue {
    v.serialize(&serde_wasm_bindgen::Serializer::json_compatible()).unwrap_or(JsValue::NULL)
}

fn err(msg: impl Into<String>) -> JsValue {
    js_sys::Error::new(&msg.into()).into()
}

fn strings(v: JsValue) -> Result<Vec<String>, JsValue> {
    serde_wasm_bindgen::from_value(v).map_err(|e| err(e.to_string()))
}

fn names(v: JsValue) -> Result<BTreeMap<String, String>, JsValue> {
    if v.is_null() || v.is_undefined() {
        return Ok(BTreeMap::new());
    }
    serde_wasm_bindgen::from_value(v).map_err(|e| err(e.to_string()))
}

fn mode(m: &str) -> Result<Mode, JsValue> {
    match m {
        "boot" => Ok(Mode::Boot),
        "cable" => Ok(Mode::Cable),
        _ => Err(err(format!("unknown mode {m}"))),
    }
}

/// The page's link object, driven from Rust.
pub struct JsLink(JsValue);

impl JsLink {
    async fn call(&self, method: &str, arg: &JsValue) -> JsValue {
        let Ok(f) = Reflect::get(&self.0, &method.into()).and_then(|f| f.dyn_into::<Function>()) else {
            return JsValue::NULL;
        };
        let Ok(p) = f.call1(&self.0, arg) else { return JsValue::NULL };
        JsFuture::from(Promise::resolve(&p)).await.unwrap_or(JsValue::NULL)
    }
}

impl Link for JsLink {
    async fn send(&mut self, report: &[u8]) -> bool {
        self.call("send", &Uint8Array::from(report).into()).await.as_bool().unwrap_or(false)
    }

    async fn recv(&mut self, timeout_ms: u32) -> Option<Vec<u8>> {
        let v = self.call("recv", &timeout_ms.into()).await;
        v.dyn_into::<Uint8Array>().ok().map(|a| a.to_vec())
    }

    fn now_ms(&self) -> f64 {
        js_sys::Date::now()
    }

    async fn sleep(&mut self, ms: u32) {
        self.call("sleep", &ms.into()).await;
    }
}

fn progress_fn(f: &JsValue) -> impl FnMut(&str, usize, usize) + '_ {
    move |label: &str, done: usize, total: usize| {
        if let Some(f) = f.dyn_ref::<Function>() {
            let _ = f.call3(&JsValue::NULL, &label.into(), &(done as f64).into(), &(total as f64).into());
        }
    }
}

// ---- catalogs and pure functions ----

/// The controller's catalog as exported from the toolkit (recipes, titles, groups, name slots).
#[wasm_bindgen]
pub fn catalog() -> Result<JsValue, JsValue> {
    let v: Value = serde_json::from_str(include_str!("../../../catalog/u2c.json")).map_err(|e| err(e.to_string()))?;
    let mut v = v;
    if let Some(o) = v.as_object_mut() {
        o.remove("regions");
        o.remove("remainder_sha256");
    }
    Ok(to_js(&v))
}

#[wasm_bindgen]
pub fn dongle_catalog() -> Result<JsValue, JsValue> {
    let v: Value =
        serde_json::from_str(include_str!("../../../catalog/u2c-dongle.json")).map_err(|e| err(e.to_string()))?;
    Ok(to_js(&v))
}

fn state_json(s: &modkit_core::State) -> Value {
    json!({"known": s.known, "recipes": s.recipes, "outdated": s.outdated, "older": s.older, "names": s.names})
}

/// identify() on a bank A, an app area or a whole 512 KB backup.
#[wasm_bindgen]
pub fn identify(data: &[u8]) -> JsValue {
    let fw = Firmware::new(u2c());
    let lay = &fw.cat.layout;
    let bank =
        if data.len() == lay.FLASH_SIZE as usize { &data[lay.BASE as usize..lay.APP_END as usize] } else { data };
    let s = fw.identify(bank);
    to_js(
        &json!({"state": state_json(&s), "shown": plan::shown(&s.recipes), "update": plan::update_available(&fw, &s), "describe": ops::describe(&fw, &s)}),
    )
}

#[wasm_bindgen]
pub fn with_hidden(keys: JsValue) -> Result<JsValue, JsValue> {
    Ok(to_js(&plan::with_hidden(&Firmware::new(u2c()), &strings(keys)?)))
}

#[wasm_bindgen]
pub fn shown(keys: JsValue) -> Result<JsValue, JsValue> {
    Ok(to_js(&plan::shown(&strings(keys)?)))
}

/// Whether a Home hold text is one the firmware takes ("6.0 s, restart"); the error says why not.
#[wasm_bindgen]
pub fn check_home_hold(text: &str) -> Result<(), JsValue> {
    modkit_core::names::home_hold_byte(text).map(|_| ()).map_err(err)
}

/// Every slot's string for the one name typed in the page ("" for 8BitDo's), and why it can't be installed, if so.
#[wasm_bindgen]
pub fn name_preview(name: &str) -> JsValue {
    use modkit_core::names;
    to_js(&json!({"slots": names::preview(name), "error": names::check(name).err()}))
}

/// The name for a tweak's slot from the one name, after checking it fits every slot; null for "" or a tweak without one.
#[wasm_bindgen]
pub fn name_for_slot(name: &str, key: &str) -> Result<Option<String>, JsValue> {
    modkit_core::names::check(name).map_err(err)?;
    Ok(modkit_core::names::name_for_slot(name, key))
}

/// The one name the firmware holds (from identify's or the dongle's names), for the page's field; null if none chosen.
#[wasm_bindgen]
pub fn name_held(held: JsValue) -> Result<Option<String>, JsValue> {
    let held: BTreeMap<String, Option<String>> = if held.is_null() || held.is_undefined() {
        BTreeMap::new()
    } else {
        serde_wasm_bindgen::from_value(held).map_err(|e| err(e.to_string()))?
    };
    Ok(modkit_core::names::name_held(&held))
}

/// Whether the firmware holds names chosen per mode (not one name with each mode's ending): the page keeps them then.
#[wasm_bindgen]
pub fn names_per_mode(held: JsValue) -> Result<bool, JsValue> {
    let held: BTreeMap<String, Option<String>> = if held.is_null() || held.is_undefined() {
        BTreeMap::new()
    } else {
        serde_wasm_bindgen::from_value(held).map_err(|e| err(e.to_string()))?
    };
    Ok(modkit_core::names::names_per_mode(&held))
}

/// 8BitDo's 1.09 bank A out of the user's own firmware file (the .dat 8BitDo's updater downloads) or a bare bank A,
/// checked by hash. Nothing of 8BitDo's is ever fetched or kept by the page.
#[wasm_bindgen]
pub fn stock_from_file(data: &[u8]) -> Result<Uint8Array, JsValue> {
    let fw = Firmware::new(u2c());
    let size = fw.cat.layout.BANK_A_SIZE as usize;
    let bank = if data.len() == size + 0x1C {
        if modkit_core::firmware::sha256_hex(data) != fw.cat.stock_dat_sha256 {
            return Err(err("This file isn't 8BitDo's firmware 1.09 for the Ultimate 2C: its checksum is different."));
        }
        &data[0x1C..]
    } else {
        data
    };
    if bank.len() != size || modkit_core::firmware::sha256_hex(bank) != fw.cat.stock_sha256 {
        return Err(err("This file isn't 8BitDo's firmware 1.09 for the Ultimate 2C: its checksum is different."));
    }
    Ok(Uint8Array::from(bank))
}

/// The original 1.09 bank A from any of these backups (bank A or bank B), or null.
#[wasm_bindgen]
pub fn find_original(backups: Vec<Uint8Array>) -> Option<Uint8Array> {
    let data: Vec<Vec<u8>> = backups.iter().map(|b| b.to_vec()).collect();
    let refs: Vec<&[u8]> = data.iter().map(|v| v.as_slice()).collect();
    ops::find_original(&Firmware::new(u2c()), &refs).map(|b| Uint8Array::from(b.as_slice()))
}

/// Whether a backup is of the unit whose bootloader and address sector these are (boot may be empty: by address only).
#[wasm_bindgen]
pub fn backup_matches(backup: &[u8], boot: &[u8], mac_sector: &[u8]) -> bool {
    let lay = &u2c().layout;
    let m = lay.MAC_SECTOR as usize;
    backup.len() == lay.FLASH_SIZE as usize
        && (boot.is_empty() || backup[..lay.BOOT_END as usize] == *boot)
        && ops::same_unit(lay, &backup[m..m + lay.SECTOR as usize], mac_sector)
}

// ---- the controller ----

#[wasm_bindgen]
pub async fn boot_identify(link: JsValue) -> Option<u16> {
    proto::boot::identify(&mut JsLink(link)).await
}

/// "controller", "dongle" or null, for a device in update mode.
#[wasm_bindgen]
pub async fn boot_kind(link: JsValue) -> Result<Option<String>, JsValue> {
    let mut l = JsLink(link);
    let who = proto::boot::identify(&mut l).await;
    Ok(proto::boot::kind_from(&mut l, who).await.map_err(|e| err(e.0))?.map(String::from))
}

#[wasm_bindgen]
pub async fn boot_restart(link: JsValue) {
    proto::boot::restart(&mut JsLink(link)).await
}

/// By cable: open the update channel, check it isn't the dongle, then restart into update mode.
#[wasm_bindgen]
pub async fn enter_update_mode(link: JsValue) -> Result<(), JsValue> {
    let mut l = JsLink(link);
    ops::check_device(&mut l, Mode::Cable, None).await.map_err(|e| err(e.0))?;
    proto::app::enter_update_mode(&mut l).await;
    Ok(())
}

#[wasm_bindgen]
pub async fn read(link: JsValue, mode_: String, addr: u32, n: usize) -> Result<Uint8Array, JsValue> {
    boot_guard(&link, mode(&mode_)? == Mode::Boot).await?;
    let v = ops::read(&mut JsLink(link), mode(&mode_)?, addr, n, &mut |_, _| {}).await.map_err(|e| err(e.0))?;
    Ok(Uint8Array::from(v.as_slice()))
}

/// The bootloader and the address sector, for matching backups.
#[wasm_bindgen]
pub async fn read_unit(link: JsValue, mode_: String, whole: bool) -> Result<JsValue, JsValue> {
    boot_guard(&link, mode(&mode_)? == Mode::Boot).await?;
    let lay = &u2c().layout;
    let m = mode(&mode_)?;
    let mut l = JsLink(link);
    let boot = if whole {
        ops::read(&mut l, m, 0, lay.BOOT_END as usize, &mut |_, _| {}).await.map_err(|e| err(e.0))?
    } else {
        vec![]
    };
    let mac = ops::read(&mut l, m, lay.MAC_SECTOR, lay.SECTOR as usize, &mut |_, _| {}).await.map_err(|e| err(e.0))?;
    let o = js_sys::Object::new();
    Reflect::set(&o, &"boot".into(), &Uint8Array::from(boot.as_slice()))?;
    Reflect::set(&o, &"mac".into(), &Uint8Array::from(mac.as_slice()))?;
    Ok(o.into())
}

#[wasm_bindgen]
pub async fn read_firmware(link: JsValue, mode_: String) -> Result<JsValue, JsValue> {
    boot_guard(&link, mode(&mode_)? == Mode::Boot).await?;
    let fw = Firmware::new(u2c());
    let p = ops::read_firmware(&mut JsLink(link), &fw, mode(&mode_)?).await.map_err(|e| err(e.0))?;
    Ok(to_js(&json!({
        "state": state_json(&p.state), "shown": plan::shown(&p.state.recipes), "update": plan::update_available(&fw, &p.state),
        "version": p.version, "version_from": p.version_from, "pending": p.pending, "boot_identity": p.boot_identity, "ring_level": p.ring_level,
        "describe": ops::describe(&fw, &p.state),
    })))
}

#[wasm_bindgen]
pub async fn backup(link: JsValue, mode_: String, progress: JsValue) -> Result<Uint8Array, JsValue> {
    boot_guard(&link, mode(&mode_)? == Mode::Boot).await?;
    let mut pf = progress_fn(&progress);
    let v = ops::backup(&mut JsLink(link), &u2c().layout, mode(&mode_)?, &mut pf).await.map_err(|e| err(e.0))?;
    Ok(Uint8Array::from(v.as_slice()))
}

/// A checked plan, kept on the Rust side until it is written.
#[wasm_bindgen]
pub struct Plan(ops::Plan);

#[wasm_bindgen]
impl Plan {
    #[wasm_bindgen(getter)]
    pub fn summary(&self) -> String {
        self.0.summary.clone()
    }
    /// Whether writing it changes anything.
    #[wasm_bindgen(getter)]
    pub fn changes(&self) -> bool {
        self.0.bank_a || !self.0.other_sectors.is_empty()
    }
    #[wasm_bindgen(getter)]
    pub fn diff_bytes(&self) -> usize {
        self.0.diff_bytes
    }
}

#[wasm_bindgen]
pub async fn plan_patch(
    link: JsValue,
    backup: Vec<u8>,
    stock: Vec<u8>,
    keys: JsValue,
    chosen: JsValue,
    mode_: String,
) -> Result<Plan, JsValue> {
    boot_guard(&link, mode(&mode_)? == Mode::Boot).await?;
    let fw = Firmware::new(u2c());
    let keys = plan::with_hidden(&fw, &strings(keys)?);
    let p = ops::plan_patch(&mut JsLink(link), &fw, &backup, &stock, &keys, &names(chosen)?, mode(&mode_)?)
        .await
        .map_err(|e| err(e.0))?;
    Ok(Plan(p))
}

/// source "backup" (with what: its name and date, as shown) or "stock" (with the stock bank A).
#[wasm_bindgen]
pub async fn plan_restore(
    link: JsValue,
    backup: Vec<u8>,
    source: String,
    what: String,
    stock: Option<Vec<u8>>,
    force_unknown: bool,
    mode_: String,
) -> Result<Plan, JsValue> {
    boot_guard(&link, mode(&mode_)? == Mode::Boot).await?;
    let fw = Firmware::new(u2c());
    let src = match source.as_str() {
        "backup" => RestoreSource::Backup { what: &what },
        "stock" => {
            RestoreSource::Stock(stock.as_deref().ok_or_else(|| err("There's no original firmware 1.09 to restore."))?)
        }
        _ => return Err(err("unknown restore source")),
    };
    let p = ops::plan_restore(&mut JsLink(link), &fw, &backup, src, force_unknown, mode(&mode_)?)
        .await
        .map_err(|e| err(e.0))?;
    Ok(Plan(p))
}

/// Write a plan in update mode. A failure throws an Error whose `wrote` says whether anything was erased.
#[wasm_bindgen]
pub async fn apply(link: JsValue, plan: &Plan, progress: JsValue) -> Result<(), JsValue> {
    boot_guard(&link, true).await?;
    let mut wrote = false;
    let mut pf = progress_fn(&progress);
    let r = ops::apply(&mut JsLink(link), &u2c().layout, &plan.0, &mut pf, &mut wrote).await;
    r.map_err(|e| {
        let e2 = err(e.0);
        let _ = Reflect::set(&e2, &"wrote".into(), &wrote.into());
        e2
    })
}

// ---- the dongle ----

fn dongle() -> Dongle<'static> {
    Dongle::new(u2c_dongle())
}

fn dongle_state_json(s: &dongle::DongleState) -> Value {
    json!({"known": s.known, "tweaks": s.tweaks, "names": s.names, "describe": if s.known { dongle().describe(&s.tweaks) } else { "firmware this app doesn't recognise".into() }})
}

/// analyse() on a dongle bank A or a whole 128 KB backup.
#[wasm_bindgen]
pub fn dongle_analyse(data: &[u8]) -> JsValue {
    let d = dongle();
    let lay = &d.cat.layout;
    let bank =
        if data.len() == lay.FLASH as usize { &data[lay.BASE as usize..(lay.BASE + lay.SIZE) as usize] } else { data };
    to_js(&dongle_state_json(&d.analyse(bank)))
}

/// Bank A with these tweaks and names, made from `bank`. `own`: the dongle's own backups (128 KB or bank A), where the
/// bytes of 8BitDo's the app doesn't carry (the USB descriptor) are found, checked by hash, to take a tweak off.
#[wasm_bindgen]
pub fn dongle_target(
    bank: &[u8],
    tweaks: JsValue,
    chosen: JsValue,
    own: Vec<Uint8Array>,
) -> Result<Uint8Array, JsValue> {
    let mut d = dongle();
    for b in &own {
        d.learn(&b.to_vec());
    }
    let t = d.target(bank, &strings(tweaks)?, &names(chosen)?).map_err(|e| err(e.0))?;
    Ok(Uint8Array::from(t.as_slice()))
}

#[wasm_bindgen]
pub fn dongle_unit_of(full: &[u8]) -> Uint8Array {
    Uint8Array::from(dongle().unit_of(full).as_slice())
}

#[wasm_bindgen]
pub fn dongle_staged(record: &[u8]) -> bool {
    dongle::staged(record)
}

/// Its bank A, update record (0x24 bytes), unit, and what the firmware is.
#[wasm_bindgen]
pub async fn dongle_read(link: JsValue, in_boot: bool) -> Result<JsValue, JsValue> {
    boot_guard(&link, in_boot).await?;
    let d = dongle();
    let lay = &d.cat.layout;
    let mut l = JsLink(link);
    let bank =
        dongle::read(&mut l, in_boot, lay.BASE, lay.SIZE as usize, &mut |_, _| {}).await.map_err(|e| err(e.0))?;
    let record = dongle::read(&mut l, in_boot, lay.RECORD, 0x24, &mut |_, _| {}).await.map_err(|e| err(e.0))?;
    let unit = dongle::read_unit(&mut l, &d, in_boot).await.map_err(|e| err(e.0))?;
    let st = d.analyse(&bank);
    let version = if st.known {
        Some(d.cat.version)
    } else {
        ops::parse_version(&record).or_else(|| (bank[8..12] == *b"KNLT").then(|| bank[2] as f64 / 100.0))
    };
    let o = js_sys::Object::new();
    Reflect::set(&o, &"bank".into(), &Uint8Array::from(bank.as_slice()))?;
    Reflect::set(&o, &"record".into(), &Uint8Array::from(record.as_slice()))?;
    Reflect::set(&o, &"unit".into(), &Uint8Array::from(unit.as_slice()))?;
    Reflect::set(&o, &"state".into(), &to_js(&dongle_state_json(&st)))?;
    Reflect::set(&o, &"version".into(), &to_js(&version))?;
    Ok(o.into())
}

#[wasm_bindgen]
pub async fn dongle_backup(link: JsValue, progress: JsValue) -> Result<Uint8Array, JsValue> {
    let mut pf = progress_fn(&progress);
    let v = dongle::backup(&mut JsLink(link), &dongle(), &mut pf).await.map_err(|e| err(e.0))?;
    Ok(Uint8Array::from(v.as_slice()))
}

#[wasm_bindgen]
pub async fn dongle_check_idle(link: JsValue, unit_backup: Vec<u8>) -> Result<(), JsValue> {
    dongle::check_idle(&mut JsLink(link), &dongle(), &unit_backup).await.map_err(|e| err(e.0))
}

/// On the idle dongle: restart it into update mode (no reply).
#[wasm_bindgen]
pub async fn dongle_enter_update_mode(link: JsValue) {
    proto::app::enter_update_mode(&mut JsLink(link)).await
}

#[wasm_bindgen]
pub async fn dongle_write(
    link: JsValue,
    unit_backup: Vec<u8>,
    bank: Vec<u8>,
    entered: bool,
    progress: JsValue,
) -> Result<(), JsValue> {
    boot_guard(&link, true).await?;
    let mut pf = progress_fn(&progress);
    dongle::write_in_boot(&mut JsLink(link), &dongle(), &unit_backup, &bank, entered, &mut pf)
        .await
        .map_err(|e| err(e.0))
}

/// This release's version: Cargo.toml's `workspace.package.version`, the one place it is kept.
#[wasm_bindgen]
pub fn version() -> String {
    env!("CARGO_PKG_VERSION").into()
}

/// The toolkit commit the catalogs come from.
#[wasm_bindgen]
pub fn source() -> String {
    let s = &u2c().source;
    format!("{}@{}", s.repo, s.commit)
}

// ---- the running controller, by cable: settings and the Home ring ----

/// Open the update channel and check it's the controller, not a paired dongle.
#[wasm_bindgen]
pub async fn app_open(link: JsValue) -> Result<(), JsValue> {
    ops::check_device(&mut JsLink(link), Mode::Cable, None).await.map_err(|e| err(e.0))
}

/// A command with no reply (`81 05 00 <data>`), as the settings and the Home ring use.
#[wasm_bindgen]
pub async fn app_command(link: JsValue, data: Vec<u8>) {
    let mut l = JsLink(link);
    proto::xfer(&mut l, &proto::app::command(&data), 20, |_| true).await;
}

/// One read by cable, or null if the controller doesn't answer.
#[wasm_bindgen]
pub async fn app_read(link: JsValue, addr: u32, n: usize) -> Option<Uint8Array> {
    proto::app::read(&mut JsLink(link), addr, n, 3).await.map(|v| Uint8Array::from(v.as_slice()))
}

/// The battery as the firmware sees it (`81 05 00 5b`), or null from firmware without the command.
#[wasm_bindgen]
pub async fn app_battery(link: JsValue) -> JsValue {
    let mut l = JsLink(link);
    let answers = |r: &[u8]| r.len() >= 7 && r[0] == 0x02 && r[1] == 0x5B;
    let Some(r) = proto::xfer(&mut l, &proto::app::command(&[0x5B]), 500, answers).await else { return JsValue::NULL };
    let (full, external) = (r[5] != 0, r[6] & 1 != 0);
    to_js(
        &json!({"percent": r[2], "mv": r[3] as u16 | (r[4] as u16) << 8, "full": full, "external": external, "charging": external && !full}),
    )
}

// ---- the models, and the Ultimate 2 Wireless (experimental) ----

/// The controllers this app knows: id, name, experimental, and their USB modes (for the WebHID filters).
#[wasm_bindgen]
pub fn models() -> JsValue {
    let v: Vec<Value> = modkit_core::model::models_in(U2W)
        .into_iter()
        .map(|m| {
            let usb: Vec<Value> = m
                .usb
                .iter()
                .map(|u| json!({"mode": u.mode, "vendorId": u.vendor_id, "productId": u.product_id, "usagePage": u.usage_page}))
                .collect();
            json!({"id": m.id, "name": m.name, "experimental": m.experimental, "bootIdentity": m.boot_identity, "usb": usb})
        })
        .collect();
    to_js(&v)
}

/// The plain text for a device this app refuses in normal mode (the Ultimate 2's adapter, an Ultimate 2 Bluetooth), or
/// null.
#[wasm_bindgen]
pub fn refused_device(vendor_id: u16, product_id: u16) -> Option<String> {
    modkit_core::model::refused_normal_in(vendor_id, product_id, U2W).map(String::from)
}

/// What answers in update mode: "u2c", "u2c-dongle" or "u2w"; anything else throws the text to show.
#[wasm_bindgen]
pub async fn boot_device(link: JsValue) -> Result<String, JsValue> {
    use modkit_core::model::BootDevice;
    match modkit_core::model::boot_device_in(proto::boot::identify(&mut JsLink(link)).await, U2W).map_err(err)? {
        BootDevice::U2c => Ok("u2c".into()),
        BootDevice::U2cDongle => Ok("u2c-dongle".into()),
        BootDevice::U2w => Ok("u2w".into()),
    }
}

/// The Ultimate 2 Wireless's tweaks for the page: key, title, help, what each includes, who made it, and its choices.
#[wasm_bindgen]
pub fn u2w_catalog() -> JsValue {
    if !U2W {
        return JsValue::NULL;
    }
    let c = u2w_cat();
    let tweaks: Vec<Value> = c
        .tweaks
        .iter()
        .map(|t| {
            let choices: Vec<Value> = t
                .choices
                .iter()
                .map(|ch| {
                    let options: Vec<Value> = ch.options.iter().map(|o| json!({"key": o.key, "title": o.title})).collect();
                    json!({"key": ch.key, "title": ch.title, "help": ch.help, "default": ch.default, "options": options})
                })
                .collect();
            json!({"key": t.key, "title": t.title, "help": t.help, "includes": t.includes, "source": t.source, "choices": choices})
        })
        .collect();
    to_js(&json!({
        "version": c.stock.version,
        "tweaks": tweaks,
        "sources": c.sources,
        "regionSize": modkit_core::u2w::REGION_SIZE,
        "imageSize": modkit_core::u2w::IMAGE_SIZE,
        "names": c.names.as_ref().map(|n| json!({"max": n.max, "stock": n.stock()})),
    }))
}

/// Ours: why a name can't be the Ultimate 2 Wireless's, or null if it can ("" or 8BitDo's own name is fine).
#[wasm_bindgen]
pub fn u2w_check_name(name: &str) -> JsValue {
    if let Err(e) = u2w_on() {
        return e;
    }
    let name = name.trim();
    match u2w_cat().names.as_ref() {
        _ if name.is_empty() => JsValue::NULL,
        Some(n) if name == n.stock() => JsValue::NULL,
        Some(n) => n.check(name).err().map(|e| JsValue::from_str(&e)).unwrap_or(JsValue::NULL),
        None => JsValue::from_str("This version can't set the controller's name."),
    }
}

/// The normal-mode USB IDs the device chooser also lists, only so that someone who picks one is told why it can't be
/// used ([`refused_device`]); they are never opened.
#[wasm_bindgen]
pub fn refused_usb() -> JsValue {
    let v: Vec<Value> =
        modkit_core::model::REFUSED_USB.iter().map(|(vid, pid)| json!({"vendorId": vid, "productId": pid})).collect();
    to_js(&v)
}

/// In update mode, read only: the bootloader's SHA-256 and whether writes are allowed with it ({sha256, known}).
#[wasm_bindgen]
pub async fn u2w_bootloader(link: JsValue) -> Result<JsValue, JsValue> {
    u2w_on()?;
    let (sha, known) = modkit_core::u2w_ops::bootloader(&mut JsLink(link), u2w_cat()).await.map_err(|e| err(e.0))?;
    Ok(to_js(&json!({"sha256": sha, "known": known})))
}

/// 8BitDo's 1.10 image out of the user's own file (the .dat, or a bare image), checked by hash.
#[wasm_bindgen]
pub fn u2w_stock_from_file(data: &[u8]) -> Result<Uint8Array, JsValue> {
    u2w_on()?;
    let c = u2w_cat();
    let img =
        if data.len() == modkit_core::u2w::IMAGE_SIZE { data.to_vec() } else { c.stock_from_dat(data).map_err(err)? };
    if !c.is_stock(&img) {
        return Err(err(
            "This file isn't 8BitDo's firmware 1.10 for the Ultimate 2 Wireless: its checksum is different.",
        ));
    }
    Ok(Uint8Array::from(img.as_slice()))
}

fn u2w_state_json(s: &modkit_core::u2w::State) -> Value {
    use modkit_core::u2w::State;
    match s {
        State::Stock => json!({"state": "stock"}),
        State::Build(p) => json!({"state": "build", "tweak": p.tweak, "choices": p.choices, "name": p.name}),
        State::Older(v) => json!({"state": "older", "version": v, "text": modkit_core::u2w::older_text(*v)}),
        State::Other(v) => json!({"state": "other", "version": v}),
        State::Broken(t) => json!({"state": "broken", "text": t}),
    }
}

/// What a region (a backup, or one just read) holds.
#[wasm_bindgen]
pub fn u2w_what(region: &[u8]) -> JsValue {
    if !U2W {
        return JsValue::NULL;
    }
    to_js(&u2w_state_json(&u2w_cat().what(region)))
}

/// In update mode: what the controller has ({state, ...}) and its region.
#[wasm_bindgen]
pub async fn u2w_read(link: JsValue, progress: JsValue) -> Result<JsValue, JsValue> {
    u2w_on()?;
    let mut pf = progress_fn(&progress);
    let (s, r) =
        modkit_core::u2w_ops::read_firmware(&mut JsLink(link), u2w_cat(), &mut pf).await.map_err(|e| err(e.0))?;
    let v = to_js(&u2w_state_json(&s));
    let _ = Reflect::set(&v, &"region".into(), &Uint8Array::from(r.as_slice()));
    Ok(v)
}

/// In update mode: the backup (the region, read twice).
#[wasm_bindgen]
pub async fn u2w_backup(link: JsValue, progress: JsValue) -> Result<Uint8Array, JsValue> {
    u2w_on()?;
    let mut pf = progress_fn(&progress);
    let b = modkit_core::u2w_ops::backup(&mut JsLink(link), &mut pf).await.map_err(|e| err(e.0))?;
    Ok(Uint8Array::from(b.as_slice()))
}

#[wasm_bindgen]
pub struct U2wPlan(modkit_core::u2w_ops::Plan);

#[wasm_bindgen]
impl U2wPlan {
    #[wasm_bindgen(getter)]
    pub fn summary(&self) -> String {
        self.0.summary.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn sectors(&self) -> usize {
        self.0.sectors.len()
    }
}

/// Plan an install: stock is the user's own 1.10 image, backup this controller's backup as it is now, choices an object
/// of choice key to option key (missing ones take the default), name the controller's name ("" for 8BitDo's; tweak ""
/// installs only the name).
#[wasm_bindgen]
#[allow(clippy::too_many_arguments)]
pub async fn u2w_plan_install(
    link: JsValue,
    stock: Vec<u8>,
    tweak: String,
    choices: JsValue,
    name: String,
    backup: Vec<u8>,
    progress: JsValue,
) -> Result<U2wPlan, JsValue> {
    u2w_on()?;
    let pick = modkit_core::u2w::Pick { tweak, choices: names(choices)?, name: String::new() }.named(&name);
    let mut pf = progress_fn(&progress);
    let p = modkit_core::u2w_ops::plan_install(&mut JsLink(link), u2w_cat(), &stock, &pick, &backup, &mut pf)
        .await
        .map_err(|e| err(e.0))?;
    Ok(U2wPlan(p))
}

/// Plan a restore from a backup (a region) or 8BitDo's 1.10 (its image).
#[wasm_bindgen]
pub async fn u2w_plan_restore(link: JsValue, source: Vec<u8>, progress: JsValue) -> Result<U2wPlan, JsValue> {
    u2w_on()?;
    let mut pf = progress_fn(&progress);
    let p = modkit_core::u2w_ops::plan_restore(&mut JsLink(link), u2w_cat(), &source, &mut pf)
        .await
        .map_err(|e| err(e.0))?;
    Ok(U2wPlan(p))
}

/// Write a plan. A failure throws an Error whose `wrote` says whether anything was erased.
#[wasm_bindgen]
pub async fn u2w_apply(link: JsValue, plan: &U2wPlan, progress: JsValue) -> Result<(), JsValue> {
    u2w_on()?;
    let mut wrote = false;
    let mut pf = progress_fn(&progress);
    let r = modkit_core::u2w_ops::apply(&mut JsLink(link), u2w_cat(), &plan.0, &mut pf, &mut wrote).await;
    r.map_err(|e| {
        let e2 = err(e.0);
        let _ = Reflect::set(&e2, &"wrote".into(), &wrote.into());
        e2
    })
}
