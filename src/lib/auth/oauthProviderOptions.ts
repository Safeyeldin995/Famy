import type { OAuthProvider } from "./oauthShared";

/** Supabase OAuth query parameters per provider (scopes only — no secrets). */
export function oauthProviderQueryParams(provider: OAuthProvider): Record<string, string> | undefined {
  if (provider === "facebook") {
    return { scope: "email,public_profile" };
  }
  return undefined;
}