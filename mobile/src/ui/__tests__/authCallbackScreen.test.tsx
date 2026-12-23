// @vitest-environment jsdom
/**
 * Launch blocker (audit of c3912dd): Google sign-in on the phone never finished, because the
 * callback screen passed the whole implicit-flow URL to exchangeCodeForSession. The screen must
 * hand the fragment tokens to setSession and continue to the customer home, and show the Arabic
 * error (by key) when the link carries an error. Native modules are mocked; the URL parsing and
 * completeOAuthSessionFromUrl are the real code.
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
  session: null as null | { user: { id: string } },
}));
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
vi.mock("expo-router", () => ({ router: { replace } }));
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
vi.mock("@/lib/afterLoginNavigation", () => ({ replaceAfterLoginNavigation: afterLogin }));
vi.mock("@/lib/session", () => ({
  resolveWorkspace: async () => ({ workspace: "customer" }),
  customerLandingPath: async () => "/home",
}));
vi.mock("@/ui/Button", () => ({ Button: () => null }));
vi.mock("@/ui/Text", () => ({ Text: host("span") }));
vi.mock("@/ui/theme", () => ({ colors: {}, space: {} }));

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
    state.session = null;
    setSession.mockImplementation(async () => {
      state.session = { user: { id: "customer-1" } };
      return { data: {}, error: null };
    });
  });
  afterEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = "";
  });

  it("stores the fragment tokens with setSession and opens the customer home", async () => {
    state.initialUrl =
      "famy://auth/callback#access_token=eyJ.a.b&expires_in=3600&refresh_token=r-1&token_type=bearer";
    const { el, unmount } = await renderScreen();
    expect(setSession).toHaveBeenCalledWith({ access_token: "eyJ.a.b", refresh_token: "r-1" });
    expect(exchangeCodeForSession).not.toHaveBeenCalled();
    expect(afterLogin).toHaveBeenCalledWith("customer", "/home");
    expect(el.querySelector('[data-testid="oauth-callback-failed"]')).toBeNull();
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
    setSession.mockResolvedValueOnce({ data: {}, error: new Error("invalid JWT") });
    state.initialUrl = "famy://auth/callback#access_token=bad&refresh_token=bad";
    const { el, unmount } = await renderScreen();
    expect(afterLogin).not.toHaveBeenCalled();
    expect(el.querySelector('[data-testid="oauth-callback-failed"]')?.textContent).toContain(
      "oauth.failedBody",
    );
    unmount();
  });
});
