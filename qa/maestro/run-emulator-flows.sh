#!/usr/bin/env bash
# Runs Maestro flows on the booted emulator, one after the other.
#
# Every flow gets its own folder with Maestro's JUnit report, its screenshots,
# a screen recording and the app's logcat. A failing flow never stops the
# others; the script exits 1 at the end if any flow failed or the app crashed.
#
# Usage: run-emulator-flows.sh <apk> <out-dir> <flows-dir> <flow list (space separated)>
# The special flow "13-sign-up-code" reads the newest mock OTP from $WEB_LOG.
set -uo pipefail

APK="$1"
OUT="$2"
FLOWS_DIR="$3"
shift 3
FLOWS=("$@")

APP_ID="com.famy.app"
mkdir -p "$OUT"
RESULTS="$OUT/results.tsv"
: > "$RESULTS"

adb wait-for-device
# No -g: the permission prompts are part of what we check.
adb install -r "$APK" >/dev/null || { echo "::error::Could not install the APK on the emulator"; exit 1; }

# Crash signatures we want to surface in the summary.
CRASH_RE='FATAL EXCEPTION|ANR in '"$APP_ID"'|ReactNativeJS.*(Error|TypeError|Unhandled)|com\.facebook\.react\.common\.JavascriptException|Process: '"$APP_ID"'.*has died'

latest_otp() {
  # MockOTPProvider logs `otp: '123456'` on the local web server only.
  grep -oE "otp: '[0-9]{4,8}'" "${WEB_LOG:-/dev/null}" 2>/dev/null | tail -1 | grep -oE '[0-9]{4,8}'
}

any_failed=0
for flow in "${FLOWS[@]}"; do
  file="$FLOWS_DIR/$flow.yaml"
  dir="$OUT/$flow"
  mkdir -p "$dir"
  if [ ! -f "$file" ]; then
    printf '%s\tmissing\t\n' "$flow" >> "$RESULTS"
    any_failed=1
    continue
  fi

  # Test identities for the throwaway stack (set by the workflow).
  extra_env=()
  for name in CI_CUSTOMER_PHONE CI_PROVIDER_PHONE CI_NEW_PHONE CI_PASSWORD; do
    if [ -n "${!name:-}" ]; then extra_env+=(-e "$name=${!name}"); fi
  done
  if [ "$flow" = "13-sign-up-code" ]; then
    code="$(latest_otp || true)"
    if [ -z "$code" ]; then
      printf '%s\tfailed\tno OTP found in the local server log\n' "$flow" >> "$RESULTS"
      any_failed=1
      continue
    fi
    extra_env+=(-e "MAESTRO_OTP=$code")
  fi

  adb logcat -c || true
  # screenrecord stops by itself after 180 s; long flows keep the first 3 minutes.
  adb shell screenrecord --time-limit 180 --bit-rate 4000000 /sdcard/flow.mp4 &
  rec_pid=$!

  start=$(date +%s)
  (
    cd "$dir" && maestro test "${extra_env[@]}" \
      --format junit --output "$dir/junit.xml" \
      "$file"
  ) > "$dir/maestro.log" 2>&1
  status=$?
  secs=$(( $(date +%s) - start ))

  adb shell pkill -INT screenrecord >/dev/null 2>&1 || true
  wait "$rec_pid" 2>/dev/null || true
  sleep 2
  adb pull /sdcard/flow.mp4 "$dir/recording.mp4" >/dev/null 2>&1 || true
  adb shell rm -f /sdcard/flow.mp4 >/dev/null 2>&1 || true

  adb logcat -d > "$dir/logcat.txt" 2>/dev/null || true
  grep -E "$CRASH_RE" "$dir/logcat.txt" | head -20 > "$dir/crashes.txt" || true
  # Maestro keeps failure screenshots and its debug output under ~/.maestro/tests.
  latest_debug="$(ls -td "$HOME"/.maestro/tests/*/ 2>/dev/null | head -1)"
  if [ -n "$latest_debug" ]; then cp -r "$latest_debug" "$dir/maestro-debug" 2>/dev/null || true; fi

  note=""
  if [ -s "$dir/crashes.txt" ]; then
    note="crash: $(head -1 "$dir/crashes.txt" | cut -c1-160)"
    any_failed=1
  fi
  if [ "$status" -eq 0 ]; then
    printf '%s\tpassed (%ss)\t%s\n' "$flow" "$secs" "$note" >> "$RESULTS"
  else
    reason="$(grep -E 'FAILED|Assertion|not found|Element' "$dir/maestro.log" | tail -1 | cut -c1-200)"
    printf '%s\tfailed (%ss)\t%s %s\n' "$flow" "$secs" "$reason" "$note" >> "$RESULTS"
    any_failed=1
  fi
done

exit "$any_failed"
