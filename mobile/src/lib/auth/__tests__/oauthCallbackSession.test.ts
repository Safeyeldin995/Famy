/**
 * Login CSRF and double-handling guards for the famy://auth/callback link (PR #979 review):
 * tokens are applied only while a browser sign-in started on this phone is pending (an
 * AsyncStorage flag with a 10-minute expiry) AND the link carries that sign-in's nonce
 * (?oauth_nonce=…), the flag is taken once, an error link ends the sign-in only when it carries
 * that sign-in's nonce, the same link is
 * never applied twice, and when oauth.ts and the callback screen both handle one redirect only
 * the first applies it. AsyncStorage and Supabase are in-memory fakes; the module code is real.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => new Map<string, string>());
const setSession = vi.hoisted(() => vi.fn());
const exchangeCodeForSession = vi.hoisted(() => vi.fn());
const linkListeners = vi.hoisted(() => [] as Array<(e: { url: string }) => void>);

vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: async (k: string) => store.get(k) ?? null,
    setItem: async (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: async (k: string) => {
      store.delete(k);
    },
  },
}));
vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { setSession, exchangeCodeForSession } },
}));
vi.mock("expo-linking", () => ({
  addEventListener: (_: string, fn: (e: { url: string }) => void) => {
    linkListeners.push(fn);
    return { remove: () => {} };
  },
}));

// Shaped like Supabase tokens; not real credentials.
const A1 = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJjdXN0b21lciJ9.c2lnLTE";
const A2 = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJhdHRhY2tlciJ9.c2lnLTI";
// The nonce oauth.ts saved for the sign-in in progress, and another attempt's nonce.
const NONCE = "a".repeat(64);
const OTHER_NONCE = "b".repeat(64);
const link = (access: string, refresh = "r-1", nonce: string | null = NONCE) =>
  `famy://auth/callback${nonce === null ? "" : `?oauth_nonce=${nonce}`}#access_token=${access}&expires_in=3600&refresh_token=${refresh}&token_type=bearer`;

async function load() {
  const session = await import("../oauthCallbackSession");
  const pending = await import("../oauthPendingSignIn");
  return { ...session, ...pending };
}

beforeEach(() => {
  vi.resetModules();
  store.clear();
  setSession.mockReset();
  setSession.mockResolvedValue({ data: {}, error: null });
  exchangeCodeForSession.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("completeOAuthSessionFromUrl: pending sign-in flag", () => {
  it("refuses a link when no sign-in is pending and never touches the session", async () => {
    const { completeOAuthSessionFromUrl } = await load();
    await expect(completeOAuthSessionFromUrl(link(A1))).rejects.toMatchObject({
      message: "OAUTH_CALLBACK_not_pending",
      messageKey: "oauth.notPendingBody",
    });
    expect(setSession).not.toHaveBeenCalled();
  });

  it("refuses a link after the 10-minute flag expired, and removes the flag", async () => {
    const { completeOAuthSessionFromUrl, markOAuthSignInPending, OAUTH_PENDING_KEY, OAUTH_PENDING_TTL_MS } =
      await load();
    expect(OAUTH_PENDING_TTL_MS).toBe(10 * 60 * 1000);
    await markOAuthSignInPending(NONCE, Date.now() - OAUTH_PENDING_TTL_MS - 1);
    await expect(completeOAuthSessionFromUrl(link(A1))).rejects.toMatchObject({
      messageKey: "oauth.notPendingBody",
    });
    expect(setSession).not.toHaveBeenCalled();
    expect(store.has(OAUTH_PENDING_KEY)).toBe(false);
  });

  it("applies the tokens while the flag is valid and clears it at once", async () => {
    const { completeOAuthSessionFromUrl, markOAuthSignInPending, OAUTH_PENDING_KEY } = await load();
    await markOAuthSignInPending(NONCE);
    await expect(completeOAuthSessionFromUrl(link(A1))).resolves.toBe("applied");
    expect(setSession).toHaveBeenCalledWith({ access_token: A1, refresh_token: "r-1" });
    expect(store.has(OAUTH_PENDING_KEY)).toBe(false);
  });

  it("applies the same link only once", async () => {
    const { completeOAuthSessionFromUrl, markOAuthSignInPending } = await load();
    await markOAuthSignInPending(NONCE);
    await expect(completeOAuthSessionFromUrl(link(A1))).resolves.toBe("applied");
    await expect(completeOAuthSessionFromUrl(link(A1))).resolves.toBe("already_applied");
    // Even with a new sign-in pending, a replayed link is not applied again.
    await markOAuthSignInPending(NONCE);
    await expect(completeOAuthSessionFromUrl(link(A1))).resolves.toBe("already_applied");
    expect(setSession).toHaveBeenCalledTimes(1);
  });

  it("never replaces the session with another link once the sign-in is done", async () => {
    const { completeOAuthSessionFromUrl, markOAuthSignInPending } = await load();
    await markOAuthSignInPending(NONCE);
    await completeOAuthSessionFromUrl(link(A1));
    await expect(completeOAuthSessionFromUrl(link(A2, "r-2"))).rejects.toMatchObject({
      messageKey: "oauth.notPendingBody",
    });
    expect(setSession).toHaveBeenCalledTimes(1);
    expect(setSession).not.toHaveBeenCalledWith(expect.objectContaining({ access_token: A2 }));
  });

  it("double-handler race: oauth.ts and the callback screen handle one redirect, setSession runs once", async () => {
    const { completeOAuthSessionFromUrl, markOAuthSignInPending } = await load();
    let release!: () => void;
    setSession.mockImplementationOnce(
      () => new Promise((resolve) => (release = () => resolve({ data: {}, error: null }))),
    );
    await markOAuthSignInPending(NONCE);
    const first = completeOAuthSessionFromUrl(link(A1));
    const second = completeOAuthSessionFromUrl(link(A1));
    await vi.waitFor(() => expect(setSession).toHaveBeenCalledTimes(1));
    release();
    await expect(Promise.all([first, second])).resolves.toEqual(["applied", "already_applied"]);
    expect(setSession).toHaveBeenCalledTimes(1);
  });

  it("race where the first handler fails: the second reports the same failure, not a new sign-in", async () => {
    const { completeOAuthSessionFromUrl, markOAuthSignInPending } = await load();
    setSession.mockResolvedValueOnce({ data: {}, error: new Error("invalid JWT") });
    await markOAuthSignInPending(NONCE);
    const results = await Promise.allSettled([
      completeOAuthSessionFromUrl(link(A1)),
      completeOAuthSessionFromUrl(link(A1)),
    ]);
    expect(results.map((r) => r.status)).toEqual(["rejected", "rejected"]);
    for (const r of results) {
      expect((r as PromiseRejectedResult).reason).toMatchObject({ message: "OAUTH_CALLBACK_set_session_failed" });
    }
    expect(setSession).toHaveBeenCalledTimes(1);
  });

  it("an error link throws its message and ends the pending sign-in", async () => {
    const { completeOAuthSessionFromUrl, markOAuthSignInPending, OAUTH_PENDING_KEY } = await load();
    await markOAuthSignInPending(NONCE);
    await expect(
      completeOAuthSessionFromUrl(
        `famy://auth/callback?oauth_nonce=${NONCE}#error=access_denied&error_code=access_denied`,
      ),
    ).rejects.toMatchObject({ messageKey: "oauth.deniedBody" });
    expect(store.has(OAUTH_PENDING_KEY)).toBe(false);
    // The window is closed: a token link with the right nonce is refused afterwards.
    await expect(completeOAuthSessionFromUrl(link(A1))).rejects.toMatchObject({
      messageKey: "oauth.notPendingBody",
    });
    expect(setSession).not.toHaveBeenCalled();
  });

  it("an error in the query (Supabase keeps the redirect's query) also ends the sign-in", async () => {
    const { completeOAuthSessionFromUrl, markOAuthSignInPending, OAUTH_PENDING_KEY } = await load();
    await markOAuthSignInPending(NONCE);
    await expect(
      completeOAuthSessionFromUrl(
        `famy://auth/callback?oauth_nonce=${NONCE}&error=server_error&error_description=x#error=server_error`,
      ),
    ).rejects.toMatchObject({ messageKey: "oauth.failedBody" });
    expect(store.has(OAUTH_PENDING_KEY)).toBe(false);
  });

  it("an error link from an earlier attempt keeps the newer sign-in, which still succeeds", async () => {
    const { completeOAuthSessionFromUrl, markOAuthSignInPending, OAUTH_PENDING_KEY } = await load();
    // A newer attempt (OTHER_NONCE) is pending; the error belongs to the earlier one (NONCE).
    await markOAuthSignInPending(OTHER_NONCE);
    const before = store.get(OAUTH_PENDING_KEY);
    await expect(
      completeOAuthSessionFromUrl(
        `famy://auth/callback?oauth_nonce=${NONCE}&error=access_denied#error=access_denied&error_code=access_denied`,
      ),
    ).rejects.toMatchObject({ message: "OAUTH_CALLBACK_access_denied", messageKey: "oauth.deniedBody" });
    expect(store.get(OAUTH_PENDING_KEY)).toBe(before);
    expect(setSession).not.toHaveBeenCalled();
    expect(exchangeCodeForSession).not.toHaveBeenCalled();
    await expect(completeOAuthSessionFromUrl(link(A1, "r-1", OTHER_NONCE))).resolves.toBe("applied");
    expect(setSession).toHaveBeenCalledWith({ access_token: A1, refresh_token: "r-1" });
    expect(store.has(OAUTH_PENDING_KEY)).toBe(false);
  });

  it("an error link with no nonce, or an empty one, keeps the pending sign-in, which still succeeds", async () => {
    const { completeOAuthSessionFromUrl, markOAuthSignInPending, OAUTH_PENDING_KEY } = await load();
    await markOAuthSignInPending(NONCE);
    await expect(
      completeOAuthSessionFromUrl("famy://auth/callback#error=server_error&error_description=x"),
    ).rejects.toMatchObject({ messageKey: "oauth.failedBody" });
    await expect(
      completeOAuthSessionFromUrl("famy://auth/callback?oauth_nonce=#error=otp_expired&error_code=otp_expired"),
    ).rejects.toMatchObject({ messageKey: "oauth.linkExpiredBody" });
    // A nonce in the fragment is not the redirect's nonce.
    await expect(
      completeOAuthSessionFromUrl(`famy://auth/callback#oauth_nonce=${NONCE}&error=access_denied`),
    ).rejects.toMatchObject({ messageKey: "oauth.deniedBody" });
    // Half a session (the app's own missing_tokens error) with no nonce does not clear it either.
    await expect(
      completeOAuthSessionFromUrl(`famy://auth/callback#access_token=${A2}`),
    ).rejects.toMatchObject({ message: "OAUTH_CALLBACK_missing_tokens" });
    expect(store.has(OAUTH_PENDING_KEY)).toBe(true);
    expect(setSession).not.toHaveBeenCalled();
    await expect(completeOAuthSessionFromUrl(link(A1))).resolves.toBe("applied");
    expect(setSession).toHaveBeenCalledTimes(1);
  });

  it("an error link whose nonce differs only in its last character keeps the pending sign-in", async () => {
    const { completeOAuthSessionFromUrl, markOAuthSignInPending, OAUTH_PENDING_KEY } = await load();
    await markOAuthSignInPending(NONCE);
    await expect(
      completeOAuthSessionFromUrl(`famy://auth/callback?oauth_nonce=${"a".repeat(63)}b#error=access_denied`),
    ).rejects.toMatchObject({ messageKey: "oauth.deniedBody" });
    expect(store.has(OAUTH_PENDING_KEY)).toBe(true);
  });

  it("while a sign-in is pending, refuses another account's link with a different nonce", async () => {
    const { completeOAuthSessionFromUrl, markOAuthSignInPending, OAUTH_PENDING_KEY } = await load();
    await markOAuthSignInPending(NONCE);
    await expect(completeOAuthSessionFromUrl(link(A2, "r-2", OTHER_NONCE))).rejects.toMatchObject({
      message: "OAUTH_CALLBACK_not_pending",
      messageKey: "oauth.notPendingBody",
    });
    expect(setSession).not.toHaveBeenCalled();
    // The stray link does not cancel the person's own sign-in.
    expect(store.has(OAUTH_PENDING_KEY)).toBe(true);
    await expect(completeOAuthSessionFromUrl(link(A1))).resolves.toBe("applied");
    expect(setSession).toHaveBeenCalledTimes(1);
    expect(setSession).toHaveBeenCalledWith({ access_token: A1, refresh_token: "r-1" });
  });

  it("while a sign-in is pending, refuses a link with no nonce or an empty nonce", async () => {
    const { completeOAuthSessionFromUrl, markOAuthSignInPending } = await load();
    await markOAuthSignInPending(NONCE);
    await expect(completeOAuthSessionFromUrl(link(A2, "r-2", null))).rejects.toMatchObject({
      messageKey: "oauth.notPendingBody",
    });
    await expect(completeOAuthSessionFromUrl(link(A2, "r-2", ""))).rejects.toMatchObject({
      messageKey: "oauth.notPendingBody",
    });
    // The nonce is read from the query only, not from the fragment.
    await expect(
      completeOAuthSessionFromUrl(
        `famy://auth/callback#oauth_nonce=${NONCE}&access_token=${A2}&refresh_token=r-2`,
      ),
    ).rejects.toMatchObject({ messageKey: "oauth.notPendingBody" });
    expect(setSession).not.toHaveBeenCalled();
  });

  it("a wrong nonce never replaces an existing session", async () => {
    const { completeOAuthSessionFromUrl, markOAuthSignInPending } = await load();
    await markOAuthSignInPending(NONCE);
    await expect(completeOAuthSessionFromUrl(link(A1))).resolves.toBe("applied");
    // A new attempt is pending, but the link belongs to another one.
    await markOAuthSignInPending(OTHER_NONCE);
    await expect(completeOAuthSessionFromUrl(link(A2, "r-2", NONCE))).rejects.toMatchObject({
      messageKey: "oauth.notPendingBody",
    });
    expect(setSession).toHaveBeenCalledTimes(1);
    expect(setSession).not.toHaveBeenCalledWith(expect.objectContaining({ access_token: A2 }));
  });

  it("a nonce that differs only in its last character is refused", async () => {
    const { completeOAuthSessionFromUrl, markOAuthSignInPending } = await load();
    await markOAuthSignInPending(NONCE);
    await expect(
      completeOAuthSessionFromUrl(link(A2, "r-2", `${"a".repeat(63)}b`)),
    ).rejects.toMatchObject({ messageKey: "oauth.notPendingBody" });
    await expect(completeOAuthSessionFromUrl(link(A2, "r-2", `${NONCE}a`))).rejects.toMatchObject({
      messageKey: "oauth.notPendingBody",
    });
    expect(setSession).not.toHaveBeenCalled();
  });

  it("a URL with nothing to sign in with is reported, not treated as an error", async () => {
    const { completeOAuthSessionFromUrl } = await load();
    await expect(completeOAuthSessionFromUrl("famy://auth/callback")).resolves.toBe("no_tokens");
    await expect(completeOAuthSessionFromUrl(null)).resolves.toBe("no_tokens");
  });
});

describe("takeOAuthSignInPending", () => {
  it("is true once for the matching nonce, then false", async () => {
    const { markOAuthSignInPending, takeOAuthSignInPending } = await load();
    await markOAuthSignInPending(NONCE, 1_000);
    await expect(takeOAuthSignInPending(NONCE, 2_000)).resolves.toBe(true);
    await expect(takeOAuthSignInPending(NONCE, 2_000)).resolves.toBe(false);
  });

  it("is false for a wrong or missing nonce and keeps the flag", async () => {
    const { markOAuthSignInPending, takeOAuthSignInPending, OAUTH_PENDING_KEY } = await load();
    await markOAuthSignInPending(NONCE, 1_000);
    await expect(takeOAuthSignInPending(OTHER_NONCE, 2_000)).resolves.toBe(false);
    await expect(takeOAuthSignInPending(null, 2_000)).resolves.toBe(false);
    expect(store.has(OAUTH_PENDING_KEY)).toBe(true);
    await expect(takeOAuthSignInPending(NONCE, 2_000)).resolves.toBe(true);
  });

  it("expires exactly at 10 minutes and ignores a clock moved backwards", async () => {
    const { markOAuthSignInPending, takeOAuthSignInPending, OAUTH_PENDING_TTL_MS } = await load();
    await markOAuthSignInPending(NONCE, 0);
    await expect(takeOAuthSignInPending(NONCE, OAUTH_PENDING_TTL_MS)).resolves.toBe(false);
    await markOAuthSignInPending(NONCE, OAUTH_PENDING_TTL_MS * 5);
    await expect(takeOAuthSignInPending(NONCE, 0)).resolves.toBe(false);
  });

  it("treats a damaged value, or a flag saved without a nonce, as no sign-in", async () => {
    const { takeOAuthSignInPending, markOAuthSignInPending, OAUTH_PENDING_KEY } = await load();
    store.set(OAUTH_PENDING_KEY, "{not json");
    await expect(takeOAuthSignInPending(NONCE)).resolves.toBe(false);
    expect(store.has(OAUTH_PENDING_KEY)).toBe(false);
    // The flag format before the nonce: an expiry only.
    store.set(OAUTH_PENDING_KEY, JSON.stringify({ expiresAt: Date.now() + 60_000 }));
    await expect(takeOAuthSignInPending(NONCE)).resolves.toBe(false);
    expect(store.has(OAUTH_PENDING_KEY)).toBe(false);
    store.set(OAUTH_PENDING_KEY, "null");
    await expect(takeOAuthSignInPending(NONCE)).resolves.toBe(false);
    await expect(markOAuthSignInPending("")).rejects.toThrow("OAUTH_NONCE_MISSING");
  });
});

describe("clearOAuthSignInPendingForNonce", () => {
  it("clears only for the saved nonce and leaves the flag otherwise", async () => {
    const { clearOAuthSignInPendingForNonce, markOAuthSignInPending, OAUTH_PENDING_KEY } = await load();
    await expect(clearOAuthSignInPendingForNonce(NONCE)).resolves.toBe(false);
    await markOAuthSignInPending(NONCE);
    await expect(clearOAuthSignInPendingForNonce(null)).resolves.toBe(false);
    await expect(clearOAuthSignInPendingForNonce("")).resolves.toBe(false);
    await expect(clearOAuthSignInPendingForNonce(OTHER_NONCE)).resolves.toBe(false);
    await expect(clearOAuthSignInPendingForNonce(NONCE.slice(1))).resolves.toBe(false);
    expect(store.has(OAUTH_PENDING_KEY)).toBe(true);
    await expect(clearOAuthSignInPendingForNonce(NONCE)).resolves.toBe(true);
    expect(store.has(OAUTH_PENDING_KEY)).toBe(false);
  });

  it("leaves a damaged flag, or one saved without a nonce, to takeOAuthSignInPending", async () => {
    const { clearOAuthSignInPendingForNonce, OAUTH_PENDING_KEY } = await load();
    store.set(OAUTH_PENDING_KEY, "{not json");
    await expect(clearOAuthSignInPendingForNonce(NONCE)).resolves.toBe(false);
    store.set(OAUTH_PENDING_KEY, JSON.stringify({ expiresAt: Date.now() + 60_000 }));
    await expect(clearOAuthSignInPendingForNonce(NONCE)).resolves.toBe(false);
    store.set(OAUTH_PENDING_KEY, "null");
    await expect(clearOAuthSignInPendingForNonce(NONCE)).resolves.toBe(false);
  });
});

describe("nonceEquals and withOAuthNonce", () => {
  it("compares whole strings and builds the redirect", async () => {
    const { nonceEquals, withOAuthNonce } = await load();
    expect(nonceEquals(NONCE, NONCE)).toBe(true);
    expect(nonceEquals(NONCE, OTHER_NONCE)).toBe(false);
    expect(nonceEquals(NONCE, NONCE.slice(1))).toBe(false);
    expect(nonceEquals("", "")).toBe(true);
    expect(withOAuthNonce("famy://auth/callback", NONCE)).toBe(`famy://auth/callback?oauth_nonce=${NONCE}`);
  });
});

describe("claimPostOAuthNavigation", () => {
  it("lets one screen move on per sign-in, and stops blocking after 30 s", async () => {
    const { claimPostOAuthNavigation } = await load();
    expect(claimPostOAuthNavigation("tok", 0)).toBe(true);
    expect(claimPostOAuthNavigation("tok", 1_000)).toBe(false);
    expect(claimPostOAuthNavigation("other", 1_000)).toBe(true);
    expect(claimPostOAuthNavigation("other", 31_000)).toBe(true);
  });
});

describe("isAuthCallbackUrl (captured links)", () => {
  it("matches famy://auth/callback exactly, not anywhere in a URL", async () => {
    const { isAuthCallbackUrl, installIncomingAuthUrlCapture, takeIncomingAuthUrl } = await import(
      "../incomingAuthUrl"
    );
    expect(isAuthCallbackUrl("famy://auth/callback")).toBe(true);
    expect(isAuthCallbackUrl("famy://auth/callback#access_token=a&refresh_token=b")).toBe(true);
    expect(isAuthCallbackUrl("famy://auth/callback?lang=ar")).toBe(true);
    expect(isAuthCallbackUrl("famy://auth/callbackx#access_token=a")).toBe(false);
    expect(isAuthCallbackUrl("famy://evil/auth/callback#access_token=a")).toBe(false);
    expect(isAuthCallbackUrl("famy://booking/1?next=auth/callback")).toBe(false);
    expect(isAuthCallbackUrl("https://evil.example/auth/callback#access_token=a")).toBe(false);

    installIncomingAuthUrlCapture();
    for (const fn of linkListeners) fn({ url: "famy://booking/1?next=auth/callback" });
    expect(takeIncomingAuthUrl()).toBeNull();
    for (const fn of linkListeners) fn({ url: link(A1) });
    expect(takeIncomingAuthUrl()).toBe(link(A1));
    expect(takeIncomingAuthUrl()).toBeNull();
  });
});
