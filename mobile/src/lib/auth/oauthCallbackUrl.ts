/**
 * Reads the redirect URL Supabase sends back to famy://auth/callback.
 *
 * The mobile client uses the implicit flow (no `flowType` on createClient), so a
 * successful sign-in returns the session in the URL fragment:
 *   famy://auth/callback#access_token=…&refresh_token=…&expires_in=3600&token_type=bearer
 * A failed one returns `error`, `error_code` and `error_description`, in the
 * fragment or the query. A `?code=` (PKCE) is still read for forward
 * compatibility, but the implicit tokens win when both are present.
 *
 * Pure: no React Native or Supabase imports, so it is unit-tested directly.
 */

export type OAuthCallbackParse =
  | { kind: "tokens"; accessToken: string; refreshToken: string }
  | { kind: "code"; code: string }
  | { kind: "error"; error: string; errorCode: string | null; description: string | null }
  | { kind: "empty" };

/** Error the app raises itself when the URL has only half a session. */
export const OAUTH_MISSING_TOKENS = "missing_tokens";

/** A callback link arrived when this phone had not started a sign-in (oauthPendingSignIn.ts). */
export const OAUTH_NOT_PENDING = "not_pending";

/** Query parameter that carries the sign-in nonce in the redirect URL (oauthPendingSignIn.ts). */
export const OAUTH_NONCE_PARAM = "oauth_nonce";

function decodeParam(value: string): string {
  // Form encoding: "+" is a space (Supabase writes error_description that way).
  const spaced = value.replace(/\+/g, " ");
  try {
    return decodeURIComponent(spaced);
  } catch {
    return spaced;
  }
}

function parseParamString(raw: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of raw.split("&")) {
    if (!part) continue;
    const eq = part.indexOf("=");
    const key = decodeParam(eq < 0 ? part : part.slice(0, eq));
    const value = eq < 0 ? "" : decodeParam(part.slice(eq + 1));
    // The first occurrence wins, so a repeated key cannot override it.
    if (key && !out.has(key)) out.set(key, value);
  }
  return out;
}

function splitUrl(url: string): { query: string; fragment: string } {
  const hashAt = url.indexOf("#");
  const beforeHash = hashAt < 0 ? url : url.slice(0, hashAt);
  const fragment = hashAt < 0 ? "" : url.slice(hashAt + 1);
  const queryAt = beforeHash.indexOf("?");
  const query = queryAt < 0 ? "" : beforeHash.slice(queryAt + 1);
  return { query, fragment };
}

function nonEmpty(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export function parseOAuthCallbackUrl(url: string | null | undefined): OAuthCallbackParse {
  if (!url) return { kind: "empty" };
  const { query, fragment } = splitUrl(url.trim());
  const fromFragment = parseParamString(fragment);
  const fromQuery = parseParamString(query);
  const read = (key: string) => nonEmpty(fromFragment.get(key)) ?? nonEmpty(fromQuery.get(key));

  const error = read("error");
  const errorCode = read("error_code");
  const description = read("error_description");
  if (error || errorCode || description) {
    return { kind: "error", error: error ?? errorCode ?? "server_error", errorCode, description };
  }

  const accessToken = read("access_token");
  const refreshToken = read("refresh_token");
  if (accessToken && refreshToken) return { kind: "tokens", accessToken, refreshToken };
  if (accessToken || refreshToken) {
    return { kind: "error", error: OAUTH_MISSING_TOKENS, errorCode: null, description: null };
  }

  const code = read("code");
  if (code) return { kind: "code", code };
  return { kind: "empty" };
}

/**
 * The `oauth_nonce` the app put in its redirect (oauthPendingSignIn.ts). Read
 * from the query only: Supabase keeps the redirect's query as it was and puts
 * the session in the fragment.
 */
export function readOAuthCallbackNonce(url: string | null | undefined): string | null {
  if (!url) return null;
  const { query } = splitUrl(url.trim());
  return nonEmpty(parseParamString(query).get(OAUTH_NONCE_PARAM));
}

/** i18n key for the message shown when the callback carries an error. */
export function oauthCallbackErrorMessageKey(
  parsed: Extract<OAuthCallbackParse, { kind: "error" }>,
): string {
  const code = parsed.errorCode ?? parsed.error;
  if (code === "access_denied") return "oauth.deniedBody";
  if (code === "otp_expired" || code === "flow_state_expired") return "oauth.linkExpiredBody";
  return "oauth.failedBody";
}

/** Thrown when the redirect URL cannot become a session; carries the message key. */
export class OAuthCallbackError extends Error {
  readonly messageKey: string;
  constructor(code: string, messageKey = "oauth.failedBody") {
    super(`OAUTH_CALLBACK_${code}`);
    this.name = "OAuthCallbackError";
    this.messageKey = messageKey;
  }
}
