/**
 * OTP & auth server handlers (server-only).
 */
import {
  NUMBER_UNAVAILABLE_ERROR,
  isAuthIdentifierConflict,
} from "@/lib/otp/authIdentifierConflict";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { isPasswordValid, withRequiredPasswordCharacters } from "@/lib/auth/passwordRule";
import { AVATAR_STYLES, type AvatarStyle } from "@/lib/avatar/avatarStyle";
import {
  clearOtpPendingIntent,
  clearSetPasswordIntent,
  confirmOtpPendingDelivery,
  maskPhoneE164,
  readOtpPendingIntent,
  readSetPasswordIntent,
  setOtpPendingIntent,
  setSetPasswordIntent,
} from "@/lib/auth/authIntent.server";
import {
  claimPasswordSetupAuthorization,
  createPasswordSetupAuthorization,
  fromDbOtpPurpose,
  isPasswordSetupAuthorizationActive,
  readPasswordSetupAuthorization,
} from "@/lib/auth/passwordSetupAuth.server";
import { getRequestBearerUserId } from "@/lib/auth/requestAuth.server";
import { buildPasswordSetupRestartRequired } from "@/lib/auth/passwordSetupRecovery.server";
import { resolveSetPasswordContextFromCookie } from "@/lib/auth/passwordSetupContext.server";
import { authEmailForPhone } from "@/lib/auth/authEmail";
import { logPasswordSetupSession } from "@/lib/auth/passwordSetupSessionLog.server";
import type { OtpScreenContext, SetPasswordContext } from "@/lib/auth/authIntent.types";
import { isValidE164Phone, normalizePhoneE164 } from "@/lib/otp/normalizePhone";
import { toDbOtpPurpose } from "@/lib/otp/types";

const SendSchema = z.object({
  phone: z.string().min(1),
  purpose: z.enum(["signup", "reset"]),
  role: z.enum(["customer", "provider"]).optional(),
});
const VerifySchema = z.object({
  code: z.string().regex(/^\d{6}$/, "Invalid code"),
});
const VerifyFirebaseSchema = z.object({
  idToken: z.string().min(20),
});
const PasswordSchema = z.object({
  password: z.string().refine(isPasswordValid),
  /** «النوع» chosen at sign-up; optional so older app builds keep working. */
  avatarStyle: z.enum(AVATAR_STYLES).optional(),
});

function parseCanonicalPhone(raw: string): string {
  const phone = normalizePhoneE164(raw);
  if (!isValidE164Phone(phone)) {
    throw new Error("Invalid E.164 phone");
  }
  return phone;
}

function requestMeta() {
  const request = getRequest();
  const ipAddress =
    request.headers.get("x-real-ip") ??
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-vercel-forwarded-for")?.split(",").pop()?.trim() ??
    null;
  const userAgent = request.headers.get("user-agent");
  return { ipAddress, userAgent };
}

type AuthUserLookupRpc = (
  fn: "auth_user_id_for_phone",
  args: { p_auth_email: string; p_phone: string },
) => Promise<{ data: string | null; error: { message: string } | null }>;

/**
 * Every stored format of one phone: profiles.phone holds "20…" (contact phone,
 * famy_mark_phone_verified), "+20…" or a local "0…" number depending on the path.
 */
export function phoneLookupVariants(phone: string): string[] {
  const digits = phone.replace(/\D/g, "");
  let national: string | null = null;
  if (/^20\d{10}$/.test(digits)) national = digits.slice(2);
  else if (/^0\d{10}$/.test(digits)) national = digits.slice(1);
  if (national) return [`+20${national}`, `20${national}`, `0${national}`];
  const variants = new Set<string>([phone]);
  if (digits) {
    variants.add(digits);
    variants.add(`+${digits}`);
  }
  return [...variants];
}

/** Server-only phone lookup via SECURITY DEFINER RPC. Not a listUsers scan. */
export async function findUserIdByPhone(phone: string): Promise<string | null> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const authEmail = authEmailForPhone(phone);
  const { data, error } = await (supabaseAdmin.rpc as unknown as AuthUserLookupRpc)(
    "auth_user_id_for_phone",
    {
      p_auth_email: authEmail,
      p_phone: phone,
    },
  );
  if (error) throw error;
  if (typeof data === "string" && data.length > 0) return data;

  const { data: profileRows, error: profileError } = await supabaseAdmin
    .from("profiles")
    .select("id")
    .in("phone", phoneLookupVariants(phone))
    .eq("phone_verified", true)
    .is("deleted_at", null)
    .limit(1);
  if (profileError) throw profileError;
  return profileRows?.[0]?.id ?? null;
}

async function assertAuthUserEligibleForOtp(userId: string): Promise<void> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin.auth.admin.getUserById(userId);
  if (error || !data.user) {
    throw new Error("account_deleted");
  }
  const bannedUntil = data.user.banned_until;
  if (bannedUntil && new Date(bannedUntil) > new Date()) {
    throw new Error("account_deleted");
  }
  const { data: profile, error: profileError } = await supabaseAdmin
    .from("profiles")
    .select("deleted_at")
    .eq("id", userId)
    .maybeSingle();
  if (profileError) throw profileError;
  if (profile?.deleted_at) {
    throw new Error("account_deleted");
  }
}

type VerifiedAuthInput = {
  phone: string;
  purpose: "signup" | "reset";
  role?: "customer" | "provider";
};

export async function completeVerifiedAuth(data: VerifiedAuthInput) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { randomBytes } = await import("crypto");
  const interimPassword = withRequiredPasswordCharacters(randomBytes(32).toString("base64url"));
  const authEmail = authEmailForPhone(data.phone);

  let userId = await findUserIdByPhone(data.phone);
  let isNewUser = false;

  if (data.purpose === "signup") {
    const { data: created, error } = await supabaseAdmin.auth.admin.createUser({
      email: authEmail,
      phone: data.phone,
      password: interimPassword,
      email_confirm: true,
      phone_confirm: true,
      user_metadata: { phone: data.phone, signup_role: data.role ?? "customer" },
    });
    if (error || !created?.user) {
      // Any create failure (500 unexpected_failure, unique violation on
      // profiles_phone_key, email_exists, phone_exists) means the number cannot
      // be used. It is never a wrong code.
      console.error("[otp.verify] createUser failed", {
        code: (error as { code?: string } | null)?.code ?? "unknown",
        status: (error as { status?: number } | null)?.status ?? null,
        identifierConflict: isAuthIdentifierConflict(error),
      });
      throw new Error(NUMBER_UNAVAILABLE_ERROR);
    }
    userId = created.user.id;
    isNewUser = true;
  } else {
    if (!userId) throw new Error("verified_reset_missing_user");
    await assertAuthUserEligibleForOtp(userId);
    const { data: authUserData, error: readError } =
      await supabaseAdmin.auth.admin.getUserById(userId);
    if (readError || !authUserData.user) throw new Error("account_deleted");
    const updatePayload: {
      email: string;
      email_confirm: boolean;
      phone: string;
      password: string;
      phone_confirm: boolean;
    } = {
      email: authEmail,
      email_confirm: true,
      phone: data.phone,
      password: interimPassword,
      phone_confirm: true,
    };
    const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, updatePayload);
    if (error) throw error;
  }

  if (data.purpose === "signup" && userId) {
    const expectedRole = data.role ?? "customer";
    const { data: assignedRoles, error: roleErr } = await supabaseAdmin
      .from("user_roles")
      .select("role")
      .eq("user_id", userId);
    const normalRoles = (assignedRoles ?? [])
      .map((row) => row.role)
      .filter((role) => role === "customer" || role === "provider");
    if (roleErr || normalRoles.length !== 1 || normalRoles[0] !== expectedRole) {
      if (isNewUser) await supabaseAdmin.auth.admin.deleteUser(userId);
      throw new Error(roleErr?.message ?? "signup_identity_assignment_failed");
    }
  }

  const { createClient } = await import("@supabase/supabase-js");
  const supa = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
  const { data: signed, error: signErr } = await supa.auth.signInWithPassword({
    email: authEmail,
    password: interimPassword,
  });
  if (signErr || !signed.session) {
    const code =
      typeof signErr === "object" && signErr && "code" in signErr
        ? String((signErr as { code?: string }).code ?? "unknown")
        : signed.session
          ? "no_session"
          : "unknown";
    console.error("[otp.verify] sign-in failed", { code });
    throw new Error(signErr?.message ?? "signin_failed");
  }

  return {
    ok: true as const,
    userId: userId!,
    isNewUser,
    access_token: signed.session.access_token,
    refresh_token: signed.session.refresh_token,
  };
}

function mapVerifyError(error: string) {
  // `reason` lets the mobile app show a precise message; web clients only read `error`.
  if (error === "expired") {
    return { ok: false as const, error: "invalid_code" as const, reason: "expired" as const };
  }
  if (error === "max_attempts") {
    return { ok: false as const, error: "invalid_code" as const, reason: "max_attempts" as const };
  }
  if (error === "invalid_code" || error === "not_found" || error === "already_used") {
    return { ok: false as const, error: "invalid_code" as const };
  }
  return { ok: false as const, error: "invalid_code" as const };
}

type OtpFlowMismatch =
  | { ok: true }
  | {
      ok: false;
      error: "flow_mismatch";
      nextStep: "signin" | "signup";
      /** Set only for a provider sign-up on a customer-only number. */
      existingCustomerForProviderSignup?: true;
    };

/** True only for a customer-only account (never reveals a provider account). */
async function isCustomerOnlyAccount(userId: string): Promise<boolean> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("user_roles")
      .select("role")
      .eq("user_id", userId);
    if (error) return false;
    const roles = (data ?? []).map((r) => r.role as string);
    return roles.includes("customer") && !roles.includes("provider");
  } catch {
    return false;
  }
}

async function resolveOtpFlowMismatch(
  phone: string,
  purpose: "signup" | "reset",
  requestedRole?: "customer" | "provider",
): Promise<OtpFlowMismatch> {
  const existingUserId = await findUserIdByPhone(phone);
  if (purpose === "signup" && existingUserId) {
    const customerBlock =
      requestedRole === "provider" && (await isCustomerOnlyAccount(existingUserId));
    return {
      ok: false,
      error: "flow_mismatch",
      nextStep: "signin",
      ...(customerBlock ? { existingCustomerForProviderSignup: true as const } : {}),
    };
  }
  if (purpose === "reset" && !existingUserId) {
    return { ok: false, error: "flow_mismatch", nextStep: "signup" };
  }
  return { ok: true };
}

async function finalizeOtpVerification(pending: {
  phone: string;
  purpose: "signup" | "reset";
  role?: "customer" | "provider";
}) {
  const mismatch = await resolveOtpFlowMismatch(pending.phone, pending.purpose, pending.role);
  if (!mismatch.ok) {
    clearOtpPendingIntent();
    return {
      ok: false as const,
      error: "flow_mismatch" as const,
      nextStep: mismatch.nextStep,
      ...(mismatch.existingCustomerForProviderSignup
        ? { existingCustomerForProviderSignup: true as const }
        : {}),
    };
  }

  let authResult: Awaited<ReturnType<typeof completeVerifiedAuth>>;
  try {
    authResult = await completeVerifiedAuth({
      phone: pending.phone,
      purpose: pending.purpose,
      role: pending.role,
    });
  } catch (error) {
    if (error instanceof Error && error.message === NUMBER_UNAVAILABLE_ERROR) {
      clearOtpPendingIntent();
      return { ok: false as const, error: NUMBER_UNAVAILABLE_ERROR };
    }
    throw error;
  }

  const authId = await createPasswordSetupAuthorization({
    userId: authResult.userId,
    phone: pending.phone,
    purpose: toDbOtpPurpose(pending.purpose),
    role: pending.role,
  });

  clearOtpPendingIntent();
  setSetPasswordIntent({ authId });

  logPasswordSetupSession("after-verify-otp", {
    userId: authResult.userId,
    hasInterimSession: true,
  });

  return authResult;
}

function intentRedirectForPurpose(purpose: "signup" | "reset"): "/login" | "/auth/forgot" {
  return purpose === "reset" ? "/auth/forgot" : "/login";
}

function sanitizePasswordUpdateError(error: unknown): string {
  const code =
    typeof error === "object" && error && "code" in error
      ? String((error as { code?: string }).code ?? "unknown")
      : "unknown";
  console.error("[password.setup] update failed", { code });
  return code;
}

async function verifyPasswordSignIn(
  userId: string,
  authEmail: string,
  password: string,
): Promise<boolean> {
  const { createClient } = await import("@supabase/supabase-js");
  const supa = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
  const { data: signed, error } = await supa.auth.signInWithPassword({
    email: authEmail,
    password,
  });
  if (error || !signed.session || signed.user?.id !== userId) {
    logPasswordSetupSession("server-signin-verify-failed", {
      userId,
      code: error?.code ?? (signed.user ? "user_mismatch" : "no_session"),
    });
    return false;
  }
  logPasswordSetupSession("server-signin-verify-ok", { userId });
  // Ephemeral server client (no storage/persistSession). signOut clears only this
  // in-memory session and cannot invalidate the browser's separate client session.
  await supa.auth.signOut();
  return true;
}

export async function getOtpScreenContextHandler(): Promise<OtpScreenContext> {
  const pending = readOtpPendingIntent();
  if (!pending) {
    return { ok: false, redirect: "/login" };
  }

  if (pending.deliveryConfirmed === false) {
    clearOtpPendingIntent();
    return { ok: false, redirect: intentRedirectForPurpose(pending.purpose) };
  }

  const now = Math.floor(Date.now() / 1000);
  if (pending.otpExp <= now) {
    clearOtpPendingIntent();
    return { ok: false, redirect: intentRedirectForPurpose(pending.purpose) };
  }

  const { resolveOtpProviderKind } = await import("@/lib/otp/otpProviderKind.server");
  const delivery = resolveOtpProviderKind() === "firebase" ? "firebase" : "server";

  return {
    ok: true,
    maskedPhone: maskPhoneE164(pending.phone),
    purpose: pending.purpose,
    role: pending.role,
    otpExpiresIn: Math.max(0, pending.otpExp - now),
    resendAvailableIn: Math.max(0, pending.resendAt - now),
    delivery,
  };
}

export async function getSetPasswordContextHandler(): Promise<SetPasswordContext> {
  return resolveSetPasswordContextFromCookie();
}

function otpSendRateLimitedResponse(retryAfter: number) {
  return {
    ok: false as const,
    error: "rate_limited" as const,
    retryAfter,
    message: "Too many verification requests. Try again later.",
  };
}

async function guardOtpSendRateLimit(phone: string) {
  const { recordOtpSendAttemptIfAllowed, requestClientIpForOtpSend } =
    await import("@/lib/otp/otpSendAttempts.server");
  return recordOtpSendAttemptIfAllowed({
    phoneE164: phone,
    ipAddress: requestClientIpForOtpSend(),
  });
}

async function prepareFirebaseOtpIntent(params: {
  phone: string;
  purpose: "signup" | "reset";
  role?: "customer" | "provider";
}) {
  const phone = parseCanonicalPhone(params.phone);
  const rate = await guardOtpSendRateLimit(phone);
  if (!rate.ok) {
    return otpSendRateLimitedResponse(rate.retryAfter);
  }
  const mismatch = await resolveOtpFlowMismatch(phone, params.purpose, params.role);
  if (!mismatch.ok) {
    clearOtpPendingIntent();
    return {
      ok: false as const,
      error: "flow_mismatch" as const,
      nextStep: mismatch.nextStep,
      ...(mismatch.existingCustomerForProviderSignup
        ? { existingCustomerForProviderSignup: true as const }
        : {}),
    };
  }
  setOtpPendingIntent({
    phone,
    purpose: params.purpose,
    role: params.purpose === "signup" ? params.role : undefined,
    retryAfterSeconds: 30,
    deliveryConfirmed: false,
  });
  clearSetPasswordIntent();
  return {
    ok: true as const,
    retryAfter: 30,
    requiresVerification: true as const,
  };
}

async function issueOtpSend(params: {
  phone: string;
  purpose: "signup" | "reset";
  role?: "customer" | "provider";
}) {
  const phone = parseCanonicalPhone(params.phone);
  const rate = await guardOtpSendRateLimit(phone);
  if (!rate.ok) {
    return otpSendRateLimitedResponse(rate.retryAfter);
  }
  const mismatch = await resolveOtpFlowMismatch(phone, params.purpose, params.role);
  if (!mismatch.ok) {
    clearOtpPendingIntent();
    return {
      ok: false as const,
      error: "flow_mismatch" as const,
      nextStep: mismatch.nextStep,
      ...(mismatch.existingCustomerForProviderSignup
        ? { existingCustomerForProviderSignup: true as const }
        : {}),
    };
  }

  const { loadOtpCoreService } = await import("@/lib/otp/OtpCoreService.server");
  const otp = await loadOtpCoreService();
  const { ipAddress, userAgent } = requestMeta();
  const generated = await otp.generateOTP({
    phone,
    purpose: toDbOtpPurpose(params.purpose),
    ipAddress,
    userAgent,
  });

  if (!generated.ok) {
    const deliveryMessage =
      generated.error === "delivery_failed"
        ? "Could not deliver the verification code. Try again later."
        : generated.error === "temporarily_unavailable"
          ? "Verification delivery is temporarily unavailable. Try again shortly."
          : "Too many verification requests. Try again later.";
    return {
      ok: false as const,
      error: generated.error,
      retryAfter: generated.retryAfter,
      message: deliveryMessage,
    };
  }

  setOtpPendingIntent({
    phone,
    purpose: params.purpose,
    role: params.purpose === "signup" ? params.role : undefined,
    retryAfterSeconds: generated.retryAfter ?? 30,
    deliveryConfirmed: true,
  });
  clearSetPasswordIntent();

  return {
    ok: true as const,
    retryAfter: generated.retryAfter ?? 30,
    requiresVerification: true as const,
  };
}

export async function sendOtpHandler(data: z.infer<typeof SendSchema>) {
  const { isFirebaseOtpProvider } = await import("@/lib/otp/otpProviderKind.server");
  if (isFirebaseOtpProvider()) {
    return {
      ok: false as const,
      error: "provider_mismatch" as const,
      message: "Use the Firebase phone verification flow for this environment.",
    };
  }
  return issueOtpSend(data);
}

/** Native app: begin Firebase intent or send via server provider. */
export async function mobileOtpSendHandler(data: z.infer<typeof SendSchema>) {
  const { isFirebaseOtpProvider } = await import("@/lib/otp/otpProviderKind.server");
  if (isFirebaseOtpProvider()) {
    return prepareFirebaseOtpIntent(data);
  }
  return issueOtpSend(data);
}

export async function confirmFirebaseOtpSentHandler() {
  if (!confirmOtpPendingDelivery()) {
    return { ok: false as const, error: "intent_missing" as const };
  }
  return { ok: true as const };
}

export async function beginFirebaseOtpHandler(data: z.infer<typeof SendSchema>) {
  const { isFirebaseOtpProvider } = await import("@/lib/otp/otpProviderKind.server");
  if (!isFirebaseOtpProvider()) {
    return {
      ok: false as const,
      error: "provider_mismatch" as const,
      message: "Firebase OTP is not active in this environment.",
    };
  }
  return prepareFirebaseOtpIntent(data);
}

export async function resendOtpHandler() {
  const pending = readOtpPendingIntent();
  if (!pending) {
    return {
      ok: false as const,
      error: "intent_missing" as const,
      message: "Verification session expired. Start again.",
    };
  }

  const now = Math.floor(Date.now() / 1000);
  if (pending.resendAt > now) {
    return {
      ok: false as const,
      error: "rate_limited" as const,
      retryAfter: pending.resendAt - now,
      message: "Please wait before requesting another code.",
    };
  }

  const { isFirebaseOtpProvider } = await import("@/lib/otp/otpProviderKind.server");
  if (isFirebaseOtpProvider()) {
    return prepareFirebaseOtpIntent({
      phone: pending.phone,
      purpose: pending.purpose,
      role: pending.role,
    });
  }

  return issueOtpSend({
    phone: pending.phone,
    purpose: pending.purpose,
    role: pending.role,
  });
}

export async function verifyOtpHandler(data: z.infer<typeof VerifySchema>) {
  const pending = readOtpPendingIntent();
  if (!pending || pending.deliveryConfirmed === false) {
    return { ok: false as const, error: "invalid_code" as const };
  }

  const now = Math.floor(Date.now() / 1000);
  if (pending.otpExp <= now) {
    clearOtpPendingIntent();
    return { ok: false as const, error: "invalid_code" as const, reason: "expired" as const };
  }

  const { loadOtpCoreService } = await import("@/lib/otp/OtpCoreService.server");
  const otp = await loadOtpCoreService();
  const verified = await otp.verifyOTP({
    phone: pending.phone,
    purpose: toDbOtpPurpose(pending.purpose),
    code: data.code,
  });
  if (!verified.ok) return mapVerifyError(verified.error);

  return finalizeOtpVerification(pending);
}

export async function verifyFirebaseOtpHandler(data: z.infer<typeof VerifyFirebaseSchema>) {
  const { isFirebaseOtpProvider } = await import("@/lib/otp/otpProviderKind.server");
  // Reasons are fixed enum strings only: no phone, code, token or cookie in logs.
  const reject = (reason: string) => {
    console.warn("[otp.verify-firebase] rejected", { reason });
    return { ok: false as const, error: "invalid_code" as const };
  };
  if (!isFirebaseOtpProvider()) {
    return reject("provider_off");
  }

  const pending = readOtpPendingIntent();
  if (!pending) return reject("no_pending_intent");
  if (pending.deliveryConfirmed === false) {
    return reject("delivery_unconfirmed");
  }

  const now = Math.floor(Date.now() / 1000);
  if (pending.otpExp <= now) {
    clearOtpPendingIntent();
    return reject("intent_expired");
  }

  const { verifyFirebasePhoneIdToken } = await import("@/lib/otp/firebaseAdmin.server");
  const { OTP_PENDING_TTL_SECONDS } = await import("@/lib/auth/authIntent.constants");
  const intentStartedAt = pending.otpExp - OTP_PENDING_TTL_SECONDS;
  const verified = await verifyFirebasePhoneIdToken(data.idToken, pending.phone, {
    minAuthTimeSec: intentStartedAt,
    nowSec: now,
  });
  if (!verified.ok) {
    return reject(`token_${verified.error}`);
  }

  return finalizeOtpVerification(pending);
}

export async function completePasswordSetupHandler(data: z.infer<typeof PasswordSchema>) {
  const cookieIntent = readSetPasswordIntent();
  if (!cookieIntent?.authId) {
    return {
      ok: false as const,
      error: "authorization_missing" as const,
      message: "Could not set password. Try again.",
    };
  }

  const requestUserId = await getRequestBearerUserId();
  logPasswordSetupSession("before-complete", {
    userId: requestUserId,
    hasBearer: !!requestUserId,
    authId: cookieIntent.authId,
  });
  if (!requestUserId) {
    clearSetPasswordIntent();
    return {
      ok: false as const,
      error: "authorization_missing" as const,
      message: "Could not set password. Try again.",
    };
  }

  const row = await readPasswordSetupAuthorization(cookieIntent.authId);
  if (!row || !isPasswordSetupAuthorizationActive(row) || row.user_id !== requestUserId) {
    clearSetPasswordIntent();
    return {
      ok: false as const,
      error: "authorization_missing" as const,
      message: "Could not set password. Try again.",
    };
  }

  const claimed = await claimPasswordSetupAuthorization({
    authId: cookieIntent.authId,
    userId: requestUserId,
    phone: row.phone,
    purpose: row.purpose,
  });

  if (claimed !== "ok") {
    clearSetPasswordIntent();
    return {
      ok: false as const,
      error: "authorization_missing" as const,
      message: "Could not set password. Try again.",
    };
  }

  const purpose = fromDbOtpPurpose(row.purpose);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await supabaseAdmin.auth.admin.updateUserById(requestUserId, {
    password: data.password,
  });

  clearSetPasswordIntent();

  if (error) {
    sanitizePasswordUpdateError(error);
    return buildPasswordSetupRestartRequired(purpose);
  }

  logPasswordSetupSession("after-password-update", {
    userId: requestUserId,
    updated: true,
  });

  if (purpose === "signup" && data.avatarStyle) {
    await saveSignupAvatarStyle(supabaseAdmin, requestUserId, data.avatarStyle);
  }

  const authEmail = authEmailForPhone(row.phone);
  const signInVerified = await verifyPasswordSignIn(requestUserId, authEmail, data.password);
  if (!signInVerified) {
    return {
      ok: false as const,
      error: "sign_in_required" as const,
      message: "Password saved. Please sign in with your new password.",
      passwordUpdated: true as const,
    };
  }

  return {
    ok: true as const,
    userId: requestUserId,
    authEmail,
    purpose: fromDbOtpPurpose(row.purpose),
    role: row.signup_role ?? undefined,
  };
}

type AdminClient = typeof import("@/integrations/supabase/client.server").supabaseAdmin;

/**
 * Stores the gender chosen at sign-up as `profiles.avatar_style` (the picture
 * shown without a photo). The password is already saved, so a failure here is
 * logged and does not undo the sign-up; the avatar stays the neutral silhouette.
 */
export async function saveSignupAvatarStyle(
  client: AdminClient,
  userId: string,
  avatarStyle: AvatarStyle,
): Promise<boolean> {
  try {
    const { error } = await client
      .from("profiles")
      .update({ avatar_style: avatarStyle })
      .eq("id", userId);
    if (!error) return true;
  } catch {
    // fall through to the log below
  }
  console.error("[otp] could not save the sign-up gender");
  return false;
}

export async function abandonOtpFlowHandler() {
  clearOtpPendingIntent();
  clearSetPasswordIntent();
  return { ok: true as const };
}
