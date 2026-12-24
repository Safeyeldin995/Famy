import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { launchesWithoutPermissions } from "../checks/maestro-launch-permissions.mjs";

it.each([
  ["top level", "- launchApp\n", [1]],
  ["with other options", "- launchApp:\n    clearState: true\n- back\n", [1]],
  [
    "inside runFlow",
    "- runFlow:\n    when:\n      visible: a\n    commands:\n      - launchApp\n",
    [5],
  ],
  [
    "inside repeat",
    "- repeat:\n    times: 2\n    commands:\n      - launchApp: com.famy.app\n",
    [4],
  ],
  [
    "only the next command names them",
    "- launchApp\n- setPermissions:\n    permissions:\n      all: allow\n",
    [1],
  ],
  ["only a comment names them", "- launchApp: # permissions: later\n    clearState: true\n", [1]],
  ["named", "- launchApp:\n    # why\n    permissions: {}\n", []],
  [
    "named, inside repeat",
    "- repeat:\n    commands:\n      - launchApp:\n          clearState: true\n          permissions:\n            all: allow\n",
    [],
  ],
  ["named, on one line", "- launchApp: { permissions: {} }\n", []],
])("launchApp %s", (_name, flow, lines) => {
  expect(launchesWithoutPermissions(flow)).toEqual(lines);
});

it("the flow check refuses a nested launchApp without permissions", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "famy-maestro-"));
  fs.cpSync("mobile/maestro", path.join(dir, "mobile/maestro"), { recursive: true });
  const check = () =>
    execFileSync("node", [path.resolve("qa/checks/check-maestro-flows.mjs")], {
      cwd: dir,
      stdio: "pipe",
    });
  expect(check).not.toThrow();
  fs.appendFileSync(
    path.join(dir, "mobile/maestro/journeys/10-first-run.yaml"),
    "\n- repeat:\n    times: 1\n    commands:\n      - launchApp\n",
  );
  expect(check).toThrow(/launchApp/);
});
