# AGENTS.md

Instructions for anyone changing this repository, people and coding agents alike (Codex, Copilot, Cursor, Claude Code
and others read this file).

## Goal

8bit-modkit should become the tool owners of these controllers use: a web page (GitHub Pages) that backs up, installs
tweaks and restores, safely. Write for owners, not developers: plain steps, safe defaults, recovery always possible.

## The clean way

Take ideas from other projects (arithon's toolkit, SDL, others) and implement them the cleanest way for this project.
Don't keep another project's format, data or quirks only for parity. The firmware bytes a tweak writes are the
exception: they must stay identical to the toolkit's builds (the golden tests check that).

Where the page knowingly differs from the toolkit's page, it is written here:

- **Bluetooth mode** (0.1.5, Louis 2026-12-31): one choice (Xbox, Xbox Elite, Steam (SInput), 8BitDo Ultimate 2,
  8BitDo's own) in place of the toolkit's switch per mode. `adapt_page.py` hides those switches and fails if one
  changes upstream; `web/btmode.js` draws the choice, which ticks the same recipe keys (`tests/web/btmode.test.js`).
- **USB mode** (0.1.5, Louis 2027-01-02): the same for the cable, 8BitDo's own or Xbox 360, in place of the toolkit's
  switch Xbox 360 controller over cable. Same files, same key (`cable_360`).

## Hard rules

- **Never commit, host or ship 8BitDo firmware or any bytes of it**: no images, no .dat files, no backups, no fragments
  in the catalog, tests, fixtures, logs or the site. The original firmware comes only from the user's own backup or
  8BitDo's file they choose, checked by SHA-256. Tests that need it read the developer's own copy from
  `MODKIT_STOCK_PAYLOAD` / `web/dev/stock.bin.local` (git-ignored) and skip without it.
- **Tests never write to a real device.** Device flows are tested against the simulators (`crates/core/tests/sim.rs`,
  `web/dev/sim.js`). Hardware tests are done by people, by hand.
- **Golden builds only via `tools/make_golden.py`** (and `tools/make_dongle_golden.py`) with real stock; the JSON holds
  hashes, never bytes. Never edit `crates/core/tests/*golden.json` by hand.
- **The catalog only via `tools/export_catalog.py`** (toolkit checkout + your own stock file); never edit
  `catalog/*.json` by hand. Don't print or dump it either: it is large.
- **The page's upstream-derived parts only via `tools/adapt_page.py`**: `web/upstream/` is the toolkit's page as
  copied; `web/index.html` and `web/app.js` are generated from it. Never edit those three by hand.
- Unofficial, not affiliated with 8BitDo, no 8BitDo logo or artwork. GPL-3.0-or-later; an SPDX line in every source
  file; credit arithon's toolkit.
- Nothing the page does may send data anywhere; the page loads only its own files (see the CSP in `adapt_page.py`).

## Repository map

| Path | What |
|---|---|
| `crates/core` | modkit-core: catalog, building and identifying firmware (`firmware.rs`), planning (`plan.rs`), names, the controller and dongle protocols over any HID link (`proto.rs`, `ops.rs`, `dongle.rs`), the models and which device answers in update mode (`model.rs`), the Ultimate 2 Wireless, experimental (`u2w.rs`, `u2w_ops.rs`). No I/O of its own. |
| `crates/core/tests` | golden (against the toolkit, needs stock), sim (simulated devices), synthetic, catalog_clean (no stock bytes) |
| `crates/web` | modkit-web: WebAssembly bindings for the page |
| `catalog/` | `u2c.json`, `u2c-dongle.json`: the recipes, exported from the toolkit; `u2w.json` (+ `u2w-NOTICE.md`): the Ultimate 2 Wireless's, from sibwase's patcher via `tools/export_u2w_catalog.py` (never by hand) |
| `web/` | the site: `main.js` starts it, `backend.js` answers the page's calls, `hid.js` WebHID, `store.js` backups (IndexedDB), `remind.js` save reminders, `btmode.js` the Bluetooth and USB mode choices, `live.js` the Live View buttons, `glyphs/` their glyphs (Kenney, CC0), `modkit.css`; `dev/` local-only simulators |
| `tests/web` | node tests of the page's flows, store, page and HID lock |
| `tests/tools` | Python tests of the tools (no network) |
| `tools/` | `build_web.py` (wasm), `adapt_page.py`, `build_site.py` (the Pages folder, scanned), `export_catalog.py`, `make_golden.py`, `make_dongle_golden.py`, `export_u2w_catalog.py` + `make_u2w_golden.py` (Ultimate 2 Wireless, with `u2w_ref.py`), `import_glyphs.py`, `serve.py`, `upstream_watch.py` (what's new in the repos we take from, `upstream.json`), `fork_sync.py` (the catalog's pin), `rebuild_modkit_branch.sh` (the toolkit fork's `modkit` branch) |
| `docs/` | owner docs: recovery, controllers, FAQ |

## Build and test (as CI runs them)

```sh
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo clippy -p modkit-web --target wasm32-unknown-unknown -- -D warnings
cargo clippy -p modkit-web --target wasm32-unknown-unknown --features sim -- -D warnings
cargo test --workspace --exclude modkit-web
python tools/build_web.py                       # needs wasm-bindgen-cli 0.2.130
python tools/build_web.py --sim                 # web/pkg-sim: the Ultimate 2 Wireless on, for the node tests only
python tools/adapt_page.py && git diff --exit-code -- web/index.html web/app.js
node --test "tests/web/**/*.test.js"            # node 26
python -m unittest discover -s tests/tools
python tools/build_site.py                      # _site/, what Pages publishes
```

The Ultimate 2 Wireless is experimental and switched off in the normal build (web/pkg: CI's site, Pages, a release); the
core refuses it there. `build_web.py --u2w` (web/pkg-u2w) turns it on for a test version only, with
`build_site.py <out> --u2w`; `--sim` (web/pkg-sim) also accepts the simulator's made-up bootloader, for the node tests,
and `build_site.py` refuses it. No URL parameter or stored setting turns it on.

Rust comes from `rust-toolchain.toml`. `MODKIT_NO_STOCK=1` runs the tests as CI does without the stock secrets.
Work test-first: a failing test before each behaviour change.

## Adding a tweak

1. The tweak is a recipe in the toolkit (`u2c_customfw/firmware/recipes.py`): its edits, what it needs and conflicts
   with, its title and help. Make it there first, with the toolkit's own tests and an emulator check, as a pull
   request to arithon; then rebuild the fork's `modkit` branch with it (docs/fork-sync.md). The catalog comes only
   from that branch, at the commit `tools/upstream.json` pins; usually the Fork sync workflow does steps 2 and 3.
2. Export: `python3 tools/export_catalog.py <toolkit> catalog/ <your stock bank A> <your dongle 1.03 backup>`.
3. Golden: `python3 tools/make_golden.py <toolkit> <your stock> crates/core/tests/golden.json`; `cargo test` must show
   every build identical to the toolkit's.
4. The page: the tweak's row comes from `web/upstream/`; anything ours (texts, rules between tweaks) goes into
   `tools/adapt_page.py`, then regenerate. Add a node test for any rule the page enforces.
5. CHANGELOG.md under Unreleased, with whether it was tested on hardware.

## Watching upstream

Every now and then, `python3 tools/upstream_watch.py` lists the new commits in the repositories we take from
(`tools/upstream.json`: arithon's toolkit, the padok fork, SDL's SInput driver, Pad8Lab), since the commit last looked
at, and a new arithon release. Take what fits the clean way, then `--mark` records the heads; commit
`tools/upstream.json` with the change. `--mark` never moves the fork's pin: only `tools/fork_sync.py pin` does, together
with the catalog and goldens remade from that commit (the Fork sync workflow, docs/fork-sync.md).

Every change goes through a pull request with CI green.
