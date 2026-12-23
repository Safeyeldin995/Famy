import { describe, expect, it } from "vitest";
import { companionGateStatus } from "../companionGate";

const q = (isPending: boolean, isError: boolean, data?: unknown) => ({ isPending, isError, data });

describe("companionGateStatus", () => {
  it("waits for the flag", () => {
    expect(companionGateStatus(q(true, false), q(true, false))).toBe("loading");
  });
  it("is ready without the range when companions are off", () => {
    expect(companionGateStatus(q(false, false, false), q(true, false))).toBe("ready");
    expect(companionGateStatus(q(false, false, false), q(false, true))).toBe("ready");
  });
  it("waits for the range when companions are on", () => {
    expect(companionGateStatus(q(false, false, true), q(true, false))).toBe("loading");
    expect(
      companionGateStatus(q(false, false, true), q(false, false, { min: 100, max: 200 })),
    ).toBe("ready");
  });
  it("fails closed when either query fails", () => {
    expect(companionGateStatus(q(false, true), q(true, false))).toBe("error");
    expect(companionGateStatus(q(false, false, true), q(false, true))).toBe("error");
  });

  it("stays ready when a refresh fails after the flag and range were read", () => {
    const read = (data: unknown) => ({ isPending: false, isError: true, data });
    expect(companionGateStatus(read(true), read({ min: 100, max: 200 }))).toBe("ready");
    expect(companionGateStatus(read(false), read(undefined))).toBe("ready");
  });
});
