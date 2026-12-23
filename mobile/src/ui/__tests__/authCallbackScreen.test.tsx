// @vitest-environment jsdom
/**
 * Launch blocker (audit of c3912dd): Google sign-in on the phone never finished, because the
 * callback screen passed the whole implicit-flow URL to exchangeCodeForSession. The screen must
 * hand the fragment tokens to setSession and continue to the customer home, and show the Arabic
 * error (by key) when the link carries an error. Native modules are mocked; the URL parsing,
 * the pending sign-in flag and completeOAuthSessionFromUrl are the real code.
 *
 * PR #979 review: a link is applied only while a sign-in started on this phone is pending and
 * the link carries that sign-in's nonce (login CSRF), an error link ends the sign-in only when
 * it carries that nonce, and when
 * oauth.ts already handled the same redirect the screen neither applies it again nor shows an
 * error, and exactly one screen navigates.
 */
import { createElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const host =
  (tag: string) =>
  ({ children, testID }: { children?: ReactNode; testID?: string }) =>
    createElement(tag, testID ? { "data-testid": testID } : null, children);

const state = vi.hoisted(() => ({
  initialUrl: null as string | null,
  session: null as null | { user: { id: string }; access_token: string },
  workspace: "customer" as string,
}));
const store = vi.hoisted(() => new Map<string, string>());
const setSession = vi.hoisted(() => vi.fn());
const exchangeCodeForSession = vi.hoisted(() => vi.fn());
const replace = vi.hoisted(() => vi.fn());
const afterLogin = vi.hoisted(() => vi.fn());

vi.mock("react-native", () => ({
  View: host("div"),
  ActivityIndicator: () => null,
  StyleSheet: { create: <T,>(s: T) => s },
}));
vi.mock("react-native-safe-area-context", () => ({ SafeAreaView: host("main") }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: "ar" } }),
}));
vi.mock("expo-router", () => ({ router: { replace, back: vi.fn(), canGoBack: () => false } }));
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
vi.mock("expo-linking", () => ({
  getInitialURL: async () => state.initialUrl,
  addEventListener: () => ({ remove: () => {} }),
}));
vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      setSession,
      exchangeCodeForSession,
      getSession: async () => ({ data: { session: state.session } }),
      getUser: async () => ({ data: { user: state.session?.user ?? null } }),
    },
  },
}));
vi.mock("@/lib/auth/oauth", () => ({
  resolvePostMobileOAuthRoute: async () => ({ kind: "in_app", path: "/home" }),
}));
vi.mock("@/lib/afterLoginNavigation", () => ({
  replaceAfterLoginNavigation: afterLogin,
  leaveSignIn: replace,
  openStartIfSignedIn: async () => false,
}));
vi.mock("@/lib/session", () => ({
  resolveWorkspace: async () => ({ workspace: state.workspace }),
  customerLandingPath: async () => "/home",
}));
vi.mock("@/ui/Button", () => ({ Button: () => null }));
vi.mock("@/ui/Text", () => ({ Text: host("span") }));
vi.mock("@/ui/theme", () => ({ colors: {}, space: {} }));

const KEY = "famy.oauth.pendingSignIn";
const NONCE = "c0ffee".repeat(10) + "abcd";
const markPending = () =>
  store.set(KEY, JSON.stringify({ expiresAt: Date.now() + 10 * 60 * 1000, nonce: NONCE }));
/** The redirect oauth.ts asked for, as Supabase sends it back. */
const CB = `famy://auth/callback?oauth_nonce=${NONCE}`;

async function renderScreen() {
  const { default: AuthCallbackScreen } = await import("../../app/auth/callback");
  const el = document.createElement("div");
  document.body.appendChild(el);
  const root = createRoot(el);
  await act(async () => {
    root.render(createElement(AuthCallbackScreen));
  });
  // The screen awaits several promises; let them settle.
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50));
  });
  return { el, unmount: () => root.unmount() };
}

describe("auth callback screen (implicit flow)", () => {
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.resetModules();
    store.clear();
    state.session = null;
    state.workspace = "customer";
    setSession.mockImplementation(async ({ access_token }: { access_token: string }) => {
      state.session = { user: { id: "customer-1" }, access_token };
      return { data: {}, error: null };
    });
  });
  afterEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = "";
  });

  it("stores the fragment tokens with setSession and opens the customer home", async () => {
    markPending();
    state.initialUrl =
      `${CB}#access_token=eyJ.a.b&expires_in=3600&refresh_token=r-1&token_type=bearer`;
    const { el, unmount } = await renderScreen();
    expect(setSession).toHaveBeenCalledWith({ access_token: "eyJ.a.b", refresh_token: "r-1" });
    expect(exchangeCodeForSession).not.toHaveBeenCalled();
    expect(afterLogin).toHaveBeenCalledWith("customer", "/home");
    expect(afterLogin).toHaveBeenCalledTimes(1);
    expect(el.querySelector('[data-testid="oauth-callback-failed"]')).toBeNull();
    expect(store.has(KEY)).toBe(false);
    unmount();
  });

  it("shows the cancelled message for an access_denied error and never sets a session", async () => {
    state.initialUrl =
      "famy://auth/callback#error=access_denied&error_code=access_denied&error_description=denied";
    const { el, unmount } = await renderScreen();
    expect(setSession).not.toHaveBeenCalled();
    expect(afterLogin).not.toHaveBeenCalled();
    const failed = el.querySelector('[data-testid="oauth-callback-failed"]');
    expect(failed?.textContent).toContain("oauth.deniedBody");
    unmount();
  });

  it("fails cleanly when Supabase refuses the tokens", async () => {
    markPending();
    setSession.mockResolvedValueOnce({ data: {}, error: new Error("invalid JWT") });
    state.initialUrl = `${CB}#access_token=bad&refresh_token=bad`;
    const { el, unmount } = await renderScreen();
    expect(afterLogin).not.toHaveBeenCalled();
    expect(el.querySelector('[data-testid="oauth-callback-failed"]')?.textContent).toContain(
      "oauth.failedBody",
    );
    unmount();
  });

  it("with no sign-in pending, shows the neutral error and signs nobody in", async () => {
    state.initialUrl = "famy://auth/callback#access_token=eyJ.attacker.x&refresh_token=r-9";
    const { el, unmount } = await renderScreen();
    expect(setSession).not.toHaveBeenCalled();
    expect(afterLogin).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    expect(el.querySelector('[data-testid="oauth-callback-failed"]')?.textContent).toContain(
      "oauth.notPendingBody",
    );
    unmount();
  });

  it("with no sign-in pending, never replaces the existing session", async () => {
    state.session = { user: { id: "customer-1" }, access_token: "eyJ.customer.x" };
    state.initialUrl = "famy://auth/callback#access_token=eyJ.attacker.x&refresh_token=r-9";
    const { el, unmount } = await renderScreen();
    expect(setSession).not.toHaveBeenCalled();
    expect(state.session.access_token).toBe("eyJ.customer.x");
    expect(el.querySelector('[data-testid="oauth-callback-failed"]')?.textContent).toContain(
      "oauth.notPendingBody",
    );
    unmount();
  });

  it("while a sign-in is pending, a link with another nonce shows the neutral error and keeps the session", async () => {
    markPending();
    state.session = { user: { id: "customer-1" }, access_token: "eyJ.customer.x" };
    state.initialUrl = `famy://auth/callback?oauth_nonce=${"0".repeat(64)}#access_token=eyJ.attacker.x&refresh_token=r-9`;
    const { el, unmount } = await renderScreen();
    expect(setSession).not.toHaveBeenCalled();
    expect(state.session.access_token).toBe("eyJ.customer.x");
    expect(afterLogin).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    expect(el.querySelector('[data-testid="oauth-callback-failed"]')?.textContent).toContain(
      "oauth.notPendingBody",
    );
    // The person's own sign-in is still pending.
    expect(store.has(KEY)).toBe(true);
    unmount();
  });

  it("while a sign-in is pending, a link with no nonce shows the neutral error", async () => {
    markPending();
    state.initialUrl = "famy://auth/callback#access_token=eyJ.attacker.x&refresh_token=r-9";
    const { el, unmount } = await renderScreen();
    expect(setSession).not.toHaveBeenCalled();
    expect(el.querySelector('[data-testid="oauth-callback-failed"]')?.textContent).toContain(
      "oauth.notPendingBody",
    );
    unmount();
  });

  it("an error link with the matching nonce ends the pending sign-in", async () => {
    markPending();
    state.initialUrl = `${CB}#error=access_denied&error_code=access_denied`;
    const { el, unmount } = await renderScreen();
    expect(store.has(KEY)).toBe(false);
    expect(setSession).not.toHaveBeenCalled();
    expect(el.querySelector('[data-testid="oauth-callback-failed"]')?.textContent).toContain(
      "oauth.deniedBody",
    );
    unmount();
  });

  it("an error link from an earlier attempt shows its message but keeps the pending sign-in", async () => {
    markPending();
    state.initialUrl = `famy://auth/callback?oauth_nonce=${"0".repeat(64)}#error=access_denied&error_code=access_denied`;
    const first = await renderScreen();
    expect(store.has(KEY)).toBe(true);
    expect(setSession).not.toHaveBeenCalled();
    expect(first.el.querySelector('[data-testid="oauth-callback-failed"]')?.textContent).toContain(
      "oauth.deniedBody",
    );
    first.unmount();
    document.body.innerHTML = "";
    // The person's own redirect arrives next and still signs them in.
    state.initialUrl = `${CB}#access_token=eyJ.a.b&refresh_token=r-1`;
    const second = await renderScreen();
    expect(setSession).toHaveBeenCalledWith({ access_token: "eyJ.a.b", refresh_token: "r-1" });
    expect(afterLogin).toHaveBeenCalledWith("customer", "/home");
    expect(second.el.querySelector('[data-testid="oauth-callback-failed"]')).toBeNull();
    expect(store.has(KEY)).toBe(false);
    second.unmount();
  });

  it("an error link with no nonce shows its message but keeps the pending sign-in", async () => {
    markPending();
    state.initialUrl = "famy://auth/callback#error=access_denied&error_code=access_denied";
    const { el, unmount } = await renderScreen();
    expect(store.has(KEY)).toBe(true);
    expect(setSession).not.toHaveBeenCalled();
    expect(el.querySelector('[data-testid="oauth-callback-failed"]')?.textContent).toContain(
      "oauth.deniedBody",
    );
    unmount();
  });

  it("when oauth.ts already applied the same redirect, navigates once without a second setSession", async () => {
    const url = `${CB}#access_token=eyJ.a.b&refresh_token=r-1`;
    markPending();
    const { completeOAuthSessionFromUrl } = await import("@/lib/auth/oauthCallbackSession");
    await expect(completeOAuthSessionFromUrl(url)).resolves.toBe("applied");
    state.initialUrl = url;
    const { el, unmount } = await renderScreen();
    expect(setSession).toHaveBeenCalledTimes(1);
    expect(el.querySelector('[data-testid="oauth-callback-failed"]')).toBeNull();
    expect(afterLogin).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("when login.tsx is already moving on for this sign-in, the screen does not navigate", async () => {
    const url = `${CB}#access_token=eyJ.a.b&refresh_token=r-1`;
    markPending();
    const { claimPostOAuthNavigation, completeOAuthSessionFromUrl } = await import(
      "@/lib/auth/oauthCallbackSession"
    );
    await completeOAuthSessionFromUrl(url);
    expect(claimPostOAuthNavigation("eyJ.a.b")).toBe(true);
    state.initialUrl = url;
    const { el, unmount } = await renderScreen();
    expect(afterLogin).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    expect(el.querySelector('[data-testid="oauth-callback-failed"]')).toBeNull();
    unmount();
  });

  it("sends an admin account to the web workspace, as login does", async () => {
    markPending();
    state.workspace = "admin";
    state.initialUrl = `${CB}#access_token=eyJ.admin.x&refresh_token=r-1`;
    const { unmount } = await renderScreen();
    expect(replace).toHaveBeenCalledWith("/workspace-on-web");
    expect(afterLogin).not.toHaveBeenCalled();
    unmount();
  });

  it("does not navigate after the screen has closed", async () => {
    markPending();
    state.initialUrl = `${CB}#access_token=eyJ.a.b&refresh_token=r-1`;
    let release!: () => void;
    setSession.mockImplementationOnce(
      ({ access_token }: { access_token: string }) =>
        new Promise((resolve) => {
          release = () => {
            state.session = { user: { id: "customer-1" }, access_token };
            resolve({ data: {}, error: null });
          };
        }),
    );
    const { default: AuthCallbackScreen } = await import("../../app/auth/callback");
    const el = document.createElement("div");
    document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => {
      root.render(createElement(AuthCallbackScreen));
    });
    await vi.waitFor(() => expect(setSession).toHaveBeenCalled());
    root.unmount();
    release();
    await new Promise((r) => setTimeout(r, 50));
    expect(afterLogin).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });
});
