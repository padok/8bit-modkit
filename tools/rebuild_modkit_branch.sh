#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Rebuild the toolkit fork's `modkit` branch: arithon's release tag with our still-open PR branches applied in order.
#
#   tools/rebuild_modkit_branch.sh <toolkit checkout> [--tag vX.Y.Z] [--force] <pr branch>...
#   e.g. tools/rebuild_modkit_branch.sh ~/src/8bitdo-ultimate-2c-toolkit pr/fixes-home-hold pr/names pr/battery-breathe pr/sinput
#
# --tag also takes any commit (e.g. upstream/main) when the PRs need arithon's commits after the release: in 2026-12
# pr/battery-breathe touches README.md, which arithon rewrote after v1.3.1, so modkit sits on upstream/main.
# Without --tag: arithon's latest release tag that isn't a pre-release (vX.Y.Z, no suffix), from the `upstream` remote.
# Each PR branch contributes its commits that aren't in the release yet, compared by patch (git cherry): a PR arithon
# has merged contributes nothing and drops out; commits shared by stacked branches are picked once. Merge commits are
# never picked. A conflict stops it: the cherry-pick is aborted, `modkit` stays where it was, and it says which commit.
# Local only: it never pushes. Afterwards: run the toolkit's tests with real stock, then push `modkit` to the fork.
set -euo pipefail

die() { echo "rebuild_modkit_branch: $*" >&2; exit 1; }

[ $# -ge 1 ] || die "usage: $0 <toolkit checkout> [--tag vX.Y.Z] [--force] <pr branch>..."
repo=$1; shift
tag=""; force=0; branches=()
while [ $# -gt 0 ]; do
  case $1 in
    --tag) tag=${2:?--tag needs a value}; shift 2 ;;
    --force) force=1; shift ;;
    -*) die "unknown option $1" ;;
    *) branches+=("$1"); shift ;;
  esac
done
cd "$repo" || die "no checkout at $repo"
git rev-parse --git-dir >/dev/null 2>&1 || die "$repo is not a git checkout"
[ -z "$(git status --porcelain --untracked-files=no)" ] || die "$repo has uncommitted changes; commit or stash them first"

git remote get-url upstream >/dev/null 2>&1 || die "no 'upstream' remote (arithon-f/8bitdo-ultimate-2c-toolkit)"
git fetch --quiet --tags upstream
git rev-parse --verify --quiet upstream/main >/dev/null || die "no upstream/main"
if [ -z "$tag" ]; then
  tag=$(git tag --list 'v*' --sort=-v:refname | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | head -n1 || true)
  [ -n "$tag" ] || die "no release tag vX.Y.Z found"
fi
base=$(git rev-parse --verify --quiet "$tag^{commit}") || die "no tag $tag"

if git rev-parse --verify --quiet refs/heads/modkit >/dev/null && [ $force -eq 0 ]; then
  # the old branch is kept as modkit-prev so nothing is lost; --force skips that copy
  git branch -f modkit-prev modkit
fi

start=$(git symbolic-ref --quiet --short HEAD || git rev-parse HEAD)
work=modkit-rebuild-$$
git switch --quiet -c "$work" "$base"
cleanup() { git cherry-pick --abort >/dev/null 2>&1 || true; git switch --quiet --force "$start"; git branch -D "$work" >/dev/null 2>&1 || true; }

picked=0
for b in "${branches[@]}"; do
  git rev-parse --verify --quiet "$b^{commit}" >/dev/null || { cleanup; die "no branch $b"; }
  # '+' = a patch not yet in HEAD (the release plus what's picked so far), in order, oldest first
  # only the PR's own commits: those after where it left arithon's main (not main's own commits since the release)
  mapfile -t todo < <(git cherry HEAD "$b" "$(git merge-base "$b" upstream/main)" | awk '$1=="+"{print $2}')
  n=0
  for c in "${todo[@]}"; do
    [ "$(git rev-list --parents -n1 "$c" | wc -w)" -eq 2 ] || continue   # skip merges
    if ! git cherry-pick --allow-empty -x "$c" >/dev/null 2>&1; then
      files=$(git diff --name-only --diff-filter=U | tr '\n' ' ')
      cleanup
      die "$b: $(git log -1 --format='%h %s' "$c") does not apply on $tag (conflict in: ${files:-?}). Rebase $b on $tag first; modkit is unchanged."
    fi
    n=$((n + 1))
  done
  if [ $n -eq 0 ] && ! git merge-base --is-ancestor "$b" "$base" && git merge-base --is-ancestor "$b" upstream/main; then
    echo "$b: WARNING merged into arithon's main after $tag: not in modkit until arithon's next release (or pass --tag)"
  elif [ $n -eq 0 ]; then echo "$b: nothing left to apply (merged upstream or already in an earlier branch)"; else echo "$b: $n commit(s)"; fi
  picked=$((picked + n))
done

git branch -f modkit HEAD
git switch --quiet "$start"
git branch -D "$work" >/dev/null
echo "modkit = $tag + $picked commit(s): $(git rev-parse modkit)"
echo "next: the toolkit's tests with real stock, then: git push --force-with-lease origin modkit"
