#!/usr/bin/env bash
# SPDX-FileCopyrightText: Ruben Talstra
# SPDX-License-Identifier: Apache-2.0
# The screenshot guard (no requirement governs it: our own design, #458).
# docs/screens.md shows the screenshots `pnpm docs:screenshots` writes to
# docs/screenshots/, and the two stay in step:
#
#   * every image docs/screens.md shows (`](screenshots/<file>)`) exists;
#   * every file in docs/screenshots/ is named in docs/screens.md.
#
# Usage:
#   scripts/checks/screenshots.sh
#   scripts/checks/screenshots.sh --self-test
#
# Exit 0 when they agree, 1 when they do not, 2 on a usage error.
set -euo pipefail
export LC_ALL=C

usage() {
  sed -n '/^# Usage:/,/^$/p' "$0" | sed 's/^# \{0,1\}//' >&2
  exit 2
}

# check <root>: holds <root>/docs/screens.md and <root>/docs/screenshots/ to each other.
check() {
  local page="$1/docs/screens.md" dir="$1/docs/screenshots"
  local named files missing unnamed status=0 name
  [[ -f "$page" ]] || { echo "::error::screenshots: docs/screens.md is missing" >&2; return 1; }
  [[ -d "$dir" ]] || { echo "::error::screenshots: docs/screenshots/ is missing" >&2; return 1; }
  named="$(grep -oE '\]\(screenshots/[^)[:space:]]+\)' "$page" | sed -E 's|^\]\(screenshots/||; s|\)$||' | sort -u || true)"
  files="$(find "$dir" -mindepth 1 -maxdepth 1 ! -name '.*' -exec basename {} \; | sort -u)"
  if [[ -z "$named" ]]; then
    echo "::error::screenshots: docs/screens.md names no screenshot" >&2
    return 1
  fi
  missing="$(comm -23 <(printf '%s\n' "$named") <(printf '%s\n' "$files"))"
  unnamed="$(comm -13 <(printf '%s\n' "$named") <(printf '%s\n' "$files"))"
  while IFS= read -r name; do
    [[ -n "$name" ]] || continue
    echo "::error::screenshots: docs/screens.md names screenshots/$name, which docs/screenshots/ lacks" >&2
    status=1
  done <<< "$missing"
  while IFS= read -r name; do
    [[ -n "$name" ]] || continue
    echo "::error::screenshots: docs/screenshots/$name is not named in docs/screens.md" >&2
    status=1
  done <<< "$unnamed"
  if [[ "$status" -ne 0 ]]; then
    echo "screenshots: run \`pnpm docs:screenshots\` and keep docs/screens.md in step (docs/release.md)." >&2
    return 1
  fi
  echo "screenshots: docs/screens.md and docs/screenshots/ name the same $(printf '%s\n' "$named" | wc -l | tr -d ' ') images."
}

self_test() {
  local status
  work="$(mktemp -d)"
  trap 'rm -rf -- "$work"' EXIT

  fresh() {
    rm -rf -- "$work/repo"
    mkdir -p "$work/repo/docs/screenshots"
    printf '# Screens\n\n![The overview](screenshots/a-overview.png)\n\n![The list](screenshots/b-list.png)\n' \
      > "$work/repo/docs/screens.md"
    : > "$work/repo/docs/screenshots/a-overview.png"
    : > "$work/repo/docs/screenshots/b-list.png"
  }
  # expect NAME WANT: the check over the scratch repository exits WANT.
  expect() {
    local name=$1 want=$2
    status=0
    check "$work/repo" > "$work/out" 2>&1 || status=$?
    if [[ "$status" -ne "$want" ]]; then
      cat "$work/out" >&2
      echo "screenshots: self-test failed: $name exited $status, wanted $want." >&2
      exit 1
    fi
  }

  fresh; expect "a page and a folder that agree" 0
  fresh; : > "$work/repo/docs/screenshots/.DS_Store"; expect "a hidden file in the folder" 0
  fresh; rm "$work/repo/docs/screenshots/b-list.png"; expect "a named image that is missing" 1
  fresh; : > "$work/repo/docs/screenshots/c-extra.png"; expect "an image the page does not name" 1
  fresh; printf '# Screens\n' > "$work/repo/docs/screens.md"; expect "a page that names no image" 1
  fresh; rm "$work/repo/docs/screens.md"; expect "no page" 1
  fresh; rm -r "$work/repo/docs/screenshots"; expect "no folder" 1
  echo "screenshots: self-test passed."
}

case "$#:${1:-}" in
  1:--self-test) self_test ;;
  1:*) usage ;;
  0:) check "$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)" ;;
  *) usage ;;
esac
