import { describe, expect, it } from "vitest";
import { needsCustomerPhoneVerification, needsOAuthProfileCompletion } from "../oauthProfileCompletion";

describe("needsCustomerPhoneVerification", () => {
  it("skips the gate when phone fields were not supplied (splash role tests)", () => {
    expect(needsCustomerPhoneVerification({})).toBe(false);
  });

  it("requires verification when the profile has no phone", () => {
    expect(needsCustomerPhoneVerification({ profilePhone: null, profilePhoneVerified: true })).toBe(
      true,
    );
  });

  it("does not require verification for a verified phone-signup profile", () => {
    expect(
      needsCustomerPhoneVerification({
        profilePhone: "201055512345",
        profilePhoneVerified: true,
      }),
    ).toBe(false);
  });
});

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