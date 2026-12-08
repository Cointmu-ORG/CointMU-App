#!/usr/bin/env bash
# Turns a check.js result folder into an issue (doc 2.2, #198). It opens no
# PR and pushes nothing: CI does not run on PRs opened with GITHUB_TOKEN, so
# a maintainer opens the bump PR from the values in the issue.
#
# - current: nothing.
# - failed: an issue, or a comment on the open issue with the same title.
# - bump: one open issue per client. The same title open: nothing. An older
#   version's bump issue open: its title and body are replaced. Else a new
#   issue.
#
# Usage: publish.sh <outDir>
# Env: GH_TOKEN, GITHUB_REPOSITORY
set -euo pipefail

out=$(cd "${1:?usage: publish.sh <outDir>}" && pwd)
: "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is required}"
# gh issue list returns the most recent first; the check's own issues are few.
readonly ISSUE_LIST_LIMIT=200

status=$(jq -r .status "$out/result.json")
client=$(jq -r .client "$out/result.json")
title=$(cat "$out/issue-title.txt" 2>/dev/null || true)

open_issues() {
  gh issue list --repo "$GITHUB_REPOSITORY" --state open \
    --limit "$ISSUE_LIST_LIMIT" --json number,title
}

publish_failure() {
  local existing
  existing=$(open_issues |
    jq -r --arg title "$title" 'first(.[] | select(.title == $title) | .number) // empty')
  if [ -n "$existing" ]; then
    gh issue comment "$existing" --repo "$GITHUB_REPOSITORY" --body-file "$out/issue-body.md"
  else
    gh issue create --repo "$GITHUB_REPOSITORY" --title "$title" --body-file "$out/issue-body.md"
  fi
}

publish_bump() {
  local existing number open_title
  # "<number>\t<title>" of the open bump issue; the prefix is bumpTitle's.
  existing=$(open_issues | jq -r --arg prefix "chore(node): bump $client to " \
    'first(.[] | select(.title | startswith($prefix)) | "\(.number)\t\(.title)") // empty')
  number=${existing%%$'\t'*}
  open_title=${existing#*$'\t'}
  if [ -z "$existing" ]; then
    gh issue create --repo "$GITHUB_REPOSITORY" --title "$title" --body-file "$out/issue-body.md"
  elif [ "$open_title" = "$title" ]; then
    echo "Issue #$number \"$title\" is already open"
  else
    gh api --method PATCH "repos/$GITHUB_REPOSITORY/issues/$number" \
      -f title="$title" -F body=@"$out/issue-body.md" >/dev/null
    echo "Updated issue #$number to \"$title\""
  fi
}

case "$status" in
  current) echo "$client is current" ;;
  failed) publish_failure ;;
  bump) publish_bump ;;
  *)
    echo "::error::unknown status: $status" >&2
    exit 1
    ;;
esac
