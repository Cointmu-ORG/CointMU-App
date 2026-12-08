#!/usr/bin/env bash
# Compares the macOS geth archives of the two release runners (they must be
# byte-identical, N2) and checks them against pins.json (geth, darwin-arm64).
# Prints the values to pin. With REQUIRE_PIN=1 (a real release) a missing pin
# fails; otherwise (the dry run) it only warns.
#
# Usage: check-pins.sh <archive-from-runner-1> <archive-from-runner-2>
set -euo pipefail

script_dir=$(cd "$(dirname "$0")" && pwd)
repo_root=$(cd "$script_dir/../.." && pwd)
# shellcheck source=geth.env
. "$script_dir/geth.env"
readonly PINS="$repo_root/resources/node-binaries/pins.json"
readonly REPOSITORY=${GITHUB_REPOSITORY:-Cointmu-ORG/CointMU-App}

fail() {
  echo "::error::mac geth pins: $*" >&2
  exit 1
}

first=${1:?usage: check-pins.sh <archive-1> <archive-2>}
second=${2:?usage: check-pins.sh <archive-1> <archive-2>}
cmp -s "$first" "$second" ||
  fail "the two runners built different archives: the build is not reproducible"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
tar -xzf "$first" -C "$work" "$GETH_ARCHIVE_DIR/geth"
url="https://github.com/$REPOSITORY/releases/download/$GETH_RELEASE_TAG/$GETH_ARCHIVE_DIR.tar.gz"
built=$(jq -n \
  --arg url "$url" \
  --arg archiveSha256 "$(sha256sum "$first" | cut -d ' ' -f 1)" \
  --argjson archiveBytes "$(stat -c %s "$first")" \
  --arg binaryPath "$GETH_ARCHIVE_DIR/geth" \
  --arg binarySha256 "$(sha256sum "$work/$GETH_ARCHIVE_DIR/geth" | cut -d ' ' -f 1)" \
  '{url: $url, archiveSha256: $archiveSha256, archiveBytes: $archiveBytes,
    binaryPath: $binaryPath, binarySha256: $binarySha256}')
echo "Both runners built the same archive. pins.json geth darwin-arm64:"
echo "$built"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  printf '### macOS geth %s\n```json\n%s\n```\n' "$GETH_VERSION" "$built" >>"$GITHUB_STEP_SUMMARY"
fi

[ "$(jq -r .geth.version "$PINS")" = "$GETH_VERSION" ] ||
  fail "pins.json pins geth $(jq -r .geth.version "$PINS"), geth.env builds $GETH_VERSION"
pinned=$(jq -c '.geth.platforms["darwin-arm64"] // empty' "$PINS")
if [ -z "$pinned" ]; then
  [ "${REQUIRE_PIN:-0}" = 1 ] && fail "pins.json has no geth darwin-arm64 entry"
  echo "::warning::pins.json has no geth darwin-arm64 entry yet: pin the values above"
  exit 0
fi
[ "$(jq -S . <<<"$pinned")" = "$(jq -S . <<<"$built")" ] ||
  fail "the build does not match pins.json: $pinned"
echo "The build matches pins.json"
