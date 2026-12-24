# shellcheck shell=bash
# Thread stacks of a running release app, for "it froze and nobody knows why".
# Sourced by run-emulator-flows.sh; needs its log() and APP_ID.
#
# On a google_apis image adbd can run as root, and then (AOSP android14):
#   debuggerd -b PID  native stack of every thread. bionic's signal handler makes
#                     the app dumpable for the dump, so it need not be debuggable.
#   debuggerd -j PID  Java stacks and who holds which monitor (SIGQUIT to ART).
#   kill -3 PID       the same Java report, saved in /data/anr.
# Play Store images refuse root; there only an ANR gives stacks to the shell user.
# No step may fail or hang the caller.

step() { timeout -k 5 30 "$@" </dev/null; }

adb_is_root() { [ "$(step adb shell id -u 2>/dev/null | tr -d '\r')" = "0" ]; }

# Restarts adbd as root: every running "adb shell" (screenrecord too) ends here.
adb_become_root() {
  adb_is_root && return 0
  step adb root >/dev/null 2>&1 || true
  sleep 2
  step adb wait-for-device || true
  adb_is_root
}

adb_leave_root() {
  adb_is_root || return 0
  step adb unroot >/dev/null 2>&1 || true
  sleep 2
  step adb wait-for-device || true
}

# One look at every thread. The same stack in two looks 5 s apart = blocked;
# different stacks or CPU time = busy or looping.
thread_stacks() {
  local dir="$1" pid="$2" look="$3"
  step adb shell top -H -b -n 1 -p "$pid" > "$dir/top-$look.txt" 2>&1 || true
  step adb shell debuggerd -b "$pid" > "$dir/native-stacks-$look.txt" 2>&1 || true
  step adb shell debuggerd -j "$pid" > "$dir/java-stacks-$look.txt" 2>&1 || true
}

# dump_threads <dir> <pid> [force-anr]
# force-anr taps the screen when root is refused, so only for an app that is frozen.
dump_threads() {
  local dir="$1" pid="$2" force_anr="${3:-}"
  mkdir -p "$dir" || return 0
  # First what only looks at the app from outside.
  step adb shell top -H -b -n 1 -p "$pid" > "$dir/top-0.txt" 2>&1 || true
  step adb shell dumpsys activity processes > "$dir/activity-processes.txt" 2>&1 || true
  step adb exec-out screencap -p > "$dir/screen.png" 2>/dev/null || true
  step adb logcat -d > "$dir/logcat.txt" 2>/dev/null || true
  if adb_become_root; then
    step adb shell cat /dev/binderfs/binder_logs/transactions > "$dir/binder.txt" 2>&1 || true
    thread_stacks "$dir" "$pid" 1
    step adb shell kill -3 "$pid" || true
    sleep 5
    thread_stacks "$dir" "$pid" 2
    step adb pull /data/anr "$dir/anr" >/dev/null 2>&1 || true
  elif [ "$force_anr" = "force-anr" ]; then
    log "adb root is refused; tapping the frozen app to make Android write an ANR report"
    step adb shell input tap 540 1200 || true
    sleep 15
    step adb shell dumpsys dropbox --print data_app_anr > "$dir/dropbox-anr.txt" 2>&1 || true
    # A bug report needs minutes. Keep only its ANR files: a zip would hide a
    # push token from hide_push_tokens.
    timeout -k 5 180 adb bugreport "$dir/bugreport.zip" </dev/null >/dev/null 2>&1 || true
    step unzip -qo "$dir/bugreport.zip" 'FS/data/anr/*' -d "$dir" >/dev/null 2>&1 || true
    rm -f "$dir/bugreport.zip"
  else
    log "adb root is refused, so there are no thread stacks"
  fi
  log "thread dump of pid $pid saved in $(basename "$dir") (native: $(grep -c 'sysTid=' "$dir/native-stacks-1.txt" 2>/dev/null || true) threads)"
}
