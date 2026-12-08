import { describe, expect, it } from "vitest";
import { needsOAuthProfileCompletion } from "../oauthProfileCompletion";

describe("needsOAuthProfileCompletion", () => {
  it("requires setup when Facebook omits email and phone", () => {
    expect(
      needsOAuthProfileCompletion({
        profileFullName: "Sara",
        profilePhone: null,
        contactEmail: null,
      }),
    ).toBe(true);
  });

  it("allows home when a verified phone exists without email", () => {
    expect(
      needsOAuthProfileCompletion({
        profileFullName: "Sara",
        profilePhone: "+201012345678",
        profilePhoneVerified: true,
        contactEmail: null,
      }),
    ).toBe(false);
  });

  it("still requires phone when only email is present", () => {
    expect(
      needsOAuthProfileCompletion({
        profileFullName: "Sara",
        profilePhone: null,
        contactEmail: "sara@example.com",
      }),
    ).toBe(true);
  });

  it("requires setup when phone is set but not verified", () => {
    expect(
      needsOAuthProfileCompletion({
        profileFullName: "Sara",
        profilePhone: "+201012345678",
        profilePhoneVerified: false,
        contactEmail: "sara@example.com",
      }),
    ).toBe(true);
  });
});