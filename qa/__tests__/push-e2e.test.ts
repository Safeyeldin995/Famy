import { describe, expect, it } from "vitest";
import { explainPushError, sendProblem } from "../local-ci/push-e2e.mjs";

describe("emulator push proof", () => {
  it("accepts only a push Expo took for the one device", () => {
    expect(sendProblem({ status: "sent", delivery: { expo_ok: 1 } })).toBeNull();
    expect(sendProblem({ status: "sent", delivery: { expo_ok: 0, web_ok: 1 } })).not.toBeNull();
    expect(sendProblem({ status: "no_device", delivery: {} })).toContain("no registered device");
    expect(sendProblem(null)).toContain("missing");
  });

  it("says what to fix when the FCM key is missing", () => {
    expect(explainPushError("receipt:InvalidCredentials")).toContain("FCM V1 key");
    expect(explainPushError(null)).toBe("unknown");
  });
});
