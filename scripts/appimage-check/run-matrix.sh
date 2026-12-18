#!/usr/bin/env bash
# AppImage check for the read-only 1.11 app: the real AppImage must start, must
# never run geth, and must leave no process behind however it ends. (Until 1.10
# this was the geth signal matrix of #90; 1.11 has no geth to shut down.)
# usage: run-matrix.sh <appimage> <workDir>
#   Creates a fresh test profile in <workDir>, runs every row, prints a verdict
#   table (also to $GITHUB_STEP_SUMMARY when set) and exits 1 if any row fails.
#   Needs: libfuse2, unprivileged user namespaces with capabilities, python3,
#   a display (e.g. xvfb-run). No network (loopback only).
set -u
IMG=$(realpath "$1"); W=$2
HERE=$(dirname "$(realpath "$0")")
mkdir -p "$W"; P=$(realpath "$W")/profile
node "$HERE/mkprofile.mjs" "$P" >/dev/null || exit 1
readonly TEST_CHAIN_ID=19129 START_TIMEOUT_S=120 EXIT_TIMEOUT_S=60
# 1.10 copied and started geth within seconds of APP_READY.
readonly GETH_WATCH_S=12
# Logged at the end of the app's startup, after the window and the tray.
readonly APP_READY='[Extension-Bridge] Listening on port'
# 1.10 ran geth from a copy in this folder, so it also betrays a geth that
# started and ended between two polls.
readonly GETH_COPIES=$P/xdg/CointMU/geth-bin
own_ns=$(readlink /proc/self/ns/net)
failed=0
table="| Row | main process | Verdict |\n|---|---|---|\n"

# Pids in the network namespace $1. Refuses an unknown namespace or our own:
# the caller may kill what this prints.
in_ns() {
  [ -n "$1" ] && [ "$1" != "$own_ns" ] || return 0
  # -lname takes a pattern, so the brackets of "net:[123]" are escaped.
  local pattern=${1//[/\\[}
  find /proc -mindepth 3 -maxdepth 3 -path '/proc/[0-9]*/ns/net' \
    -lname "${pattern//]/\\]}" 2>/dev/null | cut -d/ -f3
}

names() { local p; for p in $(in_ns "$1"); do cat "/proc/$p/comm" 2>/dev/null; done; }
has_geth() { [ -e "$GETH_COPIES" ] || names "$1" | grep -qi geth; }

# wait_for <seconds> <command...>: polls once a second; fails on timeout.
wait_for() {
  local left=$1; shift
  until "$@"; do [ "$left" -gt 0 ] || return 1; left=$((left - 1)); sleep 1; done
}
is_empty() { [ -z "$(in_ns "$1")" ]; }

# run <label> <signal> <how the main process must end, as reaper-ms.py logs it>
run() {
  local label=$1 signal=$2 want=$3 reaplog=$P/reap-$1.log applog=$P/app-$1.log
  local main ns="" ended="" why=()
  GETH_NETWORK_ID=$TEST_CHAIN_ID "$HERE/nsfuse.sh" "$P" "$label" \
    python3 "$HERE/reaper-ms.py" "$reaplog" "$IMG"
  wait_for "$START_TIMEOUT_S" grep -qs root-start "$reaplog"
  main=$(awk '/root-start/ {print $2}' "$reaplog")
  [ -n "$main" ] && ns=$(readlink "/proc/$main/ns/net")

  if [ -n "$ns" ] && wait_for "$START_TIMEOUT_S" grep -qsF "$APP_READY" "$applog"; then
    wait_for "$GETH_WATCH_S" has_geth "$ns" && why+=("geth was started")
    kill -s "$signal" "$main"
    wait_for "$EXIT_TIMEOUT_S" is_empty "$ns" || why+=("left running: $(names "$ns" | sort -u | paste -sd, -)")
    ended=$(awk -v m="$main" '$2 == m && !/root-start/ {print $NF}' "$reaplog")
    [ "$ended" = "$want" ] || why+=("main process ${ended:-did not end}, expected $want")
  else
    why+=("the app never started"); tail -20 "$applog"
  fi

  # A leftover app would hold the single-instance lock against the next row.
  local p; for p in $(in_ns "$ns"); do kill -KILL "$p" 2>/dev/null; done
  wait_for "$EXIT_TIMEOUT_S" is_empty "$ns"

  local reasons; reasons=$(IFS=';'; echo "${why[*]}")
  [ -n "$reasons" ] && failed=1
  table+="| $label | ${ended:--} | ${reasons:+FAIL: }${reasons:-PASS} |\n"
}

# The settings store's when-exit handler cleans up, then raises the signal
# again, so that is how the main process ends; a crash shows another one.
run term TERM signal=15
run int INT signal=2
run kill KILL signal=9

printf "%b" "$table"
[ -n "${GITHUB_STEP_SUMMARY:-}" ] && printf "## AppImage check\n\n%b" "$table" >> "$GITHUB_STEP_SUMMARY"
exit $failed
