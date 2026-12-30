#!/usr/bin/env bash
# Starts the simulator build of the app and runs Maestro flows on it.
# Usage: run.sh <Famy.app> <out-dir> <flows...>, from the repository root.
# <flow>@large runs that flow at the largest text size of iOS.
# <flow>@small runs that flow on an iPhone SE (3rd generation), 375x667.
# ios-complete-booking is one orchestrated journey (several Maestro files + local DB steps).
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
DEFAULT_MODEL="${IOS_SIM_DEFAULT_MODEL:-iPhone 17}"
SMALL_MODEL="${IOS_SIM_SMALL_MODEL:-iPhone SE (3rd generation)}"
UDID_MAIN=""
UDID=""
UDID_SMALL=""
DEVICE_NAME=""
DEVICE_UDIDS=()

log() { printf '[simulator %s] %s\n' "$(date -u +%H:%M:%S)" "$*"; }
die() { echo "::error::$*"; exit 1; }

mkdir -p "$OUT"
: > "$RESULTS"
[ -d "$APP" ] || die "No app at $APP."

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

device_line() { xcrun simctl list devices available | grep -F "$1 (" | head -1; }

# Picks or creates a device for DEVICE_TYPE via `simctl list -j`. Prints the UDID.
ensure_simulator() {
  local device_type="$1" udid
  udid="$(node "$SCRIPT_DIR/simulator-pick.mjs" "$device_type")" \
    || die "Could not resolve simulator \"$device_type\" (see simulator-pick.mjs)."
  printf '%s' "$udid"
}

disable_hardware_keyboard() {
  defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool NO 2>/dev/null || true
}

boot_and_install() {
  local udid="$1" label="$2"
  disable_hardware_keyboard
  xcrun simctl bootstatus "$udid" -b > "$OUT/boot-${label}.log" 2>&1 || die "The simulator $label did not start."
  xcrun simctl install "$udid" "$APP" || die "iOS refused to install the app on $label."
}

UDID_MAIN="$(ensure_simulator "$DEFAULT_MODEL")"
UDID="$UDID_MAIN"
boot_and_install "$UDID_MAIN" "default"
log "default simulator ($DEFAULT_MODEL): $(device_line "$DEFAULT_MODEL")"

latest_otp() {
  grep -oE "otp: '[0-9]{4,8}'" "${WEB_LOG:-/dev/null}" 2>/dev/null | tail -1 | grep -oE '[0-9]{4,8}'
}

log_pid=""
# React Native writes console lines at the info level, which iOS keeps only for a live reader.
log_start() {
  touch "$1/started"
  : > "$1/app.log"
  xcrun simctl spawn "$UDID" log stream --level info --style compact --predicate 'process == "Famy"' > "$1/app.log" 2>/dev/null &
  log_pid=$!
  log_ready "$1"
}
# Do not launch until the reader is attached, or the first "Running main" lines can be lost.
log_ready() {
  local dir="$1" n=0
  while [ "$n" -lt 40 ]; do
    kill -0 "$log_pid" 2>/dev/null || return 1
    [ -s "$dir/app.log" ] && return 0
    sleep 0.25
    n=$((n + 1))
  done
  sleep 1
}
# screenshot_shows_ui <png>: 0 when there is real UI, 1 when blank, 0 when there is no file to judge.
screenshot_shows_ui() {
  local png="$1" code
  [ -f "$png" ] || return 0
  python3 "$SCRIPT_DIR/screenshot-blank.py" "$png" >/dev/null 2>&1
  code=$?
  [ "$code" = 1 ]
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
    10-first-run) echo 3 ;;
    30-language-signed-in)
      if [ -n "$(find "$2" -name 'onboarding-1.png' 2>/dev/null)" ]; then echo 5; else echo 2; fi ;;
    31-language-signed-out) echo 5 ;;
  esac
}

# result <name> <passed|failed> <note> [device]
result() {
  local device="${4:-$DEVICE_NAME}"
  log "$1 [$device]: $2. $3"
  printf '%s\t%s\t%s\t%s\n' "$1" "$2" "$3" "$device" >> "$RESULTS"
  [ "$2" = passed ] || failed=1
}

use_device() {
  local want="$1"
  if [ "$want" = small ]; then
    DEVICE_NAME="$SMALL_MODEL"
    [ -n "$UDID_SMALL" ] || UDID_SMALL="$(ensure_simulator "$SMALL_MODEL")"
    UDID="$UDID_SMALL"
    if [ ! -f "$OUT/.small-booted" ]; then
      boot_and_install "$UDID_SMALL" "small"
      touch "$OUT/.small-booted"
      log "small simulator ($SMALL_MODEL): $(device_line "$SMALL_MODEL")"
    fi
  else
    DEVICE_NAME="$DEFAULT_MODEL"
    UDID="$UDID_MAIN"
  fi
}

booking_env() {
  local phone="$1"
  export CI_BOOKING_ID
  CI_BOOKING_ID="$(node qa/ios-simulator/maestro-db.mjs latest-booking "$phone")" \
    || die "latest-booking failed for $phone"
}

maestro_db() {
  node qa/ios-simulator/maestro-db.mjs "$@" 2>&1
}

run_ios_1059_screens() {
  local flow="ios-1059-screens@small" dir="$OUT/$flow" held="" err
  log "---- $flow ----"
  use_device small
  if ! err="$(maestro_db prepare-online-no-dock)"; then
    result "$flow" failed "prepare-online-no-dock: $err" "$DEVICE_NAME"
    return
  fi
  maestro_test ios-1059-screens-part1 "$dir/part1" "${FLOW_LIMIT:-600}"
  if [ "$STATUS" -ne 0 ] || [ -n "$CRASH" ]; then
    result "$flow" failed "${NOTE}failed at part1" "$DEVICE_NAME"
    return
  fi
  maestro_test ios-1059-screens-part2a "$dir/part2a" "${FLOW_LIMIT:-600}"
  if [ "$STATUS" -ne 0 ] || [ -n "$CRASH" ]; then
    result "$flow" failed "${NOTE}failed at part2a (review pause)" "$DEVICE_NAME"
    return
  fi
  if ! held="$(maestro --device "$UDID" hierarchy 2>"$dir/part2a/hierarchy.err" | node qa/ios-simulator/parse-review-slot-iso.mjs 2>&1)"; then
    result "$flow" failed "review slot iso: $held" "$DEVICE_NAME"
    return
  fi
  log "customer review slot iso $held"
  if ! err="$(maestro_db hold-peer-quran-slot "$held")"; then
    result "$flow" failed "hold-peer-quran-slot: $err" "$DEVICE_NAME"
    return
  fi
  log "peer held quran slot at $err"
  maestro_test ios-1059-screens-part2b "$dir/part2b" "${FLOW_LIMIT:-600}"
  if [ "$STATUS" -ne 0 ] || [ -n "$CRASH" ]; then
    result "$flow" failed "${NOTE}failed at part2b (refused slot)" "$DEVICE_NAME"
    return
  fi
  result "$flow" passed "#1059 screens on ${SMALL_MODEL}" "$DEVICE_NAME"
}

# Prints maestro -e args, one per line. Exit 1 when a required value is missing (never hide via $(…)).
flow_env_args() {
  local flow="$1"
  local name env_args=() code
  for name in CI_CUSTOMER_PHONE CI_PROVIDER_PHONE CI_QURAN_PROVIDER_PHONE CI_PEER_CUSTOMER_PHONE CI_NEW_PHONE CI_APPLICANT_PHONE CI_PASSWORD CI_BOOKING_ID; do
    if [ -n "${!name:-}" ]; then env_args+=(-e "$name=${!name}"); fi
  done
  if [ "$flow" = "13-sign-up-code" ]; then
    code="$(latest_otp || true)"
    if [ -z "$code" ]; then
      echo "::error::13-sign-up-code: no OTP in WEB_LOG (${WEB_LOG:-unset})" >&2
      return 1
    fi
    env_args+=(-e "MAESTRO_OTP=$code")
  fi
  printf '%s\n' "${env_args[@]}"
}

plain_start() {
  local dir="$OUT/plain-start" pid png="$OUT/plain-start/after-30-seconds.png" js
  mkdir -p "$dir"
  log_start "$dir"
  pid="$(xcrun simctl launch "$UDID" "$APP_ID" | sed -n "s/^$APP_ID: //p")"
  sleep "${PLAIN_START_WAIT:-30}"
  xcrun simctl io "$UDID" screenshot "$png" > /dev/null 2>&1
  if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then alive=1; else alive=0; fi
  log_stop "$dir"
  js="$(starts "$dir")"
  if [ -n "$CRASH" ]; then result plain-start failed "the app crashed when opened: $CRASH"
  elif [ "$alive" = 0 ]; then result plain-start failed "the app closed when opened"
  elif ! screenshot_shows_ui "$png"; then result plain-start failed "the screen looked blank after 30 seconds"
  elif [ "$js" = 0 ] && [ -f "$png" ]; then result plain-start passed "still running after 30 seconds; the log missed the start line"
  elif [ "$js" = 0 ]; then result plain-start failed "the app runs, but its JavaScript never started"
  else result plain-start passed "still running after 30 seconds"
  fi
  xcrun simctl terminate "$UDID" "$APP_ID" 2>/dev/null
}

# maestro_test <flow> <dir> <limit>: one Maestro run with the app's log around it. Sets STATUS
# (0 = passed), NOTE, CRASH and DRIVER_DIED.
maestro_test() {
  local flow="$1" dir="$2" limit="$3" pid="" name env_args=() started ended elapsed=""
  NOTE=""
  DRIVER_DIED=0
  mkdir -p "$dir"
  started="$(date -u +%s)"
  log "maestro start: $flow (limit ${limit}s)"
  maestro --device "$UDID" test --format NOOP "$FLOWS_DIR/_ios-dismiss-open-prompt.yaml" \
    > "$dir/dismiss-prompt.log" 2>&1 || true
  if ! flow_env_args "$1" > "$dir/maestro-env.args"; then
    STATUS=1
  NOTE="missing flow env (for example OTP)"
  log_stop "$dir"
  return
  fi
  while IFS= read -r extra; do
    [ -n "$extra" ] && env_args+=("$extra")
  done < "$dir/maestro-env.args"
  log_start "$dir"
  # macOS has no `timeout`; the alarm stays with the process that replaces perl.
  # (bash 3.2 calls an empty array unset, hence the "+".)
  perl -e 'alarm shift; exec @ARGV or die' "$limit" \
    maestro --device "$UDID" test ${env_args[@]+"${env_args[@]}"} --format junit --output "$dir/junit.xml" \
    --test-output-dir "$dir/maestro-output" "$FLOWS_DIR/${flow}.yaml" > "$dir/maestro.log" 2>&1
  STATUS=$?
  ended="$(date -u +%s)"
  elapsed=$((ended - started))
  if [ "$STATUS" -eq 142 ]; then
    NOTE="timed out after ${limit}s (${elapsed}s elapsed). "
    xcrun simctl io "$UDID" screenshot "$dir/at-failure.png" > /dev/null 2>&1 || true
  fi
  log "maestro end: $flow status=$STATUS elapsed=${elapsed}s"
  if [ "$STATUS" -ne 0 ]; then
    xcrun simctl io "$UDID" screenshot "$dir/at-failure.png" > /dev/null 2>&1
    pid="$(xcrun simctl spawn "$UDID" launchctl list | awk -v app="UIKitApplication:$APP_ID" 'index($3, app) == 1 && $1 != "-" { print $1 }' | head -1)"
    if [ -n "$pid" ]; then sample "$pid" 3 -file "$dir/thread-stacks.txt" > /dev/null 2>&1; fi
    NOTE="$(grep -E 'FAILED|Assertion|not found|Element|Exception' "$dir/maestro.log" | tail -1 | tr '\t' ' ' | cut -c1-200). "
    tail -15 "$dir/maestro.log" | sed 's/^/    /'
  fi
  log_stop "$dir"
  if [ "$STATUS" -ne 0 ] && [ -n "$pid" ] && [ -z "$CRASH" ] && driver_died "$dir" "$pid"; then DRIVER_DIED=1; fi
}

# driver_died <dir> <app pid>: Maestro lost its own test on the phone, for a reason that is not
# the app. That test ends when it reads an element that has just gone; seen with the keyboard
# service of iOS, while the app was running and on its first screen. Only this exact case counts:
# every element that could not be read belongs to another process than the app.
driver_died() {
  local driver_log pids
  grep -q 'Device became unreachable' "$1/junit.xml" 2>/dev/null || return 1
  driver_log="$(find "$1/maestro-output" -name 'xctest_runner*.log' | head -1)"
  [ -n "$driver_log" ] && grep -q "testHttpServer\]' failed" "$driver_log" || return 1
  pids="$(sed -n 's/.*Failed to resolve query.*element pid: \([0-9]*\).*/\1/p' "$driver_log")"
  [ -n "$pids" ] && ! grep -qxF "$2" <<< "$pids"
}

run_complete_booking() {
  local flow="ios-complete-booking" dir="$OUT/$flow" phone="${CI_CUSTOMER_PHONE:-01000000101}"
  local wallet_before wallet_after err
  log "---- $flow ----"
  use_device default
  PATH="$(brew --prefix libpq 2>/dev/null)/bin:$PATH"
  if [ -f .env.local-ci ]; then
    set -a
    # shellcheck disable=SC1091
    . ./.env.local-ci
    set +a
  fi
  if ! err="$(maestro_db credit-customer "$phone" 2500)"; then
    result "$flow" failed "wallet credit failed: $err" "$DEVICE_NAME"
    return
  fi
  maestro_test ios-complete-01-request "$dir/request" "${FLOW_LIMIT:-600}"
  if [ "$STATUS" -ne 0 ] || [ -n "$CRASH" ]; then
    result "$flow" failed "${NOTE}failed at request" "$DEVICE_NAME"
    return
  fi
  booking_env "$phone"
  maestro_test ios-complete-02-provider "$dir/provider" "${FLOW_LIMIT:-600}"
  if [ "$STATUS" -ne 0 ] || [ -n "$CRASH" ]; then
    result "$flow" failed "${NOTE}failed at provider accept" "$DEVICE_NAME"
    return
  fi
  maestro_test ios-complete-03-pay-chat "$dir/pay-chat" "${FLOW_LIMIT:-600}"
  if [ "$STATUS" -ne 0 ] || [ -n "$CRASH" ]; then
    result "$flow" failed "${NOTE}failed at pay/chat" "$DEVICE_NAME"
    return
  fi
  if ! err="$(maestro_db complete-online-lesson "$CI_BOOKING_ID")"; then
    result "$flow" failed "complete-online-lesson: $err" "$DEVICE_NAME"
    return
  fi
  maestro_test ios-complete-04-review "$dir/review" "${FLOW_LIMIT:-600}"
  if [ "$STATUS" -ne 0 ] || [ -n "$CRASH" ]; then
    result "$flow" failed "${NOTE}failed at review" "$DEVICE_NAME"
    return
  fi
  maestro_test ios-complete-07-provider-done "$dir/provider-done" "${FLOW_LIMIT:-600}"
  if [ "$STATUS" -ne 0 ] || [ -n "$CRASH" ]; then
    result "$flow" failed "${NOTE}failed at provider completed view" "$DEVICE_NAME"
    return
  fi
  if ! err="$(maestro_db credit-customer "$phone" 2500)"; then
    result "$flow" failed "wallet credit (2): $err" "$DEVICE_NAME"
    return
  fi
  maestro_test ios-complete-05-request2 "$dir/request2" "${FLOW_LIMIT:-600}"
  if [ "$STATUS" -ne 0 ] || [ -n "$CRASH" ]; then
    result "$flow" failed "${NOTE}failed at second request" "$DEVICE_NAME"
    return
  fi
  booking_env "$phone"
  maestro_test ios-complete-02-provider "$dir/provider2" "${FLOW_LIMIT:-600}"
  if [ "$STATUS" -ne 0 ] || [ -n "$CRASH" ]; then
    result "$flow" failed "${NOTE}failed at second accept" "$DEVICE_NAME"
    return
  fi
  maestro_test ios-complete-05-pay "$dir/pay2" "${FLOW_LIMIT:-600}"
  if [ "$STATUS" -ne 0 ] || [ -n "$CRASH" ]; then
    result "$flow" failed "${NOTE}failed at second pay" "$DEVICE_NAME"
    return
  fi
  if ! err="$(maestro_db shift-start "$CI_BOOKING_ID" 90)"; then
    result "$flow" failed "shift-start: $err" "$DEVICE_NAME"
    return
  fi
  wallet_before="$(node qa/ios-simulator/maestro-db.mjs wallet-available "$phone")"
  maestro_test ios-complete-06-cancel-refund "$dir/cancel" "${FLOW_LIMIT:-600}"
  if [ "$STATUS" -ne 0 ] || [ -n "$CRASH" ]; then
    result "$flow" failed "${NOTE}failed at cancel/refund" "$DEVICE_NAME"
    return
  fi
  wallet_after="$(node qa/ios-simulator/maestro-db.mjs wallet-available "$phone")"
  if [ "$(python3 -c "print(float('$wallet_after') > float('$wallet_before'))")" != "True" ]; then
    result "$flow" failed "wallet did not increase after cancel (before=$wallet_before after=$wallet_after)" "$DEVICE_NAME"
    return
  fi
  result "$flow" passed "full lifecycle, review, second pay, cancel/refund on local backend" "$DEVICE_NAME"
}

run_flow() {
  local flow="$1" dir="$OUT/$1" expected count base="${flow%@large}"
  base="${base%@small}"
  if [ "$flow" = "ios-1059-screens@small" ]; then
    use_device small
    run_ios_1059_screens
    return
  fi
  [ -f "$FLOWS_DIR/$base.yaml" ] || { result "$flow" failed "there is no such flow" "$DEVICE_NAME"; return; }
  if [ "$flow" != "${flow%@small}" ]; then use_device small; else use_device default; fi
  log "---- $flow ($DEVICE_NAME) ----"
  if [ "$flow" != "${flow%@large}" ]; then
    xcrun simctl ui "$UDID" content_size accessibility-extra-extra-extra-large \
      || { result "$flow" failed "iOS did not take the large text size"; return; }
  fi
  if ! flow_env_args "$base" > /dev/null 2>&1; then
    result "$flow" failed "missing flow env (for example OTP)" "$DEVICE_NAME"
    return
  fi
  maestro_test "$base" "$dir" "${FLOW_LIMIT:-600}"
  if [ "$flow" != "${flow%@large}" ]; then
    # "large" is the size of a new iPhone.
    xcrun simctl ui "$UDID" content_size large || result "$flow" failed "the text size was not put back"
  fi
  expected="$(expected_reloads "$flow" "$dir/maestro-output")"
  if [ -n "$expected" ]; then
    count="$(reloads "$dir")"
    NOTE="${NOTE}starts: $(starts "$dir"), reloads: $count of $expected. "
    [ "$count" = "$expected" ] || STATUS=1
  fi
  if [ -n "$CRASH" ]; then
    NOTE="${NOTE}crash: $CRASH"
    STATUS=1
  fi
  if [ "$STATUS" -eq 0 ]; then result "$flow" passed "$NOTE" "$DEVICE_NAME"; else result "$flow" failed "$NOTE" "$DEVICE_NAME"; fi
}

# START_ROUNDS rounds of one clean start (1 reload) and one normal start (none). Each round has its
# own Maestro, so a round that fails does not end the others, and its own counts, so one round
# cannot make up for another. A round that Maestro's driver left unfinished (driver_died) proves
# nothing: it is done again, at most twice in the whole loop, and the result says so.
run_start_loop() {
  local loop="$OUT/ios-start-loop" round=1 good=0 redone=0 all_starts=0 all_reloads=0 note="" dir s r
  while [ "$round" -le "$START_ROUNDS" ]; do
    dir="$loop/round-$round"
    [ ! -d "$dir" ] || dir="$dir-again-$redone"
    log "---- ios-start-loop, round $round of $START_ROUNDS ----"
    maestro_test ios-start-loop "$dir" "${FLOW_LIMIT:-300}"
    if [ "$DRIVER_DIED" = 1 ] && [ "$redone" -lt 2 ]; then
      redone=$((redone + 1))
      note="${note}round $round done again: Maestro's driver ended, the app was running. "
      continue
    fi
    s="$(starts "$dir")"
    r="$(reloads "$dir")"
    all_starts=$((all_starts + s))
    all_reloads=$((all_reloads + r))
    if [ "$STATUS" -eq 0 ] && [ -z "$CRASH" ] && [ "$s" = 2 ] && [ "$r" = 1 ]; then
      good=$((good + 1))
    else
      note="${note}round $round failed: ${NOTE}starts: $s of 2, reloads: $r of 1. ${CRASH:+crash: $CRASH. }"
    fi
    round=$((round + 1))
  done
  note="rounds: $good of $START_ROUNDS, starts: $all_starts of $((START_ROUNDS * 2)), reloads: $all_reloads of $START_ROUNDS. $note"
  if [ "$good" = "$START_ROUNDS" ]; then result ios-start-loop passed "$note"; else result ios-start-loop failed "$note"; fi
}

warm_backend() {
  if [ -z "${WEB_LOG:-}" ] || [ -n "${BACKEND_WARMED:-}" ]; then return 0; fi
  local warm_log="$OUT/backend-warm.log"
  node qa/ios-simulator/warm-backend.mjs > "$warm_log" 2>&1 || true
  BACKEND_WARMED=1
  export BACKEND_WARM_NOTE
  BACKEND_WARM_NOTE="$(tail -1 "$warm_log" 2>/dev/null | tr '\n' ' ')"
}

use_device default
DEVICE_NAME="$DEFAULT_MODEL"
plain_start
warm_backend
for flow in "$@"; do
  case "$flow" in
    ios-start-loop) run_start_loop ;;
    ios-complete-booking) run_complete_booking ;;
    *) run_flow "$flow" ;;
  esac
done

if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  {
    echo "### iOS simulator"
    echo ""
    echo "| Flow | Result | Notes | Device |"
    echo "|---|---|---|---|"
    tr '|' '/' < "$RESULTS" | awk -F '\t' '{ print "| " $1 " | " $2 " | " $3 " | " $4 " |" }'
    echo ""
    echo "Device column: default = ${DEFAULT_MODEL}, small = ${SMALL_MODEL}."
  } >> "$GITHUB_STEP_SUMMARY"
fi
[ "$failed" = 0 ] || die "At least one check failed or the app crashed. See the summary and the ios-simulator-results artifact."
