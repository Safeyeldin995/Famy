import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

const dirs: string[] = [];
afterAll(() => dirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

// A simulator whose app writes MAINS start lines per flow from process 42 (the last one from 43
// with NORMAL_START), plus LOG_LINE, and saves a crash report with CRASH_REPORT. The app process
// is APP_PID.
const FAKE_XCRUN = `#!/usr/bin/env bash
shift
case "$*" in
  "list devices available")
    echo "    iPhone Air (AAAAAAAA-0000-0000-0000-000000000000) (Shutdown)"
    echo "    iPhone 17 (BBBBBBBB-0000-0000-0000-000000000000) (Shutdown)"
    echo "    iPhone SE (3rd generation) (CCCCCCCC-0000-0000-0000-000000000000) (Shutdown)" ;;
  "list -j")
    echo '{"devicetypes":[{"name":"iPhone 17","identifier":"com.apple.CoreSimulator.SimDeviceType.iPhone-17"},{"name":"iPhone SE (3rd generation)","identifier":"com.apple.CoreSimulator.SimDeviceType.iPhone-SE-3rd-generation"}],"runtimes":[{"name":"iOS 18.0","identifier":"com.apple.CoreSimulator.SimRuntime.iOS-18-0","version":"18.0","isAvailable":true}],"devices":{"com.apple.CoreSimulator.SimRuntime.iOS-18-0":[{"name":"iPhone 17","udid":"BBBBBBBB-0000-0000-0000-000000000000","isAvailable":true},{"name":"iPhone SE (3rd generation)","udid":"CCCCCCCC-0000-0000-0000-000000000000","isAvailable":true}]}}' ;;
  "create "*)
    echo "DDDDDDDD-0000-0000-0000-000000000001" ;;
  *"log stream"*)
    n="\${MAINS:-1}"; ls -d "$FAKE_OUT"/ios-* >/dev/null 2>&1 || n="\${PLAIN_MAINS:-2}"
    for ((i = 1; i <= n; i++)); do
      p=42; [ -z "$NORMAL_START" ] || [ "$i" -lt "$n" ] || p=43
      echo "2026 Df Famy[$p:1a] [com.facebook.react.log:javascript] Running \\"main\\""
    done
    [ -z "$LOG_LINE" ] || echo "$LOG_LINE"
    [ -z "$CRASH_REPORT" ] || { mkdir -p "$HOME/Library/Logs/DiagnosticReports"; touch "$HOME/Library/Logs/DiagnosticReports/Famy-1.ips"; } ;;
  *"screenshot "*)
    [ -n "$PLAIN_SCREENSHOT" ] || exit 0
    out="\${*: -1}"
    cp "$PLAIN_SCREENSHOT_FIXTURE" "$out" ;;
  "launch "*) echo "com.famy.app: $APP_PID" ;;
  *"launchctl list") echo "18218 0 UIKitApplication:com.famy.app[1a][rb-legacy]" ;;
  *) echo "$*" >> "$HOME/calls" ;;
esac
`;

// Maestro. NO_SCREEN: an assertion fails, only in run number NO_SCREEN if that is not "all".
// DRIVER_DIES: in that many runs its driver ends, on an element of process ELEMENT_PID (the lines
// are from a real run, where 4388 was the keyboard service of iOS and 18218 the app).
const FAKE_MAESTRO = `#!/usr/bin/env bash
echo "$*" >> "$HOME/calls"
n="$(awk '/ test / && $0 !~ /_ios-dismiss-open-prompt/ { c++ } END { print c+0 }' "$HOME/calls")"
if [ "$NO_SCREEN" = all ] || [ "$NO_SCREEN" = "$n" ]; then echo "Assertion is false: title is visible"; exit 1; fi
if [ "$n" -le "\${DRIVER_DIES:-0}" ]; then
  while [ $# -gt 0 ]; do
    case "$1" in --output) junit="$2" ;; --test-output-dir) logs="$2" ;; esac
    shift
  done
  mkdir -p "$logs/2026"
  echo "<failure>Device became unreachable during deviceInfo</failure>" > "$junit"
  {
    echo "<unknown>:0: error: -[maestro_driver_iosUITests testHttpServer] : Failed to resolve query: Failed to resolve remote element AX element pid: $ELEMENT_PID, elementOrHash.elementID: 1.9999. (Underlying Error: Error kAXErrorInvalidUIElement)"
    echo "Test Case '-[maestro_driver_iosUITests.maestro_driver_iosUITests testHttpServer]' failed (165.745 seconds)."
  } > "$logs/2026/xctest_runner_1.log"
  exit 1
fi
`;

function run(env: Record<string, string> = {}, flows = ["ios-first-screen"]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "famy-ios-sim-"));
  dirs.push(dir);
  fs.mkdirSync(path.join(dir, "bin"));
  fs.mkdirSync(path.join(dir, "Famy.app"));
  const exe = (name: string, text: string) =>
    fs.writeFileSync(path.join(dir, "bin", name), text, { mode: 0o755 });
  exe("xcrun", FAKE_XCRUN);
  exe("maestro", FAKE_MAESTRO);
  // log_start waits for the log reader; everything else does not need real time.
  exe("sleep", '#!/bin/sh\n[ "$1" != 2 ] || exec /bin/sleep 0.3\n');
  const out = path.join(dir, "out");
  const result = spawnSync("bash", ["qa/ios-simulator/run.sh", `${dir}/Famy.app`, out, ...flows], {
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${dir}/bin:${process.env.PATH}`,
      HOME: dir,
      FAKE_OUT: out,
      GITHUB_STEP_SUMMARY: "",
      MAINS: "3",
      APP_PID: String(process.pid),
      PLAIN_SCREENSHOT_FIXTURE: path.join(
        path.dirname(fileURLToPath(import.meta.url)),
        "fixtures/plain-start-ui.png",
      ),
      ...env,
    },
  });
  return {
    status: result.status,
    results: fs.readFileSync(path.join(out, "results.tsv"), "utf8"),
    calls: fs.readFileSync(path.join(dir, "calls"), "utf8"),
  };
}

describe("run.sh", () => {
  it("passes with both screens, the right reloads and no crash, on the plain iPhone 17", () => {
    const { status, results, calls } = run();
    expect(results).toBe(
      "plain-start\tpassed\tstill running after 30 seconds\tiPhone 17\n" +
        "ios-first-screen\tpassed\tstarts: 1, reloads: 2 of 2. \tiPhone 17\n",
    );
    expect(calls).toContain("--device BBBBBBBB-0000-0000-0000-000000000000 test");
    expect(status).toBe(0);
  });

  it.each([
    ["the first screen does not appear", { NO_SCREEN: "all" }, "Assertion is false"],
    ["the app reloads a wrong number of times", { MAINS: "2" }, "reloads: 1 of 2"],
    ["the log is empty", { MAINS: "0" }, "reloads: 0 of 2"],
    ["the app closes when opened", { APP_PID: "99999999" }, "the app closed when opened"],
    ["JavaScript never starts", { PLAIN_MAINS: "0" }, "its JavaScript never started"],
    ["iOS saves a crash report", { CRASH_REPORT: "1" }, "crash report Famy-1.ips"],
    [
      "the log has a crash",
      { LOG_LINE: "Famy[42:1] *** Terminating app due to uncaught exception 'X'" },
      "Terminating app due to uncaught exception 'X'",
    ],
  ])("fails when %s", (_name, env, note) => {
    const { status, results } = run(env);
    expect(results).toContain(note);
    expect(status).toBe(1);
  });

  it("passes plain-start when the log misses the start line but the screenshot shows UI", () => {
    const { status, results } = run({ PLAIN_MAINS: "0", PLAIN_SCREENSHOT: "1" });
    expect(results).toContain("plain-start\tpassed\tstill running after 30 seconds; the log missed the start line");
    expect(status).toBe(0);
  });

  it("runs an @large flow at the largest text size, and only that flow", () => {
    const { status, results, calls } = run({}, ["ios-large-text@large", "ios-screens"]);
    expect(status).toBe(0);
    expect(results).toContain("ios-large-text@large\tpassed");
    const steps = calls.match(/content_size \S+|journeys\/\S+/g);
    expect(steps).toEqual([
      "content_size accessibility-extra-extra-extra-large",
      "journeys/_ios-dismiss-open-prompt.yaml",
      "journeys/ios-large-text.yaml",
      "content_size large",
      "journeys/_ios-dismiss-open-prompt.yaml",
      "journeys/ios-screens.yaml",
    ]);
  });

  describe("the start loop", () => {
    // One round is three start lines: a clean start, its reload, and a normal start.
    const loop = (env: Record<string, string> = {}) => {
      const all = run({ MAINS: "3", NORMAL_START: "1", START_ROUNDS: "4", ...env }, [
        "ios-start-loop",
      ]);
      const runs = all.calls
        .split("\n")
        .filter((line) => line.includes(" test ") && !line.includes("_ios-dismiss-open-prompt")).length;
      return { ...all, runs };
    };
    const died = { DRIVER_DIES: "1", ELEMENT_PID: "4388" };

    it("runs every round with its own Maestro and adds the starts and reloads up", () => {
      const { status, results, runs } = loop();
      expect(results).toContain(
        "ios-start-loop\tpassed\trounds: 4 of 4, starts: 8 of 8, reloads: 4 of 4. ",
      );
      expect([status, runs]).toEqual([0, 4]);
    });

    it.each([
      ["a round without a working screen", { NO_SCREEN: "2" }, "rounds: 3 of 4"],
      ["a reload too many", { MAINS: "4" }, "round 1 failed: starts: 2 of 2, reloads: 2 of 1"],
      ["a start too few", { NORMAL_START: "" }, "round 1 failed: starts: 1 of 2"],
      ["a crash", { CRASH_REPORT: "1" }, "crash: crash report Famy-1.ips"],
    ])("fails on %s, and still does the other rounds", (_name, env, note) => {
      const { status, results, runs } = loop(env);
      expect(results).toContain("ios-start-loop\tfailed");
      expect(results).toContain(note);
      expect([status, runs]).toEqual([1, 4]);
    });

    it("does a round again when Maestro's own driver ended, and says so", () => {
      const { status, results, runs } = loop(died);
      expect(results).toContain(
        "rounds: 4 of 4, starts: 8 of 8, reloads: 4 of 4. round 1 done again",
      );
      expect([status, runs]).toEqual([0, 5]);
    });

    it.each([
      ["it was an element of the app that was gone", { ELEMENT_PID: "18218" }, 4],
      ["the app crashed", { CRASH_REPORT: "1" }, 4],
      ["it happened a third time", { DRIVER_DIES: "3" }, 6],
    ])("does not excuse a driver that ended when %s", (_name, env, expectedRuns) => {
      const { status, results, runs } = loop({ ...died, ...env });
      expect(results).toContain("ios-start-loop\tfailed");
      expect([status, runs]).toEqual([1, expectedRuns]);
    });
  });
});

it("the Firebase placeholder has the shape the SDK checks at start-up", () => {
  const { stdout } = spawnSync("bash", ["qa/ios-simulator/firebase-placeholder.sh"], {
    encoding: "utf8",
  });
  expect(stdout).toMatch(/<key>API_KEY<\/key><string>A[\w-]{38}<\/string>/);
  expect(stdout).toMatch(/<string>1:\d+:ios:[0-9a-f]+<\/string>/);
  expect(stdout).toContain("<key>BUNDLE_ID</key><string>com.famy.app</string>");
});

it("the backend script refuses to change a checkout outside CI", () => {
  const { status, stdout } = spawnSync("bash", ["qa/ios-simulator/backend.sh", "/nonexistent"], {
    encoding: "utf8",
    env: { ...process.env, CI: "" },
  });
  expect(status).toBe(1);
  expect(stdout).toContain("runs in CI only");
});

describe("mobile-ios-simulator.yml", () => {
  const workflow = fs.readFileSync(".github/workflows/mobile-ios-simulator.yml", "utf8");

  it("uses only the standard, free Mac runner and no secrets", () => {
    expect(new Set(workflow.match(/runs-on: .*/g))).toEqual(new Set(["runs-on: macos-26"]));
    expect(workflow).not.toContain("secrets.");
  });
});
