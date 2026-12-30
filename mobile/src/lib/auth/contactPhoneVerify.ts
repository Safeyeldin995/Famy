/**
 * App: verify the signed-in user's contact phone (Google / Apple / email sign-ups).
 * The website server checks the OTP and saves the phone; the app only relays it.
 */
import type { TFunction } from "i18next";
import { firebaseSendFailureMessage } from "@shared/auth/firebaseSendFailureMessage";
import { appConfig, supabase } from "@/lib/supabase";
import { formatOtpSecondsDuration } from "@/lib/auth/otpCountdown";
import {
  confirmNativeFirebasePhoneOtp,
  sendNativeFirebasePhoneOtp,
  signOutNativeFirebaseAuth,
} from "@/lib/auth/firebasePhone";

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

async function authedPost(
  path: string,
  body: unknown,
): Promise<{ status: number; data: Record<string, unknown> | null }> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return { status: 401, data: null };
  const response = await fetch(`${appConfig.webOrigin.replace(/\/$/, "")}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  return { status: response.status, data };
}

const KNOWN_ERRORS: ContactPhoneFlowError[] = [
  "invalid_phone",
  "phone_taken",
  "already_verified",
  "rate_limited",
  "invalid_code",
];

function readError(data: Record<string, unknown> | null, fallback: ContactPhoneFlowError) {
  const error = typeof data?.error === "string" ? data.error : "";
  return (KNOWN_ERRORS as string[]).includes(error) ? (error as ContactPhoneFlowError) : fallback;
}

export async function startContactPhoneVerification(
  phoneE164: string,
): Promise<
  | { ok: true; delivery: ContactPhoneDelivery; retryAfter: number }
  | { ok: false; error: ContactPhoneFlowError; retryAfter?: number; firebaseAuthCode?: string }
> {
  let res: Awaited<ReturnType<typeof authedPost>>;
  try {
    res = await authedPost("/api/mobile/phone/send", { phone: phoneE164 });
  } catch {
    return { ok: false, error: "send_failed" };
  }
  if (res.status !== 200 || res.data?.ok !== true) {
    const retryAfter = typeof res.data?.retryAfter === "number" ? res.data.retryAfter : undefined;
    return { ok: false, error: readError(res.data, "send_failed"), retryAfter };
  }
  const delivery: ContactPhoneDelivery = res.data.delivery === "firebase" ? "firebase" : "server";
  const retryAfter = typeof res.data.retryAfter === "number" ? res.data.retryAfter : 30;
  if (delivery === "firebase") {
    const sent = await sendNativeFirebasePhoneOtp(phoneE164);
    if (!sent.ok) return { ok: false, error: "send_failed", firebaseAuthCode: sent.code };
  }
  return { ok: true, delivery, retryAfter };
}

/** Sends the server a Firebase ID token (or a server code) for this phone. */
export async function submitContactPhoneProof(
  phoneE164: string,
  proof: { code: string } | { idToken: string },
): Promise<{ ok: true } | { ok: false; error: ContactPhoneFlowError }> {
  try {
    const res = await authedPost("/api/mobile/phone/verify", { phone: phoneE164, ...proof });
    if (res.status === 200 && res.data?.ok === true) {
      await signOutNativeFirebaseAuth();
      return { ok: true };
    }
    return { ok: false, error: readError(res.data, "failed") };
  } catch {
    return { ok: false, error: "failed" };
  }
}

export async function confirmContactPhoneCode(
  phoneE164: string,
  code: string,
  delivery: ContactPhoneDelivery,
): Promise<{ ok: true } | { ok: false; error: ContactPhoneFlowError }> {
  if (delivery === "firebase") {
    const confirmed = await confirmNativeFirebasePhoneOtp(code, phoneE164);
    if (!confirmed.ok) {
      const c = String(confirmed.code);
      if (c === "auth/invalid-verification-code") return { ok: false, error: "invalid_code" };
      return { ok: false, error: c === "auth/code-expired" ? "invalid_code" : "session_lost" };
    }
    return submitContactPhoneProof(phoneE164, { idToken: confirmed.idToken });
  }
  return submitContactPhoneProof(phoneE164, { code });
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
      return firebaseAuthCode
        ? firebaseSendFailureMessage(t, firebaseAuthCode)
        : t("auth.sendFailed");
    case "invalid_code":
      return t("phoneVerify.errors.invalidCode");
    case "session_lost":
      return t("phoneVerify.errors.sessionLost");
    default:
      return t("common.tryAgain");
  }
}
