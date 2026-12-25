// SPDX-License-Identifier: GPL-3.0-or-later
//! The controller models this app knows, and which device answers in update mode.
//!
//! Every 8BitDo device here shows up as 2dc8:3208 in update mode: the Ultimate 2C, its dongle, the Ultimate 2 Wireless
//! and the Ultimate 2's adapter alike. What tells them apart is the identity the bootloader reports (command 8), a
//! constant of the bootloader that no firmware can change. Nothing is ever written before that identity is known, and a
//! device whose identity belongs to another model, or to no model here, is refused with a plain text.

use crate::proto::{CONTROLLER_ID, DONGLE_ID};

/// One way a model shows up over USB.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Usb {
    pub mode: &'static str,
    pub vendor_id: u16,
    pub product_id: u16,
    /// The HID collection to open, where the device has several.
    pub usage_page: Option<u16>,
}

/// A controller model.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Model {
    /// The short id the page and the backups use: "u2c", "u2w".
    pub id: &'static str,
    /// The name owners know it by.
    pub name: &'static str,
    /// Not tested on hardware enough to be offered without a warning.
    pub experimental: bool,
    /// The bootloader's identity (command 8).
    pub boot_identity: u16,
    /// How it shows up over USB, update mode included.
    pub usb: &'static [Usb],
}

pub const VID: u16 = 0x2DC8;
/// Update mode of every model here.
pub const BOOT_PID: u16 = 0x3208;

/// The Ultimate 2 Wireless's bootloader identity: the product ID in its firmware header.
pub const U2W_ID: u16 = 0x6012;
/// The Ultimate 2's 2.4 GHz adapter (its own firmware header). In normal use it shows up as 2dc8:6012, like the controller.
pub const U2W_ADAPTER_ID: u16 = 0x6013;
/// The Ultimate 2 Bluetooth controllers (a different platform).
pub const U2_BLUETOOTH_IDS: [u16; 2] = [0x600F, 0x6011];

pub const U2C: Model = Model {
    id: "u2c",
    name: "8BitDo Ultimate 2C Wireless",
    experimental: false,
    boot_identity: CONTROLLER_ID,
    usb: &[
        Usb { mode: "cable", vendor_id: VID, product_id: 0x310A, usage_page: Some(0xFF7A) },
        Usb { mode: "boot", vendor_id: VID, product_id: BOOT_PID, usage_page: None },
    ],
};

pub const U2W: Model = Model {
    id: "u2w",
    name: "8BitDo Ultimate 2 Wireless",
    experimental: true,
    boot_identity: U2W_ID,
    // Only update mode: everything on this model is done there (LB + RB held while plugging in).
    usb: &[Usb { mode: "boot", vendor_id: VID, product_id: BOOT_PID, usage_page: None }],
};

/// The controllers this app can change, in the order the page lists them.
pub fn models() -> &'static [Model] {
    &[U2C, U2W]
}

pub fn model(id: &str) -> Option<&'static Model> {
    models().iter().find(|m| m.id == id)
}

/// What answered in update mode.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BootDevice {
    /// The Ultimate 2C (or no identity: the 2C's own checks of the flash decide, as in the toolkit).
    U2c,
    U2cDongle,
    U2w,
}

pub const ADAPTER_TEXT: &str = "This is the Ultimate 2's 2.4 GHz adapter. This app doesn't change the adapter, so nothing was written to it. To change the controller, unplug the adapter, switch the controller off, then hold LB + RB while you plug the controller in with its cable.";
pub const U2_BLUETOOTH_TEXT: &str =
    "This is an Ultimate 2 Bluetooth controller. This app doesn't support it, so nothing was written to it.";

/// The device in update mode, from the identity it reported. `None` (no answer) stays with the 2C's checks, which read the
/// flash and refuse anything that isn't a 2C.
pub fn boot_device(identity: Option<u16>) -> Result<BootDevice, String> {
    match identity {
        None | Some(CONTROLLER_ID) => Ok(BootDevice::U2c),
        Some(DONGLE_ID) => Ok(BootDevice::U2cDongle),
        Some(U2W_ID) => Ok(BootDevice::U2w),
        Some(U2W_ADAPTER_ID) => Err(ADAPTER_TEXT.into()),
        Some(id) if U2_BLUETOOTH_IDS.contains(&id) => Err(U2_BLUETOOTH_TEXT.into()),
        Some(id) => Err(format!(
            "The device in update mode reports itself as {id:#06x}, which this app doesn't know, so nothing was written to it."
        )),
    }
}

/// A device in normal mode that this app must not open, with the reason. The Ultimate 2's adapter and the Ultimate 2 over
/// Bluetooth share 2dc8:6012, so neither is ever treated as a controller to change.
pub fn refused_normal(vendor_id: u16, product_id: u16) -> Option<&'static str> {
    if vendor_id != VID {
        return None;
    }
    match product_id {
        U2W_ID => Some("This is the Ultimate 2 through its adapter or over Bluetooth. To change the controller, switch it off, then hold LB + RB while you plug it in with its cable: it starts in update mode."),
        U2W_ADAPTER_ID => Some(ADAPTER_TEXT),
        id if U2_BLUETOOTH_IDS.contains(&id) => Some(U2_BLUETOOTH_TEXT),
        _ => None,
    }
}

// ---- what a build offers ----
//
// The Ultimate 2 Wireless is experimental and off in the normal build (CI, Pages, a release); one build switch of the page's
// WebAssembly turns it on, for a test version only (crates/web, feature `u2w`). Nothing at run time turns it on.

/// An Ultimate 2 Wireless in update mode, in a build without it.
pub const U2W_OFF_TEXT: &str = "This is the 8BitDo Ultimate 2 Wireless. This version of 8bit-modkit doesn't support it yet, so nothing was read from it or written to it. Unplug it: it starts as usual next time.";
/// 2dc8:6012 in normal use (the controller through its adapter or over Bluetooth, or the adapter itself), in a build
/// without it.
pub const U2W_OFF_TEXT_NORMAL: &str = "This is the 8BitDo Ultimate 2 Wireless or its 2.4 GHz adapter. This version of 8bit-modkit doesn't support it yet, so nothing was read from it or written to it.";

/// The device in update mode, as this build treats it.
pub fn boot_device_in(identity: Option<u16>, u2w: bool) -> Result<BootDevice, String> {
    match boot_device(identity)? {
        BootDevice::U2w if !u2w => Err(U2W_OFF_TEXT.into()),
        d => Ok(d),
    }
}

/// A device in normal mode that this build refuses, with the reason.
pub fn refused_normal_in(vendor_id: u16, product_id: u16, u2w: bool) -> Option<&'static str> {
    if !u2w && vendor_id == VID && (product_id == U2W_ID || product_id == U2W_ADAPTER_ID) {
        return Some(U2W_OFF_TEXT_NORMAL);
    }
    refused_normal(vendor_id, product_id)
}

/// The models this build offers.
pub fn models_in(u2w: bool) -> Vec<&'static Model> {
    models().iter().filter(|m| u2w || m.id != U2W.id).collect()
}

/// The normal-mode IDs the page's device chooser also lists, only so that someone who picks one is told why it can't be
/// used. They are never opened.
pub const REFUSED_USB: &[(u16, u16)] =
    &[(VID, U2W_ID), (VID, U2W_ADAPTER_ID), (VID, U2_BLUETOOTH_IDS[0]), (VID, U2_BLUETOOTH_IDS[1])];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_2c_record_holds_what_the_page_used_before() {
        assert_eq!(U2C.boot_identity, 0x301B);
        assert!(!models()[0].experimental);
        assert!(U2C.usb.contains(&Usb {
            mode: "cable",
            vendor_id: 0x2DC8,
            product_id: 0x310A,
            usage_page: Some(0xFF7A)
        }));
        assert!(U2C.usb.contains(&Usb { mode: "boot", vendor_id: 0x2DC8, product_id: 0x3208, usage_page: None }));
        assert_eq!(models()[0], U2C);
    }

    #[test]
    fn the_ultimate_2_is_experimental_and_only_in_update_mode() {
        assert!(models()[1].experimental);
        assert_eq!(U2W.boot_identity, 0x6012);
        assert!(U2W.usb.iter().all(|u| u.product_id == BOOT_PID));
        assert_eq!(model("u2w"), Some(&U2W));
        assert_eq!(model("u2c-dongle"), None);
    }

    #[test]
    fn every_identity_goes_to_one_device_or_is_refused() {
        assert_eq!(boot_device(Some(0x301B)), Ok(BootDevice::U2c));
        assert_eq!(boot_device(None), Ok(BootDevice::U2c));
        assert_eq!(boot_device(Some(0x301C)), Ok(BootDevice::U2cDongle));
        assert_eq!(boot_device(Some(0x6012)), Ok(BootDevice::U2w));
        assert!(boot_device(Some(0x6013)).unwrap_err().contains("adapter"));
        for id in [0x600F, 0x6011] {
            assert!(boot_device(Some(id)).unwrap_err().contains("Bluetooth"));
        }
        for id in [0x0000, 0x3208, 0x310A, 0x6010, 0xFFFF] {
            assert!(boot_device(Some(id)).unwrap_err().contains("doesn't know"), "{id:#x}");
        }
    }

    #[test]
    fn the_adapter_and_bluetooth_ids_are_never_opened_in_normal_mode() {
        for id in [0x6012, 0x6013, 0x600F, 0x6011] {
            assert!(refused_normal(0x2DC8, id).is_some(), "{id:#x}");
        }
        assert_eq!(refused_normal(0x2DC8, 0x310A), None);
        assert_eq!(refused_normal(0x2DC8, 0x3208), None);
        assert_eq!(refused_normal(0x045E, 0x6012), None);
    }

    #[test]
    fn a_build_without_the_ultimate_2_refuses_it_in_every_mode_and_offers_only_the_2c() {
        assert_eq!(boot_device_in(Some(0x6012), false).unwrap_err(), U2W_OFF_TEXT);
        assert_eq!(boot_device_in(Some(0x6012), true), Ok(BootDevice::U2w));
        for on in [false, true] {
            assert_eq!(boot_device_in(Some(0x301B), on), Ok(BootDevice::U2c));
            assert_eq!(boot_device_in(None, on), Ok(BootDevice::U2c));
            assert_eq!(boot_device_in(Some(0x301C), on), Ok(BootDevice::U2cDongle));
            assert!(boot_device_in(Some(0x6013), on).unwrap_err().contains("adapter"));
        }
        assert_eq!(refused_normal_in(0x2DC8, 0x6012, false), Some(U2W_OFF_TEXT_NORMAL));
        assert_eq!(refused_normal_in(0x2DC8, 0x6012, true), refused_normal(0x2DC8, 0x6012));
        assert_eq!(refused_normal_in(0x2DC8, 0x310A, false), None);
        assert_eq!(models_in(false), vec![&U2C]);
        assert_eq!(models_in(true), vec![&U2C, &U2W]);
        assert!(U2W_OFF_TEXT.contains("nothing was read from it or written to it"));
    }

    #[test]
    fn the_chooser_lists_every_refused_normal_mode_id() {
        for (v, p) in REFUSED_USB {
            assert!(refused_normal_in(*v, *p, false).is_some() && refused_normal_in(*v, *p, true).is_some());
        }
        assert_eq!(REFUSED_USB.len(), 4);
    }
}
