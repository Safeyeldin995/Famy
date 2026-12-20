import type { AvatarStyle } from "@/lib/avatar/avatarStyle";
import { supabase } from "@/integrations/supabase/client";
import {
  EMAIL_PASSWORD_MIN_LENGTH,
  isPasswordValid,
  emailAuthErrorCode,
  isValidEmail,
} from "@/lib/auth/emailAuthCore";
import { oauthRedirectUrl } from "@/lib/auth/oauthShared";

export { EMAIL_PASSWORD_MIN_LENGTH, isPasswordValid, isValidEmail, emailAuthErrorCode };
export type { EmailAuthError } from "@/lib/auth/emailAuthCore";

export function customerEmailAuthErrorKey(code: import("@/lib/auth/emailAuthCore").EmailAuthError): string {
  return `auth.email.errors.${code}`;
}

export function customerResetPasswordUrl(origin: string) {
  return `${origin}/auth/reset-password`;
}

export async function signUpCustomerWithEmail(input: {
  email: string;
  password: string;
  fullName: string;
  /** «النوع» chosen at sign-up; handle_new_user() saves it as profiles.avatar_style. */
  avatarStyle: AvatarStyle;
  origin?: string;
}) {
  const origin = input.origin ?? (typeof window !== "undefined" ? window.location.origin : "");
  const { data, error } = await supabase.auth.signUp({
    email: input.email.trim().toLowerCase(),
    password: input.password,
    options: {
      emailRedirectTo: oauthRedirectUrl(origin),
      data: {
        full_name: input.fullName.trim(),
        signup_role: "customer",
        avatar_style: input.avatarStyle,
      },
    },
  });
  if (error) return { ok: false as const, error: emailAuthErrorCode(error) };
  if (data.user && (data.user.identities?.length ?? 0) === 0) {
    return { ok: false as const, error: "already_registered" as const };
  }
  return { ok: true as const, needsConfirmation: !data.session };
}

export async function signInCustomerWithEmail(email: string, password: string) {
  const { error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error) return { ok: false as const, error: emailAuthErrorCode(error) };
  return { ok: true as const };
}

export async function sendCustomerPasswordResetEmail(email: string, origin?: string) {
  const base = origin ?? (typeof window !== "undefined" ? window.location.origin : "");
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
    redirectTo: customerResetPasswordUrl(base),
  });
  if (error) return { ok: false as const, error: emailAuthErrorCode(error) };
  return { ok: true as const };
}

export async function resendCustomerSignupConfirmation(email: string, origin?: string) {
  const base = origin ?? (typeof window !== "undefined" ? window.location.origin : "");
  const { error } = await supabase.auth.resend({
    type: "signup",
    email: email.trim().toLowerCase(),
    options: { emailRedirectTo: oauthRedirectUrl(base) },
  });
  if (error) return { ok: false as const, error: emailAuthErrorCode(error) };
  return { ok: true as const };
}