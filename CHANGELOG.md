# Changelog

All notable changes, newest first. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions:
[Semantic Versioning](https://semver.org/). Each release names the toolkit commit its catalog comes from.

## [Unreleased]

Catalog from the toolkit's local branch pr/release-014 at a1de23e (pr/charge-wake 713bcd7 = pr/elite-slots 88dfe52 + the ring fix + charging until Home, with pr/u2-identity's bt_u2 46414a6, plus the star and square option).

### Fixed

- **Charge only**: every start with the cable in only charges until Home is pressed, whatever ran before, and nothing
  can switch Bluetooth advertising on before that (the check is in the advertising switch itself). A controller fully
  off, plugged into a separate charger, still woke a sleeping Steam Deck (Louis, 2026-12-30): the previous version
  trusted a value kept from the last start. Home counts only after it was let go once. While in use on the cable in
  the Bluetooth position, what would turn it off on the battery (the host went to sleep or ended the link, Home held,
  the search or idle time over) now goes back to only charging instead of calling the host again. The red charging
  light is the original's. Firmware with the earlier Charge only is recognised and offered the update; only images
  with Charge only change. Checked in the toolkit's emulator; **not yet tried on a controller.**
- **Charge only**: while only charging, the Home ring no longer blinks as if it were connecting. It breathes while
  charging with Battery alerts, and stays dark without them or when full. Firmware with the first Charge only is
  recognised and offered the update. Only images with Charge only change; the presets' images are identical.
  Checked in the toolkit's emulator (stock's main loop around it); **not yet tried on a controller.**
- A controller unplugged while Install checks it said "…didn't answer at 0x6000.. Nothing was written."; one full
  stop now (audit, 0.1.4-rc7).

### Changed

- Audit (0.1.4-rc7): Finer and Unfiltered stick movement, which replace each other, say so in their note ("Instead
  of …") as the Bluetooth modes do. Where it's chosen, the page now says what isn't tried on a controller (Star and
  square as paddles Off, this version of Charge only) and no longer says the 1.4 Finer stick movement is untried on a
  Steam Deck (Louis used it with the Ultimate 2 mode).
- With reduced motion asked for by the system, the busy dot no longer pulses and the switches don't slide.
- Charge only has been tried on one controller (0.1.5-u2id, 2026-12-30): it charged, but a controller fully off,
  plugged into a separate charger, still woke a sleeping Steam Deck. The fix above isn't tried on a controller yet;
  the help and switch say so, and it stays off and in no preset.
- The SteamOS / Steam preset installs 8BitDo Ultimate 2 over Bluetooth instead of SInput (Steam over Bluetooth).
  SInput stays a choice, experimental, with its known issues: two controllers can swap layouts, and Steam's SDL
  sometimes uses a generic mapping on a reconnect. The texts no longer say star and square are always only paddles.

### Added

- **Star and square as paddles** (Settings, with Steam over Bluetooth, 8BitDo Ultimate 2 over Bluetooth or the Xbox
  Elite Series 2): On, the default, is as before: over Bluetooth star and square are the paddles P2 and P4, with no
  turbo and no mappings there. Off keeps 8BitDo's jobs over Bluetooth too: star + a button sets turbo, square + L4 or
  R4 + buttons maps that paddle, and the turbo and mappings set act; star and square are then never sent as paddles,
  and a mapped L4 or R4 sends its mapping instead of its paddle. Firmware without the option reads as On, so installs
  from 0.1.0-0.1.3 and the test versions don't change, and their builds are byte-identical. Toolkit recipes
  bt_sinput_jobs, bt_u2_jobs, bt_elite_jobs. Checked in the toolkit's emulator against the Xbox mode (turbo, mappings,
  the light and vibration feedback of the chords); **Off not yet tried on a controller.**
- **8BitDo Ultimate 2 over Bluetooth**, now the SteamOS / Steam preset's mode instead of SInput: over Bluetooth the 2C
  is an 8BitDo Ultimate 2 Wireless (2dc8:6012) for Steam's 8BitDo driver, with rumble (Vibration strength) and the four
  paddles (R4 P1, star P2, L4 P3, square P4). Steam knows an Ultimate 2 Wireless by its Bluetooth address, so each
  controller keeps its own layout; with SInput two 2Cs swap layouts by connection order. Pairing again gives a new
  address, so the layout is chosen again. Steam shows a gyro that does nothing (the 2C has none). Unofficial: not made
  or approved by 8BitDo. One Bluetooth mode at a time; the name ending is "(U2)". **Tried on a Steam Deck with two 2Cs
  (0.1.5-u2id, 2026-12-30):** each came back with its own layout in 13 of 13 connects, both orders, after a Deck restart
  and a Steam account switch, never a generic mapping; rumble, the four paddles and the battery level work. Not
  experimental any more. Windows (with or without Steam) and Linux without Steam: not tried.
- Someone with SInput installed keeps it: the page starts from what's installed. Choosing the preset (or another
  Bluetooth mode) shows a note in the review to pair the controller again. Each Bluetooth mode's switch says what
  ticking it replaces.

## [0.1.4] - not released yet (release candidate 0.1.4-rc3, 2026-12-26)

There is no 0.1.3: its test versions went into this one. Catalog from padok/8bitdo-ultimate-2c-toolkit, local branch
pr/elite-slots at 88dfe52 (pr/charge-only-14 d83c87f + the restart fix 4af8165 + the Elite): arithon's release 1.4.1 with our SInput work merged in (pr/sinput-14) and Charge only on
top. Not on the fork yet: `tools/upstream.json` still pins a963ed0, and the fork's modkit branch has to be rebuilt from
these commits (and Fork sync re-export from it) before this is merged.

### Toolkit 1.4.1

- **Finer stick movement** is new in 1.4: a filter that follows the stick in place of 8BitDo's (which jumps in steps of
  21 or more), with a margin of 12 against noise at rest. SInput reports the same values as the Xbox mode, so it gets
  the finer positions too (checked in the toolkit's emulator). Its author tried the new filter in the Xbox mode on a
  Mac, and Louis used it with 8BitDo Ultimate 2 over Bluetooth on a Steam Deck (2026-12-30); **nobody has tried it
  with SInput yet.**
- **Unfiltered stick movement** (new, off, in no preset): every stick reading as it is, like firmware 1.06. Only one of
  the two stick tweaks: ticking one unticks the other, and the core refuses both.
- Finer stick movement as 1.3.1 and 0.1.0 to 0.1.2 installed it is recognised and offered an update, like the other
  older tweaks; the presets keep Finer stick movement, now the new one, and the macOS preset (the toolkit's own choice)
  gets it as the toolkit's default does. Checked against the toolkit's builds (goldens) and the simulators.
- The page's texts as 1.4.1 words them, shorter and plainer, where they fit this page.
- Emptying the one name now also puts 8BitDo's name back in SInput mode on the toolkit's page (arithon's note on our
  pull request); this page already did, and a node test covers it.

### Added

- **Xbox Elite Series 2 over Bluetooth (experimental, off, in no preset):** with the Xbox mode, the 2C can be an
  Xbox Elite Series 2 (045e:0b22) instead of a Series X|S. Its four paddles (R4, star, L4, square) are separate
  buttons in Steam, as with SInput, and star and square are only paddles over Bluetooth: no turbo, no mappings there
  (by cable and over the dongle they work as before). The report map is
  sibwase's (MIT). Toolkit branch pr/elite-slots (88dfe52): checked in the toolkit's emulator and against SDL's Xbox
  driver; builds without it are byte for byte as before. **Not tested on hardware.**
- The catalog's source is our toolkit fork's `modkit` branch: arithon's latest release with our open pull requests
  on top (`tools/rebuild_modkit_branch.sh` rebuilds it). `tools/upstream.json` pins the commit and the release it sits
  on; `tools/fork_sync.py` reads and moves the pin. The Fork sync workflow (daily and by hand) re-exports the catalog
  and goldens when the branch moves, runs the whole check and opens a pull request (a draft with the log when the check
  fails); it never merges. A new arithon release opens an issue. See docs/fork-sync.md.
- `tools/upstream_watch.py` reports a new arithon release and `--release-check` lists only those; `--mark` records
  the release too and never moves the catalog's pin.
- **8BitDo Ultimate 2 Wireless: groundwork, switched off in this version.** This version doesn't support the
  Ultimate 2 Wireless: one connected in update mode, through its adapter, over Bluetooth, or the adapter itself, is
  told so in plain words, and nothing is read from it or written to it. The switch is in the WebAssembly core, not in
  the page: no address or setting turns it on. It is on only in test builds for hardware tests by hand
  (`tools/build_web.py --u2w`, `tools/build_site.py <folder> --u2w`); `--sim` is the simulator's build for the node
  tests, and `build_site.py` refuses it. What follows is in the core and the simulators, for those builds. A model
  record in the core (the 2C first, unchanged). The Ultimate 2 is handled only in update mode (LB + RB while plugging in, its
  bootloader answers 0x6012) and only on 8BitDo's firmware 1.10: back up (the firmware area 0x5000-0x29000, read
  twice), install, restore. The bootloader below 0x5000 and the co-processor part are never written; the header
  sector is erased first and written last; every sector is read back. Before any write the bootloader's identity and
  hash are asked: a 2C build or backup never reaches an Ultimate 2 and the reverse; the 2C's dongle, the Ultimate 2's
  adapter (0x6013, also 2dc8:6012 in normal use), the Ultimate 2 Bluetooth (0x600f, 0x6011) and unknown devices are
  refused with a plain text, and no write path exists for the adapter. Older firmware gets "install 1.10 with 8BitDo's
  updater". Two tweaks: **Steam over Bluetooth** (one byte, PnP vendor source 0x12 to 0x02: gyro and the four extra
  buttons in Steam on Linux) and the **Bluetooth pack** (four Bluetooth devices with a mode each, Xbox over Bluetooth
  with a choice of Xbox, mode memory, Home ring level, no advertising when a switched-off controller is plugged in,
  the Steam fix), from sibwase's 8BitDo-Ultimate2-Patcher (MIT, a fork of ClosetPie107's), rebuilt from source and
  byte-identical to its builds (`tools/export_u2w_catalog.py`, `tools/make_u2w_golden.py`, catalog/u2w-NOTICE.md).
  The 2C's `apply` now also asks the bootloader's identity before its first erase, and every 2C and dongle call
  in update mode refuses an Ultimate 2 Wireless. In the test builds the page shows the Ultimate 2 Wireless its own
  list, in the 2C's names and order, a notice before the first install, the bootloader's hash (read only), and the
  MIT notices in Credits. **Not tested on hardware.**
- **Ultimate 2 Wireless: the controller's name** (ours, experimental, test builds only like the rest of the Ultimate 2
  Wireless). One name, up to 26 bytes, in all four places 8BitDo's firmware 1.10 keeps it: the Bluetooth advertising
  data (its short form, as 8BitDo's "8BitDo Ultimate"), the scan response, the Bluetooth device name and the USB product
  string. Installed alone or with Steam over Bluetooth or the Bluetooth pack (whose Xbox and Switch 2 modes keep their
  own names); empty or 8BitDo's own name puts back 8BitDo's bytes. Each place is referred to once in stock 1.10, which
  `tools/export_u2w_catalog.py` checks in your own stock (it fails closed if the layout differs); the catalog holds
  addresses and 8BitDo's name text, no firmware bytes. A named controller or backup is recognised with its name, and
  Restore takes it away. The other 2C features (Home hold time, faster reconnect, battery alerts, finer sticks) aren't
  offered for the Ultimate 2 Wireless: there is no evidence yet from its firmware that would back them, and its sticks
  are read by the co-processor, which this app never changes. Sticks, triggers and mapping stay with 8BitDo's software:
  its settings protocol isn't documented anywhere this project can check. Checked against the simulators only; **not
  tested on hardware.**
- `tools/build_site.py` also scans against `MODKIT_U2W_STOCK` (your own Ultimate 2 Wireless 1.10 .dat).
- CREDITS.md.
- **Charge only when plugged in while off** (experimental): a switched-off controller that a cable or charger starts
  only charges, without calling the last host (which wakes a sleeping Steam Deck or computer). Home starts it with
  Bluetooth, the pair button starts it ready to pair, unplugging turns it off again. A switch under Several Bluetooth
  devices, off, in no preset. A cable into the Deck or its dock can still wake it. Checked in the toolkit's emulator
  only; not yet tried on a controller.

### Changed

- One feature list for the 2C and the Ultimate 2 Wireless: the 2C's **SInput gamepad over Bluetooth** is now named
  **Steam over Bluetooth** (experimental), for what it gives; its help still says it is Steam's SInput driver. Nothing
  else on the 2C's page changes, and its builds are byte for byte the same.

- The catalog at a963ed0: the battery alerts' breathing ring as installed before SInput's paddles is recognised
  (older, updated in place). Checked by the toolkit's tests, not yet on hardware.
- `tools/make_golden.py` writes identified names sorted, so the golden no longer depends on Python's hash seed.
- arithon's review fixes (toolkit 365a96a, ddb87f6): SInput sends its features reply only once the Bluetooth MTU fits
  it; with Home hold and restart, star and square count as other input. Installs from 0.1.0 to 0.1.2 with SInput or
  Home hold are offered an update. Checked by the toolkit's tests and emulator, not yet on hardware.
- Names (as the toolkit's 22f4c49): names chosen per mode, as 1.3.1 left them, stay on an update until a name is
  typed; emptying the name puts 8BitDo's back by cable too; a name typed for the controller no longer goes to a dongle
  plugged in next. Tested against the simulators.

### Fixed

- **SInput: controllers not recognised after a Steam Deck restart** (in every SInput version before this one, 0.1.2
  and the test versions included). After a restart the Deck reads the controller's description again; the controller's answer was lost while
  it sent its reports, the Deck gave up after 30 s and made no input device until the controller was paired again.
  The answer now waits for room and goes first (toolkit 4af8165, part of the catalog's commit 88dfe52).
  Checked in the toolkit's emulator against stock's own Bluetooth code: the old firmware loses the answer there, the
  new one doesn't. **Not tested on a controller yet.** An installed SInput is recognised and offered the update.
- After an install with SInput (the SteamOS preset), the firmware summary left SInput out of its count and of Show
  Details. An installed experimental tweak is listed now, as the toolkit's server does.

### Known issues

- Steam on a Steam Deck still falls back to its generic mapping now and then when an SInput controller reconnects: once
  in 13 reconnects on a Steam Deck with the test version, which has the MTU change above. The MTU change doesn't cure
  it. Turning the controller off and on again helps; this release is meant to find out how often it happens.
- Two 2Cs in SInput mode: Steam keeps their layouts by the order they connect in, not per controller, so the two can
  swap layouts. Each 2C sends its own serial number, but Steam logs it as missing, so a firmware change can't fix it.
  Connect them in the same order, or give both the same layout. The 0.1.0 notes said each 2C keeps its own layout;
  different names only make Steam list them as two controllers.
- What is new since the 0.1.3 test version hasn't been tried on a controller yet: 1.4's stick tweaks, the restart fix,
  Charge only, the Xbox Elite mode and the page's texts.

## [0.1.2] - 2026-12-23

Catalog from arithon-f/8bitdo-ultimate-2c-toolkit (fork padok, branch sinput) at c48c032.

### Changed

- SInput: star and square lose every earlier function over Bluetooth. A turbo set before no longer fires there and a
  paddle mapping saved before no longer changes what a button reports, so all four paddles and every button report as
  pressed; Xbox mode and cable keep their turbo and mappings. From arithon's toolkit fork (c48c032); checked in an
  emulator, not yet on hardware.
- The site goes live only with a release: a version tag publishes the GitHub Release and deploys the same site to
  GitHub Pages. Merges to main no longer deploy, so the live site is always a released version.

## [0.1.1] - 2026-12-18

Catalog from arithon-f/8bitdo-ultimate-2c-toolkit (fork padok, branch sinput) at 565cf38.

### Changed

- Dependencies: the GitHub Actions (checkout 7, upload-artifact 7, download-artifact 8, deploy-pages 5), pollster 1.0
  and sha2 0.11.
- Star and square are only paddles in SInput mode: over Bluetooth they no longer start the controller's turbo or its paddle mapping (Xbox mode and cable unchanged). From arithon's toolkit fork; checked in an emulator, not yet on hardware.

### Added

- `tools/upstream_watch.py`: what's new in arithon's toolkit, the padok fork, SDL's SInput driver and Pad8Lab since the
  commit last looked at (`tools/upstream.json`). For maintainers; not part of the page.

### Fixed

- Phone layout: the Connect… and Read Again buttons wrap below the controller name instead of running off the card, and the connection badge wraps under the tabs (360 and 390 px wide). Desktop unchanged. Not tested on a real phone.

## [0.1.0] - 2026-12-17

First public release: the site is the tool, at <https://padok.github.io/8bit-modkit/>. Catalog from
arithon-f/8bitdo-ultimate-2c-toolkit (fork padok, branch sinput) at f56e6f0. Tested on hardware on 2026-12-17 with two
Ultimate 2Cs (1.09) and the 2.4 GHz dongle (1.03), on Windows (Chrome) and a Steam Deck.

### Added

- **SInput gamepad over Bluetooth** (experimental) for Steam: SteamOS / Steam Deck and Steam on Windows. Steam's own
  SInput driver with the right mapping, rumble (with the Vibration strength), gyro and four paddles (R4 P1, star P2,
  L4 P3, square P4); L4 + R4 don't step the Home ring in SInput mode. Two 2Cs with different names work at once on a
  Steam Deck, each with its own layout.
- The toolkit's tweaks, the same bytes: Xbox Series X|S over Bluetooth, rumble and long rumble over Bluetooth, Xbox 360
  by cable, dimmer LEDs, battery alerts, controller settings, sticks keep it awake, faster reconnect, processor rest,
  finer stick movement, faster button reading, faster Bluetooth input, several Bluetooth devices, Home ring levels.
- **Battery alerts breathe** instead of blinking, so they don't look like the controller searching or pairing: while
  charging the Home ring dims and brightens over about 2.4 s, at 6 % or less over 1.2 s, up to the ring's level and never
  fully off; charged, it's steady. The motor pulses are as in the toolkit.
- **Home hold time**, chosen at install (1.5 to 6.0 s, with or without restart on other input), for Home as a modifier.
- **One name** for every mode, with the mode's ending ((SInput), (X/S), (XUSB), (2.4G), (D-input)); by cable also
  without the Xbox 360 tweak, and kept with " (XUSB)" when the Xbox 360 cable mode is added.
- **Presets** that only tick tweaks, each saying who tested it on what: SteamOS / Steam (tested on a Steam Deck),
  Windows (expected), macOS (tested by the toolkit's author), Android (expected). None ticks *Xbox 360 controller over
  cable*, which is off by default: ticked, the page says the Tuning tab can't reach the controller by cable with it.
- The **Firmware tab** as five numbered cards: 1 Back Up, 2 Tweaks, 3 Settings (the values installed with the ticked
  tweaks, each showing what the controller holds now), 4 Review & Install (Check First counts the bytes that change),
  5 Restore.
- The **Tuning tab** (the toolkit's live settings): sticks, triggers, L4 and R4, vibration, power, button remapping,
  the Home ring level, saved to the controller by cable. Its **Live View** shows every button with a glyph, lit while
  pressed (glyphs: Input Prompts by Kenney, www.kenney.nl, CC0).
- The **dongle** (1.03): back up, Xbox 360 over 2.4 GHz with a name, D-input mode with B + Home, restore. Taking the
  Xbox 360 tweak off copies the dongle's own USB descriptor back from its backup.
- **Backups as files**: after every backup a reminder with *Save to Disk* stays until the file is saved or dismissed;
  nothing downloads on its own. File names carry the device's own name. Restore picks from this controller's backups,
  or asks for the saved file when the browser has none.
- Runs in the browser (Rust core compiled to WebAssembly, WebHID); nothing to install, nothing sent anywhere.
- Owner docs: recovery, supported controllers and modes, FAQ.

### Safety

- The update-mode code is never written; a backup is required first; every write is checked in update mode against the
  backup's unit before anything is erased and read back after; an interrupted write leaves update mode for Restore.
- No 8BitDo firmware is included, hosted or downloaded: the original comes from the user's own backup or 8BitDo's file,
  checked by SHA-256. The catalog holds no 8BitDo bytes, the dongle's included: original code and data the tweaks
  replace are copied from the user's own firmware at install.
- A Content-Security-Policy keeps the page to its own files; two tabs never use the controller at once.

### Not tested on hardware yet

- The Windows preset (Xbox mode over Bluetooth on Windows) and whether Windows needs long rumble.
- The Android preset as a whole (its parts were tried by the toolkit's author on an Android TV).
- *Sticks keep it awake* in the SteamOS preset (pending: added once a sticks-only game over 15 minutes keeps it on).
- *Processor rest* with SInput; the dongle's D-input tweak from this site.
- The fast breath at 6 % or less, and a long charge from half empty (the breath while charging was seen, then steady
  once full).

### Known issues

- Steam on a Steam Deck sometimes falls back to a generic mapping on reconnect with SInput (Steam's SDL build; fixed in
  SDL after 3.4.0). Turning the controller off and on again helps.
- Steam doesn't read the 2C's serial in SInput mode (it logs "Invalid or missing unit serial number"). Two 2Cs are told
  apart by their names, so give each its own; with the same name Steam may treat them as one controller.
- With *Xbox 360 controller over cable* installed, the cable connection is an Xbox 360 pad the browser can't reach, so
  the Tuning tab can't reach the controller by cable. The tweak is off by default and in no preset; a firmware way to
  keep Tuning reachable is planned.
- Chrome on Windows can't make the 2C vibrate by cable (Windows' own Xbox driver can), so Diagnostics' vibration test
  does nothing there; games are not affected.
- Star, square, L4 and R4 don't light in the Live View: the browser's gamepad view has no such buttons.
- A 2C with a flat battery plugged in by cable shows 8BitDo's wired name instead of the chosen one (as the toolkit).
- No command-line tool yet; release binaries come with it.
