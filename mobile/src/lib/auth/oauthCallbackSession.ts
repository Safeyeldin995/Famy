import { supabase } from "@/lib/supabase";
import {
  OAuthCallbackError,
  oauthCallbackErrorMessageKey,
  parseOAuthCallbackUrl,
} from "./oauthCallbackUrl";

/**
 * Turns the famy://auth/callback redirect into a stored session.
 *
 * The client runs the implicit flow, so the tokens arrive in the URL fragment
 * and go to setSession. A `?code=` (PKCE) is exchanged for forward
 * compatibility. Returns false when the URL carries nothing to sign in with
 * (an email-confirmation link opened after the session already exists).
 */
export async function completeOAuthSessionFromUrl(
  url: string | null | undefined,
): Promise<boolean> {
  const parsed = parseOAuthCallbackUrl(url);
  if (parsed.kind === "error") {
    throw new OAuthCallbackError(
      parsed.errorCode ?? parsed.error,
      oauthCallbackErrorMessageKey(parsed),
    );
  }
  if (parsed.kind === "tokens") {
    const { error } = await supabase.auth.setSession({
      access_token: parsed.accessToken,
      refresh_token: parsed.refreshToken,
    });
    if (error) throw new OAuthCallbackError("set_session_failed");
    return true;
  }
  if (parsed.kind === "code") {
    const { error } = await supabase.auth.exchangeCodeForSession(parsed.code);
    if (error) throw new OAuthCallbackError("code_exchange_failed");
    return true;
  }
  return false;
}
