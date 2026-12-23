# Credits

8bit-modkit is unofficial and not affiliated with or endorsed by 8BitDo. It contains none of 8BitDo's firmware: the
original firmware comes from the owner's own backup or 8BitDo's file they choose, checked by its SHA-256.

- **arithon's toolkit**, [arithon-f/8bitdo-ultimate-2c-toolkit](https://github.com/arithon-f/8bitdo-ultimate-2c-toolkit)
  by Carlos Browne (GPL-3.0-or-later; earlier published as `carlosbrownef-source/8bitdo-ultimate-2c-toolkit`): the page
  and its texts, every firmware tweak, the safety checks and the write sequence. 8bit-modkit is a port of it to Rust and
  WebAssembly; its catalog comes from our fork of it, [padok/8bitdo-ultimate-2c-toolkit](https://github.com/padok/8bitdo-ultimate-2c-toolkit)
  (see [docs/fork-sync.md](docs/fork-sync.md)). The toolkit's own [CREDITS.md](https://github.com/arithon-f/8bitdo-ultimate-2c-toolkit/blob/main/CREDITS.md)
  names the work it builds on.
- **Telink's tc32 toolchain** ([flyskywhy/tc32](https://github.com/flyskywhy/tc32), commit `8ec375bb`): builds the
  toolkit's `firmware-src/` into the code the tweaks write. 8bit-modkit doesn't need it; the fork's blobs are built with
  it and compared byte for byte.
- **Input Prompts by Kenney** ([www.kenney.nl](https://www.kenney.nl), CC0): the button glyphs in Tuning's Live View
  (`web/glyphs/`, licence in `web/glyphs/LICENSE-kenney.txt`). Star and square are ours.
- **JehuAlv/Pad8Lab**: the Windows app the SInput and Home hold work started from.
- **jgus**: the bootloader protocol, reversed from 8BitDo's updater.
- **vomba/8bitdo-ultimate-2c-apple**: the update record's fields.
- **Hand Held Legend's SInput and SDL**: the SInput protocol and its driver.
- **Halhadus/ultimate2c-dongle, ClosetPie107/8bitdo-u2w-custom-firmware, Alan-Gomes/8bitdo-macos**: earlier work on
  these devices.

The page's Help → Credits says the same, shorter.
