import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("login Apple button copy", () => {
  it("uses the same Famy-locale button for native Apple sign-in", () => {
    const source = readFileSync(join(import.meta.dirname, "../../app/login.tsx"), "utf8");
    expect(source).not.toContain("AppleAuthenticationButton");
    expect(source).toMatch(/signInWithAppleNative/);
    expect(source).toMatch(/oauth\.continueWithApple/);
    expect(source).toMatch(/testID="auth-apple"/);
  });
});