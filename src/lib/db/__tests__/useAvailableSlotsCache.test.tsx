/**
 * Real useAvailableSlots + QueryClient: shared window cache, retry layering, refetch UX.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cairoPickerToday } from "@/lib/booking/bookingDayWindow";
import { slotClock } from "@/lib/booking/freeSlots";
import { applyReadPolicy, readQueryDefaults } from "@/lib/query/readPolicy";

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

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc,
    from: (table: string) => makeFromChain(table),
  },
}));

vi.mock("@/lib/auth/useAuth", () => ({
  useAuth: () => ({ user: null }),
}));

import { useAvailableSlots } from "@/lib/db/queries";

const openSettings = [
  {
    vacation_mode: false,
    min_notice_hours: 0,
    max_advance_days: 60,
    buffer_minutes: 0,
  },
];

function dayOnPage(index: number) {
  const d = cairoPickerToday();
  d.setDate(d.getDate() + index);
  d.setHours(0, 0, 0, 0);
  return d;
}

function makeTestWrapper(staleTime = 0) {
  const client = applyReadPolicy(
    new QueryClient({
      defaultOptions: { queries: { ...readQueryDefaults, staleTime } },
    }),
  );
  function TestWrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  }
  return { TestWrapper, client };
}

function networkCallCount() {
  return rpc.mock.calls.length + networkTouches.mock.calls.length;
}

beforeEach(() => {
  rpc.mockReset();
  networkTouches.mockReset();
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

describe("useAvailableSlots shared window", () => {
  it("opens the schedule step with six network reads for many day pills on one page", async () => {
    const { TestWrapper } = makeTestWrapper();
    function ScheduleStrip() {
      const q0 = useAvailableSlots("provider-1", dayOnPage(0), 120, {
        serviceId: "svc-1",
        cairoTime: true,
      });
      const q1 = useAvailableSlots("provider-1", dayOnPage(1), 120, {
        serviceId: "svc-1",
        cairoTime: true,
      });
      const q2 = useAvailableSlots("provider-1", dayOnPage(2), 120, {
        serviceId: "svc-1",
        cairoTime: true,
      });
      const ok = [q0, q1, q2].every((q) => q.isSuccess);
      return <>{ok ? "ok" : "wait"}</>;
    }
    const { findByText } = render(
      <TestWrapper>
        <ScheduleStrip />
      </TestWrapper>,
    );
    await findByText("ok");
    expect(networkCallCount()).toBe(6);
  });

  it("does not load the window twice when addressId is empty string vs null on the same day", async () => {
    const { TestWrapper } = makeTestWrapper();
    const day = dayOnPage(2);
    const { result } = renderHook(
      () => [
        useAvailableSlots("provider-1", day, 120, { addressId: "", cairoTime: true }),
        useAvailableSlots("provider-1", day, 120, { addressId: null, cairoTime: true }),
      ],
      { wrapper: TestWrapper },
    );
    await waitFor(() => {
      expect(result.current.every((q) => q.isSuccess)).toBe(true);
    });
    expect(networkCallCount()).toBe(6);
  });

  it("does not load twice when one pill uses includeUnavailable on the same day", async () => {
    const { TestWrapper } = makeTestWrapper();
    const day = dayOnPage(4);
    const { result } = renderHook(
      () => [
        useAvailableSlots("provider-1", day, 120, { cairoTime: true }),
        useAvailableSlots("provider-1", day, 120, {
          cairoTime: true,
          includeUnavailable: true,
        }),
      ],
      { wrapper: TestWrapper },
    );
    await waitFor(() => {
      expect(result.current.every((q) => q.isSuccess)).toBe(true);
    });
    expect(networkCallCount()).toBe(6);
  });

  it("does not multiply window retries when the shared load fails", async () => {
    const transient = { code: "PGRST001", message: "connection" };
    rpc.mockImplementation(async (name: string) => {
      if (name === "marketplace_provider_booking_settings") {
        return { data: openSettings, error: null };
      }
      return { data: null, error: transient };
    });
    const day = dayOnPage(1);
    const { TestWrapper } = makeTestWrapper();
    const { result } = renderHook(
      () => useAvailableSlots("provider-1", day, 120, { cairoTime: true }),
      { wrapper: TestWrapper },
    );
    await waitFor(() => expect(result.current.isError).toBe(true), { timeout: 15_000 });
    // Three day-level tries (initial + MAX_READ_RETRIES), six reads per try — window fetchQuery does not retry.
    expect(networkCallCount()).toBeLessThanOrEqual(18);
    expect(networkCallCount()).toBeGreaterThan(6);
  });

  it("shows fetching immediately on refetch after a clash without blocking on a window refetch", async () => {
    const day = dayOnPage(3);
    const { TestWrapper } = makeTestWrapper();
    const { result } = renderHook(
      () => useAvailableSlots("provider-1", day, 120, { cairoTime: true }),
      { wrapper: TestWrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const staleSlots = result.current.data;
    expect(staleSlots?.length).toBeGreaterThan(0);

    let resolveSecondLoad!: () => void;
    const secondLoad = new Promise<void>((resolve) => {
      resolveSecondLoad = resolve;
    });
    rpc.mockImplementation(async (name: string) => {
      networkTouches(name);
      if (name === "marketplace_provider_booking_settings") {
        return { data: openSettings, error: null };
      }
      if (name === "provider_busy_ranges") {
        await secondLoad;
        return { data: [], error: null };
      }
      return { data: [], error: null };
    });

    const refetchPromise = result.current.refetch();
    await waitFor(() => expect(result.current.isFetching).toBe(true));
    expect(result.current.data).toEqual(staleSlots);
    resolveSecondLoad();
    await refetchPromise;
    await waitFor(() => expect(result.current.isFetching).toBe(false));
  });

  it("refetch after time taken does not reuse an in-flight window load (web hook)", async () => {
    const day0 = dayOnPage(0);
    const day1 = dayOnPage(1);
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

    const { TestWrapper } = makeTestWrapper();
    const { result } = renderHook(
      () => ({
        d0: useAvailableSlots("provider-1", day0, 120, { cairoTime: true }),
        d1: useAvailableSlots("provider-1", day1, 120, { cairoTime: true }),
      }),
      { wrapper: TestWrapper },
    );

    await waitFor(() => expect(result.current.d0.isFetching || result.current.d1.isFetching).toBe(true));

    clashBooked = true;
    const refetchDone = result.current.d0.refetch();
    await refetchDone;

    await waitFor(() => expect(result.current.d0.isSuccess).toBe(true));
    const labels = (result.current.d0.data ?? []).map((s) => s.label);
    expect(labels.some((l) => l.startsWith("10:"))).toBe(false);

    releaseStale();
    await waitFor(() => expect(result.current.d1.isSuccess).toBe(true), { timeout: 15_000 });
    expect((result.current.d1.data ?? []).length).toBeGreaterThan(0);
  });

  it("refetch reloads shared rows when staleTime is 30 seconds (app default)", async () => {
    const day = dayOnPage(5);
    const { TestWrapper } = makeTestWrapper(30_000);
    const { result } = renderHook(
      () => useAvailableSlots("provider-1", day, 120, { cairoTime: true }),
      { wrapper: TestWrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const afterFirstOpen = networkCallCount();
    expect(afterFirstOpen).toBe(6);

    await result.current.refetch();
    await waitFor(() => expect(result.current.isFetching).toBe(false));
    expect(networkCallCount()).toBeGreaterThan(afterFirstOpen);
  });
});