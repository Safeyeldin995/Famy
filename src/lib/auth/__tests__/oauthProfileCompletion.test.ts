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

  it("allows home when a real email exists without phone", () => {
    expect(
      needsOAuthProfileCompletion({
        profileFullName: "Sara",
        profilePhone: null,
        contactEmail: "sara@example.com",
      }),
    ).toBe(false);
  });
});