import { describe, expect, it } from "vitest";
import { isAuthIdentifierConflict } from "../authIdentifierConflict";
import ar from "@/lib/i18n/locales/ar";

describe("isAuthIdentifierConflict", () => {
  it("detects email_exists and phone_exists", () => {
    expect(isAuthIdentifierConflict({ code: "email_exists", status: 422 })).toBe(true);
    expect(isAuthIdentifierConflict({ code: "phone_exists", status: 422 })).toBe(true);
  });

  it("ignores other errors", () => {
    expect(isAuthIdentifierConflict({ code: "unexpected_failure" })).toBe(false);
    expect(isAuthIdentifierConflict(new Error("boom"))).toBe(false);
    expect(isAuthIdentifierConflict(null)).toBe(false);
  });

  it("has a dedicated Arabic message distinct from the wrong-code one", () => {
    const auth = (ar as any).auth ?? (ar as any).default?.auth;
    expect(auth.numberUnavailable).toBeTruthy();
    expect(auth.numberUnavailable).not.toBe(auth.invalidCode);
  });
});
