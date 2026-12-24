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
# 29-push-* prove one real push per app state (see push_deliver); they need the
# push worker of the local stack, and 29-push-receipts is a server check, not a
# Maestro flow.
# 32-language-arabic-phone runs with the phone's language set to Arabic (arabic_phone).
# 30, 31 and 32 fail on a wrong number of reloads (expected_reloads).
# "start-loop" counts the starts that freeze on the splash; "start-loop-gwp" does
# it with Android's heap sampler on in every start (start-loop.sh).
# A failed flow whose app still runs also gets a thread dump (thread-dump.sh).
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
# One frozen flow once took 15 minutes; the slowest good one took 121 s.
FLOW_LIMIT="${FLOW_LIMIT:-420}"
# shellcheck source=qa/maestro/thread-dump.sh
. "$(dirname "${BASH_SOURCE[0]}")/thread-dump.sh"
# shellcheck source=qa/maestro/start-loop.sh
. "$(dirname "${BASH_SOURCE[0]}")/start-loop.sh"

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
  # Keep the whole log of a flow: crashes and reloads are read from it afterwards.
  adb logcat -G 16M || true
  log "letting the home screen settle (45 s)"
  sleep 45
  adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null 2>&1 || true

  log "installing the APK"
  # No -g: the permission prompts are part of what we check.
  adb install -r "$APK" || die "could not install the APK on the emulator"
  if [[ " ${FLOWS[*]} " == *" 29-push-"* ]]; then
    gms="$(adb shell dumpsys package com.google.android.gms | tr -d '\r' | sed -n 's/.*versionName=//p' | head -1)"
    [ -n "$gms" ] || die "this system image has no Google Play services, so no push can reach it"
    log "Google Play services: $gms"
  fi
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

ROOT="$PWD"
push_e2e() { (cd "$ROOT" && node qa/local-ci/push-e2e.mjs "$@"); }

# The notifications of the app that are on the tray now (keys only, no content).
app_notifications() { adb shell cmd notification list | tr -d '\r' | grep -F "|$APP_ID|"; }
app_pid() { adb shell pidof "$APP_ID" | tr -d '\r'; }

# React Native asks Android for the app's first language (I18nUtil.kt, resources.configuration)
# to tell a right-to-left phone. This sets it for our app alone (Android 13+), so nothing has to
# restart and no other flow changes. On a clean app, because clearing the data drops it.
app_language() { adb shell cmd locale get-app-locales "$APP_ID" --user 0 | tr -d '\r'; }
arabic_phone() {
  adb shell pm clear "$APP_ID"
  # Android hears that the data was cleared, and drops the language, a moment later.
  sleep 5
  adb shell cmd locale set-app-locales "$APP_ID" --user 0 --locales ar-EG
  still_arabic
}
still_arabic() {
  case "$(app_language)" in
    *ar-EG*) echo "[language] $(app_language)" ;;
    *) echo "Failed: the phone's language is not Arabic for the app: $(app_language)"; return 1 ;;
  esac
}

# expected_reloads <flow> <maestro output>: how often a language flow must reload the app. Its
# screens cannot prove that: Android lays the app out in the new direction without a reload too,
# and 32 would pass as a second 31 (5 reloads) if the app never got the Arabic language.
expected_reloads() {
  case "$1" in
    30-language-signed-in)
      # Alone, without a signed-in app, it goes through the first run and its 3 reloads.
      if [ -n "$(find "$2" -name onboarding-1.png 2>/dev/null)" ]; then echo 5; else echo 2; fi ;;
    31-language-signed-out) echo 5 ;;
    32-language-arabic-phone) echo 4 ;;
  esac
}

# What the seeded provider writes; the tap must open the conversation that shows it.
push_message() {
  case "$1" in
    29-push-killed) echo "رسالة والتطبيق مغلق" ;;
    29-push-background) echo "رسالة والتطبيق في الخلفية" ;;
    29-push-open) echo "رسالة والتطبيق مفتوح" ;;
  esac
}

# Puts the app in the state the flow is about, has the worker send one real
# push, waits for the notification and opens the shade for Maestro to tap it.
push_deliver() {
  local flow="$1" shot="$2" state="${1#29-push-}"
  if [ "$state" != "open" ]; then
    adb shell input keyevent KEYCODE_HOME
    sleep 5
  fi
  if [ "$state" = "killed" ]; then
    # "am kill" ends a background process the way Android does to free memory.
    # Never "am force-stop": a stopped app gets no push until it is opened again.
    for _ in $(seq 1 15); do
      [ -n "$(app_pid)" ] || break
      adb shell am kill "$APP_ID"
      sleep 2
    done
    [ -z "$(app_pid)" ] || { echo "Failed: the app process did not end"; return 1; }
    if adb shell dumpsys package "$APP_ID" | grep -q "stopped=true"; then
      echo "Failed: the app is force-stopped, so Android would hold back its pushes"
      return 1
    fi
  else
    [ -n "$(app_pid)" ] || { echo "Failed: the app is not running"; return 1; }
  fi
  [ -z "$(app_notifications)" ] || { echo "Failed: an older notification is still on the tray"; return 1; }
  echo "[push] app state: $state"
  push_e2e send "$state" "$(push_message "$flow")" || return 1
  for _ in $(seq 1 60); do
    if [ -n "$(app_notifications)" ]; then
      echo "[push] $state: the notification is on the tray"
      adb shell cmd statusbar expand-notifications
      sleep 3
      adb exec-out screencap -p > "$shot" || true
      return 0
    fi
    sleep 2
  done
  echo "Failed: Expo accepted the push but no notification came within 2 minutes (29-push-receipts says why)"
  return 1
}

# A push token lets anyone notify that phone, and artifacts of a public
# repository are public.
hide_push_tokens() {
  local re='Expo(nent)?PushToken(\[[^]]*\]|%5[Bb][^%]*%5[Dd])|[A-Za-z0-9_-]+(:|%3[Aa])APA91b[A-Za-z0-9_-]+'
  grep -rlE "$re" "$1" 2>/dev/null | while read -r f; do
    sed -i -E "s/$re/<push-token>/g" "$f"
  done
}

any_failed=0
for flow in "${FLOWS[@]}"; do
  file="$FLOWS_DIR/$flow.yaml"
  dir="$OUT/$flow"
  mkdir -p "$dir"
  log "---- $flow ----"
  if [ "$flow" = "29-push-receipts" ]; then
    if [ "$DRY_RUN" = "1" ]; then
      printf '%s\tdry-run\t\n' "$flow" >> "$RESULTS"
    elif push_e2e receipts 2>&1 | tee "$dir/receipts.log"; then
      printf '%s\tpassed\tevery Expo receipt is ok\n' "$flow" >> "$RESULTS"
    else
      printf '%s\tfailed\t%s\n' "$flow" "$(grep -E 'not ok|Failed' "$dir/receipts.log" | head -1)" >> "$RESULTS"
      any_failed=1
    fi
    continue
  fi
  if [ "$flow" = "start-loop" ] || [ "$flow" = "start-loop-gwp" ]; then
    if [ "$DRY_RUN" = "1" ]; then
      printf '%s\tdry-run\t\n' "$flow" >> "$RESULTS"
      continue
    fi
    LOOP_NOTE=""
    if run_start_loop "$dir" "${flow#start-loop}"; then loop_result=passed; else loop_result=failed; any_failed=1; fi
    printf '%s\t%s\t%s\n' "$flow" "$loop_result" "$LOOP_NOTE" >> "$RESULTS"
    hide_push_tokens "$dir"
    continue
  fi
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

  if [ -n "$(push_message "$flow")" ]; then extra_env+=(-e "PUSH_MESSAGE=$(push_message "$flow")"); fi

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
    if [ -n "$(push_message "$flow")" ]; then
      push_deliver "$flow" "$dir/notification-shade.png" || exit 1
    fi
    if [ "$flow" = "32-language-arabic-phone" ]; then arabic_phone || exit 1; fi
    cd "$dir" && timeout -k 15 "$FLOW_LIMIT" maestro test "${extra_env[@]}" \
      --format junit --output "$dir/junit.xml" \
      --test-output-dir "$dir/maestro-output" \
      "$file" || exit
    # The flow is done; now the app must also have saved its token on the server.
    if [ "$flow" = "29-push-register" ]; then push_e2e wait-token || exit; fi
    # Without Arabic to the end the flow only repeated 31.
    if [ "$flow" = "32-language-arabic-phone" ]; then still_arabic || exit 1; fi
  ) > "$dir/maestro.log" 2>&1
  status=$?
  secs=$(( $(date +%s) - start ))
  log "$flow finished with exit $status after ${secs}s"
  # timeout ends with 124, or 137 when Maestro had to be killed.
  timed_out=0
  if [ "$status" -eq 124 ] || [ "$status" -eq 137 ]; then timed_out=1; fi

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

  # After the recording and the logcat: becoming root restarts adbd.
  if [ "$status" -ne 0 ]; then
    pid="$(app_pid)"
    if [ -n "$pid" ]; then
      dump_threads "$dir/thread-dump" "$pid"
      adb_leave_root
    fi
  fi

  # Back to the phone's own language (no --locales).
  if [ "$flow" = "32-language-arabic-phone" ]; then adb shell cmd locale set-app-locales "$APP_ID" --user 0 || true; fi

  hide_push_tokens "$dir"

  # Keep the minted tokens out of the uploaded artifact (Maestro logs the link).
  for token in "${oauth_tokens[@]}"; do
    grep -rlF -e "$token" "$dir" 2>/dev/null | while read -r f; do
      sed -i -e "s|${token}|<token>|g" "$f"
    done
  done

  note=""
  expected="$(expected_reloads "$flow" "$dir/maestro-output")"
  if [ -n "$expected" ]; then
    reloads="$(grep -cF "$RELOAD_LINE" "$dir/logcat.txt")"
    note="reloads: $reloads of $expected. "
    if [ "$status" -eq 0 ] && [ "$reloads" != "$expected" ]; then
      echo "Failed: the app reloaded $reloads times instead of $expected" >> "$dir/maestro.log"
      status=1
    fi
  fi
  if [ -s "$dir/crashes.txt" ]; then
    note="${note}crash: $(head -1 "$dir/crashes.txt" | cut -c1-160)"
    log "CRASH in $flow: $note"
    any_failed=1
  fi
  if [ "$status" -eq 0 ]; then
    printf '%s\tpassed (%ss)\t%s\n' "$flow" "$secs" "$note" >> "$RESULTS"
  else
    reason="$(grep -E 'FAILED|Failed|Assertion|not found|Element' "$dir/maestro.log" | tail -1 | cut -c1-200)"
    if [ "$timed_out" -eq 1 ]; then reason="stopped after the ${FLOW_LIMIT}s limit. $reason"; fi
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
