import type { AvatarStyle } from "@shared/avatar/avatarStyle";
import {
  EMAIL_PASSWORD_MIN_LENGTH,
  isPasswordValid,
  emailAuthErrorCode,
  isValidEmail,
} from "@shared/auth/emailAuthCore";
import { oauthRedirectUrl } from "@shared/auth/oauthShared";
import { supabase } from "@/lib/supabase";
import Constants from "expo-constants";

export { EMAIL_PASSWORD_MIN_LENGTH, isPasswordValid, isValidEmail, emailAuthErrorCode };

export function customerEmailAuthErrorKey(
  code: import("@shared/auth/emailAuthCore").EmailAuthError,
): string {
  return `auth.email.errors.${code}`;
}

function webOrigin() {
  const extra = Constants.expoConfig?.extra as { webOrigin?: string } | undefined;
  return (extra?.webOrigin ?? "https://famyeg.com").replace(/\/$/, "");
}

export function mobileEmailRedirectUrl() {
  return oauthRedirectUrl(webOrigin());
}

export function mobileEmailResetRedirectUrl() {
  return `${webOrigin()}/auth/reset-password`;
}

export async function signUpCustomerWithEmailMobile(input: {
  email: string;
  password: string;
  fullName: string;
  /** «النوع» chosen at sign-up; handle_new_user() saves it as profiles.avatar_style. */
  avatarStyle: AvatarStyle;
}) {
  const { data, error } = await supabase.auth.signUp({
    email: input.email.trim().toLowerCase(),
    password: input.password,
    options: {
      emailRedirectTo: mobileEmailRedirectUrl(),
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

export async function signInCustomerWithEmailMobile(email: string, password: string) {
  const { error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error) return { ok: false as const, error: emailAuthErrorCode(error) };
  return { ok: true as const };
}

export async function sendCustomerPasswordResetEmailMobile(email: string) {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
    redirectTo: mobileEmailResetRedirectUrl(),
  });
  if (error) return { ok: false as const, error: emailAuthErrorCode(error) };
  return { ok: true as const };
}