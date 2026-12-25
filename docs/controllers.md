# Supported controllers and modes

| Device | Firmware | Status |
|---|---|---|
| 8BitDo Ultimate 2C Wireless (controller) | 1.09 only | supported |
| Its 2.4 GHz dongle | 1.03 only | supported |
| 8BitDo Ultimate 2C Wired, Ultimate 2 Wireless, other 8BitDo controllers | — | not supported |

Other firmware versions are refused before anything is written. Update with 8BitDo's own updater to 1.09 (controller)
or 1.03 (dongle) first; Restore can also install 1.09 over an unknown version, at your own risk.

## Bluetooth: one mode at a time

| Mode | For | Rumble | Status |
|---|---|---|---|
| **SInput** (experimental) | Steam: SteamOS / Steam Deck, Steam on Windows and Linux, other SDL 3 programs | built in, with the Vibration strength | tested on a Steam Deck from this page |
| **Xbox Series X\|S** | Windows, macOS, Android, Linux and their games | with *Rumble over Bluetooth*; *Long rumble* for Android and Linux | tested on macOS and an Android TV by the toolkit's author; Windows expected |
| 8BitDo's own (no tweak) | as stock | off over Bluetooth, as stock | stock |

SInput gives Steam the right mapping, rumble, gyro and four paddles: R4 P1, star P2, L4 P3, square P4 (star and
square are the extra buttons below Select and Start). Without Steam, Windows sees a generic gamepad that Xbox-only
games don't see; use the Xbox mode there. Steam on a Steam Deck sometimes fell back to a generic mapping on reconnect
with SInput (Steam's SDL build; the fix is in SDL after 3.4.0); turning the controller off and on again helps.

## By cable

**Xbox 360 controller over cable** makes the cable connection a wired Xbox 360 pad (Windows, macOS, SteamOS, Linux).
It is off unless you tick it, and no preset turns it on: an Xbox 360 pad isn't a device the browser can reach, so with
it the Tuning tab can't reach the controller by cable. To tune it later, install again without this tweak. Without it
the controller keeps 8BitDo's cable mode, and a name you choose still applies there.

**Charge only when plugged in while off** (experimental, not yet tried on a controller): a switched-off controller turns
itself on when a cable or charger is plugged in, and in the Bluetooth position it then calls the last host, which wakes
a sleeping Steam Deck or computer. With this tweak such a start only charges. Press Home to start it with Bluetooth;
hold the pair button to start it ready to pair; unplug it and it turns off again. A cable into the Steam Deck or its
dock can still wake the Deck (USB wake), which this doesn't change. Off by default and in no preset.

## The dongle (2.4 GHz)

- **Xbox 360 controller over 2.4 GHz**: the dongle appears as an Xbox 360 pad, with your name.
- **D-input mode with B + Home**: a generic gamepad for Android TVs without Xbox support; turn the controller on with
  B + Home to use it.

## Names

One name of your own goes into every mode, with the mode's ending: "(SInput)", "(X/S)" over Bluetooth, "(XUSB)" by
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
