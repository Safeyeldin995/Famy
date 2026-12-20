/** Shared email/password auth helpers (customer app + online website). */

import { PASSWORD_MIN_LENGTH } from "./passwordRule";

export { PASSWORD_MIN_LENGTH, isPasswordValid, checkPassword } from "./passwordRule";

/** @deprecated use PASSWORD_MIN_LENGTH from passwordRule */
export const EMAIL_PASSWORD_MIN_LENGTH = PASSWORD_MIN_LENGTH;

export function isValidEmail(raw: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(raw.trim());
}

export type EmailAuthError =
  | "invalid_credentials"
  | "email_not_confirmed"
  | "already_registered"
  | "weak_password"
  | "rate_limited"
  | "failed";

/** Maps Supabase auth errors to our own codes (and from there to i18n keys). */
export function emailAuthErrorCode(
  error: { message?: string; code?: string; status?: number } | null,
): EmailAuthError {
  const code = (error?.code ?? "").toLowerCase();
  const message = (error?.message ?? "").toLowerCase();
  if (code === "invalid_credentials" || message.includes("invalid login credentials")) {
    return "invalid_credentials";
  }
  if (code === "email_not_confirmed" || message.includes("email not confirmed")) {
    return "email_not_confirmed";
  }
  if (code === "user_already_exists" || message.includes("already registered")) {
    return "already_registered";
  }
  if (code === "weak_password" || message.includes("password should be")) return "weak_password";
  if (error?.status === 429 || code.includes("rate_limit") || message.includes("rate limit")) {
    return "rate_limited";
  }
  return "failed";
}