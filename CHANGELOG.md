# Changelog

All notable changes, newest first. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions:
[Semantic Versioning](https://semver.org/). Each release names the toolkit commit its catalog comes from.

## [0.1.5] - 2027-01-02

Page only: the catalog, the core and the firmware the page writes are 0.1.4's, byte for byte.

### Changed

- **Bluetooth mode** is one choice in place of four switches (Louis, 2026-12-31): Xbox, Xbox Elite (experimental),
  Steam (SInput) (experimental), 8BitDo Ultimate 2, or 8BitDo's own. Each says in one line who it's for, and "pair it
  again after changing it" is said once, under the choice. The Elite is a mode of its own that includes Xbox, no longer
  a switch that needs it; the three "Instead of …" notes are gone. Under it in Settings is only what fits the chosen
  mode, by the catalog's rules: the Bluetooth name, Rumble with Xbox and the Elite, Star and square as paddles with the
  Elite, Steam (SInput) and 8BitDo Ultimate 2. Each choice installs exactly the tweaks the old switches did, from every
  combination they allowed (a test checks all of them). One difference: Star and square as paddles Off now carries
  over to the Elite as it already did between Steam (SInput) and 8BitDo Ultimate 2. Rumble comes back as it was when
  the choice returns to Xbox or the Elite; the old switches left it Off. The firmware read, the review,
  the Install dialog and the report name the mode once ("Bluetooth mode: Xbox Elite (experimental)"), also for an
  older install. This departs from the toolkit's page, which keeps a switch per mode. Not tried on a controller (no
  firmware change); checked in headless Chrome with the simulator.
- **USB mode** is a choice like the Bluetooth mode, in place of the switch Xbox 360 controller over cable (Louis,
  2027-01-02): 8BitDo's own (the default) or Xbox 360. That the Tuning tab can't reach an Xbox 360 pad by cable is now
  said before choosing it, no longer only after. It installs exactly the tweak the switch did, and the firmware read,
  the review and the Install dialog name it "USB mode: Xbox 360". Checked in headless Chrome with the simulator.
- The Save to Disk reminder is a bar of its own between the footer and the status bar, so it no longer covers the
  footer links or the page (audit F8), at 1280x800 and on a phone. On a phone the status bar's message goes under the
  status at full width.

## [0.1.4] - 2026-12-31

There is no 0.1.3: its test versions went into this one. Catalog from padok/8bitdo-ultimate-2c-toolkit, branch
`modkit` at a1de23e: arithon's release 1.4.1 with our open work on top.

### Added

- **8BitDo Ultimate 2 over Bluetooth**, now the SteamOS / Steam preset's mode instead of SInput: over Bluetooth the 2C
  is an 8BitDo Ultimate 2 Wireless (2dc8:6012) for Steam's 8BitDo driver, with rumble (Vibration strength) and the four
  paddles (R4 P1, star P2, L4 P3, square P4). Steam knows it by its Bluetooth address, so each controller keeps its own
  layout. Pairing again gives a new address, so the layout is chosen again. Steam shows a gyro that does nothing (the
  2C has none). Unofficial: not made or approved by 8BitDo. **Tried on a Steam Deck with two 2Cs:** each came back with
  its own layout in 13 of 13 connects, after a Deck restart and a Steam account switch; rumble, the four paddles and the
  battery level work. Windows, and Linux without Steam: not tried.
- **Star and square as paddles** (Settings, for the Bluetooth modes with paddles). On, the default, is as before: over
  Bluetooth star and square are only the paddles P2 and P4. Off keeps 8BitDo's jobs over Bluetooth too: star + a button
  sets turbo, square + L4 or R4 + buttons maps that paddle, and square + the paddle alone clears its mapping; Steam then
  has two paddles. **Off tried on a Steam Deck with 8BitDo Ultimate 2 over Bluetooth;** with SInput and the Elite
  Series 2 only in the toolkit's emulator.
- **Charge only when plugged in while off** (experimental, off, in no preset): with the cable in, a switched-off
  controller only charges until Home is pressed, so a charger doesn't wake a sleeping Steam Deck or computer. The red
  charging light works as before, and with Battery alerts the Home ring breathes while charging. The pair button starts
  it ready to pair; unplugging turns it off again. A cable into the Deck or its dock can still wake it. **Tried on one
  controller with a separate charger and a sleeping Steam Deck.**
- **Unfiltered stick movement** (off, in no preset; toolkit 1.4): every stick reading as it is, like firmware 1.06.
  Instead of Finer stick movement: ticking one unticks the other. Tried on a Steam Deck.
- **Xbox Elite Series 2 over Bluetooth** (experimental, off, in no preset): with the Xbox mode, the 2C can be an Xbox
  Elite Series 2 (045e:0b22), with its four paddles as separate buttons in Steam. The report map is sibwase's (MIT).
  Checked in the toolkit's emulator and against SDL's Xbox driver; **not tried on a controller yet.**
- The catalog's source is our toolkit fork's `modkit` branch: arithon's latest release with our open work on top.
  `tools/upstream.json` pins the commit; the Fork sync workflow re-exports the catalog and goldens when the branch moves
  and opens a pull request. See docs/fork-sync.md.
- Groundwork for the **8BitDo Ultimate 2 Wireless, switched off in this version**: one that is connected is told in
  plain words that it isn't supported, and nothing is read from it or written to it. The switch is in the WebAssembly
  core; no address or setting turns it on. The 2C's install now also asks the bootloader's identity before its first
  erase, and every 2C and dongle call in update mode refuses an Ultimate 2 Wireless. The groundwork comes from
  sibwase's 8BitDo-Ultimate2-Patcher (MIT, a fork of ClosetPie107's; catalog/u2w-NOTICE.md). Not tested on hardware.
- CREDITS.md.

### Changed

- **Finer stick movement** is toolkit 1.4's new filter: it follows the stick instead of jumping in steps of 21 or more,
  with a margin of 12 against noise at rest. Tried by its author in the Xbox mode on a Mac, and on a Steam Deck with
  8BitDo Ultimate 2 over Bluetooth; not with SInput.
- **SInput gamepad over Bluetooth** is now named **Steam over Bluetooth**. It stays a choice, experimental. Someone with
  it installed keeps it: the page starts from what's installed. Changing the Bluetooth mode says to pair again.
- Options that replace each other say so the same way ("Instead of …").
- The page's texts as toolkit 1.4.1 words them, shorter and plainer, where they fit this page.
- Emptying the controller's name puts 8BitDo's back by cable too; names chosen per mode by toolkit 1.3.1 stay on an
  update until a name is typed; a name typed for the controller no longer goes to a dongle plugged in next.
- With reduced motion asked for by the system, the busy dot no longer pulses and the switches don't slide.
- Installs from 0.1.0 to 0.1.2 are recognised, and offered the update where their firmware changed.

### Fixed

- **SInput: controllers not recognised after a Steam Deck restart** (in every version up to 0.1.2). The Deck reads the
  controller's description again after a restart, and the answer was lost while the controller sent its reports. The
  answer now waits for room and goes first. Checked in the toolkit's emulator against 8BitDo's own Bluetooth code;
  **this restart not repeated on a Deck with SInput.** In the Ultimate 2 mode a restart was tried and works.
- SInput sends its features reply only once the Bluetooth connection's packet size (MTU) fits it (arithon's review).
- With Home hold and restart, star and square count as other input.
- After an install with SInput, the firmware summary left SInput out of its count and of Show Details.
- A controller unplugged while Install checks it gave an error with two full stops.

### Known issues

- SInput: Steam keeps the layouts of two 2Cs by the order they connect in, so they can swap, and now and then Steam uses
  its generic mapping on a reconnect. Use 8BitDo Ultimate 2 over Bluetooth on a Steam Deck instead. The 0.1.0 notes said
  each 2C keeps its own layout with SInput; that was wrong.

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
