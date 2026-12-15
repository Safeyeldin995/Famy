import { needsOAuthProfileCompletion } from "./oauthProfileCompletion";

export type OAuthProvider = "google" | "apple" | "facebook";
const OAUTH_PROVIDER_SET = new Set<OAuthProvider>(["google", "apple", "facebook"]);

/** Parses a comma-separated provider list (empty = none enabled). */
export function parseOAuthProviders(raw: string | undefined): OAuthProvider[] {
  if (!raw?.trim()) return [];
  const out: OAuthProvider[] = [];
  for (const part of raw.split(",")) {
    const p = part.trim().toLowerCase();
    if (p === "google" || p === "apple" || p === "facebook") {
      if (!out.includes(p)) out.push(p);
    }
  }
  return out;
}

/** Email sign-in button on mobile login (same comma list as OAuth; logic in #850). */
export function parseEmailLoginEnabled(raw: string | undefined): boolean {
  if (!raw?.trim()) return false;
  return raw.split(",").some((part) => part.trim().toLowerCase() === "email");
}

export function isOAuthProvider(value: string): value is OAuthProvider {
  return OAUTH_PROVIDER_SET.has(value as OAuthProvider);
}

/** Where the provider sends the user back after consent (web). */
export function oauthRedirectUrl(origin: string) {
  return `${origin}/auth/callback`;
}

/** Deep link used by the native app after browser OAuth (scheme from app.json). */
export function mobileOAuthRedirectUrl(scheme: string) {
  const base = scheme.replace(/\/$/, "");
  return `${base}://auth/callback`;
}

/**
 * After OAuth, incomplete profiles need setup (name + verified contact phone).
 * OAuth accounts are customers only; providers keep phone + ID onboarding on the portal.
 */
export function resolvePostOAuthNavigationTarget(input: {
  profilePhone: string | null | undefined;
  profileFullName: string | null | undefined;
  /** profiles.phone_verified; false means the phone still needs its SMS code. */
  profilePhoneVerified?: boolean | null;
  /** auth.users.email or profiles.email — Facebook may omit a reachable address. */
  contactEmail?: string | null | undefined;
  landingPath: string | null | undefined;
}): "/setup" | string {
  // Staff accounts have no customer phone step: admins go straight to /admin (TOTP gate).
  if (input.landingPath === "/admin") return "/admin";
  if (
    needsOAuthProfileCompletion({
      profilePhone: input.profilePhone,
      profileFullName: input.profileFullName,
      profilePhoneVerified: input.profilePhoneVerified,
      contactEmail: input.contactEmail,
    })
  ) {
    return "/auth/phone";
  }
  return input.landingPath ?? "/home";
}

/** Maps set_my_contact_phone errors to i18n keys. */
export function contactPhoneErrorKey(message: string | undefined) {
  if (!message) return "oauth.phoneSaveFailed";
  if (message.includes("PHONE_TAKEN")) return "oauth.phoneTaken";
  if (message.includes("INVALID_PHONE")) return "oauth.phoneInvalid";
  return "oauth.phoneSaveFailed";
}
