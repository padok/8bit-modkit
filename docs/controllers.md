# Supported controllers and modes

| Device | Firmware | Status |
|---|---|---|
| 8BitDo Ultimate 2C Wireless (controller) | 1.09 only | supported |
| Its 2.4 GHz dongle | 1.03 only | supported |
| 8BitDo Ultimate 2C Wired, Ultimate 2 Wireless, other 8BitDo controllers | — | not supported |

This version tells a connected Ultimate 2 Wireless, or its 2.4 GHz adapter, that it isn't supported, and reads and
writes nothing (see [Ultimate 2 Wireless: test builds only](#ultimate-2-wireless-test-builds-only)).

Other firmware versions are refused before anything is written. Update with 8BitDo's own updater to 1.09 (controller)
or 1.03 (dongle) first; Restore can also install 1.09 over an unknown version, at your own risk.

## Bluetooth: one mode at a time

The page's **Bluetooth mode** is one choice of these five (since 0.1.5; before, a switch for each). After changing
it, remove the controller from your device's Bluetooth list and pair it again.

| Mode | For | Rumble | Status |
|---|---|---|---|
| **8BitDo Ultimate 2** (the SteamOS / Steam preset's) | Steam and other SDL programs: Steam shows an 8BitDo Ultimate 2 Wireless and keeps each controller's own layout; the four paddles (R4 P1, star P2, L4 P3, square P4) | built in, with the Vibration strength | tested on a Steam Deck with two controllers (Dec 2026); Windows not tried |
| **Steam (SInput)** (experimental) | Steam: SteamOS / Steam Deck, Steam on Windows and Linux, other SDL 3 programs | built in, with the Vibration strength | tested on a Steam Deck from this page; two controllers can swap layouts |
| **Xbox** (an Xbox Series X\|S controller) | Windows, macOS, Android, Linux and their games | with *Rumble over Bluetooth*; *Long rumble* for Android and Linux | tested on macOS and an Android TV by the toolkit's author; Windows expected |
| **Xbox Elite** (experimental; the Xbox mode as an Xbox Elite Series 2) | Steam on Windows and Linux: the four paddles as separate buttons (R4 P1, star P2, L4 P3, square P4) | as the Xbox mode | not tried on a controller yet |
| **8BitDo's own** | as stock | off over Bluetooth, as stock | stock |

The Ultimate 2 mode and SInput give Steam the right mapping, rumble and four paddles: R4 P1, star P2, L4 P3, square P4
(star and square are the extra buttons below Select and Start). In the Ultimate 2 mode Steam also shows a gyro, which
does nothing: the 2C has none. Pairing again gives the controller a new id in Steam, so choose its layout again.
With *Star and square as paddles* (Settings, On by default) star and square are only paddles over Bluetooth: no turbo
and no mappings there. Off, they keep 8BitDo's jobs (star + a button: turbo; square + L4 or R4 + buttons: map that
paddle; square + the paddle alone clears its mapping) and Steam has two paddles, R4 and L4. Off has been tried with the
Ultimate 2 mode on a Steam Deck; with SInput and the Elite mode it's the same, but only tried in an emulator so far.

The Ultimate 2 mode outside Steam (from the code, none of it tried): programs with SDL 3's 8BitDo driver read it as
Steam does; older SDL builds without that driver see a generic gamepad. On Linux a game without SDL gets the kernel's
generic HID gamepad: buttons and sticks are there, their layout is up to the game. On Windows without Steam it is a
generic HID gamepad that Xbox-only (XInput) games don't see; use the Xbox mode there. Steam on Windows should work as
on a Steam Deck.

With SInput, Steam doesn't tell two controllers apart: their layouts can swap by the order they connect in. Without
Steam, Windows sees a generic gamepad that Xbox-only games don't see; use the Xbox mode there. Steam on a Steam Deck
still falls back to a generic mapping now and then on reconnect with SInput (once in 13 reconnects in December 2026;
Steam's SDL build, the fix is in SDL after 3.4.0); turning the controller off and on again helps. Neither has happened
with the Ultimate 2 mode (13 of 13 connects in December 2026).

The sticks: *Finer stick movement* (on in the presets) replaces 8BitDo's filter, which moves the reported position in
steps, with one that follows the stick; it works the same in the Xbox, SInput and Ultimate 2 modes. Its 1.4 form has
been tried by the toolkit's author in the Xbox mode on a Mac and in the Ultimate 2 mode on a Steam Deck (December 2026),
not yet with SInput. *Unfiltered stick movement* sends every reading
as it is, like firmware 1.06; it is off and in no preset, and only one of the two can be installed.

## By cable

One **USB mode** to choose. **8BitDo's own**, the default, keeps 8BitDo's wired controller: the Tuning tab works by cable,
and a name you choose applies there too. **Xbox 360** makes the cable connection a wired Xbox 360 pad (Windows, macOS,
SteamOS, Linux). No preset chooses it: an Xbox 360 pad isn't a device the browser can reach, so with it the Tuning tab
can't reach the controller by cable. To tune it later, install again with 8BitDo's own.

**Charge only when plugged in while off** (experimental; tried on one controller: a separate charger left a
sleeping Steam Deck asleep): a switched-off controller turns
itself on when a cable or charger is plugged in, and in the Bluetooth position it then calls the last host, which wakes
a sleeping Steam Deck or computer. With this tweak such a start only charges. Press Home to start it with Bluetooth;
hold the pair button to start it ready to pair; unplug it and it turns off again. A cable into the Steam Deck or its
dock can still wake the Deck (USB wake), which this doesn't change. Off by default and in no preset.

## The dongle (2.4 GHz)

- **Xbox 360 controller over 2.4 GHz**: the dongle appears as an Xbox 360 pad, with your name.
- **D-input mode with B + Home**: a generic gamepad for Android TVs without Xbox support; turn the controller on with
  B + Home to use it.

## Names

One name of your own goes into every mode, with the mode's ending: "(SInput)", "(X/S)", "(U2)" over Bluetooth, "(XUSB)" by
cable, "(2.4G)" and "(D-input)" on the dongle. Over Bluetooth the room is the tightest: up to 18 bytes (letters
outside ASCII take two or more). Empty means 8BitDo's names. Names chosen for each mode on their own before (the
toolkit 1.3.1 does that) stay when you update, until you type a name.

## Presets

| Preset | Label | What "tested" means here |
|---|---|---|
| SteamOS / Steam | tested | installed from this page and used on a Steam Deck (December 2026) |
| Windows | expected | each tweak is known to work; nobody has tried the Xbox mode on Windows yet |
| macOS | tested by the toolkit | the toolkit author's own choice and test, not repeated here |
| Android | expected | its parts tried on an Android TV by the toolkit's author, the set as a whole not |

"Sticks keep it awake" joins the SteamOS preset once it has been tested there (a sticks-only game over 15 minutes).

## Ultimate 2 Wireless: test builds only

Support for the 8BitDo Ultimate 2 Wireless is experimental and switched off on the site. Only test builds made for
hardware tests turn it on (`python tools/build_web.py --u2w`, then `python tools/build_site.py <folder> --u2w`).
Nobody of this project has tried it on a controller yet: it is checked against simulated controllers, and its tweaks
are byte for byte the published builds they come from (sibwase's 8BitDo-Ultimate2-Patcher, a version of ClosetPie107's
custom firmware, both MIT).

In a test build, only in update mode (switch it off, hold LB + RB while plugging in the cable), only on 8BitDo's
firmware 1.10; the 2.4 GHz adapter is never changed. The page shows the controller's own list, in the 2C's names and
order; what a controller can't do is left out:

| Goal | 2C | Ultimate 2 Wireless (test builds) |
|---|---|---|
| Xbox over Bluetooth, with rumble | *Xbox Series X|S controller over Bluetooth*, or with *Xbox Elite Series 2 over Bluetooth* the paddles as separate buttons (experimental) |\|S controller over Bluetooth* | the same, in the Bluetooth pack; as an Xbox Series X\|S or an Xbox Elite Series 2 (paddles as separate buttons) |
| Steam over Bluetooth | *Steam over Bluetooth*: Steam's SInput driver, gyro, paddles (experimental) | *Steam over Bluetooth*: 8BitDo's own mode with a one-byte fix, so Steam on Linux and the Steam Deck see it with gyro and the four extra buttons; alone or in the pack |
| Several Bluetooth devices, Home + D-pad | one mode for all (a mode per device doesn't fit the 2C's flash) | four, each with its own mode (8BitDo's, Xbox, Switch 2), in the pack; pair again after changing a slot's mode |
| Charge only when plugged in while off | experimental: charges without calling the paired device | in the pack: no Bluetooth advertising while it charges switched off, so it doesn't wake a console; untested |
| Home ring level | Normal, 25 %, 5 %, 1 %, 0.1 %, Off | in the pack: Normal, 50 %, 25 %, 10 %, Off, or 8BitDo's own ring |
| Presets | SteamOS, Windows, macOS, Android | SteamOS, Windows (both untested) |
| Controller name | one name, each mode's slot with its suffix | one name in all four places 8BitDo's firmware keeps it (Bluetooth and USB), up to 26 bytes; alone or with a tweak; the pack's Xbox and Switch 2 modes keep their own names |
| Home hold, battery alerts, finer sticks, faster reconnect | yes | not offered: no evidence from the firmware yet that would back them (see below) |
| Sticks, triggers, mapping | Tuning tab | 8BitDo's Ultimate Software |

Why the other 2C features aren't offered for the Ultimate 2 Wireless: on the 2C they rest on arithon's annotated
reverse engineering of the firmware and his emulator tests. For the Ultimate 2 Wireless no such annotation exists, and
the parts that decide them aren't all in the main chip: the sticks and triggers are read by the co-processor (RISC-V),
which this app never changes. Home hold, reconnect and battery alerts would need their places in 8BitDo's code found and
proven first. Sticks, triggers and mapping stay with 8BitDo's software: its settings protocol isn't documented anywhere
this project can check, so reading or writing profiles safely isn't possible yet.

Before every write the core checks the device (the bootloader's identity), the bootloader's hash, a backup of what
the controller holds now, 8BitDo's 1.10 by its hash, and the co-processor's part; the update-mode code below 0x5000 is
never written, so 8BitDo's own updater keeps working.

