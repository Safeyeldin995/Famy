import { describe, expect, it } from "vitest";
import { authEmailForPhone } from "@/lib/auth/authEmail";
import { reauthEmailFor } from "../AdminChangePassword";

describe("admin change password re-authentication identifier", () => {
  it("uses the account email first, never the phone", () => {
    expect(reauthEmailFor({ email: "phone-201000000001@famio.local", phone: "201000000001" })).toBe(
      "phone-201000000001@famio.local",
    );
    expect(reauthEmailFor({ email: "admin@example.test", phone: "201000000001" })).toBe(
      "admin@example.test",
    );
  });

  it("falls back to the phone alias email like OtpService.signInWithPassword", () => {
    expect(reauthEmailFor({ email: "", phone: "+20 100 000 0001" })).toBe(
      authEmailForPhone("+20 100 000 0001"),
    );
  });

  it("returns null when there is nothing to sign in with", () => {
    expect(reauthEmailFor({ email: null, phone: null })).toBeNull();
  });
});
