#!/usr/bin/env bash
# Checks a macOS geth binary (N2, #197): an ad-hoc signed arm64 executable
# whose `geth version` reports the pinned version and commit (geth.env).
#
# Usage: check-app.sh <path/to/geth>
set -euo pipefail

script_dir=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=geth.env
. "$script_dir/geth.env"

fail() {
  echo "::error::mac geth check: $*" >&2
  exit 1
}

geth=${1:?usage: check-app.sh <path/to/geth>}
[ -x "$geth" ] || fail "$geth is missing or not executable"

file "$geth" | grep -q 'Mach-O 64-bit executable arm64' ||
  fail "not an arm64 executable: $(file "$geth")"
# The arm64 linker signs ad hoc; macOS kills an unsigned arm64 binary.
codesign --verify --strict --verbose=2 "$geth"

version=$("$geth" version)
echo "$version"
grep -qx "Version: $GETH_VERSION-stable" <<<"$version" ||
  fail "expected Version: $GETH_VERSION-stable"
grep -qx "Git Commit: $GETH_COMMIT" <<<"$version" ||
  fail "expected Git Commit: $GETH_COMMIT"
grep -qx "Architecture: arm64" <<<"$version" || fail "expected Architecture: arm64"
echo "mac geth check passed"
