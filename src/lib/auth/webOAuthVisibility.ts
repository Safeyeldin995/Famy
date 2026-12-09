import type { OAuthProvider } from "./oauthShared";

/** Web: a provider button is shown only when listed in VITE_OAUTH_PROVIDERS. */
export function showWebOAuthProvider(
  provider: OAuthProvider,
  enabled: OAuthProvider[],
): boolean {
  return enabled.includes(provider);
}