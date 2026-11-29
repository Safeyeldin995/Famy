import { describe, expect, it } from "vitest";
import { isGuardianFlagToken } from "../guardianFlagToken";

describe("isGuardianFlagToken (#620)", () => {
  it("accepts only a token shaped like the one in the email", () => {
    expect(isGuardianFlagToken("3f1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d")).toBe(true);
    expect(isGuardianFlagToken("")).toBe(false);
    expect(isGuardianFlagToken("abc")).toBe(false);
    expect(isGuardianFlagToken(undefined)).toBe(false);
  });
});
