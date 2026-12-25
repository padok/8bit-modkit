// SPDX-License-Identifier: GPL-3.0-or-later
//! modkit-core: the firmware mod catalogs of 8BitDo controllers, and what can be done with them without any I/O:
//! build an image, identify one, plan an install, and flash it over any HID link ([`proto::Link`]): WebHID in the
//! browser, hidapi on the command line.
//!
//! The 2C's catalog is the toolkit's (arithon-f/8bitdo-ultimate-2c-toolkit), exported by tools/export_catalog.py.

pub mod catalog;
pub mod dongle;
pub mod firmware;
pub mod model;
pub mod names;
pub mod ops;
pub mod plan;
pub mod proto;
pub mod u2w;
pub mod u2w_ops;

pub use catalog::{Catalog, Recipe};
pub use firmware::{Firmware, RecipeError, State};

use std::sync::OnceLock;

/// The 8BitDo Ultimate 2C Wireless controller, firmware 1.09.
pub fn u2c() -> &'static Catalog {
    static C: OnceLock<Catalog> = OnceLock::new();
    C.get_or_init(|| Catalog::from_json(include_str!("../../../catalog/u2c.json")).expect("catalog/u2c.json"))
}

/// The 8BitDo Ultimate 2C's 2.4 GHz dongle, firmware 1.03.
pub fn u2c_dongle() -> &'static dongle::DongleCatalog {
    static C: OnceLock<dongle::DongleCatalog> = OnceLock::new();
    C.get_or_init(|| {
        dongle::DongleCatalog::from_json(include_str!("../../../catalog/u2c-dongle.json"))
            .expect("catalog/u2c-dongle.json")
    })
}
