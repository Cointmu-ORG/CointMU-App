#!/usr/bin/env bash
# Publishes the checked macOS geth archive on the fixed release GETH_RELEASE_TAG
# (O4), which the app downloads from (pins.json). The release is a prerelease
# made with --latest=false, so it never becomes "Latest": the macOS update
# check reads releases/latest/download/latest-mac.yml. Idempotent: an asset
# already there must be byte-identical, and is never replaced.
#
# Needs GH_TOKEN (contents: write), GITHUB_REPOSITORY and GITHUB_SHA.
# Usage: publish.sh <archive>
set -euo pipefail

script_dir=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=geth.env
. "$script_dir/geth.env"

fail() {
  echo "::error::mac geth publish: $*" >&2
  exit 1
}

archive=${1:?usage: publish.sh <archive>}
name=$(basename "$archive")
[ "$name" = "$GETH_ARCHIVE_DIR.tar.gz" ] || fail "unexpected archive name $name"
repo=${GITHUB_REPOSITORY:?}

count=$(gh api "repos/$repo/releases?per_page=100" \
  --jq "[.[] | select(.tag_name == \"$GETH_RELEASE_TAG\")] | length")
if [ "$count" -eq 0 ]; then
  gh release create "$GETH_RELEASE_TAG" --repo "$repo" --target "${GITHUB_SHA:?}" \
    --prerelease --latest=false --title "geth $GETH_VERSION for macOS arm64" \
    --notes "geth $GETH_VERSION ($GETH_COMMIT) built for macOS arm64 by the CointMU App release workflow (two runners, same bytes). CointMU downloads it on first use and checks it against the sha256 pinned in the app. Not an app release."
fi

release=$(gh api "repos/$repo/releases/tags/$GETH_RELEASE_TAG")
[ "$(jq -r .prerelease <<<"$release")" = true ] ||
  fail "$GETH_RELEASE_TAG is not a prerelease"
if jq -e --arg name "$name" '.assets[] | select(.name == $name)' <<<"$release" >/dev/null; then
  existing=$(mktemp -d)
  trap 'rm -rf "$existing"' EXIT
  gh release download "$GETH_RELEASE_TAG" --repo "$repo" --pattern "$name" --dir "$existing"
  cmp -s "$archive" "$existing/$name" ||
    fail "$GETH_RELEASE_TAG already has a different $name"
  echo "$name is already published and identical"
else
  gh release upload "$GETH_RELEASE_TAG" "$archive" --repo "$repo"
  echo "Published $name on $GETH_RELEASE_TAG"
fi
