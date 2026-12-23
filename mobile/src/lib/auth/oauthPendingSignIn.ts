import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * "A browser sign-in was started on this phone" (Google, or Apple on Android).
 *
 * Saved just before the Custom Tab / browser opens, so the callback link is
 * only accepted when this app asked for it: a famy://auth/callback#access_token=…
 * link that arrives with no sign-in in progress is refused (login CSRF).
 * It lives in AsyncStorage, not memory, because Android may kill the app while
 * the Custom Tab is open; the callback screen then starts the app again and
 * still finds it. It expires after 10 minutes and is removed the first time it
 * is read, so one sign-in can apply tokens once.
 */
export const OAUTH_PENDING_KEY = "famy.oauth.pendingSignIn";
export const OAUTH_PENDING_TTL_MS = 10 * 60 * 1000;

export async function markOAuthSignInPending(now: number = Date.now()): Promise<void> {
  await AsyncStorage.setItem(OAUTH_PENDING_KEY, JSON.stringify({ expiresAt: now + OAUTH_PENDING_TTL_MS }));
}

export async function clearOAuthSignInPending(): Promise<void> {
  try {
    await AsyncStorage.removeItem(OAUTH_PENDING_KEY);
  } catch {
    // Nothing to do: the flag expires on its own.
  }
}

/**
 * Reads the flag and removes it at once. True only when it was there and has
 * not expired. Callers serialise access (oauthCallbackSession.ts), so two
 * handlers of the same redirect cannot both take it.
 */
export async function takeOAuthSignInPending(now: number = Date.now()): Promise<boolean> {
  let raw: string | null;
  try {
    raw = await AsyncStorage.getItem(OAUTH_PENDING_KEY);
  } catch {
    return false;
  }
  if (raw === null) return false;
  await clearOAuthSignInPending();
  try {
    const { expiresAt } = JSON.parse(raw) as { expiresAt?: unknown };
    return (
      typeof expiresAt === "number" &&
      now < expiresAt &&
      // A clock moved backwards cannot stretch the window past 10 minutes.
      expiresAt - now <= OAUTH_PENDING_TTL_MS
    );
  } catch {
    return false;
  }
}
