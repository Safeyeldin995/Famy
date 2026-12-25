// @vitest-environment jsdom
/**
 * The store's rating question never greets a person who has just signed in. The session
 * listener and the rating code are the real ones; Supabase and the store are mocked.
 */
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

const app = vi.hoisted(() => ({
  saved: null as unknown,
  emit: (() => {}) as (event: string, session: unknown) => void,
  rated: 0,
}));
vi.mock("expo-store-review", () => ({
  hasAction: async () => true,
  isAvailableAsync: async () => true,
  requestReview: async () => void app.rated++,
}));
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: { getItem: async () => null, setItem: async () => {} },
}));
vi.mock("@tanstack/react-query", () => {
  const client = { clear: () => {} };
  return { useQueryClient: () => client };
});
vi.mock("@/lib/auth/bannedAccountSession", () => ({}));
vi.mock("@/lib/auth/mobileAuthCookies", () => ({ clearMobileAuthCookies: async () => {} }));
vi.mock("@/lib/auth/mobileOtpApi", () => ({ fetchMobileOtpContext: async () => ({ ok: true }) }));
vi.mock("@/lib/analytics", () => ({ logFamyEvent: async () => {} }));
vi.mock("@/lib/pendingPushDeepLink", () => ({ clearPendingPushDeepLink: async () => {} }));
vi.mock("@/lib/workspace", () => ({}));
vi.mock("@/lib/push", () => ({ pushQuestionOutOfTheWay: async () => true }));
vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: app.saved } }),
      onAuthStateChange: (listener: typeof app.emit) => {
        app.emit = listener;
        return { data: { subscription: { unsubscribe: () => {} } } };
      },
    },
    from: () => {
      const query = { select: () => query, eq: () => query, count: 2, error: null };
      return query;
    },
  },
}));

const session = (id: string) => ({ user: { id } });
let unmount = () => {};

/** A new start of the app with the session the phone kept. */
async function start(saved: unknown) {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  app.saved = saved;
  app.rated = 0;
  vi.resetModules();
  const { SessionProvider } = await import("@/lib/session");
  const { maybePromptForStoreReview } = await import("@/lib/storeReviewPrompt");
  const root = createRoot(document.createElement("div"));
  unmount = () => root.unmount();
  await act(async () => root.render(createElement(SessionProvider, null, null)));
  return {
    auth: (event: string, next: unknown) => act(async () => app.emit(event, next)),
    homeFocus: async (id: string) => {
      await maybePromptForStoreReview(id);
      return app.rated;
    },
  };
}
afterEach(() => act(async () => unmount()));

it("does not ask at home after a sign-in, and asks in the next start", async () => {
  const first = await start(null);
  await first.auth("INITIAL_SESSION", null);
  await first.auth("SIGNED_IN", session("u1"));
  expect(await first.homeFocus("u1")).toBe(0);
  expect(await (await start(session("u1"))).homeFocus("u1")).toBe(1);
});

it("does not ask after a sign-out and a sign-in as another account", async () => {
  const { auth, homeFocus } = await start(session("u1"));
  await auth("SIGNED_OUT", null);
  await auth("SIGNED_IN", session("u2"));
  expect(await homeFocus("u2")).toBe(0);
});

it("still asks a person who was already signed in, when the session is only refreshed", async () => {
  const { auth, homeFocus } = await start(session("u1"));
  // Supabase says SIGNED_IN again each time the app comes back to the front.
  await auth("SIGNED_IN", session("u1"));
  await auth("TOKEN_REFRESHED", session("u1"));
  expect(await homeFocus("u1")).toBe(1);
});
