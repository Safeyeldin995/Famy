// @vitest-environment jsdom
/**
 * Leaving the sign-in screens (PR #979 review): signed in but the profile could not be read,
 * two quick taps on email sign-in, and Android Back after Google sign-in. The screens are the
 * real ones and the stack is Expo Router's own StackRouter; native modules are mocked.
 */
import { createElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error Expo Router ships no types for this internal file.
import { StackRouter } from "expo-router/build/react-navigation/routers/StackRouter.js";

const auth = vi.hoisted(() => ({ session: null as null | { access_token: string } }));
const calls = vi.hoisted(() => ({
  signInWithEmail: vi.fn(),
  signInWithGoogle: vi.fn(),
  route: vi.fn(),
  workspace: vi.fn(),
  landing: vi.fn(),
}));
const SESSION = vi.hoisted(() => ({ access_token: "t", user: { id: "u1" } }));

/** The root stack, changed only by Expo Router's reducer. */
const nav = vi.hoisted(() => {
  type State = { index: number; routes: { key: string; name: string }[] } & Record<string, unknown>;
  const names = [
    "/",
    "/login",
    "/email-login",
    "/auth/callback",
    "/home",
    "/dashboard",
    "/oauth-setup",
    "/set-password",
    "/setup",
    "/pro-apply",
  ];
  let reduce: (action: object) => State = () => state;
  let state = {} as State;
  return {
    names,
    open(paths: string[]) {
      state = {
        type: "stack",
        key: "root",
        stale: false,
        index: paths.length - 1,
        routeKeySeq: 100,
        routeNames: names,
        routes: paths.map((name) => ({ key: name, name })),
      };
    },
    use(router: { getStateForAction: (s: State, a: object, o: object) => { state?: State } }) {
      const options = { routeNames: names, routeParamList: {}, routeGetIdList: {} };
      reduce = (action) =>
        (state = router.getStateForAction(state, action, options).state ?? state);
    },
    dispatch: (action: object) => reduce(action),
    screens: () => state.routes.map((r) => r.name),
  };
});
nav.use(StackRouter({}));

const redirected = vi.hoisted(() => ({ to: null as unknown }));
vi.mock("expo-router", () => ({
  Redirect: ({ href }: { href: unknown }) => ((redirected.to = href), null),
  useLocalSearchParams: () => ({}),
  router: {
    push: (name: string) => nav.dispatch({ type: "PUSH", payload: { name } }),
    replace: (name: string) => nav.dispatch({ type: "REPLACE", payload: { name } }),
    back: () => nav.dispatch({ type: "POP", payload: { count: 1 } }),
    dismissAll: () => nav.dispatch({ type: "POP_TO_TOP" }),
    canDismiss: () => nav.screens().length > 1,
    canGoBack: () => nav.screens().length > 1,
  },
}));

type Props = {
  children?: ReactNode;
  footer?: ReactNode;
  label?: string;
  testID?: string;
  disabled?: boolean;
  loading?: boolean;
  value?: string;
  onPress?: () => void;
  onChangeText?: (text: string) => void;
};
vi.mock("react-native", async () => {
  const { createElement: h } = await import("react");
  return {
    Platform: { OS: "android" },
    StyleSheet: { create: <T,>(s: T) => s },
    ActivityIndicator: () => null,
    View: ({ children }: Props) => h("div", null, children),
    Pressable: ({ children, testID, disabled, onPress }: Props) =>
      h(
        "button",
        { "data-testid": testID, disabled, onClick: onPress },
        typeof children === "function" ? null : children,
      ),
  };
});
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: Props) => createElement("main", null, children),
}));
vi.mock("react-i18next", () => {
  const t = (key: string) => key;
  return { useTranslation: () => ({ t, i18n: { language: "ar" } }) };
});
vi.mock("expo-image", () => ({ Image: () => null }));
vi.mock("expo-apple-authentication", () => ({}));
vi.mock("expo-constants", () => ({ default: { expoConfig: { extra: {} } } }));
vi.mock("expo", () => ({ reloadAppAsync: vi.fn() }));
vi.mock("expo-linking", () => ({
  getInitialURL: async () => null,
  addEventListener: () => ({ remove: () => {} }),
}));
vi.mock("lucide-react-native", () => ({ Languages: () => null }));
vi.mock("@/assets/images/famy-wordmark.png", () => ({ default: 1 }));
vi.mock("@/lib/legalLinks", () => ({ openLegalPage: vi.fn() }));
vi.mock("@/lib/i18n", () => ({ applyDirection: vi.fn(), saveLanguage: vi.fn() }));
vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      // A real session always names its user.
      getSession: async () => ({
        data: { session: auth.session && { user: { id: "u1" }, ...auth.session } },
      }),
      getUser: async () => ({ data: { user: auth.session ? { id: "u1" } : null } }),
      onAuthStateChange: (listener: (event: string, session: unknown) => void) => {
        authEvents.emit = listener;
        return { data: { subscription: { unsubscribe: () => {} } } };
      },
    },
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: setup.profile, error: null }) }),
      }),
    }),
  },
}));
vi.mock("@/lib/session", () => ({
  resolveWorkspace: calls.workspace,
  customerLandingPath: calls.landing,
  useSession: () => ({ session: SESSION, ready: true }),
}));
const store = vi.hoisted(() => new Map<string, string>());
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: async (k: string) => store.get(k) ?? null,
    setItem: async (k: string, v: string) => void store.set(k, v),
    removeItem: async (k: string) => void store.delete(k),
  },
}));
const setup = vi.hoisted(() => ({
  role: "customer",
  profile: { full_name: null as string | null },
}));
const authEvents = vi.hoisted(() => ({
  emit: (() => {}) as (event: string, session: unknown) => void,
}));
vi.mock("@/lib/auth/mobileOtpApi", () => ({
  fetchMobileSetPasswordContext: async () => ({
    ok: true,
    data: { ok: true, maskedPhone: "0100", purpose: "signup", role: setup.role },
  }),
  fetchMobileOtpContext: async () => ({ ok: true }),
}));
vi.mock("@/lib/auth/passwordSetup", () => ({
  completePasswordSetup: async () => ({ ok: true, purpose: "signup", role: setup.role }),
}));
vi.mock("@/lib/auth/mobileAuthCookies", () => ({ clearMobileAuthCookies: async () => {} }));
vi.mock("@/lib/analytics", () => ({ logFamyEvent: vi.fn() }));
vi.mock("@/lib/onboarding", () => ({ isOnboarded: async () => true }));
vi.mock("@/lib/signOutSafe", () => ({ signOutOrClearLocal: vi.fn() }));
const queryClient = vi.hoisted(() => ({ clear: () => {} }));
vi.mock("@tanstack/react-query", async (original) => ({
  ...(await original<object>()),
  useQueryClient: () => queryClient,
}));
vi.mock("@/lib/auth/phoneOtpFlow", () => ({}));
vi.mock("@/lib/auth/authDiagnostics", () => ({ logAuthFailure: vi.fn() }));
vi.mock("@/lib/auth/bannedAccountSession", () => ({
  consumePendingLoginNoticeKey: () => null,
  consumePendingLoginNoticeLiteral: () => null,
  isUserBannedAuthError: () => false,
}));
vi.mock("@/lib/auth/emailAuthEnabled", () => ({ mobileEmailAuthEnabled: () => true }));
vi.mock("@/lib/auth/mobileOAuthVisibility", () => ({
  mobileAppleSignInReadyFromExtra: () => false,
  showMobileOAuthProvider: ({ provider }: { provider: string }) => provider === "google",
}));
vi.mock("@/lib/auth/oauth", () => ({
  enabledMobileOAuthProviders: () => ["google"],
  showAppleSignInOnMobile: () => false,
  signInWithAppleNative: vi.fn(),
  signInWithMobileOAuthBrowser: calls.signInWithGoogle,
  resolvePostMobileOAuthRoute: calls.route,
}));
const completion = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/oauthCallbackSession", () => {
  let claimed = "";
  return {
    completeOAuthSessionFromUrl: completion,
    waitForMobileOAuthBrowserSignIn: async () => {},
    claimPostOAuthNavigation: (token: string) => claimed !== token && ((claimed = token), true),
  };
});
vi.mock("@/lib/auth/incomingAuthUrl", () => ({
  takeIncomingAuthUrl: () => "famy://auth/callback",
}));
vi.mock("@/lib/auth/customerEmailAuth", () => ({
  signInCustomerWithEmailMobile: calls.signInWithEmail,
  customerEmailAuthErrorKey: (error: string) => error,
}));
vi.mock("@/ui/auth/AuthFields", () => {
  const input = ({ value, onChangeText }: Props) =>
    createElement("input", {
      value,
      onChange: (e: { target: { value: string } }) => onChangeText?.(e.target.value),
    });
  return {
    AuthLabeledField: ({ children }: Props) => createElement("label", null, children),
    AuthTextField: input,
    AuthPasswordField: input,
    AuthPhoneField: input,
  };
});
vi.mock("@/ui/auth/OAuthBrandMarks", () => ({
  AppleMark: () => null,
  EmailMark: () => null,
  FacebookMark: () => null,
  GoogleMark: () => null,
}));
vi.mock("@/ui/Button", () => ({
  Button: ({ label, onPress, disabled, loading }: Props) =>
    createElement("button", { disabled: disabled || loading, onClick: onPress }, label),
}));
vi.mock("@/ui/Text", () => ({
  Text: ({ children }: Props) => createElement("span", null, children),
}));
vi.mock("@/ui/KeyboardFormScreen", () => ({
  KeyboardFormScreen: ({ children, footer }: Props) => createElement("div", null, children, footer),
}));
vi.mock("@/ui/ErrorBanner", () => ({
  ErrorBanner: ({ children }: Props) => createElement("p", { role: "alert" }, children),
}));
vi.mock("@/ui/theme", () => ({ colors: {}, space: {}, radius: {} }));

const { SessionProvider } = await vi.importActual<typeof import("@/lib/session")>("@/lib/session");

let token = 0;
const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
const unmounts: (() => void)[] = [];
async function show(Screen: () => ReactNode) {
  const el = document.createElement("div");
  document.body.appendChild(el);
  const root = createRoot(el);
  unmounts.push(() => root.unmount());
  await act(async () => root.render(createElement(Screen)));
  await flush();
  return el;
}
const press = (button: Element | null | undefined) =>
  act(async () => {
    (button as HTMLButtonElement).click();
  });
async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const byLabel = (el: Element, label: string) =>
  [...el.querySelectorAll("button")].find((b) => b.textContent === label);
const failedRead = () => Promise.reject({ message: "Network request failed", code: "" });

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  auth.session = null;
  Object.values(calls).forEach((fn) => fn.mockReset());
  const signIn = async () => {
    auth.session = { access_token: `t${++token}` };
    return { ok: true };
  };
  calls.signInWithEmail.mockImplementation(signIn);
  calls.signInWithGoogle.mockImplementation(signIn);
  completion.mockReset();
  completion.mockImplementation(async () => (await signIn(), "applied"));
  calls.route.mockResolvedValue({ kind: "in_app", path: "/home" });
  calls.workspace.mockResolvedValue({ workspace: "customer" });
  calls.landing.mockResolvedValue("/home");
  store.clear();
  redirected.to = null;
});
afterEach(async () => {
  await act(async () => unmounts.splice(0).forEach((unmount) => unmount()));
  document.body.innerHTML = "";
});

describe("signed in, but the profile or role could not be read", () => {
  it("the callback screen opens the start screen, not 'could not sign you in'", async () => {
    const { default: Callback } = await import("../../app/auth/callback");
    nav.open(["/login", "/auth/callback"]);
    calls.route.mockImplementation(failedRead);
    const el = await show(Callback);
    expect(el.textContent).not.toContain("oauth.failedTitle");
    expect(nav.screens()).toEqual(["/"]);
  });

  it("login opens the start screen after Google", async () => {
    const { default: Login } = await import("../../app/login");
    nav.open(["/login"]);
    calls.route.mockImplementation(failedRead);
    const el = await show(Login);
    await press(el.querySelector('[data-testid="auth-google"]'));
    await flush();
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(nav.screens()).toEqual(["/"]);
  });

  it("email login opens the start screen", async () => {
    const el = await openEmailLogin();
    calls.route.mockImplementation(failedRead);
    await press(byLabel(el, "auth.signIn"));
    await flush();
    expect(nav.screens()).toEqual(["/"]);
  });

  it("a Google sign-in that failed keeps login and its message", async () => {
    const { default: Login } = await import("../../app/login");
    nav.open(["/login"]);
    calls.signInWithGoogle.mockRejectedValue(new Error("OAUTH_FAILED"));
    const el = await show(Login);
    await press(el.querySelector('[data-testid="auth-google"]'));
    await flush();
    expect(el.querySelector('[role="alert"]')?.textContent).toBe("oauth.failedBody");
    expect(nav.screens()).toEqual(["/login"]);
  });
});

async function openEmailLogin() {
  const { default: EmailLogin } = await import("../../app/email-login");
  nav.open(["/login", "/email-login"]);
  const el = await show(EmailLogin);
  const [email, password] = el.querySelectorAll("input");
  await type(email, "mona@example.com");
  await type(password, "secret-1");
  return el;
}

it("email login stays busy until the next screen is chosen, so a second tap does nothing", async () => {
  const el = await openEmailLogin();
  let choose: (route: unknown) => void = () => {};
  calls.route.mockImplementation(() => new Promise((resolve) => (choose = resolve)));
  await press(byLabel(el, "auth.signIn"));
  await flush();
  expect((byLabel(el, "auth.signIn") as HTMLButtonElement).disabled).toBe(true);
  await press(byLabel(el, "auth.signIn"));
  await flush();
  expect(calls.signInWithEmail).toHaveBeenCalledTimes(1);
  await act(async () => choose({ kind: "in_app", path: "/home" }));
  await flush();
  expect(nav.screens()).toEqual(["/home"]);
});

describe("Android Back after Google sign-in: login is not left underneath", () => {
  const people = [
    ["a new customer", { kind: "setup" }, "customer", "/oauth-setup"],
    ["a customer", { kind: "in_app", path: "/home" }, "customer", "/home"],
    ["a provider", { kind: "in_app", path: "/dashboard" }, "provider", "/dashboard"],
  ] as const;

  it.each(people)(
    "%s, when the callback screen moves on",
    async (_who, route, workspace, screen) => {
      const { default: Callback } = await import("../../app/auth/callback");
      nav.open(["/login"]);
      // How Expo Router opens the famy://auth/callback link.
      nav.dispatch({ type: "NAVIGATE", payload: { name: "/auth/callback" } });
      calls.route.mockResolvedValue(route);
      calls.workspace.mockResolvedValue({ workspace });
      await show(Callback);
      expect(nav.screens()).toEqual([screen]);
    },
  );

  it.each(people)(
    "%s, when login moves on under the callback screen",
    async (_who, route, workspace, screen) => {
      const { default: Login } = await import("../../app/login");
      nav.open(["/login"]);
      calls.route.mockResolvedValue(route);
      calls.workspace.mockResolvedValue({ workspace });
      const el = await show(Login);
      calls.signInWithGoogle.mockImplementation(async () => {
        auth.session = { access_token: `t${++token}` };
        nav.dispatch({ type: "NAVIGATE", payload: { name: "/auth/callback" } });
      });
      await press(el.querySelector('[data-testid="auth-google"]'));
      await flush();
      expect(nav.screens()).toEqual([screen]);
    },
  );
});

describe("Android Back after phone sign-up: login is not left underneath", () => {
  it.each([
    ["a customer without a name", "customer", null, "/setup"],
    ["a customer with a name", "customer", "Mona", "/home"],
    ["a provider", "provider", null, "/pro-apply"],
  ])("%s", async (_who, role, fullName, screen) => {
    const { default: SetPassword } = await import("../../app/set-password");
    setup.role = role;
    setup.profile = { full_name: fullName };
    auth.session = { access_token: "otp" };
    nav.open(["/login", "/set-password"]);
    const el = await show(SetPassword);
    for (const input of el.querySelectorAll("input")) await type(input, "Secret-pass-123");
    await press(byLabel(el, "common.save"));
    await flush();
    expect(nav.screens()).toEqual([screen]);
  });
});

describe("a notification link saved while signed out", () => {
  const KEY = "famy.mobilePush.pendingDeepLink";
  const LINK = "/booking/11111111-1111-4111-8111-111111111111";

  it("is dropped when the person signs out, so the next account never opens it", async () => {
    auth.session = SESSION as never;
    await show(() => createElement(SessionProvider, null, null));
    store.set(KEY, LINK);
    await act(async () => authEvents.emit("SIGNED_OUT", null));
    await flush();
    expect(store.has(KEY)).toBe(false);
  });

  it("survives a sign-out event when nobody was signed in: it waits for the coming sign-in", async () => {
    await show(() => createElement(SessionProvider, null, null));
    store.set(KEY, LINK);
    await act(async () => authEvents.emit("SIGNED_OUT", null));
    await flush();
    expect(store.get(KEY)).toBe(LINK);
  });

  it("opens from the start screen once the role is read, and only once", async () => {
    const { default: Index } = await import("../../app/index");
    store.set(KEY, LINK);
    await show(Index);
    expect(JSON.stringify(redirected.to)).toContain("11111111-1111-4111-8111-111111111111");
    expect(store.has(KEY)).toBe(false);
  });

  it("does not skip the setup of an unfinished account, and does not open later", async () => {
    const { default: Index } = await import("../../app/index");
    calls.landing.mockResolvedValue("/oauth-setup");
    store.set(KEY, LINK);
    await show(Index);
    expect(redirected.to).toBe("/oauth-setup");
    expect(store.has(KEY)).toBe(false);
  });

  it("is dropped when sign-in goes to setup, not kept for a later start", async () => {
    const { default: Login } = await import("../../app/login");
    nav.open(["/login"]);
    calls.route.mockResolvedValue({ kind: "setup" });
    store.set(KEY, LINK);
    const el = await show(Login);
    await press(el.querySelector('[data-testid="auth-google"]'));
    await flush();
    expect(nav.screens()).toEqual(["/oauth-setup"]);
    expect(store.has(KEY)).toBe(false);
  });
});
