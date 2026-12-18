// SPDX-License-Identifier: GPL-3.0-or-later
//! What an install or restore will write, decided from bytes already read: the pure half of the toolkit's
//! ops/patch.py plan_patch and ops/__init__.py (hidden recipes, update available).

use crate::firmware::{Firmware, RecipeError, State};
use std::collections::BTreeMap;

/// Recipes kept but never offered or shown: recognised, out of every list and summary.
pub const HIDDEN: [&str; 5] = ["ble_interval", "battery_log", "battery_table", "bt_plain_icon", "ota_block"];
/// Hidden, added to any install with tweaks.
pub const IN_EVERY_INSTALL: [&str; 2] = ["ble_interval", "battery_table"];

pub fn shown(keys: &[String]) -> Vec<String> {
    keys.iter().filter(|k| !HIDDEN.contains(&k.as_str())).cloned().collect()
}

/// The chosen recipes plus the hidden ones that come with them. Both Fixes parts are the recipe Fixes.
pub fn with_hidden(fw: &Firmware, keys: &[String]) -> Vec<String> {
    let mut keys: Vec<String> = keys.to_vec();
    let has = |v: &Vec<String>, k: &str| v.iter().any(|x| x == k);
    if has(&keys, "idle_sticks") && has(&keys, "idle_reconnect") {
        keys.retain(|k| k != "idle_reconnect");
        let i = keys.iter().position(|k| k == "idle_sticks").unwrap();
        keys[i] = "fixes".into();
    }
    if keys.iter().any(|k| fw.cat.recipe(k).and_then(|r| r.group.as_deref()) == Some("ring"))
        && !has(&keys, "ota_block")
    {
        keys.push("ota_block".into());
    }
    if !keys.is_empty() {
        for k in IN_EVERY_INSTALL {
            if !has(&keys, k) {
                keys.push(k.into());
            }
        }
    }
    if has(&keys, "bt_xbox") && !has(&keys, "bt_plain_icon") {
        keys.push("bt_plain_icon".into());
    }
    if has(&keys, "cpu_rest") && !has(&keys, "battery_log") {
        keys.push("battery_log".into());
    }
    keys
}

/// Firmware this app recognises whose recipes an install of the same choices would change.
pub fn update_available(fw: &Firmware, state: &State) -> bool {
    if !state.known || shown(&state.recipes).is_empty() {
        return false;
    }
    let want = with_hidden(fw, &state.recipes);
    state.outdated || state.older || !want.iter().all(|k| state.recipes.contains(k))
}

pub fn count(n: usize, noun: &str) -> String {
    let digits = n.to_string();
    let mut s = String::new();
    for (i, c) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i).is_multiple_of(3) {
            s.push(',');
        }
        s.push(c);
    }
    format!("{s} {noun}{}", if n == 1 { "" } else { "s" })
}

pub fn listed(items: &[String]) -> String {
    match items.len() {
        0 => String::new(),
        1 => items[0].clone(),
        n => format!("{} and {}", items[..n - 1].join(", "), items[n - 1]),
    }
}

#[derive(Debug, Clone)]
pub struct InstallPlan {
    /// the new app area (BASE..APP_END)
    pub app: Vec<u8>,
    pub changes: bool,
    pub diff_bytes: usize,
    pub summary: String,
    /// the names written, held ones kept
    pub names: BTreeMap<String, String>,
}

/// Plan an install from the app area the controller has now. `version` is what the controller reports (needed only
/// when its firmware isn't recognised). `names`: recipe -> chosen text; "" puts the default back; a recipe left out
/// keeps the name the controller holds now.
pub fn plan_install(
    fw: &Firmware,
    current: &[u8],
    version: Option<f64>,
    stock: &[u8],
    keys: &[String],
    names: &BTreeMap<String, String>,
) -> Result<InstallPlan, RecipeError> {
    let state = fw.identify(current);
    let replacing = !state.known;
    if replacing {
        let supported = fw.cat.supported_version;
        match version {
            None => return Err(RecipeError("This controller's firmware isn't the original 1.09, with or without these mods, and its version can't be identified, so nothing was written. Update it with 8BitDo's own updater, or restore your backup.".into())),
            Some(v) if (v - supported).abs() > 1e-6 => {
                return Err(RecipeError(format!("This controller has firmware {v:.2}, and this app only supports {supported:.2}, so nothing was written. Update it with 8BitDo's own updater first.")))
            }
            _ => {}
        }
    }
    let mut names = names.clone();
    let mut kept: Vec<String> = keys.to_vec();
    // a name by cable chosen before (cable_name) stays, as the other names do, unless the Xbox 360 tweak takes its place
    if !replacing
        && !kept.is_empty()
        && state.recipes.iter().any(|k| k == "cable_name")
        && !kept.iter().any(|k| k == "cable_360" || k == "cable_name")
    {
        kept.push("cable_name".into());
    }
    let keys = &kept[..];
    if !replacing {
        for k in keys {
            let Some(slot) = fw.cat.recipe(k).and_then(|r| r.name.as_ref()) else { continue };
            if let Some(h) = state.names.get(k) {
                if !names.contains_key(k) && *h != slot.default {
                    names.insert(k.clone(), h.clone());
                }
            }
        }
        // ours (Louis 2026-12-17): from the name by cable to the Xbox 360 tweak, the name goes along with its ending
        // " (XUSB)", or as it is where that doesn't fit; the toolkit puts 8BitDo's name there
        if keys.iter().any(|k| k == "cable_360") && !names.contains_key("cable_360") {
            let slot = fw.cat.recipe("cable_360").and_then(|r| r.name.as_ref());
            if let (Some(slot), Some(h)) =
                (slot, state.names.get("cable_name").filter(|_| state.recipes.iter().any(|k| k == "cable_name")))
            {
                if *h != slot.default {
                    let with = crate::names::name_for_slot(h, "cable_360")
                        .filter(|t| crate::names::valid_name(t, slot.max_len, slot.utf8));
                    names.insert("cable_360".into(), with.unwrap_or_else(|| h.clone()));
                }
            }
        }
    }
    let app = fw.build(stock, keys, &names)?;
    let cur = fw.whole(current);
    let diff = cur.iter().zip(app.iter()).filter(|(a, b)| a != b).count();
    let note = if replacing { "This replaces firmware 1.09 that this app doesn't recognise. " } else { "" };
    let titles: Vec<String> = shown(keys).iter().filter_map(|k| fw.cat.recipe(k).map(|r| r.title.clone())).collect();
    let tweaks = if titles.is_empty() { "no tweaks".to_string() } else { listed(&titles) };
    let called: Vec<String> = shown(keys)
        .iter()
        .filter_map(|k| {
            let slot = fw.cat.recipe(k)?.name.as_ref()?;
            let n = names.get(k).filter(|s| !s.is_empty()).cloned().unwrap_or_else(|| slot.default.clone());
            Some(format!("{}: \u{201c}{n}\u{201d}.", slot.label))
        })
        .collect();
    let mut summary = format!("{note}Installing changes {} of the firmware, with {tweaks}.", count(diff, "byte"));
    if !called.is_empty() {
        summary += " ";
        summary += &called.join(" ");
    }
    Ok(InstallPlan { app, changes: diff > 0, diff_bytes: diff, summary, names })
}
