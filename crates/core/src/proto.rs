// SPDX-License-Identifier: GPL-3.0-or-later
//! The controller's two protocols, as in the toolkit's protocol/app.py and protocol/boot.py: normal-mode reads through
//! the running controller's update channel (output report 0x81, input report 0x02), and the bootloader (2dc8:3208, 64-byte
//! reports without report IDs), as jgus reversed it from 8BitDo's updater.
//!
//! The device itself is behind [`Link`]: WebHID in the browser, hidapi on the command line, a simulator in tests. A
//! report always travels as 64 bytes with its report ID first when it has one (0x81 out, 0x02 in), as hidraw gives it.
#![allow(async_fn_in_trait)]

use std::fmt;

pub const CHUNK: usize = 46;
pub const CONTROLLER_ID: u16 = 0x301B;
pub const DONGLE_ID: u16 = 0x301C;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProtocolError(pub String);

impl fmt::Display for ProtocolError {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str(&self.0)
    }
}

/// One open HID device. send() returns false when the report couldn't go out (gone, USB error): that counts as no answer,
/// as in the toolkit, so reads retry and a write says it was interrupted.
pub trait Link {
    async fn send(&mut self, report: &[u8]) -> bool;
    /// The next input report, or None once timeout_ms has passed without one.
    async fn recv(&mut self, timeout_ms: u32) -> Option<Vec<u8>>;
    fn now_ms(&self) -> f64;
    async fn sleep(&mut self, ms: u32);
}

/// Send a report and wait for the reply accept() takes, dropping anything left from before.
pub async fn xfer<L: Link>(
    l: &mut L,
    report: &[u8],
    timeout_ms: u32,
    accept: impl Fn(&[u8]) -> bool,
) -> Option<Vec<u8>> {
    while l.recv(0).await.is_some() {}
    if !l.send(report).await {
        return None;
    }
    let deadline = l.now_ms() + timeout_ms as f64;
    loop {
        let left = deadline - l.now_ms();
        if left <= 0.0 {
            return None;
        }
        let r = l.recv(left.ceil() as u32).await?;
        if accept(&r) {
            return Some(r);
        }
    }
}

fn le16(b: &[u8]) -> u16 {
    u16::from_le_bytes([b[0], b[1]])
}

fn le32(b: &[u8]) -> u32 {
    u32::from_le_bytes([b[0], b[1], b[2], b[3]])
}

/// Normal-mode reads (protocol/app.py).
pub mod app {
    use super::*;

    pub fn command(data: &[u8]) -> [u8; 64] {
        let mut r = [0u8; 64];
        r[0] = 0x81;
        r[1] = 0x05;
        r[2] = 0x00;
        r[3..3 + data.len()].copy_from_slice(data);
        r
    }

    fn read_request(addr: u32, n: usize) -> [u8; 64] {
        let mut r = [0u8; 64];
        r[0..3].copy_from_slice(&[0x81, 0x05, 0x05]);
        r[6..8].copy_from_slice(&(n as u16).to_le_bytes());
        r[14..18].copy_from_slice(&addr.to_le_bytes());
        r
    }

    /// One chunk, accepted only if the reply echoes status 0, the read command, the length and the address.
    pub async fn read<L: Link>(l: &mut L, addr: u32, n: usize, tries: usize) -> Option<Vec<u8>> {
        let answers = |r: &[u8]| {
            r.len() >= 18 + n
                && r[0..3] == [0x02, 0x05, 0x00]
                && r[4] == 0x05
                && le16(&r[6..8]) as usize == n
                && le32(&r[14..18]) == addr
        };
        for _ in 0..tries {
            if let Some(r) = xfer(l, &read_request(addr, n), 500, answers).await {
                return Some(r[18..18 + n].to_vec());
            }
        }
        None
    }

    /// Make reads work: "cold", "session" or "unprotect" (what had to be sent), or None.
    pub async fn open_session<L: Link>(l: &mut L) -> Option<&'static str> {
        if read(l, 0x10000, 16, 2).await.is_some() {
            return Some("cold");
        }
        for _ in 0..4 {
            xfer(l, &command(&[0x21, 0x01]), 800, |_| true).await;
            l.sleep(20).await;
            if read(l, 0x10000, 16, 2).await.is_some() {
                return Some("session");
            }
        }
        let mut unprotect = [0u8; 64];
        unprotect[0..3].copy_from_slice(&[0x81, 0x05, 0xC1]);
        xfer(l, &unprotect, 800, |_| true).await;
        l.sleep(20).await;
        read(l, 0x10000, 16, 3).await.map(|_| "unprotect")
    }

    /// Restarts the controller (or the dongle) into update mode. No reply: the device leaves at once.
    pub async fn enter_update_mode<L: Link>(l: &mut L) {
        l.send(&command(&[0x51, 0x00])).await;
    }
}

/// The bootloader (protocol/boot.py): [0]=05 [1:3]=cmd [5:7]=data length [7:9]=CRC-16/MODBUS of the data [9:13]=param
/// [13:17]=address [17:]=data. cmd 5 read, 4 erase, 3 write (at most 46 bytes), 8 identity, 7 restart.
pub mod boot {
    use super::*;

    pub fn crc16(data: &[u8]) -> u16 {
        let mut c: u16 = 0xFFFF;
        for &x in data {
            c ^= x as u16;
            for _ in 0..8 {
                c = if c & 1 != 0 { c >> 1 ^ 0xA001 } else { c >> 1 };
            }
        }
        c
    }

    pub fn request(cmd: u16, addr: u32, param: u32, data: &[u8], datalen: Option<usize>) -> [u8; 64] {
        let mut r = [0u8; 64];
        r[0] = 0x05;
        r[1..3].copy_from_slice(&cmd.to_le_bytes());
        r[5..7].copy_from_slice(&(datalen.unwrap_or(data.len()) as u16).to_le_bytes());
        if !data.is_empty() {
            r[7..9].copy_from_slice(&crc16(data).to_le_bytes());
        }
        r[9..13].copy_from_slice(&param.to_le_bytes());
        r[13..17].copy_from_slice(&addr.to_le_bytes());
        r[17..17 + data.len()].copy_from_slice(data);
        r
    }

    /// Both bootloaders build each reply from the request's first 16 bytes, so the command comes back at [4] and the
    /// address at [14:18]: a late reply to another request can't pass for this one's.
    async fn call<L: Link>(l: &mut L, r: &[u8; 64], timeout_ms: u32, tries: usize, min_len: usize) -> Option<Vec<u8>> {
        let answers = |a: &[u8]| {
            a.len() >= min_len && a[0] == 0 && a[1] == 5 && a[2] == 0 && a[4] == r[1] && a[14..18] == r[13..17]
        };
        for _ in 0..tries {
            if let Some(a) = xfer(l, r, timeout_ms, answers).await {
                return Some(a);
            }
        }
        None
    }

    pub async fn read<L: Link>(
        l: &mut L,
        addr: u32,
        n: usize,
        progress: &mut dyn FnMut(usize, usize),
    ) -> Result<Vec<u8>, ProtocolError> {
        let mut out = Vec::with_capacity(n);
        while out.len() < n {
            let k = CHUNK.min(n - out.len());
            let at = addr + out.len() as u32;
            let a = call(l, &request(5, at, k as u32, &[], Some(k)), 1000, 3, 18 + k)
                .await
                .ok_or_else(|| ProtocolError(format!("The controller gave no valid reply while reading {at:#x}")))?;
            out.extend_from_slice(&a[18..18 + k]);
            progress(out.len(), n);
        }
        Ok(out)
    }

    pub async fn erase<L: Link>(l: &mut L, addr: u32, n: u32) -> Result<(), ProtocolError> {
        let timeout = (10_000.0f64).max(300.0 * n as f64 / 4096.0) as u32; // up to 0.3 s a sector
        call(l, &request(4, addr, n, &[], None), timeout, 1, 18)
            .await
            .map(|_| ())
            .ok_or_else(|| ProtocolError(format!("Erasing {addr:#x}-{:#x} failed", addr + n)))
    }

    pub async fn write_chunk<L: Link>(l: &mut L, addr: u32, param: u32, data: &[u8]) -> Result<(), ProtocolError> {
        call(l, &request(3, addr, param, data, None), 1000, 3, 18)
            .await
            .map(|_| ())
            .ok_or_else(|| ProtocolError(format!("The controller rejected the write at {addr:#x}")))
    }

    /// The bootloader's identity: 0x301B on the controller, 0x301C on the dongle; None if it doesn't answer.
    pub async fn identify<L: Link>(l: &mut L) -> Option<u16> {
        let a = call(l, &request(8, 0, 4, &[], Some(4)), 1000, 1, 18).await?;
        if a.len() < 20 || a[6..8] != [2, 0] {
            return None;
        }
        Some(le16(&a[18..20]))
    }

    /// Controller or dongle, given the identity already asked: a missing answer falls back to the flash, since the dongle's
    /// 128 KB reads back aliased above 0x20000 while the controller's 0x20000 is erased.
    pub async fn kind_from<L: Link>(l: &mut L, who: Option<u16>) -> Result<Option<&'static str>, ProtocolError> {
        if who == Some(DONGLE_ID) {
            return Ok(Some("dongle"));
        }
        if who.is_some() && who != Some(CONTROLLER_ID) {
            return Ok(None);
        }
        let lo = read(l, 0, 16, &mut |_, _| {}).await?;
        let hi = read(l, 0x20000, 16, &mut |_, _| {}).await?;
        let blank = vec![0xFFu8; 16];
        if hi == lo && lo != blank {
            return Ok(Some("dongle"));
        }
        if who == Some(CONTROLLER_ID) || hi == blank {
            return Ok(Some("controller"));
        }
        Ok(None)
    }

    /// Restart into the firmware. The device may drop before it answers, so nothing is waited for.
    pub async fn restart<L: Link>(l: &mut L) {
        xfer(l, &request(7, 0, 0, &[], None), 500, |_| true).await;
    }
}
