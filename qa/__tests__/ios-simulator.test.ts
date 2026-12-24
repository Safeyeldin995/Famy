import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const dirs: string[] = [];
afterAll(() => dirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

// A simulator whose app writes MAINS start lines per flow from process 42, plus LOG_LINE, and
// saves a crash report with CRASH_REPORT. The app process is APP_PID.
const FAKE_XCRUN = `#!/usr/bin/env bash
shift
case "$*" in
  "list devices available")
    echo "    iPhone Air (AAAAAAAA-0000-0000-0000-000000000000) (Shutdown)"
    echo "    iPhone 17 (BBBBBBBB-0000-0000-0000-000000000000) (Shutdown)" ;;
  *"log stream"*)
    n="\${MAINS:-1}"; ls -d "$FAKE_OUT"/ios-* >/dev/null 2>&1 || n="\${PLAIN_MAINS:-2}"
    for ((i = 0; i < n; i++)); do echo "2026 Df Famy[42:1a] [com.facebook.react.log:javascript] Running \\"main\\""; done
    [ -z "$LOG_LINE" ] || echo "$LOG_LINE"
    [ -z "$CRASH_REPORT" ] || { mkdir -p "$HOME/Library/Logs/DiagnosticReports"; touch "$HOME/Library/Logs/DiagnosticReports/Famy-1.ips"; } ;;
  "launch "*) echo "com.famy.app: $APP_PID" ;;
  *) echo "$*" >> "$HOME/calls" ;;
esac
`;

function run(env: Record<string, string> = {}, flows = ["ios-first-screen"]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "famy-ios-sim-"));
  dirs.push(dir);
  fs.mkdirSync(path.join(dir, "bin"));
  fs.mkdirSync(path.join(dir, "Famy.app"));
  const exe = (name: string, text: string) =>
    fs.writeFileSync(path.join(dir, "bin", name), text, { mode: 0o755 });
  exe("xcrun", FAKE_XCRUN);
  exe(
    "maestro",
    '#!/bin/bash\necho "$*" >> "$HOME/calls"\n[ -z "$NO_SCREEN" ] || { echo "Assertion is false: title is visible"; exit 1; }\n',
  );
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
      "plain-start\tpassed\tstill running after 30 seconds\n" +
        "ios-first-screen\tpassed\tstarts: 1, reloads: 2 of 2. \n",
    );
    expect(calls).toContain("--device BBBBBBBB-0000-0000-0000-000000000000 test");
    expect(status).toBe(0);
  });

  it.each([
    ["the first screen does not appear", { NO_SCREEN: "1" }, "Assertion is false"],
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

  it("expects one reload per round of the start loop", () => {
    const loop = (MAINS: string) => run({ MAINS, START_ROUNDS: "2" }, ["ios-start-loop"]);
    expect(loop("3").status).toBe(0);
    expect(loop("4").results).toContain("reloads: 3 of 2");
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
    expect(new Set(workflow.match(/runs-on: .*/g))).toEqual(new Set(["runs-on: xcode-27"]));
    expect(workflow).not.toContain("secrets.");
  });
});
