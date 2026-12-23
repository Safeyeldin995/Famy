/**
 * The website's real Supabase client and React Query client together: how many times a
 * failing read is asked, how long until the screen shows the error, and what a page sees
 * while the phone is offline. Before the fix: 16 requests over about 41 seconds, and an
 * offline page that looked like "not found" (isLoading false, no data, no error).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onlineManager, QueryObserver, type QueryClient } from "@tanstack/react-query";
import { createAppQueryClient } from "@/lib/query/appQueryClient";
import { hasAnswer, readFailed, readWithRetry } from "@/lib/query/readPolicy";

vi.stubEnv("VITE_SUPABASE_URL", "http://127.0.0.1:54321");
vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
const { supabase } = await import("@/integrations/supabase/client");

const readBooking = async () => {
  const { data, error } = await supabase.from("bookings").select("id").eq("id", "b1").maybeSingle();
  if (error) throw error;
  return data;
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let fetchMock: ReturnType<typeof vi.fn>;
let client: QueryClient;
let stop: () => void = () => {};

function setOnline(online: boolean) {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
  onlineManager.setOnline(online);
}

/** Mounts a query as a page does and returns its live result. */
function watch(
  options: { queryKey?: string[]; queryFn?: () => Promise<unknown>; retry?: number } = {},
) {
  const observer = new QueryObserver(client, {
    queryKey: ["booking", "b1"],
    queryFn: readBooking,
    ...options,
  });
  stop = observer.subscribe(() => {});
  return observer;
}

/** Fake-clock milliseconds until the query settles (gives up after two minutes). */
async function timeToSettle(observer: { getCurrentResult: () => { status: string } }) {
  const start = Date.now();
  while (observer.getCurrentResult().status === "pending" && Date.now() - start < 120_000) {
    await vi.advanceTimersByTimeAsync(100);
  }
  return Date.now() - start;
}

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  client = createAppQueryClient();
  client.mount();
  setOnline(true);
});

afterEach(() => {
  stop();
  client.unmount();
  client.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("one retry layer", () => {
  it.each([
    ["a network failure", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["a 503", () => Promise.resolve(json(503, { message: "upstream unavailable" }))],
  ])(
    "asks at most 3 times and shows the error within 10 seconds after %s",
    async (_name, answer) => {
      fetchMock.mockImplementation(answer);
      const observer = watch();
      const ms = await timeToSettle(observer);
      expect({
        status: observer.getCurrentResult().status,
        requests: fetchMock.mock.calls.length,
        ms,
      }).toEqual({
        status: "error",
        requests: 3,
        ms: expect.any(Number),
      });
      expect(ms).toBeLessThanOrEqual(10_000);
    },
  );

  it("recovers when the second try succeeds", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    fetchMock.mockImplementation(async () => json(200, [{ id: "b1" }]));
    const observer = watch();
    await timeToSettle(observer);
    expect(observer.getCurrentResult().data).toEqual({ id: "b1" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["a permission refusal (42501)", 403, { code: "42501", message: "permission denied" }],
    ["a business refusal (P0001)", 400, { code: "P0001", message: "not allowed" }],
    ["a missing function (PGRST202)", 404, { code: "PGRST202", message: "not found" }],
  ])("asks once after %s", async (_name, status, body) => {
    fetchMock.mockImplementation(async () => json(status, body));
    const observer = watch();
    await timeToSettle(observer);
    expect(observer.getCurrentResult().status).toBe("error");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("shows the error within 10 seconds when the server never answers", async () => {
    fetchMock.mockImplementation(() => new Promise(() => {}));
    const observer = watch();
    const ms = await timeToSettle(observer);
    expect(observer.getCurrentResult().status).toBe("error");
    expect(ms).toBeLessThanOrEqual(10_100);
  });

  it("keeps the 10 seconds when slow failures and the backoff add up", async () => {
    fetchMock.mockImplementation(
      () =>
        new Promise((_, reject) =>
          setTimeout(() => reject(new TypeError("Failed to fetch")), 4_000),
        ),
    );
    const observer = watch();
    const ms = await timeToSettle(observer);
    expect(observer.getCurrentResult().status).toBe("error");
    expect(ms).toBeLessThanOrEqual(10_100);
  });

  it("never repeats or cuts off a write", async () => {
    fetchMock.mockImplementation(
      () =>
        new Promise((resolve) => setTimeout(() => resolve(json(503, { message: "slow" })), 60_000)),
    );
    const mutation = client.getMutationCache().build(client, {
      mutationFn: async () => {
        const { error } = await supabase.rpc("create_booking" as never, {} as never);
        if (error) throw error;
      },
    });
    const settled = mutation.execute(undefined).catch((e) => e);
    await vi.advanceTimersByTimeAsync(59_000);
    expect(mutation.state.status).toBe("pending");
    await vi.advanceTimersByTimeAsync(2_000);
    await settled;
    expect(mutation.state.status).toBe("error");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("offline", () => {
  it("a page opened offline gets an error state, never 'no data and not loading'", async () => {
    setOnline(false);
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const observer = watch();
    await vi.advanceTimersByTimeAsync(200);
    const result = observer.getCurrentResult();
    expect({
      isLoading: result.isLoading,
      isError: result.isError,
      fetchStatus: result.fetchStatus,
    }).toEqual({ isLoading: false, isError: true, fetchStatus: "idle" });
  });

  it("loads by itself when the connection returns", async () => {
    setOnline(false);
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const observer = watch();
    await vi.advanceTimersByTimeAsync(200);
    fetchMock.mockImplementation(async () => json(200, [{ id: "b1" }]));
    setOnline(true);
    await vi.advanceTimersByTimeAsync(200);
    expect(observer.getCurrentResult().data).toEqual({ id: "b1" });
  });

  it("a page that already shows data keeps it while offline", async () => {
    fetchMock.mockImplementation(async () => json(200, [{ id: "b1" }]));
    const observer = watch();
    await timeToSettle(observer);
    observer.setOptions({ queryKey: ["booking", "b1"], queryFn: readBooking });
    setOnline(false);
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    void observer.refetch();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(observer.getCurrentResult()).toMatchObject({ isError: false, data: { id: "b1" } });
  });
});

describe("reads made outside React Query", () => {
  const readRoles = () => readWithRetry(() => supabase.from("user_roles").select("role"));

  it("retries a network failure and returns the answer", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    fetchMock.mockImplementation(async () => json(200, [{ role: "customer" }]));
    const read = readRoles();
    await vi.advanceTimersByTimeAsync(1_500);
    expect((await read).data).toEqual([{ role: "customer" }]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("returns an error within 10 seconds when the server never answers", async () => {
    fetchMock.mockImplementation(() => new Promise(() => {}));
    const read = readRoles();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await read).toMatchObject({ data: null, error: { name: "ReadTimeoutError" } });
  });
});

describe("a failed refresh", () => {
  it("does not count as a failed page while an earlier answer is on screen", () => {
    expect(readFailed({ isError: true, data: undefined })).toBe(true);
    expect(readFailed({ isError: true, data: { id: "b1" } })).toBe(false);
    // An old "none" is not something to keep: there may be a payment or a review by now.
    expect(readFailed({ isError: true, data: null })).toBe(true);
    expect(readFailed({ isError: false, data: null })).toBe(false);
  });
});

describe("the three states of a read", () => {
  const states = (observer: ReturnType<typeof watch>) => {
    const result = observer.getCurrentResult();
    return { failed: readFailed(result), answered: hasAnswer(result), isSuccess: result.isSuccess };
  };

  it("keeps the answer after a failed refresh, when isSuccess turns false", async () => {
    fetchMock.mockImplementation(async () => json(200, [{ id: "b1" }]));
    const observer = watch();
    expect(states(observer)).toEqual({ failed: false, answered: false, isSuccess: false });
    await timeToSettle(observer);
    expect(states(observer)).toEqual({ failed: false, answered: true, isSuccess: true });
    fetchMock.mockImplementation(async () => json(400, { code: "P0001", message: "no" }));
    await observer.refetch();
    expect(states(observer)).toEqual({ failed: false, answered: true, isSuccess: false });
  });

  it("null is an answer until a refresh fails, then it is a failure, never loading", async () => {
    fetchMock.mockImplementation(async () => json(200, []));
    const observer = watch();
    await timeToSettle(observer);
    expect(states(observer)).toEqual({ failed: false, answered: true, isSuccess: true });
    fetchMock.mockImplementation(async () => json(400, { code: "P0001", message: "no" }));
    await observer.refetch();
    expect(states(observer)).toEqual({ failed: true, answered: false, isSuccess: false });
  });
});

describe("polling", () => {
  it("slows down after the first load failed, and keeps its pace when there is data", async () => {
    const interval = () => {
      const options = client.defaultQueryOptions({
        queryKey: ["messages"],
        queryFn: async () => [],
        refetchInterval: 5_000,
      });
      return options.refetchInterval as unknown as (q: unknown) => number;
    };
    expect(interval()({ state: { status: "error", data: undefined } })).toBe(30_000);
    expect(interval()({ state: { status: "error", data: [] } })).toBe(5_000);
    expect(interval()({ state: { status: "success", data: [] } })).toBe(5_000);
  });
});
