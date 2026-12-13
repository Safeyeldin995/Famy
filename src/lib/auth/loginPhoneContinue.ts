/**
 * Interprets a throttled signup OTP send (resolveOtpFlowMismatch runs after rate limit).
 * Used by the unified phone-first login screen.
 */
export type LoginPhoneContinueInterpretation =
  | { kind: "registered"; existingRole?: "customer" | "provider" }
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
  existingRole?: "customer" | "provider",
): "customer_account" | "sign_in" {
  return role === "provider" && existingRole === "customer" ? "customer_account" : "sign_in";
}

export function interpretSignupSendForLoginPhoneContinue(result: {
  ok: boolean;
  error?: string;
  nextStep?: "signin" | "signup";
  existingRole?: "customer" | "provider";
  retryAfter?: number;
  firebaseAuthCode?: string;
}): LoginPhoneContinueInterpretation {
  if (result.ok) {
    return { kind: "proceed_signup_otp" };
  }
  if (result.error === "flow_mismatch") {
    if (result.nextStep === "signin") {
      return { kind: "registered", existingRole: result.existingRole };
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
