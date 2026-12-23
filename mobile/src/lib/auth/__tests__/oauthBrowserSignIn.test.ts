/**
 * signInWithMobileOAuthBrowser (PR #979 review): every attempt creates a random nonce, sends it
 * in redirectTo (famy://auth/callback?oauth_nonce=…) and stores it with the pending flag before
 * the browser opens; a "cancel" clears it, an error redirect for this attempt clears it (an
 * error from an earlier attempt or with no nonce does not), an Android "dismiss"
 * keeps it for the callback screen, and a successful redirect with that nonce applies the
 * tokens once and clears the captured callback link.
 */
import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => new Map<string, string>());
const setSession = vi.hoisted(() => vi.fn());
const openAuthSessionAsync = vi.hoisted(() => vi.fn());
const linkListeners = vi.hoisted(() => [] as Array<(e: { url: string }) => void>);
const signInWithOAuth = vi.hoisted(() => vi.fn());
const getRandomBytes = vi.hoisted(() => vi.fn());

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
  appConfig: { webOrigin: "http://localhost" },
  supabase: {
    auth: {
      setSession,
      exchangeCodeForSession: vi.fn(),
      signInWithOAuth,
    },
  },
}));
vi.mock("expo-web-browser", () => ({ maybeCompleteAuthSession: () => {}, openAuthSessionAsync }));
vi.mock("expo-linking", () => ({
  addEventListener: (_: string, fn: (e: { url: string }) => void) => {
    linkListeners.push(fn);
    return { remove: () => {} };
  },
}));
vi.mock("expo-constants", () => ({ default: { expoConfig: { scheme: "famy", extra: {} } } }));
vi.mock("expo-apple-authentication", () => ({}));
vi.mock("expo-crypto", () => ({ getRandomBytes }));
vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("../appleTokenCapture", () => ({ startAppleAuthorizationCodeCapture: () => {} }));

const ACCESS = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJjdXN0b21lciJ9.c2lnLTE";
const OTHER_ACCESS = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJhdHRhY2tlciJ9.c2lnLTI";
const FRAGMENT = `#access_token=${ACCESS}&refresh_token=r-1&token_type=bearer`;
const KEY = "famy.oauth.pendingSignIn";

/** redirectTo of the latest signInWithOAuth call. */
function lastRedirectTo(): string {
  return signInWithOAuth.mock.calls.at(-1)?.[0]?.options?.redirectTo as string;
}
/** What Supabase sends back: the redirect as it was, plus the session in the fragment. */
function callback(): string {
  return `${lastRedirectTo()}${FRAGMENT}`;
}
function storedNonce(): string | undefined {
  const raw = store.get(KEY);
  return raw ? (JSON.parse(raw) as { nonce?: string }).nonce : undefined;
}

beforeEach(() => {
  vi.resetModules();
  store.clear();
  linkListeners.length = 0;
  setSession.mockReset();
  setSession.mockResolvedValue({ data: {}, error: null });
  openAuthSessionAsync.mockReset();
  signInWithOAuth.mockReset();
  signInWithOAuth.mockImplementation(async ({ options }: { options: { redirectTo: string } }) => ({
    data: {
      url: `http://127.0.0.1:54321/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(options.redirectTo)}`,
    },
    error: null,
  }));
  getRandomBytes.mockReset();
  getRandomBytes.mockImplementation((n: number) => new Uint8Array(randomBytes(n)));
});

describe("signInWithMobileOAuthBrowser", () => {
  it("sends a fresh nonce in redirectTo and stores the same nonce before the browser opens", async () => {
    let flagWhenOpened: string | undefined;
    let returnUrl: string | undefined;
    openAuthSessionAsync.mockImplementation(async (_url: string, redirect: string) => {
      flagWhenOpened = store.get(KEY);
      returnUrl = redirect;
      return { type: "success", url: callback() };
    });
    const { signInWithMobileOAuthBrowser } = await import("../oauth");
    await signInWithMobileOAuthBrowser("google");
    const redirectTo = lastRedirectTo();
    expect(redirectTo).toMatch(/^famy:\/\/auth\/callback\?oauth_nonce=[0-9a-f]{64}$/);
    const nonce = redirectTo.split("=")[1];
    expect(flagWhenOpened && JSON.parse(flagWhenOpened)).toMatchObject({ nonce });
    // The auth session only finishes on a redirect that carries this attempt's nonce.
    expect(returnUrl).toBe(redirectTo);
    expect(getRandomBytes).toHaveBeenCalledWith(32);
    expect(setSession).toHaveBeenCalledTimes(1);
    expect(store.has(KEY)).toBe(false);
  });

  it("uses a new random nonce for every attempt, never Math.random", async () => {
    const mathRandom = vi.spyOn(Math, "random");
    openAuthSessionAsync.mockResolvedValue({ type: "dismiss" });
    const { signInWithMobileOAuthBrowser } = await import("../oauth");
    const nonces: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      await expect(signInWithMobileOAuthBrowser("google")).rejects.toThrow("OAUTH_FAILED");
      nonces.push(lastRedirectTo().split("=")[1]);
      // Only the latest attempt is pending.
      expect(storedNonce()).toBe(nonces.at(-1));
    }
    expect(new Set(nonces).size).toBe(5);
    for (const n of nonces) expect(n).toMatch(/^[0-9a-f]{64}$/);
    expect(getRandomBytes).toHaveBeenCalledTimes(5);
    expect(mathRandom).not.toHaveBeenCalled();
    mathRandom.mockRestore();
  });

  it("the nonce module hex-encodes 32 secure random bytes and refuses a short read", async () => {
    getRandomBytes.mockImplementationOnce(() => new Uint8Array([0, 1, 15, 16, 255, ...Array(27).fill(171)]));
    const { createOAuthNonce } = await import("../oauthNonce");
    expect(createOAuthNonce()).toBe(`00010f10ff${"ab".repeat(27)}`);
    getRandomBytes.mockImplementationOnce(() => new Uint8Array(8));
    expect(() => createOAuthNonce()).toThrow("OAUTH_NONCE_RANDOM_FAILED");
  });

  it("clears the flag when the person cancels", async () => {
    openAuthSessionAsync.mockResolvedValue({ type: "cancel" });
    const { signInWithMobileOAuthBrowser } = await import("../oauth");
    await expect(signInWithMobileOAuthBrowser("google")).rejects.toThrow("OAUTH_CANCELLED");
    expect(store.has(KEY)).toBe(false);
  });

  it("clears the flag when the redirect carries an OAuth error", async () => {
    openAuthSessionAsync.mockImplementation(async () => ({
      type: "success",
      url: `${lastRedirectTo()}&error=access_denied#error=access_denied&error_code=access_denied`,
    }));
    const { signInWithMobileOAuthBrowser } = await import("../oauth");
    await expect(signInWithMobileOAuthBrowser("google")).rejects.toMatchObject({
      messageKey: "oauth.deniedBody",
    });
    expect(store.has(KEY)).toBe(false);
    expect(setSession).not.toHaveBeenCalled();
  });

  it("the error redirect keeps the attempt's nonce in the query, as GoTrue's redirectErrors does", async () => {
    let returned = "";
    openAuthSessionAsync.mockImplementation(async () => {
      // GoTrue: u.RawQuery = (existing query + error params); u.Fragment = error params.
      const redirect = new URL(lastRedirectTo());
      redirect.searchParams.set("error", "server_error");
      redirect.searchParams.set("error_code", "unexpected_failure");
      redirect.searchParams.set("error_description", "Unable to exchange external code");
      redirect.hash = "error=server_error&error_code=unexpected_failure&sb=";
      returned = redirect.toString();
      return { type: "success", url: returned };
    });
    const { signInWithMobileOAuthBrowser } = await import("../oauth");
    await expect(signInWithMobileOAuthBrowser("google")).rejects.toMatchObject({
      messageKey: "oauth.failedBody",
    });
    expect(returned).toContain(`oauth_nonce=${lastRedirectTo().split("=")[1]}`);
    expect(store.has(KEY)).toBe(false);
    expect(setSession).not.toHaveBeenCalled();
  });

  it("an error callback from an earlier attempt, or with no nonce, keeps the newer attempt", async () => {
    openAuthSessionAsync.mockResolvedValue({ type: "dismiss" });
    const { signInWithMobileOAuthBrowser } = await import("../oauth");
    await expect(signInWithMobileOAuthBrowser("google")).rejects.toThrow("OAUTH_FAILED");
    const earlierError = `${lastRedirectTo()}&error=access_denied#error=access_denied&error_code=access_denied`;
    await expect(signInWithMobileOAuthBrowser("google")).rejects.toThrow("OAUTH_FAILED");
    const newer = storedNonce();
    const { completeOAuthSessionFromUrl } = await import("../oauthCallbackSession");
    await expect(completeOAuthSessionFromUrl(earlierError)).rejects.toMatchObject({
      messageKey: "oauth.deniedBody",
    });
    await expect(
      completeOAuthSessionFromUrl("famy://auth/callback#error=server_error&error_code=unexpected_failure"),
    ).rejects.toMatchObject({ messageKey: "oauth.failedBody" });
    expect(storedNonce()).toBe(newer);
    expect(setSession).not.toHaveBeenCalled();
    // The newer attempt's real redirect still signs the person in.
    await expect(completeOAuthSessionFromUrl(callback())).resolves.toBe("applied");
    expect(setSession).toHaveBeenCalledWith({ access_token: ACCESS, refresh_token: "r-1" });
    expect(store.has(KEY)).toBe(false);
  });

  it("keeps the flag on an Android dismiss, so the callback screen can still finish", async () => {
    openAuthSessionAsync.mockResolvedValue({ type: "dismiss" });
    const { signInWithMobileOAuthBrowser } = await import("../oauth");
    await expect(signInWithMobileOAuthBrowser("google")).rejects.toThrow("OAUTH_FAILED");
    expect(store.has(KEY)).toBe(true);
    const { completeOAuthSessionFromUrl } = await import("../oauthCallbackSession");
    await expect(completeOAuthSessionFromUrl(callback())).resolves.toBe("applied");
  });

  it("while pending, an unrelated callback with another or no nonce signs nobody in", async () => {
    openAuthSessionAsync.mockResolvedValue({ type: "dismiss" });
    const { signInWithMobileOAuthBrowser } = await import("../oauth");
    await expect(signInWithMobileOAuthBrowser("google")).rejects.toThrow("OAUTH_FAILED");
    const { completeOAuthSessionFromUrl } = await import("../oauthCallbackSession");
    const other = `#access_token=${OTHER_ACCESS}&refresh_token=r-2&token_type=bearer`;
    await expect(
      completeOAuthSessionFromUrl(`famy://auth/callback?oauth_nonce=${"0".repeat(64)}${other}`),
    ).rejects.toMatchObject({ messageKey: "oauth.notPendingBody" });
    await expect(completeOAuthSessionFromUrl(`famy://auth/callback${other}`)).rejects.toMatchObject({
      messageKey: "oauth.notPendingBody",
    });
    expect(setSession).not.toHaveBeenCalled();
    // The person's own redirect still works.
    await expect(completeOAuthSessionFromUrl(callback())).resolves.toBe("applied");
    expect(setSession).toHaveBeenCalledWith({ access_token: ACCESS, refresh_token: "r-1" });
  });

  it("a callback from an earlier attempt is refused once a new attempt started", async () => {
    openAuthSessionAsync.mockResolvedValue({ type: "dismiss" });
    const { signInWithMobileOAuthBrowser } = await import("../oauth");
    await expect(signInWithMobileOAuthBrowser("google")).rejects.toThrow("OAUTH_FAILED");
    const first = callback();
    await expect(signInWithMobileOAuthBrowser("google")).rejects.toThrow("OAUTH_FAILED");
    const { completeOAuthSessionFromUrl } = await import("../oauthCallbackSession");
    await expect(completeOAuthSessionFromUrl(first)).rejects.toMatchObject({
      messageKey: "oauth.notPendingBody",
    });
    expect(setSession).not.toHaveBeenCalled();
  });

  it("clears the captured callback link after success, and the screen's copy is not re-applied", async () => {
    const { installIncomingAuthUrlCapture, takeIncomingAuthUrl } = await import("../incomingAuthUrl");
    installIncomingAuthUrlCapture();
    let url = "";
    openAuthSessionAsync.mockImplementation(async () => {
      url = callback();
      for (const fn of linkListeners) fn({ url });
      return { type: "success", url };
    });
    const { signInWithMobileOAuthBrowser } = await import("../oauth");
    await signInWithMobileOAuthBrowser("google");
    expect(takeIncomingAuthUrl()).toBeNull();
    const { completeOAuthSessionFromUrl } = await import("../oauthCallbackSession");
    await expect(completeOAuthSessionFromUrl(url)).resolves.toBe("already_applied");
    expect(setSession).toHaveBeenCalledTimes(1);
  });

  it("lets the callback screen wait for the running sign-in", async () => {
    let finish!: (v: unknown) => void;
    openAuthSessionAsync.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    const { signInWithMobileOAuthBrowser } = await import("../oauth");
    const { waitForMobileOAuthBrowserSignIn } = await import("../oauthCallbackSession");
    const run = signInWithMobileOAuthBrowser("google");
    let waited = false;
    const wait = waitForMobileOAuthBrowserSignIn().then(() => {
      waited = true;
    });
    await vi.waitFor(() => expect(openAuthSessionAsync).toHaveBeenCalled());
    expect(waited).toBe(false);
    finish({ type: "success", url: callback() });
    await run;
    await wait;
    expect(waited).toBe(true);
  });
});
