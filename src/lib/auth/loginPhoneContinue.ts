/**
 * Interprets a throttled signup OTP send (resolveOtpFlowMismatch runs after rate limit).
 * Used by the unified phone-first login screen.
 */
export type LoginPhoneContinueInterpretation =
  | { kind: "registered"; existingCustomerForProviderSignup?: boolean }
  | { kind: "proceed_signup_otp" }
  | { kind: "flow_mismatch_signup" }
  | {
      kind: "error";
      error: string;
      retryAfter?: number;
      firebaseAuthCode?: string;
    };

/**
 * Provider sign-up with a number that already has an account. One phone cannot
 * be both a customer and a provider, so a customer account gets a message and
 * stays on the phone step; a provider account just switches to sign-in.
 */
export function providerSignupExistingAccount(
  role: "customer" | "provider",
  existingCustomerForProviderSignup?: boolean,
): "customer_account" | "sign_in" {
  return role === "provider" && existingCustomerForProviderSignup === true
    ? "customer_account"
    : "sign_in";
}

/** Maps a phone-OTP send result to the login interpretation (used by the login screen). */
export function interpretLoginSend(
  send:
    | { ok: true }
    | {
        ok: false;
        error: string;
        nextStep?: "signin" | "signup";
        existingCustomerForProviderSignup?: boolean;
        retryAfter?: number;
        firebaseAuthCode?: string;
      },
): LoginPhoneContinueInterpretation {
  return interpretSignupSendForLoginPhoneContinue(
    send.ok
      ? { ok: true }
      : {
          ok: false,
          error: send.error,
          nextStep: send.nextStep,
          existingCustomerForProviderSignup: send.existingCustomerForProviderSignup,
          retryAfter: send.retryAfter,
          firebaseAuthCode: send.firebaseAuthCode,
        },
  );
}

export function interpretSignupSendForLoginPhoneContinue(result: {
  ok: boolean;
  error?: string;
  nextStep?: "signin" | "signup";
  existingCustomerForProviderSignup?: boolean;
  retryAfter?: number;
  firebaseAuthCode?: string;
}): LoginPhoneContinueInterpretation {
  if (result.ok) {
    return { kind: "proceed_signup_otp" };
  }
  if (result.error === "flow_mismatch") {
    if (result.nextStep === "signin") {
      return result.existingCustomerForProviderSignup
        ? { kind: "registered", existingCustomerForProviderSignup: true }
        : { kind: "registered" };
    }
    return { kind: "flow_mismatch_signup" };
  }
  return {
    kind: "error",
    error: result.error ?? "send_failed",
    retryAfter: result.retryAfter,
    firebaseAuthCode: result.firebaseAuthCode,
  };
}
