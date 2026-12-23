/** The app's real Supabase client under React Query: one retry layer (it was 2 x 4 = 8 requests). */
import { afterEach, expect, it, vi } from "vitest";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { applyReadPolicy, readQueryDefaults } from "@shared/query/readPolicy";

vi.mock("react-native-url-polyfill/auto", () => ({}));
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} },
}));
vi.mock("expo-constants", () => ({
  default: {
    expoConfig: {
      extra: { supabaseUrl: "http://127.0.0.1:54321", supabasePublishableKey: "sb_publishable_x" },
    },
  },
}));
vi.mock("react-native", () => ({
  Platform: { OS: "android" },
  AppState: { addEventListener: () => ({ remove: () => {} }) },
}));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("a failing read is asked 3 times and shows its error within 10 seconds", async () => {
  vi.useFakeTimers();
  // React Native defines `window`; the policy uses it to tell the app from a server render.
  vi.stubGlobal("window", globalThis);
  const fetchMock = vi.fn(async (input: unknown) => {
    void input;
    throw new TypeError("Network request failed");
  });
  vi.stubGlobal("fetch", fetchMock);
  const { supabase } = await import("@/lib/supabase");
  const client = applyReadPolicy(
    new QueryClient({ defaultOptions: { queries: { ...readQueryDefaults, staleTime: 30_000 } } }),
  );
  const observer = new QueryObserver(client, {
    queryKey: ["booking", "b1"],
    queryFn: async () => {
      const { data, error } = await supabase.from("bookings").select("id");
      if (error) throw error;
      return data;
    },
  });
  const stop = observer.subscribe(() => {});
  await vi.advanceTimersByTimeAsync(10_000);
  expect(observer.getCurrentResult().status).toBe("error");
  expect(fetchMock.mock.calls.filter(([url]) => String(url).includes("/bookings"))).toHaveLength(3);
  stop();
  client.clear();
});
