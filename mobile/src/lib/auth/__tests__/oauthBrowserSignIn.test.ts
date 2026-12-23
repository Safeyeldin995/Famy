/**
 * signInWithMobileOAuthBrowser (PR #979 review): the pending sign-in flag is stored before the
 * browser opens, a "cancel" clears it, an Android "dismiss" keeps it for the callback screen,
 * and a successful redirect applies the tokens once and clears the captured callback link.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => new Map<string, string>());
const setSession = vi.hoisted(() => vi.fn());
const openAuthSessionAsync = vi.hoisted(() => vi.fn());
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
  appConfig: { webOrigin: "http://localhost" },
  supabase: {
    auth: {
      setSession,
      exchangeCodeForSession: vi.fn(),
      signInWithOAuth: async () => ({
        data: { url: "http://127.0.0.1:54321/auth/v1/authorize?provider=google" },
        error: null,
      }),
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
vi.mock("expo-crypto", () => ({}));
vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("../appleTokenCapture", () => ({ startAppleAuthorizationCodeCapture: () => {} }));

const ACCESS = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJjdXN0b21lciJ9.c2lnLTE";
const CALLBACK = `famy://auth/callback#access_token=${ACCESS}&refresh_token=r-1&token_type=bearer`;
const KEY = "famy.oauth.pendingSignIn";

beforeEach(() => {
  vi.resetModules();
  store.clear();
  linkListeners.length = 0;
  setSession.mockReset();
  setSession.mockResolvedValue({ data: {}, error: null });
  openAuthSessionAsync.mockReset();
});

describe("signInWithMobileOAuthBrowser", () => {
  it("stores the pending flag before the browser opens", async () => {
    let flagWhenOpened: string | undefined;
    openAuthSessionAsync.mockImplementation(async () => {
      flagWhenOpened = store.get(KEY);
      return { type: "success", url: CALLBACK };
    });
    const { signInWithMobileOAuthBrowser } = await import("../oauth");
    await signInWithMobileOAuthBrowser("google");
    expect(flagWhenOpened).toBeTruthy();
    expect(setSession).toHaveBeenCalledTimes(1);
    expect(store.has(KEY)).toBe(false);
  });

  it("clears the flag when the person cancels", async () => {
    openAuthSessionAsync.mockResolvedValue({ type: "cancel" });
    const { signInWithMobileOAuthBrowser } = await import("../oauth");
    await expect(signInWithMobileOAuthBrowser("google")).rejects.toThrow("OAUTH_CANCELLED");
    expect(store.has(KEY)).toBe(false);
  });

  it("keeps the flag on an Android dismiss, so the callback screen can still finish", async () => {
    openAuthSessionAsync.mockResolvedValue({ type: "dismiss" });
    const { signInWithMobileOAuthBrowser } = await import("../oauth");
    await expect(signInWithMobileOAuthBrowser("google")).rejects.toThrow("OAUTH_FAILED");
    expect(store.has(KEY)).toBe(true);
    const { completeOAuthSessionFromUrl } = await import("../oauthCallbackSession");
    await expect(completeOAuthSessionFromUrl(CALLBACK)).resolves.toBe("applied");
  });

  it("clears the captured callback link after success, and the screen's copy is not re-applied", async () => {
    const { installIncomingAuthUrlCapture, takeIncomingAuthUrl } = await import("../incomingAuthUrl");
    installIncomingAuthUrlCapture();
    openAuthSessionAsync.mockImplementation(async () => {
      for (const fn of linkListeners) fn({ url: CALLBACK });
      return { type: "success", url: CALLBACK };
    });
    const { signInWithMobileOAuthBrowser } = await import("../oauth");
    await signInWithMobileOAuthBrowser("google");
    expect(takeIncomingAuthUrl()).toBeNull();
    const { completeOAuthSessionFromUrl } = await import("../oauthCallbackSession");
    await expect(completeOAuthSessionFromUrl(CALLBACK)).resolves.toBe("already_applied");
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
    finish({ type: "success", url: CALLBACK });
    await run;
    await wait;
    expect(waited).toBe(true);
  });
});
