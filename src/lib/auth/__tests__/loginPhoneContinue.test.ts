import { describe, expect, it } from "vitest";
import {
  interpretLoginSend,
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
    expect(providerSignupExistingAccount("provider", true)).toBe("customer_account");
  });
  it("switches to sign-in otherwise", () => {
    expect(providerSignupExistingAccount("provider", undefined)).toBe("sign_in");
    expect(providerSignupExistingAccount("customer", true)).toBe("sign_in");
  });
  it("passes the customer-number flag from the send result into the interpretation", () => {
    const interpreted = interpretLoginSend({
      ok: false,
      error: "flow_mismatch",
      nextStep: "signin",
      existingCustomerForProviderSignup: true,
    });
    expect(interpreted).toEqual({ kind: "registered", existingCustomerForProviderSignup: true });
    expect(
      providerSignupExistingAccount(
        "provider",
        interpreted.kind === "registered"
          ? interpreted.existingCustomerForProviderSignup
          : undefined,
      ),
    ).toBe("customer_account");
  });
  it("keeps a plain sign-in step when the flag is absent (existing provider)", () => {
    expect(interpretLoginSend({ ok: false, error: "flow_mismatch", nextStep: "signin" })).toEqual({
      kind: "registered",
    });
  });
});
