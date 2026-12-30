import { describe, expect, it, vi } from "vitest";
import { pickAppleSignIn } from "../pickAppleSignIn";

describe("pickAppleSignIn", () => {
  const native = vi.fn();
  const browser = vi.fn();

  it("uses native Apple sign-in when the platform offers it", () => {
    expect(pickAppleSignIn(true, native, browser)).toBe(native);
    expect(pickAppleSignIn(false, native, browser)).toBe(browser);
  });
});
