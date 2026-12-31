# Recovery: when something went wrong

8bit-modkit never changes the controller's update-mode code (its bootloader). Whatever happened to the firmware, update
mode still works, and from there Restore puts back your backup or 8BitDo's original firmware 1.09.

## The install stopped halfway (cable pulled, computer asleep, tab closed)

The controller stays in update mode: the small light below the Home ring blinks white.

1. Open the site again in Chrome or Edge, connect the controller by cable.
2. Press **Connect** and choose the device the browser lists for update mode (ID 2dc8:3208).
3. Use **Restore**: your backup, or 8BitDo's original firmware 1.09.

## The controller doesn't start, or does something odd after an install

1. Turn it fully off: unplug the cable and hold **Home** for about 12 seconds, until it turns off.
2. Hold **LB + RB** while plugging in the cable. The small light below the Home ring blinks white: update mode.
3. On the site, **Connect**, choose it, and **Restore** your backup or the original firmware.

## To leave update mode without the app

Unplug the cable and hold Home for about 12 seconds, until it turns off. Then turn it on as usual.

## My backup isn't in the browser anymore

The copy kept in the browser is for that site and browser only; clearing the site's data deletes it. Restore asks for
your saved backup file (the one you saved with **Save to Disk**, named like `controller-<name>-<date>-<time>.bin`).
Without one, restore 8BitDo's original firmware 1.09: from another backup of yours that holds it, or from 8BitDo's
firmware file you choose (Original firmware from → 8BitDo's File). The page checks either by its known checksum.

## The dongle

The dongle has no buttons: the app puts it in update mode itself, checks it there against your backup before anything
is erased, and writes only its firmware. If a write is interrupted, the dongle stays in update mode, the app says so,
and Restore still works with the dongle plugged in on its own.

## After a restore

If you changed a Bluetooth tweak (Xbox, SInput or Ultimate 2 mode, the name), remove the controller from your system's Bluetooth
devices and pair it again. With **Several Bluetooth devices** installed before, pair every system again.

## Still stuck

Open an issue with the page's problem report (Diagnostics → Problem Report): which controller, which firmware, browser
and system, and what the page said. Never attach a backup file: it holds 8BitDo's firmware.
