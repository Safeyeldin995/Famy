/**
 * Website: verify the signed-in user's contact phone (email / Google sign-ups).
 * The server checks the OTP and saves the phone; the browser only relays it.
 */
import type { TFunction } from "i18next";
import { formatOtpSecondsDuration } from "@/lib/auth/otpCountdown";
import { firebaseSendFailureMessage } from "@/lib/auth/firebaseSendFailureMessage";
import { sendContactPhoneOtpFn, verifyContactPhoneOtpFn } from "@/lib/otp/contactPhone.functions";

export type ContactPhoneDelivery = "firebase" | "server";

export type ContactPhoneFlowError =
  | "invalid_phone"
  | "phone_taken"
  | "already_verified"
  | "rate_limited"
  | "send_failed"
  | "invalid_code"
  | "session_lost"
  | "failed";

export type ContactPhoneStartResult =
  | { ok: true; delivery: ContactPhoneDelivery; retryAfter: number }
  | { ok: false; error: ContactPhoneFlowError; retryAfter?: number; firebaseAuthCode?: string };

function firebaseCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object" || !("code" in error)) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" && code.startsWith("auth/") ? code : undefined;
}

export async function startContactPhoneVerification(
  phoneE164: string,
  languageCode?: string,
): Promise<ContactPhoneStartResult> {
  let res: Awaited<ReturnType<typeof sendContactPhoneOtpFn>>;
  try {
    res = await sendContactPhoneOtpFn({ data: { phone: phoneE164 } });
  } catch {
    return { ok: false, error: "send_failed" };
  }
  if (!res.ok) {
    if (res.error === "invalid_phone" || res.error === "phone_taken" || res.error === "already_verified") {
      return { ok: false, error: res.error };
    }
    if (res.error === "rate_limited") return { ok: false, error: "rate_limited", retryAfter: res.retryAfter };
    return { ok: false, error: "send_failed" };
  }
  if (res.delivery === "firebase") {
    try {
      const { sendFirebasePhoneOtp } = await import("@/lib/otp/firebaseAuth.browser");
      await sendFirebasePhoneOtp(phoneE164, { languageCode });
    } catch (error) {
      return { ok: false, error: "send_failed", firebaseAuthCode: firebaseCode(error) };
    }
  }
  return { ok: true, delivery: res.delivery, retryAfter: res.retryAfter };
}

export async function confirmContactPhoneCode(
  phoneE164: string,
  code: string,
  delivery: ContactPhoneDelivery,
): Promise<{ ok: true } | { ok: false; error: ContactPhoneFlowError }> {
  let idToken: string | undefined;
  if (delivery === "firebase") {
    try {
      const { confirmFirebasePhoneOtp } = await import("@/lib/otp/firebaseAuth.browser");
      idToken = await confirmFirebasePhoneOtp(code);
    } catch (error) {
      const c = firebaseCode(error);
      if (c === "auth/invalid-verification-code") return { ok: false, error: "invalid_code" };
      return { ok: false, error: c === "auth/code-expired" ? "invalid_code" : "session_lost" };
    }
  }
  try {
    const res = await verifyContactPhoneOtpFn({
      data: delivery === "firebase" ? { phone: phoneE164, idToken } : { phone: phoneE164, code },
    });
    if (res.ok) return { ok: true };
    if (res.error === "unauthorized") return { ok: false, error: "failed" };
    return { ok: false, error: res.error };
  } catch {
    return { ok: false, error: "failed" };
  }
}

export function contactPhoneErrorMessage(
  t: TFunction,
  error: ContactPhoneFlowError,
  retryAfter?: number,
  firebaseAuthCode?: string,
): string {
  switch (error) {
    case "invalid_phone":
      return t("phoneVerify.errors.invalidPhone");
    case "phone_taken":
      return t("phoneVerify.errors.phoneTaken");
    case "already_verified":
      return t("phoneVerify.errors.alreadyVerified");
    case "rate_limited":
      return retryAfter && retryAfter > 0
        ? t("auth.rateLimited", { time: formatOtpSecondsDuration(retryAfter, t) })
        : t("auth.sendFailed");
    case "send_failed":
      return firebaseAuthCode ? firebaseSendFailureMessage(t, firebaseAuthCode) : t("auth.sendFailed");
    case "invalid_code":
      return t("phoneVerify.errors.invalidCode");
    case "session_lost":
      return t("phoneVerify.errors.sessionLost");
    default:
      return t("common.somethingWentWrong");
  }
}
