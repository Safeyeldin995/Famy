# shellcheck shell=bash
# The special flow "start-loop": starts the app again and again and counts the
# starts that freeze on the splash. Sourced by run-emulator-flows.sh; needs its
# log(), app_pid(), APK, APP_ID and thread-dump.sh.
#
# Every start has two labels, so their effects can be told apart:
#   kind   fresh-install  uninstall + install + first start (half of the starts)
#          clear-data     pm clear
#          warm           data kept, as in a normal reopen
#   reads  on   Maestro's driver reads the screen all the time, as in a real flow
#          off  nothing reads the screen
# A first start turns the layout to Arabic and reloads React Native once, behind
# the splash, so those two kinds must show "Displayed" and that reload.
#
# "pool" says whether Android's heap sampler GWP-ASan was on in that process
# (about 1% of app starts on Android 14+). It is what froze the app: see
# mobile/plugins/withGwpAsanOff.js. The flow "start-loop-gwp" asks Android for it
# on every start, through the compat change GWP_ASAN. Zygote reads that change
# only when the manifest has no gwpAsanMode, so a fixed app must still show
# pool=off. (The libc.debug.gwp_asan.* properties would override the manifest.)
#
# "stress" says whether the app kept AsyncStorage reading while it reloaded
# (mobile/src/lib/reloadApp.ts, ci-local APKs only): on, missing when it did not in
# every reload, or - when nothing reloaded. AsyncStorage closes its database in the
# reload, and a read that starts at that moment used to crash the app. Every reload
# here is the first-open one, so the loop fails when one had no reads.
#
# The app gets no backend: it opens the first screen without one.
START_LOOP_STARTS="${START_LOOP_STARTS:-120}"    # at most this many starts
START_LOOP_MINUTES="${START_LOOP_MINUTES:-25}"   # and no new start after this
START_LOOP_WAIT="${START_LOOP_WAIT:-20}"         # seconds a start may take
START_LOOP_CONFIRM="${START_LOOP_CONFIRM:-10}"   # second look at a missed start
START_LOOP_CAPTURES="${START_LOOP_CAPTURES:-3}"  # thread dumps to keep

LOOP_KINDS=(fresh-install clear-data fresh-install warm clear-data fresh-install)
LOOP_LINES='START u0 .*com\.famy\.app/|Running "main"|getOrCreateReloadTask\(\)|Displayed com\.famy\.app|Requesting view hierarchy'

# React Native writes this once per reload, and about ten more lines with the same name.
RELOAD_LINE='getOrCreateReloadTask(): Starting React Native reload'

# start_marks <logcat -v epoch file>
# Prints: started main reload main-after-reload displayed reads-in-5-s, where the
# times are seconds after START and "-" means the line never came.
start_marks() {
  awk '
    /START u0 .*com\.famy\.app\// { if (!s) s = $1; next }
    !s { next }
    /Running "main"/ { if (rl) { if (!m2) m2 = $1 } else if (!m1) m1 = $1; next }
    /getOrCreateReloadTask\(\)/ { if (!rl) rl = $1; next }
    /Displayed com\.famy\.app/ { if (!d) d = $1; next }
    /Requesting view hierarchy/ { if ($1 - s <= 5) reads++; next }
    function t(x) { return x ? sprintf("%.1f", x - s) : "-" }
    END { print (s ? "yes" : "-"), t(m1), t(rl), t(m2), t(d), reads + 0 }
  ' "$1"
}

# start_ok <kind> <reload> <main-after-reload> <displayed>
start_ok() {
  [ "$4" != "-" ] || return 1
  [ "$1" = "warm" ] || { [ "$2" != "-" ] && [ "$3" != "-" ]; }
}

GWP_ASAN_CHANGE=135634846  # Zygote.GWP_ASAN

# on, off, or - when the process is gone or its memory map cannot be read.
gwp_asan_pool() {
  local pid="$1" maps
  [ -n "$pid" ] || { echo "-"; return; }
  maps="$(step adb shell cat "/proc/$pid/maps" 2>/dev/null)"
  case "$maps" in
    *"GWP-ASan"*) echo on ;;
    *libc.so*) echo off ;;
    *) echo "-" ;;
  esac
}

# Is the compat change on for the app in Android's own list (rather than only asked for)?
sampler_requested() {
  if step adb shell dumpsys platform_compat 2>/dev/null |
    grep -F "ChangeId($GWP_ASAN_CHANGE;" | grep -qE "packageOverrides=\{([^}]*, )?$APP_ID=true[,}]"; then
    echo yes
  else
    echo missing
  fi
}

# start_end <logcat -v epoch file>: how the app process of this start ended.
#   alive    nothing in the log says that it ended
#   died     it crashed, had an ANR, or Android had to start it a second time
#   removed  Android killed it together with the old task of the app: our fault
start_end() {
  awk '
    / Start proc [0-9]+:com\.famy\.app\// { split($0, a, "Start proc "); app[a[2] + 0] = 1; starts++ }
    /Fatal signal/ && (($2 in app) || /\(com\.famy\.app\)/) { died = 1 }
    /FATAL EXCEPTION/ && ($2 in app) { died = 1 }
    /ANR in com\.famy\.app/ { died = 1 }
    / Process com\.famy\.app \(pid [0-9]+\) has died/ { split($0, a, "\\(pid "); if ((a[2] + 0) in app) gone = 1 }
    /Killing [0-9]+:com\.famy\.app\/.*remove task/ { removed = 1 }
    END { print (died ? "died" : removed ? "removed" : (gone || starts > 1) ? "died" : "alive") }
  ' "$1"
}

# reload_stress <logcat -v epoch file>: on, missing or -.
reload_stress() {
  local reloads reads
  reloads="$(grep -cF "$RELOAD_LINE" "$1")"
  reads="$(grep -c '\[famy-ci-local\] reload stress: [1-9]' "$1")"
  if [ "$reads" -lt "$reloads" ]; then echo missing
  elif [ "$reads" -gt 0 ]; then echo on
  else echo "-"
  fi
}

# crash_text <logcat -v epoch file>: the first crash of the app in one line: the first line of
# the exception and its last cause, or the line of the native crash or the ANR. No tabs.
crash_text() {
  awk '
    function text() { sub(/^.*(AndroidRuntime|libc|ActivityManager) *: */, ""); gsub(/[\t\r]/, " "); return $0 }
    / Start proc [0-9]+:com\.famy\.app\// { split($0, a, "Start proc "); app[a[2] + 0] = 1 }
    !pid && /FATAL EXCEPTION/ && ($2 in app) { pid = $2; next }
    pid && $2 != pid { next }
    pid && / AndroidRuntime: (Process:|[ \t]+at |[ \t]+\.\.\. )/ { next }
    pid && / AndroidRuntime: Caused by: / { cause = text(); next }
    pid && / AndroidRuntime: / && !first { first = text(); next }
    pid { next }
    !other && ((/Fatal signal/ && (($2 in app) || /\(com\.famy\.app\)/)) || /ANR in com\.famy\.app/) { other = text() }
    END { print (first ? first (cause ? " / " cause : "") : other) }
  ' "$1" | cut -c1-400
}

median() { sort -n | awk '{ v[NR] = $1 } END { if (NR) printf "%.1f\n", (v[int((NR + 1) / 2)] + v[int(NR / 2) + 1]) / 2; else print "-" }'; }

reader_pid=""
reader_start() {
  local dir="$1"
  cat > "$dir/read-screen.yaml" <<YAML
appId: $APP_ID
---
- extendedWaitUntil:
    visible:
      id: "no-such-view"
    timeout: 3600000
    optional: true
YAML
  step adb logcat -c || true
  setsid maestro test "$dir/read-screen.yaml" > "$dir/read-screen.log" 2>&1 </dev/null &
  reader_pid=$!
  for _ in $(seq 1 60); do
    [ -z "$(step adb logcat -d -e 'Requesting view hierarchy' 2>/dev/null | grep Requesting)" ] || return 0
    kill -0 "$reader_pid" 2>/dev/null || break
    sleep 1
  done
  log "Maestro does not read the screen:"
  tail -5 "$dir/read-screen.log" | sed 's/^/    /'
  reader_stop
  return 1
}
reader_stop() {
  [ -n "$reader_pid" ] || return 0
  kill -- "-$reader_pid" 2>/dev/null || kill "$reader_pid" 2>/dev/null || true
  wait "$reader_pid" 2>/dev/null || true
  reader_pid=""
  step adb shell am force-stop dev.mobile.maestro || true
  step adb shell am force-stop dev.mobile.maestro.test || true
}

# run_start_loop <dir> [gwp]: 0 when every start worked. Sets LOOP_NOTE.
run_start_loop() {
  local dir="$1" gwp="${2:-}" tsv="$1/starts.tsv" marks="$1/marks.txt" pool pools asked ended
  local stress crash bare n=0 rooted=0 frozen=0 other=0 died=0 removed=0 unknown=0 captures=0 deaths=0 harness=0 deadline kind reads notif status pid launch until
  local started main reload main2 displayed read_count look seen
  deadline=$(( $(date +%s) + START_LOOP_MINUTES * 60 ))
  printf 'start\tkind\treads\tnotifications\tresult\tmain\treload\tmain_after_reload\tdisplayed\treads_in_5s\tpool\tsampler_requested\treload_stress\tcrash\n' > "$tsv"
  # Root from the beginning: getting it during a freeze would end Maestro's
  # screen reads, and those may be a part of the freeze.
  if adb_become_root; then
    rooted=1
    log "adbd is root: thread stacks are available"
  else
    log "adb root is refused: no thread stacks and no heap sampler state"
  fi
  step adb logcat -G 16M || true

  while [ "$n" -lt "$START_LOOP_STARTS" ] && [ "$(date +%s)" -lt "$deadline" ] && [ "$harness" -lt 5 ]; do
    kind="${LOOP_KINDS[$(( n % 6 ))]}"
    if [ $(( n / 6 % 2 )) -eq 0 ]; then reads=on; else reads=off; fi
    if [ $(( (n + n / 12) % 2 )) -eq 0 ]; then notif=revoked; else notif=untouched; fi
    n=$(( n + 1 ))
    if [ "$reads" = "on" ]; then
      if [ -z "$reader_pid" ] || ! kill -0 "$reader_pid" 2>/dev/null; then
        reader_pid=""
        reader_start "$dir" || reads=failed
      fi
    else
      reader_stop
    fi

    step adb shell am force-stop "$APP_ID" || true
    case "$kind" in
      fresh-install)
        step adb uninstall "$APP_ID" >/dev/null 2>&1 || true
        timeout -k 5 180 adb install "$APK" </dev/null > "$dir/install.log" 2>&1 || log "install failed: $(tail -1 "$dir/install.log")"
        ;;
      clear-data)
        step adb shell pm clear "$APP_ID" >/dev/null || true
        # Android removes the old task up to a second later and would kill the new start with it.
        sleep 2
        ;;
    esac
    asked=no
    if [ -n "$gwp" ]; then
      step adb shell am compat enable --no-kill "$GWP_ASAN_CHANGE" "$APP_ID" > "$dir/compat.txt" 2>&1 || true
      asked="$(sampler_requested)"
    fi
    if [ "$notif" = "revoked" ]; then
      step adb shell pm revoke "$APP_ID" android.permission.POST_NOTIFICATIONS >/dev/null 2>&1 || true
    fi
    step adb logcat -c || true
    timeout -k 5 90 adb shell am start -W -n "$APP_ID/.MainActivity" -a android.intent.action.MAIN \
      -c android.intent.category.LAUNCHER </dev/null > "$dir/am-start.txt" 2>&1 &
    launch=$!

    status=""
    seen="$START_LOOP_WAIT"
    for look in first second; do
      until=$(( $(date +%s) + seen ))
      while :; do
        step adb logcat -d -v epoch -e "$LOOP_LINES" > "$marks" 2>/dev/null || true
        read -r started main reload main2 displayed read_count < <(start_marks "$marks")
        if start_ok "$kind" "$reload" "$main2" "$displayed"; then
          if [ "$look" = "first" ]; then status=ok; else status=slow; fi
          break 2
        fi
        [ "$(date +%s)" -lt "$until" ] || break
        sleep 0.5
      done
      seen="$START_LOOP_CONFIRM"
    done

    pid="$(app_pid)"
    pool="$(gwp_asan_pool "$pid")"
    # Let the app save what the next warm start needs, and see whether it lives on.
    if [ -n "$status" ]; then sleep "${START_LOOP_SETTLE:-2}"; fi
    step adb logcat -d -v epoch > "$dir/logcat.txt" 2>/dev/null || true
    ended="$(start_end "$dir/logcat.txt")"
    stress="$(reload_stress "$dir/logcat.txt")"
    crash="$(crash_text "$dir/logcat.txt")"
    if [ -n "$status" ] && [ "$ended" = "alive" ] && [ "$(app_pid)" != "$pid" ]; then ended=died; fi
    if [ "$ended" != "alive" ]; then status="$ended"; fi

    if [ "$status" != "ok" ] && [ "$status" != "slow" ]; then
      if [ -n "$status" ]; then :
      elif [ "$started" = "-" ]; then
        status=not-started
        harness=$(( harness + 1 ))
        sed 's/^/    /' "$dir/am-start.txt" | tail -5
      elif [ -z "$pid" ]; then status=died
      elif [ "$displayed" != "-" ]; then status=no-reload
      else status=frozen
      fi
      case "$status" in
        frozen) frozen=$(( frozen + 1 )) ;;
        died) died=$(( died + 1 )) ;;
        removed) removed=$(( removed + 1 )) ;;
        *) other=$(( other + 1 )) ;;
      esac
      if [ "$status" = "died" ] || [ "$status" = "removed" ] || [ -z "$pid" ]; then
        # The crash report of Android, if it was a crash, is in the logcat.
        if [ "$deaths" -lt "$START_LOOP_CAPTURES" ]; then
          deaths=$(( deaths + 1 ))
          mkdir -p "$dir/start-$n-$status"
          cp "$dir/logcat.txt" "$dir/start-$n-$status/logcat.txt" || true
        fi
      elif [ "$captures" -lt "$START_LOOP_CAPTURES" ]; then
        captures=$(( captures + 1 ))
        dump_threads "$dir/start-$n-$status" "$pid" force-anr
      fi
    fi
    # A started process whose memory map says nothing proves nothing (only root may read it).
    if [ "$rooted$gwp" != "0" ] && [ "$pool" = "-" ] && [ "$status" != "died" ] && [ "$status" != "removed" ]; then unknown=$(( unknown + 1 )); fi
    kill "$launch" 2>/dev/null || true
    wait "$launch" 2>/dev/null || true
    printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$n" "$kind" "$reads" "$notif" "$status" \
      "$main" "$reload" "$main2" "$displayed" "$read_count" "$pool" "$asked" "$stress" "$crash" >> "$tsv"
    log "start $n $kind reads=$reads($read_count) notifications=$notif requested=$asked pool=$pool stress=$stress: $status${crash:+ ($crash)}, main ${main}s, reload ${reload}s, displayed ${displayed}s"
  done
  reader_stop
  rm -f "$marks" "$dir/logcat.txt"

  log "starts by kind, screen reads and heap sampler (frozen, died, all):"
  awk -F'\t' 'NR > 1 { k = $2 " reads=" $3 " pool=" $11; all[k]++; if ($5 == "frozen") bad[k]++; if ($5 == "died") dead[k]++ }
    END { for (k in all) printf "    %-40s %d %d %d\n", k, bad[k], dead[k], all[k] }' "$tsv" | sort
  pools="$(cut -f11 "$tsv" | grep -c '^on$')"
  asked="$(cut -f12 "$tsv" | grep -c '^yes$')"
  log "crashes (count, text):"
  cut -f14 "$tsv" | sed 1d | grep . | sort | uniq -c | sort -rn
  LOOP_NOTE="$n starts: sampler requested $asked of $n, pool on $pools of $n (unknown $unknown), frozen $frozen, died $died, removed $removed, other $other, $(grep -c $'\tslow\t' "$tsv") slow, median to Displayed $(cut -f9 "$tsv" | sed 1d | grep -v '^-$' | median)s, reload stress on $(cut -f13 "$tsv" | grep -c '^on$') of $(cut -f7 "$tsv" | sed 1d | grep -vc '^-$') reloads"
  log "$LOOP_NOTE"
  if [ "$frozen" -eq 0 ] && [ "$n" -gt 0 ]; then
    log "no freeze in $n starts only means the rate is probably below about $(( (300 + n - 1) / n ))%"
  fi
  if [ -n "$gwp" ] && [ "$asked" -ne "$n" ]; then
    log "ERROR: Android did not take the heap sampler request on every start, so this loop proves nothing"
    return 1
  fi
  bare="$(cut -f13 "$tsv" | grep -c '^missing$')"
  if [ "$bare" -gt 0 ]; then
    log "ERROR: $bare starts reloaded without the storage reads, so this loop does not prove that a reload survives them (is it a ci-local APK?)"
    return 1
  fi
  if [ "$unknown" -gt 0 ]; then log "ERROR: the heap sampler state is unknown in $unknown starts"; fi
  [ "$n" -gt 0 ] && [ $(( frozen + died + removed + other + unknown )) -eq 0 ]
}
