/**
 * Verify the contact phone of a signed-in user (email, Google or Apple sign-up).
 *
 * The client never marks a phone verified. The server checks the OTP itself
 * (a Firebase phone ID token whose phone matches, or a server OTP code), then
 * calls famy_mark_phone_verified with the service role.
 */
import { isValidE164Phone, normalizePhoneE164 } from "@/lib/otp/normalizePhone";
import type { DbOtpPurpose } from "@/lib/otp/types";

/** Server OTP rows for contact verification use the otherwise unused LOGIN purpose. */
export const CONTACT_PHONE_OTP_PURPOSE: DbOtpPurpose = "LOGIN";

/** A Firebase sign-in older than this cannot verify a phone. */
export const CONTACT_PHONE_FIREBASE_MAX_AGE_SEC = 10 * 60;

export type ContactPhoneSendResult =
  | { ok: true; delivery: "firebase" | "server"; retryAfter: number; phoneE164: string }
  | {
      ok: false;
      error:
        | "unauthorized"
        | "invalid_phone"
        | "phone_taken"
        | "already_verified"
        | "rate_limited"
        | "delivery_failed";
      retryAfter?: number;
    };

export type ContactPhoneVerifyResult =
  | { ok: true; phone: string }
  | {
      ok: false;
      error:
        | "unauthorized"
        | "invalid_phone"
        | "invalid_code"
        | "phone_taken"
        | "already_verified"
        | "failed";
    };

export function parseEgyptMobileE164(raw: string): string | null {
  const phone = normalizePhoneE164(raw);
  if (!isValidE164Phone(phone) || !/^\+201[0125]\d{8}$/.test(phone)) return null;
  return phone;
}

async function phoneHeldByOtherVerifiedAccount(userId: string, phoneE164: string) {
  const { findUserIdByPhone } = await import("@/lib/otp/otpHandlers.server");
  const owner = await findUserIdByPhone(phoneE164);
  return owner !== null && owner !== userId;
}

async function userHasAuthPhone(userId: string): Promise<boolean> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin.auth.admin.getUserById(userId);
  if (error || !data.user) throw new Error("account_lookup_failed");
  const bannedUntil = data.user.banned_until;
  if (bannedUntil && new Date(bannedUntil) > new Date()) throw new Error("account_banned");
  return Boolean(data.user.phone && data.user.phone.length > 0);
}

export async function sendContactPhoneOtp(params: {
  userId: string | null;
  phone: string;
  ipAddress?: string | null;
  userAgent?: string | null;
}): Promise<ContactPhoneSendResult> {
  if (!params.userId) return { ok: false, error: "unauthorized" };
  const phone = parseEgyptMobileE164(params.phone);
  if (!phone) return { ok: false, error: "invalid_phone" };

  let hasAuthPhone: boolean;
  try {
    hasAuthPhone = await userHasAuthPhone(params.userId);
  } catch {
    return { ok: false, error: "unauthorized" };
  }
  if (hasAuthPhone) return { ok: false, error: "already_verified" };
  if (await phoneHeldByOtherVerifiedAccount(params.userId, phone)) {
    return { ok: false, error: "phone_taken" };
  }

  const { recordOtpSendAttemptIfAllowed, requestClientIpForOtpSend } = await import(
    "@/lib/otp/otpSendAttempts.server"
  );
  const rate = await recordOtpSendAttemptIfAllowed({
    phoneE164: phone,
    ipAddress: requestClientIpForOtpSend(),
  });
  if (!rate.ok) return { ok: false, error: "rate_limited", retryAfter: rate.retryAfter };

  const { isFirebaseOtpProvider } = await import("@/lib/otp/otpProviderKind.server");
  if (isFirebaseOtpProvider()) {
    // The client sends the SMS through Firebase; the server checks the ID token.
    return { ok: true, delivery: "firebase", retryAfter: 30, phoneE164: phone };
  }

  const { loadOtpCoreService } = await import("@/lib/otp/OtpCoreService.server");
  const otp = await loadOtpCoreService();
  const generated = await otp.generateOTP({
    phone,
    purpose: CONTACT_PHONE_OTP_PURPOSE,
    ipAddress: params.ipAddress ?? null,
    userAgent: params.userAgent ?? null,
  });
  if (!generated.ok) {
    if (generated.error === "rate_limited_phone" || generated.error === "rate_limited_ip") {
      return { ok: false, error: "rate_limited", retryAfter: generated.retryAfter };
    }
    return { ok: false, error: "delivery_failed", retryAfter: generated.retryAfter };
  }
  return { ok: true, delivery: "server", retryAfter: generated.retryAfter ?? 30, phoneE164: phone };
}

function mapMarkError(message: string): ContactPhoneVerifyResult {
  if (message.includes("PHONE_TAKEN")) return { ok: false, error: "phone_taken" };
  if (message.includes("PHONE_ALREADY_VERIFIED")) return { ok: false, error: "already_verified" };
  if (message.includes("INVALID_PHONE")) return { ok: false, error: "invalid_phone" };
  return { ok: false, error: "failed" };
}

export async function verifyContactPhoneOtp(params: {
  userId: string | null;
  phone: string;
  code?: string;
  idToken?: string;
}): Promise<ContactPhoneVerifyResult> {
  if (!params.userId) return { ok: false, error: "unauthorized" };
  const phone = parseEgyptMobileE164(params.phone);
  if (!phone) return { ok: false, error: "invalid_phone" };

  const { isFirebaseOtpProvider } = await import("@/lib/otp/otpProviderKind.server");
  if (isFirebaseOtpProvider()) {
    if (!params.idToken) return { ok: false, error: "invalid_code" };
    const { verifyFirebasePhoneIdToken } = await import("@/lib/otp/firebaseAdmin.server");
    const nowSec = Math.floor(Date.now() / 1000);
    const verified = await verifyFirebasePhoneIdToken(params.idToken, phone, {
      minAuthTimeSec: nowSec - CONTACT_PHONE_FIREBASE_MAX_AGE_SEC,
      nowSec,
    });
    if (!verified.ok) {
      console.warn("[contact-phone.verify] firebase rejected", { reason: verified.error });
      return { ok: false, error: "invalid_code" };
    }
  } else {
    if (!params.code || !/^\d{6}$/.test(params.code)) return { ok: false, error: "invalid_code" };
    const { loadOtpCoreService } = await import("@/lib/otp/OtpCoreService.server");
    const otp = await loadOtpCoreService();
    const verified = await otp.verifyOTP({
      phone,
      purpose: CONTACT_PHONE_OTP_PURPOSE,
      code: params.code,
    });
    if (!verified.ok) return { ok: false, error: "invalid_code" };
  }

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await (
    supabaseAdmin.rpc as unknown as (
      fn: "famy_mark_phone_verified",
      args: { p_user_id: string; p_phone: string },
    ) => Promise<{ data: string | null; error: { message: string } | null }>
  )("famy_mark_phone_verified", { p_user_id: params.userId, p_phone: phone });
  if (error) return mapMarkError(error.message);
  return { ok: true, phone: data ?? phone };
}
