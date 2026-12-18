# Contributing

Thanks for helping. 8bit-modkit is for owners of the 8BitDo Ultimate 2C: every change should keep the page safe and
plain to use.

## Reporting a problem

Open an [issue](https://github.com/padok/8bit-modkit/issues/new/choose) and pick the form: a bug, a tweak request or a
new controller. For a bug, paste the page's problem report (Diagnostics → Problem Report): it lists the browser,
system, devices and firmware, and nothing personal. **Never attach a backup or firmware file**: they hold 8BitDo's
firmware, which can't be shared here.

Security problems go privately: see [SECURITY.md](SECURITY.md).

## Changing the code

1. Read [AGENTS.md](AGENTS.md): the hard rules (no 8BitDo bytes anywhere, tests never write to a device, generated
   files only through their tools), the map of the repository and the commands CI runs.
2. Fork, branch off `main`, and work test-first.
3. Run the checks from AGENTS.md. Tests that need 8BitDo's firmware read your own copy and skip without it; CI runs
   them with its own.
4. Open a pull request: what it changes for owners, how you tested it, and whether anything was tried on real hardware.
   Add a line under *Unreleased* in CHANGELOG.md.

Every change goes through a pull request; `main` needs CI green and is merged by squash.

## Firmware tweaks

New tweaks start in the toolkit (arithon-f/8bitdo-ultimate-2c-toolkit) as a recipe with its own checks, and come here
through the catalog export. See "Adding a tweak" in AGENTS.md.

## Conduct

Be kind and specific: [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

By contributing you agree that your work is published under the GPL-3.0-or-later.
