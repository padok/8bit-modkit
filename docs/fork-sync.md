<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
# Where the tweaks come from: the toolkit fork

Every firmware tweak 8bit-modkit installs is a recipe from
[arithon-f/8bitdo-ultimate-2c-toolkit](https://github.com/arithon-f/8bitdo-ultimate-2c-toolkit). 8bit-modkit doesn't
carry the toolkit's sources; it carries a catalog exported from them (`catalog/*.json`: edits, hashes and texts, never
8BitDo's bytes), and golden tests that check every build is byte for byte the toolkit's.

The firmware itself never comes from us: the page builds on the owner's own backup, or on 8BitDo's file the owner
chooses, checked by its SHA-256.

## The fork and its `modkit` branch

Our changes to the firmware are pull requests to arithon. So owners don't wait for them to be merged, the catalog comes
from our fork, [padok/8bitdo-ultimate-2c-toolkit](https://github.com/padok/8bitdo-ultimate-2c-toolkit), branch
`modkit`: arithon's latest release with our still-open pull requests applied on top, in order.

- `tools/upstream.json` pins the commit of `modkit` the catalog was exported from, and the arithon release it sits on
  (the entry marked `pin`). `tools/fork_sync.py show` prints it.
- `tools/rebuild_modkit_branch.sh <fork checkout> [--tag <release or commit>] <PR branches...>` rebuilds `modkit`:
  from arithon's latest non-prerelease release (or `--tag`), then each PR branch's own commits. Commits arithon has
  already taken drop out by themselves; a commit that doesn't apply stops it with the branch, the commit and the
  files, and `modkit` stays as it was. It never pushes.
- Why the toolkit's sources don't move into this repository: its tree carries bytes that match 8BitDo's firmware
  (blobs, test fixtures), and none of those may enter our history.

## When arithon publishes a release

The Fork sync workflow (`.github/workflows/fork-sync.yml`, daily and by hand) opens an issue for it. Then, by a
person, in the fork checkout:

1. `tools/rebuild_modkit_branch.sh <fork checkout> --tag <new release> <the PR branches still open>`; when a PR
   branch stops it, rebase that branch on the release first.
2. The toolkit's own tests with real stock (`U2C_STOCK_DAT`), and its firmware rebuild with the pinned tc32 toolchain:
   the blobs must come out identical.
3. Push `modkit` (`git push --force-with-lease origin modkit`).

## When `modkit` moves

The workflow sees the fork's `modkit` head differ from the pin. It re-exports the catalog and goldens from that
commit with the stock firmware from the repository's secrets, moves the pin, runs the whole check as ci.yml does and
opens a pull request "Toolkit <commit> (arithon vX.Y.Z)". It never merges. If anything fails, the pull request is a
draft with the end of the log. A person reads the toolkit's changes and the catalog diff, adds the CHANGELOG entry
and merges; anything that changes what is written to a controller is tested on hardware by a person first.

By hand, the same: `python3 tools/export_catalog.py <toolkit> catalog/ <stock bank A> <dongle backup>`,
`tools/make_golden.py`, `tools/make_dongle_golden.py`, then `python3 tools/fork_sync.py pin <commit> <release>`.
`tools/upstream_watch.py --mark` never moves the pin.

## Setting it up (repository settings)

- Secrets `MODKIT_STOCK_XZ_B64_1` / `_2`: the controller's 1.09 bank A, as ci.yml already uses.
- Secret `MODKIT_DONGLE_XZ_B64_1` (and `_2` only if it doesn't fit): the dongle's 1.03 bank A (offset 0x6000, 40 KB of
  a full backup), `xz -9 | base64 -w0`. The workflow checks its SHA-256 (15caaa7c…).
- Optional secret `MODKIT_SYNC_TOKEN`: a fine-grained token for this repository only, with Contents and Pull requests
  read and write. Pull requests opened with the workflow's own token don't start ci.yml; with this token they do.
- Settings → Actions → General: "Allow GitHub Actions to create and approve pull requests" (needed without the token).

## If arithon stops

Nothing breaks. The fork simply stops rebasing: `modkit` stays on the last release with our changes on it, and new
tweaks go straight onto `modkit` in the fork. The catalog keeps coming from there through the same workflow.
