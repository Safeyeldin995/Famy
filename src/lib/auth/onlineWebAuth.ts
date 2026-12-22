import type { AvatarStyle } from "@/lib/avatar/avatarStyle";
import { supabase } from "@/integrations/supabase/client";
import {
  EMAIL_PASSWORD_MIN_LENGTH,
  isPasswordValid,
  emailAuthErrorCode,
  isValidEmail,
  type EmailAuthError,
} from "@/lib/auth/emailAuthCore";
import { ONLINE_WEB_ROUTE_IDS } from "@/lib/web/onlineWebSurface";
import { ACCOUNT_DELETE_PATH } from "@/lib/web/webSurface";

export { EMAIL_PASSWORD_MIN_LENGTH, isPasswordValid, isValidEmail, emailAuthErrorCode };
export type { EmailAuthError };

/** Where email confirmation and Google sign-in send the browser back to. */
export function onlineAuthCallbackUrl(origin: string) {
  return `${origin}${ONLINE_WEB_ROUTE_IDS.authCallback}`;
}

/** Where the password reset email sends the browser back to. */
export function onlineResetPasswordUrl(origin: string) {
  return `${origin}${ONLINE_WEB_ROUTE_IDS.resetPassword}`;
}

/** @deprecated use EMAIL_PASSWORD_MIN_LENGTH */
export const ONLINE_PASSWORD_MIN_LENGTH = EMAIL_PASSWORD_MIN_LENGTH;

/**
 * After any sign-in on the online website: students without a name or a
 * verified mobile finish their profile first (bookings need a verified phone),
 * everyone else continues to where they were going.
 */
export function resolveOnlinePostAuthTarget(input: {
  profilePhone: string | null | undefined;
  profileFullName: string | null | undefined;
  /** profiles.phone_verified; false means a contact phone that still needs its SMS code. */
  profilePhoneVerified?: boolean | null;
  returnTo: string;
}): string {
  // Someone deleting their account is not asked to finish their profile first (#718).
  if (input.returnTo === ACCOUNT_DELETE_PATH) return input.returnTo;
  if (
    !input.profilePhone?.trim() ||
    !input.profileFullName?.trim() ||
    input.profilePhoneVerified === false
  ) {
    return ONLINE_WEB_ROUTE_IDS.completeProfile;
  }
  return input.returnTo;
}

export function emailAuthErrorKey(code: EmailAuthError): string {
  return `onlineWeb.auth.errors.${code}`;
}

export async function signUpOnlineStudentWithEmail(input: {
  email: string;
  password: string;
  fullName: string;
  /** «النوع» chosen at sign-up. */
  avatarStyle: AvatarStyle;
}) {
  const { data, error } = await supabase.auth.signUp({
    email: input.email.trim().toLowerCase(),
    password: input.password,
    options: {
      emailRedirectTo: onlineAuthCallbackUrl(window.location.origin),
      // handle_new_user() reads these: customer role, profile name, avatar style.
      data: {
        full_name: input.fullName.trim(),
        signup_role: "customer",
        avatar_style: input.avatarStyle,
      },
    },
  });
  if (error) return { ok: false as const, error: emailAuthErrorCode(error) };
  // With "Confirm email" on, Supabase returns no session and an empty identities
  // list when the email already has an account (it does not reveal it as an error).
  if (data.user && (data.user.identities?.length ?? 0) === 0) {
    return { ok: false as const, error: "already_registered" as const };
  }
  return { ok: true as const, needsConfirmation: !data.session };
}

export async function signInOnlineWithEmail(email: string, password: string) {
  const { error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error) return { ok: false as const, error: emailAuthErrorCode(error) };
  return { ok: true as const };
}

export async function sendOnlinePasswordResetEmail(email: string) {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
    redirectTo: onlineResetPasswordUrl(window.location.origin),
  });
  if (error) return { ok: false as const, error: emailAuthErrorCode(error) };
  return { ok: true as const };
}

export async function resendOnlineSignupConfirmation(email: string) {
  const { error } = await supabase.auth.resend({
    type: "signup",
    email: email.trim().toLowerCase(),
    options: { emailRedirectTo: onlineAuthCallbackUrl(window.location.origin) },
  });
  if (error) return { ok: false as const, error: emailAuthErrorCode(error) };
  return { ok: true as const };
}
