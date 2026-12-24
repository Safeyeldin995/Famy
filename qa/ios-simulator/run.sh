#!/usr/bin/env bash
# Starts the simulator build of the app and runs Maestro flows on it.
# Usage: run.sh <Famy.app> <out-dir> <flows...>, from the repository root.
#
# First a plain start without Maestro (a screenshot and "is it still running"), then the flows.
# Each flow gets a folder with Maestro's report and screenshots, the app's log, its crash reports
# and, when it failed with the app still running, its thread stacks. Exits 1 when a flow failed,
# the app crashed, or it reloaded a wrong number of times. Works with the bash 3.2 of macOS.
set -uo pipefail

APP="$1"
OUT="$2"
shift 2
APP_ID=com.famy.app
FLOWS_DIR="$PWD/mobile/maestro/journeys"
START_ROUNDS="${START_ROUNDS:-10}"
REPORTS="$HOME/Library/Logs/DiagnosticReports"
CRASH_RE='Terminating app due to uncaught exception|Fatal error:|Unhandled JS Exception|Library not loaded'
RESULTS="$OUT/results.tsv"
failed=0

log() { printf '[simulator %s] %s\n' "$(date -u +%H:%M:%S)" "$*"; }
die() { echo "::error::$*"; exit 1; }

mkdir -p "$OUT"
: > "$RESULTS"
[ -d "$APP" ] || die "No app at $APP."

# One of the runner's own iPhones: a plain iPhone 17 when it is there, else the first one.
iphones="$(xcrun simctl list devices available | grep -E '^ +iPhone ')"
UDID="$({ grep -E '^ +iPhone 17 \(' <<< "$iphones"; echo "$iphones"; } | grep -oE '[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}' | head -1)"
[ -n "$UDID" ] || die "The runner has no iPhone simulator."
log "simulator: $(grep "$UDID" <<< "$iphones")"
xcrun simctl bootstatus "$UDID" -b > "$OUT/boot.log" 2>&1 || die "The simulator did not start (boot.log)."
xcrun simctl install "$UDID" "$APP" || die "iOS refused to install the app."

log_pid=""
# React Native writes console lines at the info level, which iOS keeps only for a live reader.
log_start() {
  touch "$1/started"
  xcrun simctl spawn "$UDID" log stream --level info --style compact --predicate 'process == "Famy"' > "$1/app.log" 2>/dev/null &
  log_pid=$!
  sleep 2
}
# log_stop <dir>: also collects the crash. Sets CRASH to its first line, or nothing.
log_stop() {
  sleep 5 # iOS writes a crash report a moment later
  kill "$log_pid" 2>/dev/null
  wait "$log_pid" 2>/dev/null
  CRASH="$(grep -m1 -oE "($CRASH_RE).*" "$1/app.log" | cut -c1-200)"
  local report
  while IFS= read -r report; do
    cp "$report" "$1/"
    CRASH="${CRASH:-crash report $(basename "$report")}"
  done < <(find "$REPORTS" -name 'Famy*.ips' -newer "$1/started" 2>/dev/null)
}

# The app writes this line at every start and every reload, so: lines minus processes.
starts() { grep 'Running "main"' "$1/app.log" | grep -oE 'Famy\[[0-9]+' | sort -u | wc -l | tr -d ' '; }
reloads() { echo $(( $(grep -c 'Running "main"' "$1/app.log") - $(starts "$1") )); }

# expected_reloads <flow> <dir>: as in qa/maestro/run-emulator-flows.sh.
expected_reloads() {
  case "$1" in
    ios-first-screen) echo 2 ;;
    ios-start-loop) echo "$START_ROUNDS" ;;
    10-first-run) echo 3 ;;
    30-language-signed-in)
      if [ -n "$(find "$2" -name 'onboarding-1.png' 2>/dev/null)" ]; then echo 5; else echo 2; fi ;;
    31-language-signed-out) echo 5 ;;
  esac
}

# result <name> <passed|failed> <note>
result() {
  log "$1: $2. $3"
  printf '%s\t%s\t%s\n' "$1" "$2" "$3" >> "$RESULTS"
  [ "$2" = passed ] || failed=1
}

plain_start() {
  local dir="$OUT/plain-start" pid
  mkdir -p "$dir"
  log_start "$dir"
  pid="$(xcrun simctl launch "$UDID" "$APP_ID" | sed -n "s/^$APP_ID: //p")"
  sleep "${PLAIN_START_WAIT:-30}"
  xcrun simctl io "$UDID" screenshot "$dir/after-30-seconds.png" > /dev/null 2>&1
  if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then alive=1; else alive=0; fi
  log_stop "$dir"
  if [ -n "$CRASH" ]; then result plain-start failed "the app crashed when opened: $CRASH"
  elif [ "$alive" = 0 ]; then result plain-start failed "the app closed when opened"
  elif [ "$(starts "$dir")" = 0 ]; then result plain-start failed "the app runs, but its JavaScript never started"
  else result plain-start passed "still running after 30 seconds"
  fi
  xcrun simctl terminate "$UDID" "$APP_ID" 2>/dev/null
}

run_flow() {
  local flow="$1" dir="$OUT/$1" limit="${FLOW_LIMIT:-600}" status note="" expected count pid name env_args
  [ "$flow" != ios-start-loop ] || limit=$(( START_ROUNDS * 120 + 60 ))
  mkdir -p "$dir"
  [ -f "$FLOWS_DIR/$flow.yaml" ] || { result "$flow" failed "there is no such flow"; return; }
  env_args=(-e "START_ROUNDS=$START_ROUNDS")
  for name in CI_CUSTOMER_PHONE CI_PASSWORD; do
    if [ -n "${!name:-}" ]; then env_args+=(-e "$name=${!name}"); fi
  done
  log "---- $flow ----"
  log_start "$dir"
  # macOS has no `timeout`; the alarm stays with the process that replaces perl.
  perl -e 'alarm shift; exec @ARGV or die' "$limit" \
    maestro --device "$UDID" test "${env_args[@]}" --format junit --output "$dir/junit.xml" \
    --test-output-dir "$dir/maestro-output" "$FLOWS_DIR/$flow.yaml" > "$dir/maestro.log" 2>&1
  status=$?
  if [ "$status" -ne 0 ]; then
    xcrun simctl io "$UDID" screenshot "$dir/at-failure.png" > /dev/null 2>&1
    pid="$(xcrun simctl spawn "$UDID" launchctl list | awk -v app="UIKitApplication:$APP_ID" 'index($3, app) == 1 && $1 != "-" { print $1 }' | head -1)"
    if [ -n "$pid" ]; then sample "$pid" 3 -file "$dir/thread-stacks.txt" > /dev/null 2>&1; fi
    note="$(grep -E 'FAILED|Assertion|not found|Element|Exception' "$dir/maestro.log" | tail -1 | tr '\t' ' ' | cut -c1-200). "
    tail -15 "$dir/maestro.log" | sed 's/^/    /'
  fi
  log_stop "$dir"
  expected="$(expected_reloads "$flow" "$dir/maestro-output")"
  if [ -n "$expected" ]; then
    count="$(reloads "$dir")"
    note="${note}starts: $(starts "$dir"), reloads: $count of $expected. "
    [ "$count" = "$expected" ] || status=1
  fi
  if [ -n "$CRASH" ]; then
    note="${note}crash: $CRASH"
    status=1
  fi
  if [ "$status" -eq 0 ]; then result "$flow" passed "$note"; else result "$flow" failed "$note"; fi
}

plain_start
for flow in "$@"; do run_flow "$flow"; done

if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  {
    echo "### iOS simulator"
    echo ""
    echo "| Flow | Result | Notes |"
    echo "|---|---|---|"
    tr '|' '/' < "$RESULTS" | awk -F '\t' '{ print "| " $1 " | " $2 " | " $3 " |" }'
  } >> "$GITHUB_STEP_SUMMARY"
fi
[ "$failed" = 0 ] || die "At least one check failed or the app crashed. See the summary and the ios-simulator-results artifact."
