#!/usr/bin/env bash
# Runs Maestro flows on the booted emulator, one after the other.
#
# Every flow gets its own folder with Maestro's JUnit report, its screenshots,
# a screen recording and the app's logcat. A failing flow never stops the
# others; the script exits 1 at the end if any flow failed or the app crashed.
# Every step is logged to stdout, and the results table is printed at the end.
#
# Usage: run-emulator-flows.sh <apk> <out-dir> <flows-dir> <flow list (space separated)>
# The special flow "13-sign-up-code" reads the newest mock OTP from $WEB_LOG;
# 27 and 28 get sessions minted by qa/local-ci/emulator-oauth-session.mjs, and
# 27-oauth-callback-session gets the OAuth nonce the ci-local APK printed to
# logcat during 27-oauth-browser-start.
# DRY_RUN=1 checks the arguments and the flow files without adb or Maestro.
set -uo pipefail

log() { printf '[emulator %s] %s\n' "$(date -u +%H:%M:%S)" "$*"; }
die() { echo "::error::$*"; log "ERROR: $*"; exit 1; }

[ "$#" -ge 4 ] || die "usage: run-emulator-flows.sh <apk> <out-dir> <flows-dir> <flows...> (got $# arguments)"

APK="$1"
OUT="$2"
FLOWS_DIR="$3"
shift 3
FLOWS=("$@")
DRY_RUN="${DRY_RUN:-0}"
APP_ID="com.famy.app"

log "APK=$APK"
log "OUT=$OUT"
log "FLOWS_DIR=$FLOWS_DIR"
log "FLOWS (${#FLOWS[@]}): ${FLOWS[*]}"
log "WEB_LOG=${WEB_LOG:-<unset>}"
for name in CI_CUSTOMER_PHONE CI_PROVIDER_PHONE CI_NEW_PHONE CI_APPLICANT_PHONE CI_PASSWORD; do
  if [ -n "${!name:-}" ]; then log "$name is set"; else log "$name is NOT set"; fi
done

mkdir -p "$OUT" || die "cannot create $OUT"
RESULTS="$OUT/results.tsv"
: > "$RESULTS"

[ -f "$APK" ] || die "APK not found: $APK"
[ -d "$FLOWS_DIR" ] || die "flows directory not found: $FLOWS_DIR"

if [ "$DRY_RUN" != "1" ]; then
  command -v adb >/dev/null || die "adb is not on PATH"
  command -v maestro >/dev/null || die "maestro is not on PATH (PATH=$PATH)"
  log "maestro: $(maestro --version 2>&1 | tail -1)"

  log "waiting for the device"
  adb wait-for-device
  # The software-rendered emulator often shows "Pixel Launcher isn't
  # responding" while it settles. Those system dialogs sit on top of the app
  # and hide every element, so hide them; app crashes still show up in logcat.
  adb shell settings put global hide_error_dialogs 1 || true
  log "letting the home screen settle (45 s)"
  sleep 45
  adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null 2>&1 || true

  log "installing the APK"
  # No -g: the permission prompts are part of what we check.
  adb install -r "$APK" || die "could not install the APK on the emulator"
  log "installed: $(adb shell pm list packages "$APP_ID" | tr -d '\r')"
fi

# Crash signatures we want to surface in the summary.
CRASH_RE='FATAL EXCEPTION|ANR in '"$APP_ID"'|ReactNativeJS.*(Error|TypeError|Unhandled)|com\.facebook\.react\.common\.JavascriptException|Process: '"$APP_ID"'.*has died'

latest_oauth_nonce() {
  # Only the ci-local APK prints this line (EXPO_PUBLIC_FAMY_CI_LOCAL_OAUTH_NONCE_LOG,
  # mobile/src/lib/auth/oauth.ts); production builds do not contain it.
  grep -ohE '\[famy-ci-local\] oauth_nonce=[0-9a-f]{64}' "$OUT/27-oauth-browser-start/logcat.txt" 2>/dev/null \
    | tail -1 | sed 's/.*oauth_nonce=//'
}

latest_otp() {
  # MockOTPProvider logs `otp: '123456'` on the local web server only.
  grep -oE "otp: '[0-9]{4,8}'" "${WEB_LOG:-/dev/null}" 2>/dev/null | tail -1 | grep -oE '[0-9]{4,8}'
}

any_failed=0
for flow in "${FLOWS[@]}"; do
  file="$FLOWS_DIR/$flow.yaml"
  dir="$OUT/$flow"
  mkdir -p "$dir"
  log "---- $flow ----"
  if [ ! -f "$file" ]; then
    log "missing flow file $file"
    printf '%s\tmissing\t\n' "$flow" >> "$RESULTS"
    any_failed=1
    continue
  fi

  # Test identities for the throwaway stack (set by the workflow).
  extra_env=()
  for name in CI_CUSTOMER_PHONE CI_PROVIDER_PHONE CI_NEW_PHONE CI_APPLICANT_PHONE CI_PASSWORD; do
    if [ -n "${!name:-}" ]; then extra_env+=(-e "$name=${!name}"); fi
  done
  if [ "$flow" = "13-sign-up-code" ]; then
    code="$(latest_otp || true)"
    if [ -z "$code" ]; then
      log "no OTP in the local server log; the server log ends with:"
      tail -20 "${WEB_LOG:-/dev/null}" 2>/dev/null | sed -E "s/otp: '[0-9]+'/otp: <hidden>/" || true
      printf '%s\tfailed\tno OTP found in the local server log\n' "$flow" >> "$RESULTS"
      any_failed=1
      continue
    fi
    log "found a mock OTP for the sign-up"
    extra_env+=(-e "MAESTRO_OTP=$code")
  fi

  if [ "$flow" = "27-oauth-callback-session" ]; then
    if [ "$DRY_RUN" = "1" ]; then
      nonce="$(printf 'd%.0s' $(seq 64))"
    else
      nonce="$(latest_oauth_nonce || true)"
    fi
    if [ -z "$nonce" ]; then
      log "no OAuth nonce in the logcat of 27-oauth-browser-start (run it first, with a ci-local APK)"
      printf '%s\tfailed\tno OAuth nonce from 27-oauth-browser-start\n' "$flow" >> "$RESULTS"
      any_failed=1
      continue
    fi
    log "found the OAuth nonce of the pending Google sign-in"
    extra_env+=(-e "CI_OAUTH_NONCE=$nonce")
  fi

  # 27 and 28 open famy://auth/callback with real sessions minted for seeded
  # users on the loopback stack (never QA or Production: the minting script
  # refuses any other stack). 28 also needs a second user, the tutor.
  oauth_tokens=()
  mint_ok=1
  case "$flow" in
    27-oauth-callback-session) mint_roles=(customer) ;;
    28-oauth-callback-no-pending) mint_roles=(customer tutor) ;;
    *) mint_roles=() ;;
  esac
  for role in "${mint_roles[@]}"; do
    pair=()
    if [ "$DRY_RUN" = "1" ]; then
      pair=("dry-run-$role-access" "dry-run-$role-refresh")
    else
      read -r -a pair < <(node qa/local-ci/emulator-oauth-session.mjs "$role" 2>>"$dir/mint.log") || true
    fi
    if [ "${#pair[@]}" -ne 2 ]; then
      log "could not mint the $role session for the callback link:"
      sed 's/^/    /' "$dir/mint.log" 2>/dev/null || true
      mint_ok=0
      break
    fi
    # Hide both tokens in the GitHub Actions log, whatever prints them.
    if [ "$DRY_RUN" != "1" ]; then
      echo "::add-mask::${pair[0]}"
      echo "::add-mask::${pair[1]}"
    fi
    oauth_tokens+=("${pair[@]}")
    if [ "$role" = "customer" ]; then
      extra_env+=(-e "CI_OAUTH_ACCESS_TOKEN=${pair[0]}" -e "CI_OAUTH_REFRESH_TOKEN=${pair[1]}")
    else
      extra_env+=(-e "CI_OAUTH_OTHER_ACCESS_TOKEN=${pair[0]}" -e "CI_OAUTH_OTHER_REFRESH_TOKEN=${pair[1]}")
    fi
    log "minted a ci-local $role session for the callback link"
  done
  if [ "$mint_ok" -ne 1 ]; then
    printf '%s\tfailed\tcould not mint a ci-local session\n' "$flow" >> "$RESULTS"
    any_failed=1
    continue
  fi

  if [ "$DRY_RUN" = "1" ]; then
    log "dry run: would run maestro test with ${#extra_env[@]} env args on $file"
    printf '%s\tdry-run\t\n' "$flow" >> "$RESULTS"
    continue
  fi

  adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null 2>&1 || true
  adb logcat -c || true
  # screenrecord stops by itself after 180 s; long flows keep the first 3 minutes.
  adb shell screenrecord --time-limit 180 --bit-rate 4000000 /sdcard/flow.mp4 &
  rec_pid=$!

  start=$(date +%s)
  (
    cd "$dir" && maestro test "${extra_env[@]}" \
      --format junit --output "$dir/junit.xml" \
      --test-output-dir "$dir/maestro-output" \
      "$file"
  ) > "$dir/maestro.log" 2>&1
  status=$?
  secs=$(( $(date +%s) - start ))
  log "$flow finished with exit $status after ${secs}s"

  adb shell pkill -INT screenrecord >/dev/null 2>&1 || true
  wait "$rec_pid" 2>/dev/null || true
  sleep 2
  adb pull /sdcard/flow.mp4 "$dir/recording.mp4" >/dev/null 2>&1 || log "no screen recording for $flow"
  adb shell rm -f /sdcard/flow.mp4 >/dev/null 2>&1 || true

  adb logcat -d > "$dir/logcat.txt" 2>/dev/null || true
  grep -E "$CRASH_RE" "$dir/logcat.txt" | head -20 > "$dir/crashes.txt" || true
  # Maestro keeps failure screenshots and its debug output under ~/.maestro/tests.
  latest_debug="$(ls -td "$HOME"/.maestro/tests/*/ 2>/dev/null | head -1)"
  if [ -n "$latest_debug" ]; then cp -r "$latest_debug" "$dir/maestro-debug" 2>/dev/null || true; fi

  # Keep the minted tokens out of the uploaded artifact (Maestro logs the link).
  for token in "${oauth_tokens[@]}"; do
    grep -rlF -e "$token" "$dir" 2>/dev/null | while read -r f; do
      sed -i -e "s|${token}|<token>|g" "$f"
    done
  done

  note=""
  if [ -s "$dir/crashes.txt" ]; then
    note="crash: $(head -1 "$dir/crashes.txt" | cut -c1-160)"
    log "CRASH in $flow: $note"
    any_failed=1
  fi
  if [ "$status" -eq 0 ]; then
    printf '%s\tpassed (%ss)\t%s\n' "$flow" "$secs" "$note" >> "$RESULTS"
  else
    reason="$(grep -E 'FAILED|Failed|Assertion|not found|Element' "$dir/maestro.log" | tail -1 | cut -c1-200)"
    log "$flow failed: $reason"
    tail -15 "$dir/maestro.log" | sed 's/^/    /'
    printf '%s\tfailed (%ss)\t%s %s\n' "$flow" "$secs" "$reason" "$note" >> "$RESULTS"
    any_failed=1
  fi
done

log "results:"
column -t -s $'\t' "$RESULTS" 2>/dev/null || cat "$RESULTS"
log "exit $any_failed"
exit "$any_failed"
