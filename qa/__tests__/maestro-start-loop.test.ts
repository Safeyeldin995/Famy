import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const SCRIPT = path.resolve("qa/maestro/run-emulator-flows.sh");
const dirs: string[] = [];
const tmp = () => {
  dirs.push(fs.mkdtempSync(path.join(os.tmpdir(), "famy-start-loop-")));
  return dirs[dirs.length - 1];
};
afterAll(() => dirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));
const bash = (script: string, env: Record<string, string> = {}) =>
  spawnSync("bash", ["-c", script], { encoding: "utf8", env: { ...process.env, ...env } });

// A phone that freezes on the starts named in FREEZE, refuses root with NO_ROOT, reloads
// without the storage reads on the starts named in NO_STRESS, reloads twice but reads once on
// those in TWICE and adds LOG_AFTER to the log of every start that showed the app. The log of
// a normal flow has RELOADS reloads.
const FAKE_ADB = `#!/usr/bin/env bash
S="$FAKE_STATE"; echo "$*" >> "$S/calls"
n="$(cat "$S/n" 2>/dev/null || echo 0)"
frozen() { [[ " \${FREEZE:-} " == *" $n "* ]]; }
# React Native writes about 12 lines with this name for one reload.
reload() {
  for step in "" ": Starting React Native reload" ": Destroying ReactContext"; do
    echo "$1 2 2 W unknown:BridgelessReact: ReactHost{0}.getOrCreateReloadTask()$step"
  done
}
case "$*" in
  "root") [ -n "\${NO_ROOT:-}" ] || touch "$S/root" ;;
  "unroot") rm -f "$S/root" ;;
  "shell id -u") if [ -f "$S/root" ]; then echo 0; else echo 2000; fi ;;
  "shell pidof com.famy.app") [ -n "\${DEAD:-}" ] || echo 4242 ;;
  "shell am force-stop com.famy.app") echo $((n + 1)) > "$S/n" ;;
  "shell pm clear"*|install*) echo clean > "$S/data" ;;
  "logcat -c") cp "$S/data" "$S/now" 2>/dev/null; echo warm > "$S/data" ;;
  "logcat -d -e"*) echo "Requesting view hierarchy" ;;
  "logcat -d -v epoch"*)
    echo "100.000 1 1 I ActivityTaskManager: START u0 {cmp=com.famy.app/.MainActivity} from uid 0"
    echo "100.100 9 9 I ActivityManager: Start proc 4242:com.famy.app/u0a1 for next-top-activity"
    echo '101.500 2 2 I ReactNativeJS: Running "main"'
    echo "101.600 3 3 D Maestro : Requesting view hierarchy"
    echo "109.000 3 3 D Maestro : Requesting view hierarchy"
    frozen && exit 0
    if [ "$(cat "$S/now")" = clean ]; then
      [[ " \${NO_STRESS:-} " == *" $n "* ]] || echo "101.900 4242 4250 I ReactNativeJS: [famy-ci-local] reload stress: \${READS:-30} storage reads started"
      reload 102.000
      [[ " \${TWICE:-} " != *" $n "* ]] || reload 102.200
      echo '102.500 2 2 I ReactNativeJS: Running "main"'
    fi
    echo "104.000 1 1 I ActivityTaskManager: Displayed com.famy.app/.MainActivity for user 0: +4s0ms"
    echo "$LOG_AFTER" ;;
  "shell dumpsys platform_compat")
    echo "ChangeId(1356348460; name=OTHER; packageOverrides={com.famy.app=true})"
    [ -n "\${NO_COMPAT:-}" ] || echo "ChangeId(135634846; name=GWP_ASAN; disabled; packageOverrides={com.famy.app=true}; rawOverrides={com.famy.app=true})" ;;
  "shell cmd locale set-app-locales com.famy.app --user 0 --locales "*) echo "\${@: -1}" > "$S/locale" ;;
  "shell cmd locale set-app-locales com.famy.app --user 0") : > "$S/locale" ;;
  "shell cmd locale get-app-locales com.famy.app --user 0")
    [ -z "\${LOSE_LOCALE:-}" ] || { [ -f "$S/asked" ] && : > "$S/locale"; touch "$S/asked"; }
    echo "Locales for com.famy.app for user 0 are [$(cat "$S/locale")]" ;;
  "shell am compat enable"*) touch "$S/gwp" ;;
  "shell cat /proc/4242/maps")
    [ -z "\${NO_MAPS:-}" ] || exit 1
    echo "7000-8000 r-xp 00000000 fe:00 1 /apex/com.android.runtime/lib64/bionic/libc.so"
    if [ -f "$S/gwp" ] && [ -z "\${NEVER:-}" ]; then echo "9000-a000 ---p 00000000 00:00 0 [anon:GWP-ASan Guard Page]"; fi ;;
  "logcat -d")
    for ((i = 0; i < \${RELOADS:-0}; i++)); do reload "12-24 13:54:53.183"; done
    echo "ExponentPushToken[secret-one] and dQw4:APA91bSecretTwo ExpoPushToken%5Bsecret-3%5D dQw4%3AAPA91bSecretFour" ;;
  "shell debuggerd -b"*) echo '"main" sysTid=4242' ;;
esac
exit 0
`;

/** How often each of them must reload the app. */
const LANGUAGE_FLOWS = {
  "30-language-signed-in": 2,
  "31-language-signed-out": 5,
  "32-language-arabic-phone": 4,
};

function run(flow: string, env: Record<string, string> = {}) {
  const dir = tmp();
  for (const d of ["bin", "state", "flows"]) fs.mkdirSync(path.join(dir, d));
  const exe = (name: string, text: string) =>
    fs.writeFileSync(path.join(dir, "bin", name), text, { mode: 0o755 });
  exe("adb", FAKE_ADB);
  // Reading the screen never ends; a normal flow fails like a frozen app. The language flows
  // pass, and with SIGNS_IN they go through the first run, as the screenshots show.
  exe(
    "maestro",
    `#!/bin/bash\ncase "$*" in *read-screen*|*slow*) /bin/sleep 30 ;; *--version*) echo 2 ;; *-language-*) echo "language $(cat "$FAKE_STATE/locale" 2>/dev/null)"; [ -z "$SIGNS_IN" ] || { mkdir -p "maestro-output/a run/shots"; touch "maestro-output/a run/shots/onboarding-1.png"; } ;; *) echo "Element not found"; exit 1 ;; esac\n`,
  );
  exe("sleep", "#!/bin/sh\nexit 0\n");
  fs.writeFileSync(path.join(dir, "app.apk"), "");
  for (const f of ["a-flow", "slow", ...Object.keys(LANGUAGE_FLOWS)])
    fs.writeFileSync(path.join(dir, `flows/${f}.yaml`), "appId: x");
  const out = path.join(dir, "out");
  const result = spawnSync(
    "bash",
    [SCRIPT, path.join(dir, "app.apk"), out, path.join(dir, "flows"), flow],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${dir}/bin:${process.env.PATH}`,
        HOME: dir,
        FAKE_STATE: path.join(dir, "state"),
        START_LOOP_WAIT: "0",
        START_LOOP_CONFIRM: "0",
        ...env,
      },
    },
  );
  const read = (file: string) => fs.readFileSync(path.join(out, file), "utf8");
  return { ...result, out, read, calls: fs.readFileSync(path.join(dir, "state/calls"), "utf8") };
}

describe("start-loop", () => {
  it("passes when every start shows the app, and mixes kinds, screen reads and permission", () => {
    const loop = run("start-loop", { START_LOOP_STARTS: "12" });
    expect(loop.stdout).toContain(
      "12 starts: sampler requested 0 of 12, pool on 0 of 12 (unknown 0), frozen 0, died 0, removed 0, other 0, 0 slow",
    );
    expect(loop.stdout).toContain("median to Displayed 4.0s");
    expect(loop.stdout).toContain("probably below about 25%");
    expect(loop.status).toBe(0);
    const rows = loop
      .read("start-loop/starts.tsv")
      .trim()
      .split("\n")
      .slice(1)
      .map((r) => r.split("\t"));
    const count = (i: number, value: string) => rows.filter((r) => r[i] === value).length;
    expect([count(1, "fresh-install"), count(1, "clear-data"), count(1, "warm")]).toEqual([
      6, 4, 2,
    ]);
    expect([count(2, "on"), count(2, "off")]).toEqual([6, 6]);
    expect([count(3, "revoked"), count(3, "untouched")]).toEqual([6, 6]);
    // Only the reads of the first 5 seconds count.
    expect(rows[0]).toEqual([
      "1",
      "fresh-install",
      "on",
      "revoked",
      "ok",
      "1.5",
      "2.0",
      "2.5",
      "4.0",
      "1",
      "off",
      "no",
      "on",
      "",
    ]);
    // A warm start does not reload, so 10 of the 12 do.
    expect(loop.stdout).toContain("reload stress on 10 of 10 reloads");
    expect([count(12, "on"), count(12, "-")]).toEqual([10, 2]);
    expect(loop.calls.match(/^uninstall/gm)).toHaveLength(6);
  }, 30_000);

  it("fails on a freeze, keeps going, saves 3 dumps at most and hides push tokens", () => {
    const loop = run("start-loop", { START_LOOP_STARTS: "6", FREEZE: "1 2 3 5" });
    expect(loop.status).toBe(1);
    expect(loop.stdout).toContain("frozen 4, died 0");
    expect(loop.read("results.tsv")).toMatch(/^start-loop\tfailed\t6 starts: .*frozen 4,/);
    const dumps = fs.readdirSync(path.join(loop.out, "start-loop")).filter((f) => /frozen/.test(f));
    expect(dumps).toEqual(["start-1-frozen", "start-2-frozen", "start-3-frozen"]);
    for (const file of ["native-stacks-1.txt", "native-stacks-2.txt", "java-stacks-1.txt"])
      expect(fs.existsSync(path.join(loop.out, "start-loop/start-1-frozen", file))).toBe(true);
    expect(loop.read("start-loop/start-1-frozen/logcat.txt")).toBe(
      "<push-token> and <push-token> <push-token> <push-token>\n",
    );
    // Nothing touches a frozen app when its stacks can be read.
    expect(loop.calls).not.toContain("input ");
  }, 30_000);

  it("forces an ANR only when root is refused", () => {
    const loop = run("start-loop", { START_LOOP_STARTS: "1", FREEZE: "1", NO_ROOT: "1" });
    expect(loop.status).toBe(1);
    expect(loop.calls).toContain("input tap");
    expect(loop.calls).toContain("data_app_anr");
    expect(loop.calls).not.toContain("debuggerd");
  }, 30_000);

  it("tells a dead app from a frozen one", () => {
    const loop = run("start-loop", { START_LOOP_STARTS: "1", FREEZE: "1", DEAD: "1" });
    expect(loop.status).toBe(1);
    expect(loop.stdout).toContain("frozen 0, died 1");
  }, 30_000);

  it.each([
    [
      "a native crash after Displayed",
      "105 4242 4242 F libc : Fatal signal 11 (SIGSEGV)",
      "died 1",
    ],
    ["a Java crash", "105 4242 4242 E AndroidRuntime: FATAL EXCEPTION: main", "died 1"],
    [
      "an ANR",
      "105 9 9 E ActivityManager: ANR in com.famy.app (com.famy.app/.MainActivity)",
      "died 1",
    ],
    [
      "a death",
      "105 9 9 I ActivityManager: Process com.famy.app (pid 4242) has died: fg TOP",
      "died 1",
    ],
    [
      "a restart by Android",
      "105 9 9 I ActivityManager: Start proc 4300:com.famy.app/u0a1 for next-top-activity",
      "died 1",
    ],
    [
      "a kill with the old task",
      "105 9 9 I ActivityManager: Killing 4242:com.famy.app/u0a1 (adj -10000): remove task",
      "died 0, removed 1",
    ],
    [
      "the end of an older process",
      "105 9 9 I ActivityManager: Process com.famy.app (pid 77) has died",
      "died 0",
    ],
    ["a crash of another app", "105 77 77 E AndroidRuntime: FATAL EXCEPTION: main", "died 0"],
  ])("judges %s", (_name, line, expected) => {
    const loop = run("start-loop", { START_LOOP_STARTS: "1", LOG_AFTER: line });
    expect(loop.stdout).toContain(expected);
    expect(loop.status).toBe(expected === "died 0" ? 0 : 1);
    if (/libc|ANR/.test(line)) expect(loop.stdout).toContain(`died (${line.split(": ")[1]}`);
  });
});

describe("start-loop with the storage reads of a reload", () => {
  it.each([
    { env: { NO_STRESS: "2 3" }, without: 2 },
    { env: { READS: "0" }, without: 3 },
    // One of its two reloads had them: that is not enough.
    { env: { TWICE: "2" }, without: 1 },
  ])(
    "fails when an app that works reloads without them: $env",
    ({ env, without }) => {
      const loop = run("start-loop", { START_LOOP_STARTS: "4", ...env });
      const missing = loop.stdout.match(/^\S+ \S+ start \d+ .* stress=missing: ok/gm);
      expect(missing).toHaveLength(without);
      // Start 4 is a warm one: nothing reloads there.
      expect(loop.stdout).toMatch(/start 4 warm .* stress=-: ok/);
      expect(loop.stdout).toContain(`reload stress on ${3 - without} of 3 reloads`);
      expect(loop.stdout).toContain(`ERROR: ${without} starts reloaded without the storage reads`);
      expect(loop.status).toBe(1);
      expect(loop.read("results.tsv")).toMatch(/^start-loop\tfailed\t/);
    },
    30_000,
  );

  it("names the crash of a reload: its first line and its last cause", () => {
    // From a real run: the log also has the crash of another app and Android's own report.
    const log = [
      "104.5 77 77 E AndroidRuntime: FATAL EXCEPTION: main",
      "104.5 77 77 E AndroidRuntime: java.lang.Error: another app",
      "105 4242 4250 E AndroidRuntime: FATAL EXCEPTION: AsyncTask #1",
      "105 4242 4250 E AndroidRuntime: Process: com.famy.app, PID: 4242",
      "105 4242 4250 E AndroidRuntime: java.lang.RuntimeException: An error occurred while executing doInBackground()",
      "105 4242 4250 E AndroidRuntime: \tat android.os.AsyncTask$4.done(AsyncTask.java:415)",
      "105 4242 4260 I ReactNativeJS: something else",
      "105 4242 4250 E AndroidRuntime: Caused by: java.lang.IllegalStateException: attempt to re-open an already-closed object: SQLiteDatabase: /data/user/0/com.famy.app/databases/RKStorage",
      "105 4242 4250 E AndroidRuntime: \tat android.database.sqlite.SQLiteClosable.acquireReference(SQLiteClosable.java:58)",
      "105 4242 4250 E AndroidRuntime: \t... 4 more",
      "105 9 9 I ActivityManager: Process com.famy.app (pid 4242) has died: fg TOP",
    ].join("\n");
    const text =
      "java.lang.RuntimeException: An error occurred while executing doInBackground() / Caused by: java.lang.IllegalStateException: attempt to re-open an already-closed object: SQLiteDatabase: /data/user/0/com.famy.app/databases/RKStorage";
    const loop = run("start-loop", { START_LOOP_STARTS: "2", LOG_AFTER: log });
    expect(loop.stdout).toContain(`stress=on: died (${text}), main`);
    expect(loop.stdout).toContain(`      2 ${text}\n`);
    expect(loop.stdout).toContain("died 2");
    expect(loop.read("start-loop/starts.tsv").trimEnd().split("\t").at(-1)).toBe(text);
    expect(loop.status).toBe(1);
  }, 30_000);
});

describe("start-loop-gwp", () => {
  it("asks for the heap sampler on every start and reads whether the app has it", () => {
    const before = run("start-loop-gwp", { START_LOOP_STARTS: "3" });
    expect(before.stdout).toContain("sampler requested 3 of 3, pool on 3 of 3");
    expect(
      before.calls.match(/^shell am compat enable --no-kill 135634846 com.famy.app$/gm),
    ).toHaveLength(3);
    const fixed = run("start-loop-gwp", { START_LOOP_STARTS: "3", NEVER: "1" });
    expect(fixed.stdout).toContain("sampler requested 3 of 3, pool on 0 of 3");
    expect(fixed.status).toBe(0);
    expect(run("start-loop", { START_LOOP_STARTS: "1" }).calls).not.toContain("compat");
  }, 30_000);
});

describe("start-loop-gwp proves nothing", () => {
  it.each([
    ["when Android did not take the request", { NO_COMPAT: "1" }, "sampler requested 0 of 1"],
    ["when the memory map cannot be read", { NO_MAPS: "1" }, "(unknown 1)"],
  ])("%s", (_name, env, note) => {
    const loop = run("start-loop-gwp", { START_LOOP_STARTS: "1", ...env });
    expect(loop.stdout).toContain(note);
    expect(loop.status).toBe(1);
  });
});

describe("a failed flow", () => {
  it("saves the thread stacks and gives root back", () => {
    const flow = run("a-flow");
    expect(flow.status).toBe(1);
    expect(flow.read("a-flow/thread-dump/native-stacks-1.txt")).toContain("sysTid");
    expect(flow.read("a-flow/thread-dump/logcat.txt")).not.toContain("ecret");
    expect(flow.calls).toMatch(/^unroot$/m);
  }, 30_000);

  it("never taps the app when root is refused", () => {
    expect(run("a-flow", { NO_ROOT: "1" }).calls).not.toContain("input ");
  }, 30_000);

  it("is stopped at the time limit", () => {
    const flow = run("slow", { FLOW_LIMIT: "1" });
    expect(flow.status).toBe(1);
    expect(flow.read("results.tsv")).toContain("stopped after the 1s limit");
  }, 30_000);
});

describe("the language flows count the reloads", () => {
  const flows = Object.entries(LANGUAGE_FLOWS);
  it.each(flows)(
    "%s passes with %i, and with no other number",
    (flow, reloads) => {
      const right = run(flow, { RELOADS: `${reloads}` });
      expect(right.read("results.tsv")).toMatch(
        new RegExp(`^${flow}\tpassed .*\treloads: ${reloads} of ${reloads}\\.`),
      );
      expect(right.status).toBe(0);
      // 32 with the 5 reloads of 31: the app never got the Arabic language.
      for (const wrong of [0, reloads - 1, reloads + 1]) {
        const result = run(flow, { RELOADS: `${wrong}` });
        expect(result.status, `${wrong} reloads`).toBe(1);
        expect(result.read("results.tsv")).toContain(
          `\tFailed: the app reloaded ${wrong} times instead of ${reloads} `,
        );
      }
    },
    60_000,
  );

  it("30 also expects the 3 of the first run when it had to sign in itself", () => {
    const flow = "30-language-signed-in";
    expect(run(flow, { SIGNS_IN: "1", RELOADS: "5" }).status).toBe(0);
    expect(run(flow, { SIGNS_IN: "1", RELOADS: "2" }).status).toBe(1);
  }, 30_000);

  it("no other flow is judged by them", () => {
    expect(run("a-flow", { RELOADS: "3" }).read("results.tsv")).not.toContain("reload");
  }, 30_000);
});

describe("the flow on an Arabic phone", () => {
  const flow = "32-language-arabic-phone";
  it("sets the language on a clean app, keeps it for the flow and takes it back", () => {
    const { status, calls, read } = run(flow, { RELOADS: "4" });
    expect(status).toBe(0);
    expect(read(`${flow}/maestro.log`)).toContain("language ar-EG");
    expect(calls.match(/^shell (pm clear|cmd locale set).*$/gm)).toEqual([
      "shell pm clear com.famy.app",
      "shell cmd locale set-app-locales com.famy.app --user 0 --locales ar-EG",
      "shell cmd locale set-app-locales com.famy.app --user 0",
    ]);
  }, 30_000);

  it("fails when Android did not keep the language, because it then proves nothing", () => {
    const { status, read } = run(flow, { LOSE_LOCALE: "1", RELOADS: "4" });
    expect(status).toBe(1);
    expect(read("results.tsv")).toContain("the phone's language is not Arabic for the app");
  }, 30_000);

  it("no other flow touches the language", () => {
    expect(run("a-flow").calls).not.toContain("cmd locale");
  }, 30_000);
});

describe("choosing flows in mobile-maestro.yml", () => {
  const workflow = fs.readFileSync(".github/workflows/mobile-maestro.yml", "utf8");
  const step = workflow.split("- name: Choose flows")[1].split("# ---- Local backend")[0];
  const choose = (flows: string, backend = "ci-local") => {
    const envFile = path.join(tmp(), "env");
    fs.writeFileSync(envFile, "");
    const script = step.split("run: |\n")[1].replaceAll("${{ inputs.backend }}", backend);
    const result = bash(`set -e\n${script}`, {
      FLOWS_INPUT: flows,
      GITHUB_ENV: envFile,
      GITHUB_WORKSPACE: "/w",
    });
    return { status: result.status, env: fs.readFileSync(envFile, "utf8") };
  };

  it.each(["start-loop", "start-loop-gwp"])(
    "%s runs alone, on ci-local, without the backend",
    (flow) => {
      const loop = choose(flow);
      expect(loop.status).toBe(0);
      expect(loop.env).toContain(`FLOWS=${flow}\n`);
      expect(loop.env).not.toContain("LOCAL_BACKEND");
      expect(choose(flow, "qa").status).not.toBe(0);
      expect(choose(`all ${flow}`).status).not.toBe(0);
    },
  );

  it("is not part of all or push, which keep their backend", () => {
    for (const flows of ["all", "push", "10-first-run"]) {
      const { status, env } = choose(flows);
      expect(status).toBe(0);
      expect(env).not.toContain("start-loop");
      expect(env).toContain("LOCAL_BACKEND=1");
    }
    expect(choose("all", "qa").env).not.toContain("LOCAL_BACKEND");
  });

  it("switches the language in the customer's session, and signs in again after it", () => {
    expect(choose("all").env).toContain(
      " 21-help-report-problem 30-language-signed-in 31-language-signed-out 32-language-arabic-phone 20-provider-screens ",
    );
  });
});
