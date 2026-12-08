#!/usr/bin/env bash
# Turns a check.js result folder into a bump PR or an issue (doc 2.2, #198).
#
# - current: nothing.
# - failed: an issue, or a comment on the open issue with the same title.
# - bump: the bump commit on the bot-owned branch from branch.txt, rebuilt
#   from BASE_BRANCH and force-pushed, then the open PR from that branch is
#   updated or a new one is opened. If the PR with the same title is
#   already open, nothing changes. If GitHub refuses to open the PR, an
#   issue links the branch. geth also gets the macOS build issue.
#
# Nothing here merges anything.
#
# Usage: publish.sh <outDir>
# Env: GH_TOKEN, BASE_BRANCH, GITHUB_REPOSITORY
set -euo pipefail

out=$(cd "${1:?usage: publish.sh <outDir>}" && pwd)
: "${BASE_BRANCH:?BASE_BRANCH is required}"
: "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is required}"
script_dir=$(cd "$(dirname "$0")" && pwd)
repo_root=$(cd "$script_dir/../.." && pwd)
readonly BOT_NAME="github-actions[bot]"
readonly BOT_EMAIL="41898282+github-actions[bot]@users.noreply.github.com"
# gh issue list returns the most recent first; the check's own issues are few.
readonly ISSUE_LIST_LIMIT=200

status=$(jq -r .status "$out/result.json")
client=$(jq -r .client "$out/result.json")

# Opens an issue, or comments on the open issue that has the same title.
# $1: the file holding the title, $2: the file holding the body.
open_issue() {
  local title existing
  title=$(cat "$1")
  existing=$(gh issue list --repo "$GITHUB_REPOSITORY" --state open \
    --limit "$ISSUE_LIST_LIMIT" --json number,title |
    jq -r --arg title "$title" 'first(.[] | select(.title == $title) | .number) // empty')
  if [ -n "$existing" ]; then
    gh issue comment "$existing" --repo "$GITHUB_REPOSITORY" --body-file "$2"
  else
    gh issue create --repo "$GITHUB_REPOSITORY" --title "$title" --body-file "$2"
  fi
}

commit_bump() {
  local branch=$1 title=$2
  cd "$repo_root"
  git fetch --depth 1 origin "+refs/heads/$BASE_BRANCH:refs/remotes/origin/$BASE_BRANCH"
  git switch --force-create "$branch" "origin/$BASE_BRANCH"
  cp "$out/pins.json" resources/node-binaries/pins.json
  if [ "$client" = geth ]; then
    cp "$out/geth.env" scripts/mac-geth/geth.env
  fi
  git -c user.name="$BOT_NAME" -c user.email="$BOT_EMAIL" commit --all --message "$title"
  # The branch belongs to this workflow and is rebuilt from the base each run.
  git push --force origin "$branch"
}

publish_bump() {
  local branch title open_pr pr_number pr_title
  branch=$(cat "$out/branch.txt")
  title=$(cat "$out/pr-title.txt")
  open_pr=$(gh pr list --repo "$GITHUB_REPOSITORY" --head "$branch" --state open \
    --json number,title --jq 'first(.[]) // {}')
  pr_number=$(jq -r '.number // empty' <<<"$open_pr")
  pr_title=$(jq -r '.title // empty' <<<"$open_pr")
  if [ "$pr_title" = "$title" ]; then
    echo "PR #$pr_number \"$title\" is already open"
    return
  fi

  commit_bump "$branch" "$title"
  if [ -n "$pr_number" ]; then
    # gh pr edit fails on this repository; the REST call does not.
    gh api --method PATCH "repos/$GITHUB_REPOSITORY/pulls/$pr_number" \
      -f title="$title" -F body=@"$out/pr-body.md" >/dev/null
    echo "Updated PR #$pr_number to \"$title\""
  elif ! gh pr create --repo "$GITHUB_REPOSITORY" --base "$BASE_BRANCH" \
    --head "$branch" --title "$title" --body-file "$out/pr-body.md"; then
    echo "::warning::GitHub refused to open the PR; opening an issue instead"
    open_issue "$out/refused-issue-title.txt" "$out/refused-issue-body.md"
  fi
  if [ "$client" = geth ]; then
    open_issue "$out/mac-issue-title.txt" "$out/mac-issue-body.md"
  fi
}

case "$status" in
  current) echo "$client is current" ;;
  failed) open_issue "$out/issue-title.txt" "$out/issue-body.md" ;;
  bump) publish_bump ;;
  *)
    echo "::error::unknown status: $status" >&2
    exit 1
    ;;
esac
