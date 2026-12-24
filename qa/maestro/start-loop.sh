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
# The app gets no backend: it opens the first screen without one.
START_LOOP_STARTS="${START_LOOP_STARTS:-120}"    # at most this many starts
START_LOOP_MINUTES="${START_LOOP_MINUTES:-25}"   # and no new start after this
START_LOOP_WAIT="${START_LOOP_WAIT:-20}"         # seconds a start may take
START_LOOP_CONFIRM="${START_LOOP_CONFIRM:-10}"   # second look at a missed start
START_LOOP_CAPTURES="${START_LOOP_CAPTURES:-3}"  # thread dumps to keep

LOOP_KINDS=(fresh-install clear-data fresh-install warm clear-data fresh-install)
LOOP_LINES='START u0 .*com\.famy\.app/|Running "main"|getOrCreateReloadTask\(\)|Displayed com\.famy\.app|Requesting view hierarchy'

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
  local dir="$1" gwp="${2:-}" tsv="$1/starts.tsv" marks="$1/marks.txt" pool pools
  local n=0 frozen=0 other=0 captures=0 deaths=0 harness=0 deadline kind reads notif status pid launch until
  local started main reload main2 displayed read_count look seen
  deadline=$(( $(date +%s) + START_LOOP_MINUTES * 60 ))
  printf 'start\tkind\treads\tnotifications\tresult\tmain\treload\tmain_after_reload\tdisplayed\treads_in_5s\tpool\n' > "$tsv"
  # Root from the beginning: getting it during a freeze would end Maestro's
  # screen reads, and those may be a part of the freeze.
  if adb_become_root; then log "adbd is root: thread stacks are available"; else log "adb root is refused"; fi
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
    if [ -n "$gwp" ]; then
      step adb shell am compat enable --no-kill "$GWP_ASAN_CHANGE" "$APP_ID" > "$dir/compat.txt" 2>&1 || true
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
    if [ -z "$status" ]; then
      if [ "$started" = "-" ]; then
        status=not-started
        harness=$(( harness + 1 ))
        sed 's/^/    /' "$dir/am-start.txt" | tail -5
      elif [ -z "$pid" ]; then status=died
      elif [ "$displayed" != "-" ]; then status=no-reload
      else status=frozen
      fi
      if [ "$status" = "frozen" ]; then frozen=$(( frozen + 1 )); else other=$(( other + 1 )); fi
      if [ -z "$pid" ]; then
        # The crash report of Android, if it was a crash, is in the logcat.
        if [ "$deaths" -lt "$START_LOOP_CAPTURES" ]; then
          deaths=$(( deaths + 1 ))
          mkdir -p "$dir/start-$n-$status"
          step adb logcat -d > "$dir/start-$n-$status/logcat.txt" 2>/dev/null || true
        fi
      elif [ "$captures" -lt "$START_LOOP_CAPTURES" ]; then
        captures=$(( captures + 1 ))
        dump_threads "$dir/start-$n-$status" "$pid" force-anr
      fi
    fi
    kill "$launch" 2>/dev/null || true
    wait "$launch" 2>/dev/null || true
    printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$n" "$kind" "$reads" "$notif" "$status" \
      "$main" "$reload" "$main2" "$displayed" "$read_count" "$pool" >> "$tsv"
    log "start $n $kind reads=$reads($read_count) notifications=$notif pool=$pool: $status, main ${main}s, reload ${reload}s, displayed ${displayed}s"
    # Let the app save what the next warm start needs.
    if [ "$status" = "ok" ]; then sleep "${START_LOOP_SETTLE:-2}"; fi
  done
  reader_stop
  rm -f "$marks"

  log "starts by kind, screen reads and heap sampler (frozen, died, all):"
  awk -F'\t' 'NR > 1 { k = $2 " reads=" $3 " pool=" $11; all[k]++; if ($5 == "frozen") bad[k]++; if ($5 == "died") dead[k]++ }
    END { for (k in all) printf "    %-40s %d %d %d\n", k, bad[k], dead[k], all[k] }' "$tsv" | sort
  pools="$(cut -f11 "$tsv" | grep -c '^on$')"
  LOOP_NOTE="$n starts, $frozen frozen, $other other failures, heap sampler on in $pools, $(grep -c $'\tslow\t' "$tsv") slow, median to Displayed $(cut -f9 "$tsv" | sed 1d | grep -v '^-$' | median)s"
  log "$LOOP_NOTE"
  if [ "$frozen" -eq 0 ] && [ "$n" -gt 0 ]; then
    log "no freeze in $n starts only means the rate is probably below about $(( (300 + n - 1) / n ))%"
  fi
  [ "$n" -gt 0 ] && [ "$frozen" -eq 0 ] && [ "$other" -eq 0 ]
}
