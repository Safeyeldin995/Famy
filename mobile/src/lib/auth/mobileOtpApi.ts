import { appConfig, supabase } from "@/lib/supabase";
import {
  clearMobileAuthCookies,
  mergeMobileAuthIntents,
  mobileAuthIntentHeader,
  MOBILE_AUTH_INTENTS_HEADER,
} from "./mobileAuthCookies";
import type { MobileAuthIntentsPayload } from "@shared/auth/authIntent.constants";
import type { AvatarStyle } from "@shared/avatar/avatarStyle";

export type OtpPurpose = "signup" | "reset";
export type OtpRole = "customer" | "provider";

/** `status` 0 means the request never reached the server (offline or dropped). */
type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number; body: unknown };

function apiOrigin() {
  return appConfig.webOrigin.replace(/\/$/, "");
}

function readResponseIntents(body: unknown): MobileAuthIntentsPayload | undefined {
  if (!body || typeof body !== "object" || !("intents" in body)) return undefined;
  const intents = (body as { intents?: MobileAuthIntentsPayload }).intents;
  if (!intents || typeof intents !== "object") return undefined;
  return intents;
}

async function mobileAuthFetch(path: string, init: RequestInit = {}): Promise<ApiResult<unknown>> {
  const intentHeader = await mobileAuthIntentHeader();
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json");
  if (intentHeader) headers.set(MOBILE_AUTH_INTENTS_HEADER, intentHeader);

  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (session?.access_token) {
    headers.set("Authorization", `Bearer ${session.access_token}`);
  }

  let response: Response;
  try {
    response = await fetch(`${apiOrigin()}${path}`, {
      ...init,
      headers,
      credentials: "omit",
    });
  } catch {
    // Offline or dropped request: callers get a failed result with status 0, never a throw.
    return { ok: false, status: 0, body: null };
  }

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  await mergeMobileAuthIntents(readResponseIntents(body));

  if (!response.ok) {
    return { ok: false, status: response.status, body };
  }
  return { ok: true, data: body };
}

export async function sendMobileOtp(params: {
  phone: string;
  purpose: OtpPurpose;
  role?: OtpRole;
}) {
  return mobileAuthFetch("/api/mobile/otp/send", {
    method: "POST",
    body: JSON.stringify(params),
  });
}

export async function resendMobileOtp() {
  return mobileAuthFetch("/api/mobile/otp/resend", { method: "POST", body: "{}" });
}

export async function confirmMobileFirebaseOtpSent() {
  return mobileAuthFetch("/api/mobile/otp/confirm-firebase", {
    method: "POST",
    body: "{}",
  });
}

export async function verifyMobileOtpCode(code: string) {
  return mobileAuthFetch("/api/mobile/otp/verify", {
    method: "POST",
    body: JSON.stringify({ code }),
  });
}

export async function verifyMobileFirebaseOtp(idToken: string) {
  return mobileAuthFetch("/api/mobile/otp/verify", {
    method: "POST",
    body: JSON.stringify({ idToken }),
  });
}

export async function fetchMobileOtpContext() {
  return mobileAuthFetch("/api/mobile/otp/context", { method: "GET" });
}

export async function abandonMobileOtpFlow() {
  const res = await mobileAuthFetch("/api/mobile/otp/abandon", {
    method: "POST",
    body: "{}",
  });
  await clearMobileAuthCookies();
  return res;
}

export async function fetchMobileSetPasswordContext() {
  return mobileAuthFetch("/api/mobile/auth/set-password-context", { method: "GET" });
}

/** `avatarStyle` is the gender chosen at sign-up (saved only for a sign-up). */
export async function completeMobilePasswordSetup(password: string, avatarStyle?: AvatarStyle) {
  return mobileAuthFetch("/api/mobile/auth/complete-password", {
    method: "POST",
    body: JSON.stringify(avatarStyle ? { password, avatarStyle } : { password }),
  });
}

export async function applyMobileVerifySession(data: unknown) {
  if (!data || typeof data !== "object") return false;
  const tokens = data as {
    ok?: boolean;
    access_token?: string;
    refresh_token?: string;
  };
  if (!tokens.ok || !tokens.access_token || !tokens.refresh_token) return false;
  const { error } = await supabase.auth.setSession({
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
  });
  return !error;
}
