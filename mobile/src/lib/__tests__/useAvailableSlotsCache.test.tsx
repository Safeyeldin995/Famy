// @vitest-environment jsdom
/**
 * Mobile useAvailableSlots + QueryClient (same window cache rules as the website).
 */
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { QueryClient, QueryClientProvider, type UseQueryResult } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cairoPickerToday } from "@shared/booking/bookingDayWindow";
import { slotClock, type FreeSlot } from "@shared/booking/freeSlots";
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
  Platform: { OS: "ios" },
  AppState: { addEventListener: () => ({ remove: () => {} }) },
}));
vi.mock("@/lib/analytics", () => ({ logFamyEvent: vi.fn() }));

const rpc = vi.hoisted(() => vi.fn());
const networkTouches = vi.hoisted(() => vi.fn());

function makeFromChain(table: string) {
  return {
    select: () => makeFromChain(table),
    eq: () => makeFromChain(table),
    lte: () => makeFromChain(table),
    gte: () => makeFromChain(table),
    maybeSingle: () => {
      networkTouches(table);
      return Promise.resolve(
        table === "settings"
          ? { data: { value: null }, error: null }
          : { data: null, error: null },
      );
    },
    then: (resolve: (v: unknown) => unknown) => {
      networkTouches(table);
      const data =
        table === "availability_rules"
          ? Array.from({ length: 7 }, (_, weekday) => ({
              weekday,
              start_time: "09:00",
              end_time: "18:00",
            }))
          : [];
      return Promise.resolve({ data, error: null }).then(resolve);
    },
  };
}

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc,
    from: (table: string) => makeFromChain(table),
  },
}));

import { useAvailableSlots } from "@/lib/bookingQueries";

const openSettings = [
  {
    vacation_mode: false,
    min_notice_hours: 0,
    max_advance_days: 60,
    buffer_minutes: 0,
  },
];

type SlotsApi = UseQueryResult<FreeSlot[], Error> & {
  refetch: ReturnType<typeof useAvailableSlots>["refetch"];
};

function dayOnPage(index: number) {
  const d = cairoPickerToday();
  d.setDate(d.getDate() + index);
  d.setHours(0, 0, 0, 0);
  return d;
}

function networkCallCount() {
  return rpc.mock.calls.length + networkTouches.mock.calls.length;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(
  predicate: () => boolean,
  { timeout = 15_000, interval = 20 } = {},
) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (predicate()) return;
    await sleep(interval);
  }
  throw new Error("waitFor timeout");
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;
let client: QueryClient | null = null;
let snapshot:
  | { d0: SlotsApi; d1?: SlotsApi; single?: SlotsApi }
  | null = null;

function mountProbe(probe: ReactNode, staleTime = 0) {
  client = applyReadPolicy(
    new QueryClient({
      defaultOptions: { queries: { ...readQueryDefaults, staleTime } },
    }),
  );
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  flushSync(() => {
    root!.render(createElement(QueryClientProvider, { client: client! }, probe));
  });
}

function DualDayProbe() {
  const day0 = dayOnPage(0);
  const day1 = dayOnPage(1);
  const d0 = useAvailableSlots("provider-1", day0, 120, { cairoTime: true }) as SlotsApi;
  const d1 = useAvailableSlots("provider-1", day1, 120, { cairoTime: true }) as SlotsApi;
  snapshot = { d0, d1 };
  return null;
}

function SingleDayProbe() {
  const day = dayOnPage(5);
  const single = useAvailableSlots("provider-1", day, 120, { cairoTime: true }) as SlotsApi;
  snapshot = { d0: single, single };
  return null;
}

beforeEach(() => {
  vi.stubGlobal("window", globalThis);
  rpc.mockReset();
  networkTouches.mockReset();
  snapshot = null;
  rpc.mockImplementation(async (name: string) => {
    if (name === "marketplace_provider_booking_settings") {
      return { data: openSettings, error: null };
    }
    if (name === "provider_busy_ranges") {
      return { data: [], error: null };
    }
    return { data: [], error: null };
  });
});

afterEach(() => {
  root?.unmount();
  host?.remove();
  root = null;
  host = null;
  client = null;
  snapshot = null;
});

describe("useAvailableSlots shared window (mobile hook)", () => {
  it("refetch after time taken does not reuse an in-flight window load", async () => {
    const day0 = dayOnPage(0);
    let releaseStale!: () => void;
    const staleLoad = new Promise<void>((resolve) => {
      releaseStale = resolve;
    });
    let clashBooked = false;

    rpc.mockImplementation(async (name: string) => {
      if (name === "marketplace_provider_booking_settings") {
        return { data: openSettings, error: null };
      }
      if (name === "provider_busy_ranges") {
        if (!clashBooked) {
          await staleLoad;
          return { data: [], error: null };
        }
        const start = slotClock(day0, true)(10, 0);
        const end = slotClock(day0, true)(12, 0);
        return {
          data: [{ start_at: start.toISOString(), end_at: end.toISOString() }],
          error: null,
        };
      }
      return { data: [], error: null };
    });

    mountProbe(createElement(DualDayProbe));

    await waitFor(() => !!(snapshot?.d0.isFetching || snapshot?.d1.isFetching));

    clashBooked = true;
    await snapshot!.d0.refetch();

    await waitFor(() => snapshot!.d0.isSuccess);
    const labels = (snapshot!.d0.data ?? []).map((s) => s.label);
    expect(labels.some((l) => l.startsWith("10:"))).toBe(false);

    releaseStale();
    await waitFor(() => snapshot!.d1.isSuccess);
    expect((snapshot!.d1.data ?? []).length).toBeGreaterThan(0);
  });

  it("refetch reloads shared rows when staleTime is 30 seconds (app default)", async () => {
    mountProbe(createElement(SingleDayProbe), 30_000);

    await waitFor(() => snapshot!.single!.isSuccess);
    const afterFirstOpen = networkCallCount();
    expect(afterFirstOpen).toBe(6);

    await snapshot!.single!.refetch();
    await waitFor(() => !snapshot!.single!.isFetching);
    expect(networkCallCount()).toBeGreaterThan(afterFirstOpen);
  });
});