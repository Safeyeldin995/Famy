/**
 * Where the app goes after a Google, Apple or email sign-in. A profile or role that could not
 * be read must never look like a new customer, a finished one, or a nameless one.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";

type Result = { data: unknown; error: unknown };
const reads = vi.hoisted(() => ({ profiles: [] as Result[], user_roles: [] as Result[] }));
const update = vi.hoisted(() => vi.fn());
const updateUser = vi.hoisted(() => vi.fn(async () => ({})));
const USER = { id: "u1", email: "a@b.test", user_metadata: {} };

vi.mock("@/lib/supabase", () => {
  const next = async (table: "profiles" | "user_roles") =>
    reads[table].length > 1 ? reads[table].shift()! : reads[table][0]!;
  return {
    appConfig: { webOrigin: "http://localhost" },
    supabase: {
      auth: {
        getSession: async () => ({ data: { session: { access_token: "t", user: USER } } }),
        getUser: async () => ({ data: { user: USER } }),
        signInWithIdToken: async () => ({ error: null }),
        updateUser,
      },
      from: (table: "profiles" | "user_roles") => ({
        select: () => ({
          eq: () => (table === "user_roles" ? next(table) : { maybeSingle: () => next(table) }),
        }),
        update: (values: unknown) => {
          update(values);
          return { eq: async () => ({ error: null }) };
        },
      }),
    },
  };
});
vi.mock("@react-native-async-storage/async-storage", () => ({ default: {} }));
vi.mock("expo-web-browser", () => ({ maybeCompleteAuthSession: () => {} }));
vi.mock("expo-linking", () => ({ addEventListener: () => ({ remove: () => {} }) }));
vi.mock("expo-constants", () => ({ default: { expoConfig: { scheme: "famy", extra: {} } } }));
vi.mock("expo-apple-authentication", () => ({
  AppleAuthenticationScope: {},
  signInAsync: async () => ({
    identityToken: "id",
    fullName: { givenName: "Apple", familyName: "Name" },
  }),
}));
vi.mock("expo-crypto", () => ({
  CryptoDigestAlgorithm: {},
  randomUUID: () => "n",
  digestStringAsync: async () => "h",
}));
vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));
vi.mock("../appleTokenCapture", () => ({ startAppleAuthorizationCodeCapture: () => {} }));

const { resolvePostMobileOAuthRoute, signInWithAppleNative } = await import("../oauth");

const ok = (data: unknown): Result => ({ data, error: null });
const down: Result = { data: null, error: { message: "Network request failed", code: "" } };
const complete = ok({ full_name: "Mona", phone: "201000000000", phone_verified: true });

/** The outcome after every retry has run. */
async function settle(run: () => Promise<unknown>) {
  const outcome = run().then(
    (value) => ({ value }),
    (error: unknown) => ({ error }),
  );
  await vi.advanceTimersByTimeAsync(12_000);
  return outcome;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
  update.mockReset();
  reads.profiles = [complete];
  reads.user_roles = [ok([{ role: "customer" }])];
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("an existing customer goes home and a provider to the dashboard", async () => {
  expect(await settle(resolvePostMobileOAuthRoute)).toEqual({
    value: { kind: "in_app", path: "/home" },
  });
  reads.user_roles = [ok([{ role: "provider" }])];
  expect(await settle(resolvePostMobileOAuthRoute)).toEqual({
    value: { kind: "in_app", path: "/dashboard" },
  });
});

it("an admin goes to the web notice", async () => {
  reads.user_roles = [ok([{ role: "admin" }])];
  expect(await settle(resolvePostMobileOAuthRoute)).toEqual({ value: { kind: "web_admin" } });
});

it("a new customer with no phone goes to the setup screen, a route the app has", async () => {
  reads.profiles = [ok({ full_name: "Mona", phone: null, phone_verified: false })];
  expect(await settle(resolvePostMobileOAuthRoute)).toEqual({ value: { kind: "setup" } });
});

it("a failed profile read is an error, never the new-customer setup", async () => {
  reads.profiles = [down];
  expect(await settle(resolvePostMobileOAuthRoute)).toEqual({ error: down.error });
});

it("a failed role read is an error, never the customer home", async () => {
  reads.user_roles = [down];
  expect(await settle(resolvePostMobileOAuthRoute)).toEqual({ error: down.error });
});

it("one dropped request is asked again and the route is right", async () => {
  reads.profiles = [down, complete];
  reads.user_roles = [down, ok([{ role: "provider" }])];
  expect(await settle(resolvePostMobileOAuthRoute)).toEqual({
    value: { kind: "in_app", path: "/dashboard" },
  });
});

it("Apple's name fills an empty profile; unread, it is kept on the account and the profile is left alone", async () => {
  reads.profiles = [ok({ full_name: null })];
  await settle(signInWithAppleNative);
  expect(update).toHaveBeenCalledTimes(1);
  update.mockReset();
  updateUser.mockClear();
  reads.profiles = [down];
  await settle(signInWithAppleNative);
  expect(update).not.toHaveBeenCalled();
  expect(updateUser).toHaveBeenCalledWith({ data: { full_name: "Apple Name" } });
});

it("Apple's name never touches an account whose profile already has one", async () => {
  updateUser.mockClear();
  await settle(signInWithAppleNative);
  expect(update).not.toHaveBeenCalled();
  expect(updateUser).not.toHaveBeenCalled();
});
