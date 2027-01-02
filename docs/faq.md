# FAQ

**Is this from 8BitDo?** No. It's unofficial and not affiliated with or endorsed by 8BitDo. It is free software
(GPL-3.0) built on arithon's toolkit.

**Can it break my controller?** A write can go wrong, so there's no warranty. But the update-mode code that writes the
firmware is never changed, a backup is required before the first change, and Restore can always put back your backup
or 8BitDo's original firmware. See [Recovery](recovery.md).

**Does the site send anything anywhere?** No. Everything runs in your browser; backups stay in the browser and in the
files you save. The site loads only its own files.

**Why Chrome or Edge only?** The site talks to the controller over USB with WebHID, which Chromium browsers have
(Chrome, Edge, Opera, Brave, Vivaldi) on Windows, macOS, Linux, ChromeOS and Android. Firefox and Safari don't.

**On Linux the browser lists no controller.** Your user needs access to the controller's hidraw device. A udev rule for
8BitDo's vendor ID does it, for example `/etc/udev/rules.d/70-8bitdo.rules` with
`KERNEL=="hidraw*", ATTRS{idVendor}=="2dc8", TAG+="uaccess"` (and `045e` with `ATTRS{idProduct}=="028e"` for the Xbox 360
cable mode), then unplug and plug in again.

**Can I use it on a Steam Deck?** Yes, in Desktop Mode with Chrome or Edge from Discover, with the controller by cable
(USB-C). Then pair it over Bluetooth in Game Mode.

**Where does 8BitDo's firmware come from?** From you: from your own backup (if your controller had 1.09 when you backed
it up), or from 8BitDo's firmware file that you download from 8BitDo and choose. The page checks it by its known
checksum. This project never includes, hosts or downloads it.

**Why does a backup file need to be saved?** The copy in the browser is lost when the site's data is cleared, and it
isn't there on another computer. The page reminds you after every backup until you save or dismiss it.

**Steam shows a PlayStation layout or wrong buttons after a reconnect (SInput).** Steam's SDL build sometimes falls back
to a generic mapping on reconnect with SInput; turn the controller off and on again, or use the Bluetooth mode *8BitDo
Ultimate 2* (the SteamOS / Steam preset), which hasn't had this. The fix is in SDL after 3.4.0.

**The controller turns off when I hold Home with the stick (Steam's mouse).** Use the Home hold time tweak with
"restart": other input while Home is held starts the time again. The hardware still turns off after about 10 seconds
of Home held, whatever the firmware does.

**The Tuning tab doesn't find my controller by cable.** With the USB mode *Xbox 360* installed, the cable
connection is an Xbox 360 pad, which the browser can't reach. Install again with the USB mode *8BitDo's own* to tune the
controller, then change it back if you want it. No preset chooses Xbox 360.

**Two 2Cs in Steam swap or replace each other.** Give each its own name (Settings card, Controller name) and install
again: with different names Steam lists them as two controllers. In SInput mode Steam still keeps their layouts by the
order they connect in, not per controller: the first 2C to connect gets the first layout. Switch them on in the same
order, or give both the same layout. Better: the Bluetooth mode *8BitDo Ultimate 2* (the SteamOS / Steam preset): Steam
then sees an 8BitDo Ultimate 2 Wireless, a controller it knows by its Bluetooth address, so each 2C keeps its own
layout (tried on a Steam Deck with two 2Cs). Pairing again gives the controller a new address, so Steam treats it
as new and its layout has to be chosen again.

**Diagnostics' vibration test does nothing by cable on Windows.** Chrome can't make the 2C vibrate by cable there;
Windows' own Xbox driver and games can. Over Bluetooth, or in a game, it vibrates as set in the Tuning tab.

**Do I have to pair again?** After changing the Bluetooth mode or name, yes: remove the controller from the
system's Bluetooth devices and pair it again.

**My controller isn't supported.** Open a "new controller" issue with what it is and its firmware version.
