// @vitest-environment jsdom
/**
 * PushBridge, the whole phone side of push: when the permission question is asked, when the
 * phone is registered, and what a tapped notification opens. The bridge is the real one; the
 * phone (expo-notifications, expo-device) and Supabase are mocked with the answers their
 * native code gives.
 */
import { createElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TOKEN = "ExponentPushToken[fixture-token-0001]";
const SESSION = { access_token: "t", user: { id: "u1" } };

const phone = vi.hoisted(() => ({
  isDevice: true,
  permission: { status: "granted", canAskAgain: true },
  afterRequest: { status: "granted", canAskAgain: true },
  requestError: null as Error | null,
  /** NotificationsEmitter.kt keeps the last tap until clearLastNotificationResponse. */
  lastTap: null as unknown,
  onTap: new Set<(response: unknown) => void>(),
  calls: [] as string[],
}));
const app = vi.hoisted(() => ({
  session: null as unknown,
  ready: true,
  path: "/home",
  workspace: "customer",
  /** useMyProvider: undefined while the gate loads. */
  provider: undefined as { onboarding_status: string } | undefined,
  storage: new Map<string, string>(),
  rpc: [] as unknown[][],
  opened: [] as unknown[],
  reported: [] as unknown[],
  /** The store's rating question (Apple or Google draws it over the app). */
  rated: 0,
}));

vi.mock("react-native", async () => {
  const { createElement: h } = await import("react");
  type P = { children?: ReactNode; testID?: string; onPress?: () => void };
  return {
    Platform: { OS: "android" },
    AppState: { addEventListener: () => ({ remove: () => {} }) },
    StyleSheet: { create: <T,>(s: T) => s },
    Modal: ({ children }: P) => h("dialog", { open: true }, children),
    View: ({ children }: P) => h("div", null, children),
    ActivityIndicator: () => null,
    Pressable: ({ children, testID, onPress }: P) =>
      h("button", { "data-testid": testID, onClick: onPress }, children),
  };
});
vi.mock("expo-device", () => ({
  get isDevice() {
    return phone.isDevice;
  },
}));
vi.mock("expo-constants", () => ({
  default: { expoConfig: { extra: { eas: { projectId: "p1" } } } },
}));
vi.mock("expo-notifications", () => ({
  AndroidImportance: { DEFAULT: 5 },
  setNotificationHandler: () => {},
  setNotificationChannelAsync: async () => void phone.calls.push("channel"),
  getPermissionsAsync: async () => phone.permission,
  requestPermissionsAsync: async () => {
    phone.calls.push("request");
    if (phone.requestError) throw phone.requestError;
    phone.permission = phone.afterRequest;
    return phone.permission;
  },
  getExpoPushTokenAsync: async () => ({ data: TOKEN }),
  addNotificationReceivedListener: () => ({ remove: () => {} }),
  addNotificationResponseReceivedListener: (listener: (response: unknown) => void) => {
    phone.onTap.add(listener);
    return { remove: () => phone.onTap.delete(listener) };
  },
  getLastNotificationResponseAsync: async () => phone.lastTap,
  clearLastNotificationResponse: () => void (phone.lastTap = null),
}));
vi.mock("expo-router", () => ({
  router: { push: (target: unknown) => void app.opened.push(target) },
  usePathname: () => app.path,
  Redirect: () => null,
}));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("@tanstack/react-query", () => {
  const client = { invalidateQueries: async () => {} };
  return { useQueryClient: () => client };
});
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: async (key: string) => app.storage.get(key) ?? null,
    setItem: async (key: string, value: string) => void app.storage.set(key, value),
    removeItem: async (key: string) => void app.storage.delete(key),
  },
}));
vi.mock("expo-store-review", () => ({
  hasAction: async () => true,
  isAvailableAsync: async () => true,
  requestReview: async () => void app.rated++,
}));
vi.mock("@/lib/supabase", () => ({
  supabase: {
    // The rating question counts the finished bookings.
    from: () => {
      const query = { select: () => query, eq: () => query, count: 2, error: null };
      return query;
    },
    rpc: async (name: string, args: unknown) => {
      app.rpc.push([name, args]);
      return { error: null };
    },
  },
}));
vi.mock("@/lib/session", () => ({
  useSession: () => ({ session: app.session, ready: app.ready }),
  resolveWorkspace: async () => ({ workspace: app.workspace }),
  // storeReviewAfterSignIn.test.tsx covers it; here only the notifications question counts.
  signedInThisStart: () => false,
}));
vi.mock("@/lib/sentry", () => ({
  captureMobileSentryException: (error: unknown) => void app.reported.push(error),
}));
vi.mock("@/lib/provider/queries", () => ({
  useMyProvider: () => ({
    data: app.provider,
    isLoading: !app.provider,
    isPending: !app.provider,
    isSuccess: !!app.provider,
  }),
}));
vi.mock("@/ui/Page", () => ({ QueryState: () => null }));
vi.mock("@/ui/theme", () => ({ colors: {}, radius: {}, space: {} }));
vi.mock("@/ui/Text", () => ({
  Text: ({ children }: { children?: ReactNode }) => createElement("p", null, children),
}));
vi.mock("@/ui/Button", () => ({
  Button: ({ testID, onPress }: { testID?: string; onPress?: () => void }) =>
    createElement("button", { "data-testid": testID, onClick: onPress }),
}));

import { PushBridge, openCustomerPushExplanationPrompt } from "@/lib/push";
import { consumePendingPushDeepLink } from "@/lib/pendingPushDeepLink";
import { PushHome } from "@/lib/pushHome";
import { ProviderGate } from "@/ui/provider/ProviderGate";

const unmounts: (() => void)[] = [];
const flush = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));

/** The tab layouts: the provider one is behind the real ProviderGate. */
function Screens() {
  const tabs = ["/home", "/dashboard"].includes(app.path) ? createElement(PushHome) : null;
  return app.workspace === "provider"
    ? createElement(ProviderGate, null, tabs)
    : createElement("div", null, tabs);
}

async function mount() {
  const el = document.createElement("div");
  const root = createRoot(el);
  const render = async () => {
    await act(async () =>
      root.render(createElement("div", null, createElement(PushBridge), createElement(Screens))),
    );
    await flush();
  };
  unmounts.push(() => root.unmount());
  await render();
  return { el, render, unmount: () => act(async () => root.unmount()) };
}
const asked = (el: Element) => el.querySelector("dialog") !== null;
const press = async (el: Element, id: string) => {
  await act(async () => (el.querySelector(`[data-testid="${id}"]`) as HTMLButtonElement).click());
  await flush();
};
const tapOn = (deepLink: string, recipient?: string) => ({
  notification: { request: { content: { data: { deepLink, recipient } } } },
});
/** What the native emitter does with a tap while the app runs. */
const tapNow = async (deepLink: string, recipient?: string) => {
  phone.lastTap = tapOn(deepLink, recipient);
  await act(async () => phone.onTap.forEach((listener) => listener(phone.lastTap)));
  await flush();
};
const registered = () => app.rpc.filter(([name]) => name === "register_device_push_token");

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Object.assign(phone, {
    isDevice: true,
    permission: { status: "granted", canAskAgain: true },
    afterRequest: { status: "granted", canAskAgain: true },
    requestError: null,
    lastTap: null,
    calls: [],
  });
  phone.onTap.clear();
  Object.assign(app, {
    session: SESSION,
    ready: true,
    path: "/home",
    workspace: "customer",
    provider: undefined,
    rpc: [],
    opened: [],
    reported: [],
    rated: 0,
  });
  app.storage.clear();
});
afterEach(async () => {
  await act(async () => unmounts.splice(0).forEach((unmount) => unmount()));
  vi.unstubAllEnvs();
});

describe("asking for the notification permission", () => {
  // NotificationPermissionsModule.kt (API 33+): before the first question Android reports
  // notifications as not enabled, so the status is "denied" and only canAskAgain is true.
  const NEVER_ASKED_ANDROID_13 = { status: "denied", canAskAgain: true };

  it.each(["customer", "provider"])("asks a %s on Android 13 or newer", async (workspace) => {
    phone.permission = NEVER_ASKED_ANDROID_13;
    app.workspace = workspace;
    app.path = workspace === "provider" ? "/dashboard" : "/home";
    app.provider = { onboarding_status: "APPROVED" };
    const { el } = await mount();
    expect(asked(el)).toBe(true);
    await press(el, "push-prompt-enable");
    expect(registered()).toEqual([
      ["register_device_push_token", { p_token: TOKEN, p_platform: "android" }],
    ]);
  });

  it("waits for home during sign-up, then asks", async () => {
    phone.permission = NEVER_ASKED_ANDROID_13;
    app.path = "/set-password";
    const { el, render } = await mount();
    expect(asked(el)).toBe(false);
    app.path = "/home";
    await render();
    expect(asked(el)).toBe(true);
  });

  it("never asks a draft provider passing through the dashboard", async () => {
    phone.permission = NEVER_ASKED_ANDROID_13;
    Object.assign(app, { workspace: "provider", path: "/dashboard" });
    const { el, render } = await mount();
    expect(asked(el)).toBe(false); // the gate is still loading
    app.provider = { onboarding_status: "DRAFT" };
    await render();
    expect(asked(el)).toBe(false);
    app.provider = { onboarding_status: "SUBMITTED" };
    await render();
    expect(asked(el)).toBe(true);
  });

  it("reads the permission again when home appears", async () => {
    phone.permission = NEVER_ASKED_ANDROID_13;
    app.path = "/booking/b1";
    const { el, render } = await mount();
    phone.permission = { status: "granted", canAskAgain: true }; // turned on in settings
    app.path = "/home";
    await render();
    expect(asked(el)).toBe(false);
  });

  it("closes when a link opens another page, and asks again at home", async () => {
    phone.permission = NEVER_ASKED_ANDROID_13;
    const { el, render } = await mount();
    expect(asked(el)).toBe(true);
    app.path = "/booking/b1";
    await render();
    expect(asked(el)).toBe(false);
    app.path = "/home";
    await render();
    expect(asked(el)).toBe(true);
  });

  it("closes when the account changes, and asks the next one only at home", async () => {
    phone.permission = NEVER_ASKED_ANDROID_13;
    const { el, render } = await mount();
    expect(asked(el)).toBe(true);
    app.session = { access_token: "t2", user: { id: "u2" } };
    app.path = "/setup";
    await render();
    expect(asked(el)).toBe(false);
    phone.permission = { status: "denied", canAskAgain: false };
    app.path = "/home";
    await render();
    expect(asked(el)).toBe(false);
  });

  it("asks an iPhone that was never asked", async () => {
    phone.permission = { status: "undetermined", canAskAgain: true };
    expect(asked((await mount()).el)).toBe(true);
  });

  it("asks once: «not now» is remembered", async () => {
    phone.permission = NEVER_ASKED_ANDROID_13;
    const first = await mount();
    await press(first.el, "push-prompt-not-now");
    expect(asked(first.el)).toBe(false);
    await first.unmount();
    expect(asked((await mount()).el)).toBe(false);
    expect(phone.calls).not.toContain("request");
  });

  it("does not ask when only the phone settings can turn it on", async () => {
    phone.permission = { status: "denied", canAskAgain: false };
    expect(asked((await mount()).el)).toBe(false);
  });

  it("offers it after the first booking on Android 13 or newer too", async () => {
    app.path = "/booking/b1";
    const { el, render } = await mount();
    expect(asked(el)).toBe(false);
    phone.permission = NEVER_ASKED_ANDROID_13;
    await act(async () => openCustomerPushExplanationPrompt());
    await flush();
    expect(asked(el)).toBe(true);
    await render(); // it belongs to the booking page: it stays
    expect(asked(el)).toBe(true);
  });

  it("creates the Android channel before the system question", async () => {
    vi.resetModules();
    const fresh = await import("@/lib/push");
    phone.permission = NEVER_ASKED_ANDROID_13;
    const el = document.createElement("div");
    const root = createRoot(el);
    unmounts.push(() => root.unmount());
    const { PushHome: FreshHome } = await import("@/lib/pushHome");
    await act(async () =>
      root.render(
        createElement("div", null, createElement(fresh.PushBridge), createElement(FreshHome)),
      ),
    );
    await flush();
    await press(el, "push-prompt-enable");
    expect(phone.calls).toEqual(["channel", "request"]);
  });

  it("reports a system question that failed", async () => {
    phone.permission = NEVER_ASKED_ANDROID_13;
    phone.requestError = new Error("no activity");
    const { el } = await mount();
    await press(el, "push-prompt-enable");
    expect(app.reported).toEqual([phone.requestError]);
  });
});

describe("registering an emulator", () => {
  it("never happens in a normal build", async () => {
    phone.isDevice = false;
    await mount();
    expect(registered()).toEqual([]);
  });

  it("happens in the ci-local emulator build", async () => {
    vi.stubEnv("EXPO_PUBLIC_FAMY_CI_LOCAL_PUSH_ON_EMULATOR", "1");
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    phone.isDevice = false;
    await mount();
    expect(registered()).toHaveLength(1);
    // CI looks for this text in the production bundle.
    expect(log.mock.calls.flat().join(" ")).toContain("[famy-ci-local]");
    expect(log.mock.calls.flat().join(" ")).not.toContain(TOKEN);
  });
});

describe("tapping a notification", () => {
  const BOOKING = { pathname: "/booking/[id]", params: { id: "b1" } };
  const CHAT = { pathname: "/chat/[id]", params: { id: "c1" } };

  it("opens its page when the app was closed", async () => {
    phone.lastTap = tapOn("/booking/b1");
    await mount();
    expect(app.opened).toEqual([BOOKING]);
  });

  it("opens its page when the app is running", async () => {
    await mount();
    await tapNow("/messages/c1");
    expect(app.opened).toEqual([CHAT]);
  });

  it("does not open the old page again when the app is reopened after Android Back", async () => {
    phone.lastTap = tapOn("/booking/b1");
    const first = await mount();
    await tapNow("/messages/c1");
    await first.unmount();
    await mount();
    expect(app.opened).toEqual([BOOKING, CHAT]);
  });

  it("waits for the saved session instead of opening login", async () => {
    app.session = null;
    app.ready = false;
    const { render } = await mount();
    await tapNow("/booking/b1");
    expect(app.opened).toEqual([]);
    app.session = SESSION;
    app.ready = true;
    await render();
    expect(app.opened).toEqual([BOOKING]);
  });

  it("goes to login when nobody is signed in, and keeps the page for after it", async () => {
    app.session = null;
    phone.lastTap = tapOn("/booking/b1");
    await mount();
    expect(app.opened).toEqual(["/login"]);
    expect(await consumePendingPushDeepLink("u1")).toBe("/booking/b1");
  });

  it("opens only for the account it was sent to", async () => {
    await mount();
    await tapNow("/booking/b1", "someone-else");
    expect(app.opened).toEqual([]);
    await tapNow("/booking/b1", "u1");
    expect(app.opened).toEqual([BOOKING]);
  });

  it.each([
    ["the recipient", "u1", "/booking/b1"],
    ["another account", "u2", null],
  ])("tapped while signed out, then signed in as %s", async (_who, userId, opens) => {
    app.session = null;
    phone.lastTap = tapOn("/booking/b1", "u1");
    await mount();
    expect(app.opened).toEqual(["/login"]);
    expect(await consumePendingPushDeepLink(userId)).toBe(opens);
    expect(await consumePendingPushDeepLink("u1")).toBeNull();
  });
});

describe("the store's rating question and the notifications question", () => {
  const NEVER_ASKED = { status: "undetermined", canAskAgain: true };

  /** A new start of the app: the phone keeps its storage, the code starts from nothing. */
  async function start() {
    await act(async () => unmounts.splice(0).forEach((unmount) => unmount()));
    vi.resetModules();
    const push = await import("@/lib/push");
    const { PushHome: Home } = await import("@/lib/pushHome");
    const { maybePromptForStoreReview } = await import("@/lib/storeReviewPrompt");
    const el = document.createElement("div");
    const root = createRoot(el);
    unmounts.push(() => root.unmount());
    const render = async () => {
      const home = app.path === "/home" ? createElement(Home) : null;
      await act(async () =>
        root.render(createElement("div", null, createElement(push.PushBridge), home)),
      );
      await flush();
    };
    await render();
    /** What home does each time it comes on screen. */
    const homeFocus = async () => {
      await maybePromptForStoreReview((app.session as typeof SESSION).user.id);
      return app.rated;
    };
    return { el, render, homeFocus, push };
  }

  it.each(["push-prompt-not-now", "push-prompt-enable"])(
    "never asks for a rating before %s or in the same start, and asks in the next one",
    async (answer) => {
      phone.permission = NEVER_ASKED;
      const first = await start();
      expect(asked(first.el)).toBe(true);
      expect(await first.homeFocus()).toBe(0);
      await press(first.el, answer);
      expect(await first.homeFocus()).toBe(0);
      const next = await start();
      expect(asked(next.el)).toBe(false);
      expect(await next.homeFocus()).toBe(1);
    },
  );

  it("still waits when the person signs out and another account signs in", async () => {
    phone.permission = NEVER_ASKED;
    const { el, render, homeFocus } = await start();
    await press(el, "push-prompt-not-now");
    app.session = null;
    app.path = "/login";
    await render();
    app.session = { access_token: "t2", user: { id: "u2" } };
    app.path = "/home";
    await render();
    expect(asked(el)).toBe(false);
    expect(await homeFocus()).toBe(0);
  });

  it("waits while the question is unanswered, also after a link closed it", async () => {
    phone.permission = NEVER_ASKED;
    const { el, render, homeFocus } = await start();
    app.path = "/bookings/b1";
    await render();
    expect(asked(el)).toBe(false);
    expect(await homeFocus()).toBe(0);
  });

  it("waits after the notifications button in settings asked", async () => {
    phone.permission = NEVER_ASKED;
    phone.afterRequest = { status: "denied", canAskAgain: false };
    app.path = "/notification-settings";
    const { homeFocus, push } = await start();
    await act(async () => void (await push.enablePushNotifications()));
    expect(await homeFocus()).toBe(0);
  });

  it.each([
    ["already allowed", { status: "granted", canAskAgain: true }, null],
    ["refused for good", { status: "denied", canAskAgain: false }, null],
    ["answered in an earlier start", NEVER_ASKED, "1"],
  ])("asks for a rating at once when notifications were %s", async (_, permission, seen) => {
    phone.permission = permission;
    if (seen) app.storage.set("famy.mobilePush.promptSeen", seen);
    const { el, homeFocus } = await start();
    expect(asked(el)).toBe(false);
    expect(await homeFocus()).toBe(1);
  });

  it("asks for a rating where the app never asks about notifications", async () => {
    phone.isDevice = false;
    phone.permission = NEVER_ASKED;
    const { homeFocus } = await start();
    expect(await homeFocus()).toBe(1);
  });
});
