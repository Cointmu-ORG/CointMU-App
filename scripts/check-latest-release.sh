#!/usr/bin/env bash
# Fails unless the repository's "Latest" release is an app release (vX.Y.Z).
# The macOS update check reads releases/latest/download/latest-mac.yml, so a
# helper release such as geth-darwin-1.17.11 must never become Latest.
#
# Needs GH_TOKEN and GITHUB_REPOSITORY.
set -euo pipefail

tag=$(gh api "repos/${GITHUB_REPOSITORY:?}/releases/latest" --jq .tag_name)
if [[ ! "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "::error::The Latest release is $tag, not an app release (vX.Y.Z): macOS update checks read releases/latest" >&2
  exit 1
fi
echo "Latest release is $tag"
