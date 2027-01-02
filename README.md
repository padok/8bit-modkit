# 8bit-modkit

**Unofficial** firmware mods for the 8BitDo Ultimate 2C Wireless (firmware 1.09) and its 2.4 GHz dongle (1.03), in the
browser: nothing to install, on any system with a Chromium browser. Not affiliated with or endorsed by 8BitDo; 8BitDo is
a trademark of its owner. No warranty: installing modified firmware probably voids the controller's warranty.

**Use it: <https://padok.github.io/8bit-modkit/>** · Version 0.1.5 · [Changelog](CHANGELOG.md)

What it does, for example:

- One **Bluetooth mode** to choose. **8BitDo Ultimate 2** (SteamOS on a Steam Deck; Steam on Windows expected): Steam sees an 8BitDo
  Ultimate 2 and keeps each controller's own layout, with rumble and the four paddles (R4 P1, star P2, L4 P3, square
  P4). Unofficial: not made or approved by 8BitDo. Or **Xbox**, an Xbox Series X|S controller (Windows, macOS, Android,
  Linux) with rumble; **Xbox Elite** and **Steam (SInput)**, both experimental; or 8BitDo's own.
- A **USB mode** for the cable: 8BitDo's own, or an **Xbox 360** controller (with it the Tuning tab can't reach the
  controller by cable), one **name** of your own for every mode, finer sticks, longer battery, Home held longer to turn off, and more.
- **Presets** for SteamOS / Steam, Windows, macOS and Android; each says whether it was tested on that system or only
  expected to work.
- The **dongle**: an Xbox 360 controller over 2.4 GHz, or a D-input mode for Android TVs.

## How to use it

1. Open the site in **Chrome, Edge, Opera or another Chromium browser** on Windows, macOS, Linux, ChromeOS or Android.
   It talks to the controller over USB with WebHID, which Firefox and Safari don't have.
2. Connect the controller **by cable** and press **Connect**; choose it in the browser's list.
3. **Back Up** first. The page keeps the backup in this browser and asks you to **Save to Disk**: do it, and keep the
   file. That file is what lets you go back to your own firmware on any computer.
4. Tick the tweaks (or a preset), then **Check First** and **Install**. The app puts the controller in update mode by
   itself, checks it there against your backup before anything is erased, writes, reads everything back and restarts it.
5. If you changed the Bluetooth mode or name, remove the controller from your system's Bluetooth devices and pair it again.

The tweaks are added to 8BitDo's original firmware 1.09, taken from your own backup or from 8BitDo's firmware file that
you choose. **No 8BitDo firmware is included, hosted or downloaded** by this project; the page checks the original by its
known SHA-256 and refuses anything else.

## Backups and recovery

- **Restore** puts back your backup or 8BitDo's original firmware, by cable, at any time.
- The update-mode code (the bootloader) is never changed, so update mode keeps working even if a write is interrupted:
  turn the controller fully off, hold **LB + RB** while plugging in the cable (the small light below the Home ring blinks
  white), and Restore.
- Lost the browser's copy? Restore asks for your saved backup file.

More: [Recovery](docs/recovery.md) · [Supported controllers and modes](docs/controllers.md) · [FAQ](docs/faq.md)

## Problems and ideas

Open an [issue](https://github.com/padok/8bit-modkit/issues/new/choose) (bug, tweak request, new controller); the page's
Diagnostics tab makes a problem report to paste. Security problems: see [SECURITY.md](SECURITY.md). Contributing:
[CONTRIBUTING.md](CONTRIBUTING.md).

## Credits and license

8bit-modkit is a port of **[arithon-f/8bitdo-ultimate-2c-toolkit](https://github.com/arithon-f/8bitdo-ultimate-2c-toolkit)**
to Rust and WebAssembly: its page, its texts, every firmware tweak, the safety checks and the write sequence. The
tweaks come from our fork of it: arithon's latest release with our pull requests on top, so they reach owners before
arithon merges them; each new release of arithon's is the fork's new base, and if the toolkit stops, the fork simply stays
where it is ([docs/fork-sync.md](docs/fork-sync.md)). [CREDITS.md](CREDITS.md) and the page's Help → Credits list
everyone else whose work it builds on.

Button glyphs: Input Prompts by Kenney (www.kenney.nl), CC0 (`web/glyphs/`, its licence in
`web/glyphs/LICENSE-kenney.txt`).

GPL-3.0-or-later, as the toolkit it is ported from ([LICENSE](LICENSE)).

## For developers

- `crates/core` (modkit-core): the catalog, building and identifying firmware, planning, and the controller and dongle
  protocols over any HID link. No I/O of its own.
- `crates/web` (modkit-web): WebAssembly bindings for the page.
- `catalog/`: the toolkit's recipes as JSON, made by `tools/export_catalog.py` from a toolkit checkout and your own stock
  file; runs of 8BitDo's bytes become steps that copy them from the user's own firmware, so the catalog holds none.
- `web/`: the site. `web/upstream/` is arithon's page as copied from the toolkit; `tools/adapt_page.py` makes
  `index.html` and `app.js` from it. `backend.js` answers the calls the toolkit's local server answered, `hid.js` is
  WebHID, `store.js` keeps backups in the browser (IndexedDB), `remind.js` the reminders to save them.
- `tests/web/`: the page's flows in node against a simulated controller; `crates/core/tests/`: golden, simulated and
  synthetic tests.

```sh
cargo test --workspace --exclude modkit-web
python tools/build_web.py      # wasm32-unknown-unknown and wasm-bindgen-cli 0.2.130
node --test "tests/web/**/*.test.js"
python tools/serve.py          # http://127.0.0.1:8787, without caching
python tools/build_site.py     # the folder GitHub Pages publishes, checked
```

Tests that need 8BitDo's firmware read your own copy, never one from the repo: `MODKIT_STOCK_PAYLOAD` or
`web/dev/stock.bin.local` (1.09 bank A), `MODKIT_DONGLE_STOCK` or `web/dev/dongle-stock.bin.local` (dongle 1.03); without
them they skip. `http://127.0.0.1:8787/?fakehid` runs the page against a simulated controller (local only).
[AGENTS.md](AGENTS.md) has the rules for anyone (and any coding agent) changing the code.
