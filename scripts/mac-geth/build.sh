#!/usr/bin/env bash
# Builds the macOS geth (N2, #197) and packs it the way the official geth
# archives are laid out: <GETH_ARCHIVE_DIR>.tar.gz holding <GETH_ARCHIVE_DIR>/geth.
#
# go-ethereum publishes no darwin-arm64 build after 1.15.6, so it is built
# here from the pinned tag with CGO on, the way upstream builds it
# (build/ci.go install), with the Go of upstream's build/checksums.txt
# (.go-version). The release workflow builds it on two runners and requires
# the same bytes; the sha256 pins are in resources/node-binaries/pins.json.
# The archive is packed deterministically (fixed owner and mtime, ustar,
# gzip -n), so its sha256 is reproducible too.
#
# Runs on an Apple Silicon Mac (the release job's macos runner). Needs git,
# the Xcode command line tools, and that Go release on PATH.
#
# Usage: build.sh <out-dir>
set -euo pipefail

script_dir=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=geth.env
. "$script_dir/geth.env"
out_dir=${1:?usage: build.sh <out-dir>}
go_version=$(tr -d '[:space:]' <"$script_dir/.go-version")
# 2026-12-03, the v1.17.11 release day: any fixed value works.
readonly ARCHIVE_MTIME=202612030000

fail() {
  echo "::error::mac geth: $*" >&2
  exit 1
}

[ "$(uname -s)" = Darwin ] || fail "build it on macOS, not $(uname -s)"
[ "$(uname -m)" = arm64 ] || fail "build it on Apple Silicon, not $(uname -m)"
actual_go=$(go env GOVERSION)
[ "$actual_go" = "go$go_version" ] ||
  fail "needs go$go_version (scripts/mac-geth/.go-version), found $actual_go"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
src="$work/src"

git clone --quiet --depth 1 --branch "$GETH_TAG" "$GETH_REPO" "$src"
head=$(git -C "$src" rev-parse HEAD)
[ "$head" = "$GETH_COMMIT" ] || fail "$GETH_TAG is $head, expected $GETH_COMMIT"
# On a detached HEAD ci.go leaves the commit date out of `geth version`.
git -C "$src" checkout --quiet -b "build-$GETH_TAG"

# Under GitHub Actions ci.go takes the commit from GITHUB_SHA, which is this
# app's commit, not geth's; without CI it reads the clone's own git data.
(cd "$src" && env -u CI -u GITHUB_ACTIONS CGO_ENABLED=1 go run build/ci.go install ./cmd/geth)
built="$src/build/bin/geth"
bash "$script_dir/check-app.sh" "$built"

stage="$work/stage"
mkdir -p "$stage/$GETH_ARCHIVE_DIR" "$out_dir"
chmod 0755 "$stage/$GETH_ARCHIVE_DIR"
install -m 0755 "$built" "$stage/$GETH_ARCHIVE_DIR/geth"
touch -t "$ARCHIVE_MTIME" "$stage/$GETH_ARCHIVE_DIR/geth" "$stage/$GETH_ARCHIVE_DIR"
archive="$(cd "$out_dir" && pwd)/$GETH_ARCHIVE_DIR.tar.gz"
(cd "$stage" && COPYFILE_DISABLE=1 tar --format ustar --uid 0 --gid 0 \
  --uname root --gname wheel --no-xattrs --no-mac-metadata \
  -cf - "$GETH_ARCHIVE_DIR" | gzip -n -9 >"$archive")

echo "geth darwin-arm64 binary sha256: $(shasum -a 256 "$built" | cut -d ' ' -f 1)"
echo "geth darwin-arm64 archive sha256: $(shasum -a 256 "$archive" | cut -d ' ' -f 1)"
echo "geth darwin-arm64 archive bytes: $(stat -f %z "$archive")"
echo "Wrote $archive"
