import { describe, expect, it } from "vitest";
import {
  interpretSignupSendForLoginPhoneContinue,
  providerSignupExistingAccount,
} from "../loginPhoneContinue";

describe("interpretSignupSendForLoginPhoneContinue", () => {
  it("treats successful signup send as OTP path", () => {
    expect(interpretSignupSendForLoginPhoneContinue({ ok: true })).toEqual({
      kind: "proceed_signup_otp",
    });
  });

  it("maps flow_mismatch signin to registered password step", () => {
    expect(
      interpretSignupSendForLoginPhoneContinue({
        ok: false,
        error: "flow_mismatch",
        nextStep: "signin",
      }),
    ).toEqual({ kind: "registered" });
  });

  it("maps flow_mismatch signup separately", () => {
    expect(
      interpretSignupSendForLoginPhoneContinue({
        ok: false,
        error: "flow_mismatch",
        nextStep: "signup",
      }),
    ).toEqual({ kind: "flow_mismatch_signup" });
  });
});

describe("providerSignupExistingAccount", () => {
  it("blocks provider sign-up on a customer number", () => {
    expect(providerSignupExistingAccount("provider", "customer")).toBe("customer_account");
  });
  it("switches to sign-in for an existing provider or the customer flow", () => {
    expect(providerSignupExistingAccount("provider", "provider")).toBe("sign_in");
    expect(providerSignupExistingAccount("customer", "customer")).toBe("sign_in");
  });
  it("carries the existing role from the server mismatch", () => {
    expect(
      interpretSignupSendForLoginPhoneContinue({
        ok: false,
        error: "flow_mismatch",
        nextStep: "signin",
        existingRole: "customer",
      }),
    ).toEqual({ kind: "registered", existingRole: "customer" });
  });
});
