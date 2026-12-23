import { supabase } from "@/lib/supabase";
import {
  OAUTH_NOT_PENDING,
  OAuthCallbackError,
  oauthCallbackErrorMessageKey,
  parseOAuthCallbackUrl,
  readOAuthCallbackNonce,
} from "./oauthCallbackUrl";
import { clearOAuthSignInPendingForNonce, takeOAuthSignInPending } from "./oauthPendingSignIn";

/**
 * - "applied": this call took the pending sign-in and stored the session.
 * - "already_applied": the same link was applied before (the other handler of
 *   the same redirect, or a repeat); nothing was changed.
 * - "no_tokens": the URL carries nothing to sign in with (an email link opened
 *   after the session already exists, or a link another handler consumed).
 */
export type OAuthCompletion = "applied" | "already_applied" | "no_tokens";

/** The last link this app tried, kept in memory so it is never applied twice. */
let lastAttempt: { key: string; failure: OAuthCallbackError | null } | null = null;
/** Serialises completions: whichever handler runs first takes the pending flag. */
let queue: Promise<unknown> = Promise.resolve();

function exclusive<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

/**
 * Turns the famy://auth/callback redirect into a stored session.
 *
 * The client runs the implicit flow, so the tokens arrive in the URL fragment
 * and go to setSession; a `?code=` (PKCE) is exchanged for forward
 * compatibility. Either is applied only when this phone started a browser
 * sign-in in the last 10 minutes AND the link's `oauth_nonce` equals the nonce
 * saved for that sign-in (oauthPendingSignIn.ts); otherwise it throws
 * OAUTH_NOT_PENDING and the current session, if any, is left as it is.
 * An error link ends the pending sign-in before it throws, but only when its
 * `oauth_nonce` equals the saved one (GoTrue's error redirect keeps the query).
 *
 * On Android both oauth.ts (the openAuthSessionAsync result) and the callback
 * screen receive the same redirect. The first takes the flag and applies the
 * tokens; the second sees the same link and gets "already_applied".
 */
export async function completeOAuthSessionFromUrl(
  url: string | null | undefined,
): Promise<OAuthCompletion> {
  const parsed = parseOAuthCallbackUrl(url);
  const nonce = readOAuthCallbackNonce(url);
  if (parsed.kind === "error") {
    // The sign-in this error belongs to has failed: no later link may finish it.
    // Only an error carrying the pending attempt's nonce ends it; an error from
    // an earlier attempt, or with no nonce, leaves the newer sign-in pending.
    await exclusive(() => clearOAuthSignInPendingForNonce(nonce));
    throw new OAuthCallbackError(
      parsed.errorCode ?? parsed.error,
      oauthCallbackErrorMessageKey(parsed),
    );
  }
  if (parsed.kind === "empty") return "no_tokens";

  const key = parsed.kind === "tokens" ? `t:${parsed.accessToken}` : `c:${parsed.code}`;
  return exclusive(async () => {
    if (lastAttempt?.key === key) {
      if (lastAttempt.failure) throw lastAttempt.failure;
      return "already_applied";
    }
    if (!(await takeOAuthSignInPending(nonce))) {
      throw new OAuthCallbackError(OAUTH_NOT_PENDING, "oauth.notPendingBody");
    }
    let failure: OAuthCallbackError | null = null;
    if (parsed.kind === "tokens") {
      const { error } = await supabase.auth.setSession({
        access_token: parsed.accessToken,
        refresh_token: parsed.refreshToken,
      });
      if (error) failure = new OAuthCallbackError("set_session_failed");
    } else {
      const { error } = await supabase.auth.exchangeCodeForSession(parsed.code);
      if (error) failure = new OAuthCallbackError("code_exchange_failed");
    }
    lastAttempt = { key, failure };
    if (failure) throw failure;
    return "applied";
  });
}

/** Set by oauth.ts while a browser sign-in runs in this app process. */
let browserSignIn: Promise<unknown> | null = null;

export function trackMobileOAuthBrowserSignIn<T>(run: Promise<T>): Promise<T> {
  browserSignIn = run;
  const clear = () => {
    if (browserSignIn === run) browserSignIn = null;
  };
  run.then(clear, clear);
  return run;
}

/** Resolves once the browser sign-in in this process (if any) has finished, either way. */
export async function waitForMobileOAuthBrowserSignIn(): Promise<void> {
  const running = browserSignIn;
  if (running) await running.catch(() => undefined);
}

/**
 * Only one screen moves on after a sign-in: login.tsx (after oauth.ts) and the
 * callback screen both ask, and the first one for this session wins. A claim
 * stops blocking after 30 seconds, so a later email link in the same session
 * still navigates.
 */
const NAVIGATION_CLAIM_MS = 30_000;
let navigationClaim: { accessToken: string; at: number } | null = null;

export function claimPostOAuthNavigation(accessToken: string, now: number = Date.now()): boolean {
  if (
    navigationClaim &&
    navigationClaim.accessToken === accessToken &&
    now - navigationClaim.at < NAVIGATION_CLAIM_MS
  ) {
    return false;
  }
  navigationClaim = { accessToken, at: now };
  return true;
}
