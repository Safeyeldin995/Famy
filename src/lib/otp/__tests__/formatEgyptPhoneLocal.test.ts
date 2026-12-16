import { describe, expect, it } from "vitest";
import { formatEgyptPhoneLocal } from "@/lib/otp/normalizePhone";

describe("formatEgyptPhoneLocal", () => {
  it("shows Egyptian mobiles in local 01… form", () => {
    expect(formatEgyptPhoneLocal("201000000101")).toBe("01000000101");
    expect(formatEgyptPhoneLocal("+201012345678")).toBe("01012345678");
    expect(formatEgyptPhoneLocal("01012345678")).toBe("01012345678");
  });
  it("keeps other numbers as stored", () => {
    expect(formatEgyptPhoneLocal("+447700900123")).toBe("+447700900123");
  });
});
