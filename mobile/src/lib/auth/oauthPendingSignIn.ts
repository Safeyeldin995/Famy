import AsyncStorage from "@react-native-async-storage/async-storage";
import { OAUTH_NONCE_PARAM } from "./oauthCallbackUrl";

/**
 * "A browser sign-in was started on this phone" (Google, or Apple on Android),
 * bound to that one attempt by a random nonce.
 *
 * Before the Custom Tab / browser opens, oauth.ts creates a nonce
 * (oauthNonce.ts), saves it here and sends it in the redirect:
 *   famy://auth/callback?oauth_nonce=<nonce>
 * Supabase keeps that query and adds the session in the fragment, so the
 * callback link is accepted only when its oauth_nonce equals the saved one: a
 * link with another account's tokens, or with no nonce, is refused even while
 * a sign-in is pending (login CSRF).
 * It lives in AsyncStorage, not memory, because Android may kill the app while
 * the Custom Tab is open; the callback screen then starts the app again and
 * still finds it. It expires after 10 minutes and is removed when the matching
 * link is applied, when an error link with the matching nonce comes back, and
 * when the person cancels.
 */
export const OAUTH_PENDING_KEY = "famy.oauth.pendingSignIn";
export const OAUTH_PENDING_TTL_MS = 10 * 60 * 1000;

/** famy://auth/callback?oauth_nonce=<nonce> */
export function withOAuthNonce(redirectUrl: string, nonce: string): string {
  return `${redirectUrl}?${OAUTH_NONCE_PARAM}=${encodeURIComponent(nonce)}`;
}

export async function markOAuthSignInPending(nonce: string, now: number = Date.now()): Promise<void> {
  if (!nonce) throw new Error("OAUTH_NONCE_MISSING");
  await AsyncStorage.setItem(
    OAUTH_PENDING_KEY,
    JSON.stringify({ expiresAt: now + OAUTH_PENDING_TTL_MS, nonce }),
  );
}

export async function clearOAuthSignInPending(): Promise<void> {
  try {
    await AsyncStorage.removeItem(OAUTH_PENDING_KEY);
  } catch {
    // Nothing to do: the flag expires on its own.
  }
}

/** Compares every character, so the time taken does not show how much of the nonce matched. */
export function nonceEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Ends the pending sign-in only when `nonce` (the error link's `oauth_nonce`)
 * equals the saved one, so an error link from an earlier attempt, or one with
 * no nonce, cannot cancel the newer sign-in. Supabase keeps the redirect's
 * query on its error redirects, so the current attempt's error still clears it.
 * Returns true when it cleared the flag. Callers serialise access
 * (oauthCallbackSession.ts).
 */
export async function clearOAuthSignInPendingForNonce(nonce: string | null): Promise<boolean> {
  if (!nonce) return false;
  let raw: string | null;
  try {
    raw = await AsyncStorage.getItem(OAUTH_PENDING_KEY);
  } catch {
    return false;
  }
  if (raw === null) return false;
  let stored: { nonce?: unknown } | null;
  try {
    stored = JSON.parse(raw) as typeof stored;
  } catch {
    return false;
  }
  if (
    stored === null ||
    typeof stored !== "object" ||
    typeof stored.nonce !== "string" ||
    stored.nonce.length === 0 ||
    !nonceEquals(nonce, stored.nonce)
  ) {
    return false;
  }
  await clearOAuthSignInPending();
  return true;
}

/**
 * True only when a sign-in is pending, has not expired, and `nonce` (from the
 * callback link) equals the saved one; the flag is then removed, so one
 * sign-in applies tokens once. An expired or damaged flag is removed. A link
 * with a wrong or missing nonce leaves the flag alone, so a stray link cannot
 * cancel the person's real sign-in. Callers serialise access
 * (oauthCallbackSession.ts), so two handlers of one redirect cannot both take it.
 */
export async function takeOAuthSignInPending(
  nonce: string | null,
  now: number = Date.now(),
): Promise<boolean> {
  let raw: string | null;
  try {
    raw = await AsyncStorage.getItem(OAUTH_PENDING_KEY);
  } catch {
    return false;
  }
  if (raw === null) return false;
  let stored: { expiresAt?: unknown; nonce?: unknown };
  try {
    stored = JSON.parse(raw) as typeof stored;
  } catch {
    await clearOAuthSignInPending();
    return false;
  }
  const valid =
    stored !== null &&
    typeof stored === "object" &&
    typeof stored.expiresAt === "number" &&
    now < stored.expiresAt &&
    // A clock moved backwards cannot stretch the window past 10 minutes.
    stored.expiresAt - now <= OAUTH_PENDING_TTL_MS &&
    typeof stored.nonce === "string" &&
    stored.nonce.length > 0;
  if (!valid) {
    await clearOAuthSignInPending();
    return false;
  }
  if (!nonce || !nonceEquals(nonce, stored.nonce as string)) return false;
  await clearOAuthSignInPending();
  return true;
}
