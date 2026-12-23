/**
 * The one retry layer for reads, shared by the website and the mobile app.
 *
 * React Query keeps the retries because every read on a screen goes through it, including
 * RPC reads (sent as POST, which the Supabase client never retries), and because it knows
 * the error, so a refusal is not asked again. The Supabase client's own retries are switched
 * off where the clients are created: together they asked 16 times over about 41 seconds.
 * The few reads made outside React Query (role and profile lookups after sign-in) use
 * {@link readWithRetry}, which follows the same rules.
 *
 * Writes are never retried and never timed out here: mutations, uploads and payments do not
 * pass through this file.
 */

/** From the first request to the error on screen, backoff included. */
export const READ_BUDGET_MS = 10_000;
/** Retries after the first try. */
export const MAX_READ_RETRIES = 2;
/** After a first load failed, a polled query asks again at most this often. */
export const FAILED_POLL_MS = 30_000;

export class ReadTimeoutError extends Error {
  constructor() {
    super("The server did not answer in time");
    this.name = "ReadTimeoutError";
  }
}

/** True only when the device says it has no connection. Phones without the signal read as online. */
export function isOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

/** SQLSTATE classes for server trouble: connection, rollback, resources, operator, system, internal. */
const TRANSIENT_SQLSTATE = /^(08|40|53|57|58|XX)/;

/** Errors whose next try would start after the time limit: shown now instead. */
const outOfTime = new WeakSet<object>();

/** A failure that may pass if asked again: the network, an overloaded server. Never a refusal. */
export function isTransientReadError(error: unknown): boolean {
  if (!error || typeof error !== "object") return true;
  if (outOfTime.has(error)) return false;
  const { name, code, status, statusCode } = error as Record<string, unknown>;
  if (name === "ReadTimeoutError" || name === "AbortError") return false;
  if (typeof code === "string") {
    if (/^PGRST/.test(code)) return /^PGRST00[0-3]$/.test(code);
    // 57014: the statement ran out of time; the same query would again.
    if (/^[0-9A-Z]{5}$/.test(code)) return code !== "57014" && TRANSIENT_SQLSTATE.test(code);
  }
  const http = Number(status ?? statusCode);
  return !(http >= 400 && http < 500) || http === 408 || http === 429;
}

/** React Query `retry`. Offline, the error shows at once and the read runs again on reconnect. */
export function readRetry(failureCount: number, error: unknown): boolean {
  // The server render keeps React Query's own rule: no retries.
  if (typeof window === "undefined" || isOffline()) return false;
  return failureCount < MAX_READ_RETRIES && isTransientReadError(error);
}

/** 1 s, 2 s, then 4 s. */
export function readRetryDelay(failureCount: number): number {
  return Math.min(1000 * 2 ** failureCount, 4000);
}

/** Rejects when `work` takes longer than `ms`. The request itself is left alone. */
function withDeadline<T>(work: PromiseLike<T> | T, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout>;
    const arm = () => {
      const armedAt = Date.now();
      timer = setTimeout(() => {
        // Far later than asked means the device slept: the request gets its time back.
        if (Date.now() - armedAt > ms + 5_000) arm();
        else reject(new ReadTimeoutError());
      }, ms);
    };
    arm();
    Promise.resolve(work)
      .then(resolve, reject)
      .finally(() => clearTimeout(timer));
  });
}

/** A Supabase read made outside React Query (`{ data, error }`), with the same retries and limit. */
export async function readWithRetry<T extends { error: unknown }>(
  read: () => PromiseLike<T>,
): Promise<T> {
  const startedAt = Date.now();
  for (let failures = 0; ; failures++) {
    let result: T;
    try {
      result = await withDeadline(read(), Math.max(0, READ_BUDGET_MS - (Date.now() - startedAt)));
    } catch (error) {
      if (!(error instanceof ReadTimeoutError)) throw error;
      return { data: null, error } as unknown as T;
    }
    if (!result.error || !readRetry(failures, result.error)) return result;
    const delay = readRetryDelay(failures);
    if (Date.now() - startedAt + delay >= READ_BUDGET_MS) return result;
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
}

/** Only what is used of React Query's client: this file stays free of framework imports. */
type QueryLike = { state: { data: unknown; status: string; fetchFailureCount: number } };
type PolicyClient = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  defaultQueryOptions: (options: any) => any;
  getQueryCache: () => { get: (queryHash: string) => QueryLike | undefined };
};

/** Pass to `new QueryClient({ defaultOptions: { queries } })`. */
export const readQueryDefaults = {
  retry: readRetry,
  retryDelay: readRetryDelay,
  refetchOnReconnect: true,
} as const;

/**
 * Two rules React Query has no option for, applied to every query of this client:
 *
 * - Time limit: all the tries of one read together take at most {@link READ_BUDGET_MS}.
 * - Offline: a read with nothing to show yet fails instead of pausing. A paused query is
 *   neither loading nor failed and has no data, which pages read as "not found" or "nothing
 *   here". Failed, it shows the page's error state (worded for offline) and React Query runs
 *   it again on reconnect. A page that already has data keeps it and refreshes on reconnect.
 */
export function applyReadPolicy<C extends PolicyClient>(client: C): C {
  const defaultQueryOptions = client.defaultQueryOptions.bind(client);
  /** Time each running read has used in its failed tries and their backoff. */
  const used = new WeakMap<QueryLike, number>();

  client.defaultQueryOptions = (options) => {
    if (options._defaulted) return options;
    const defaulted = defaultQueryOptions(options);
    const findQuery = () => client.getQueryCache().get(defaulted.queryHash);

    if (!options.networkMode) {
      defaulted.networkMode = findQuery()?.state.data === undefined ? "always" : "online";
    }

    const { refetchInterval, queryFn } = defaulted;
    if (refetchInterval) {
      defaulted.refetchInterval = (query: QueryLike) => {
        const ms = typeof refetchInterval === "function" ? refetchInterval(query) : refetchInterval;
        const nothingToShow = query.state.status === "error" && query.state.data === undefined;
        return ms && nothingToShow ? Math.max(ms, FAILED_POLL_MS) : ms;
      };
    }

    if (typeof queryFn === "function") {
      defaulted.queryFn = async (context: unknown) => {
        const query = findQuery();
        const failures = query?.state.fetchFailureCount ?? 0;
        const spent =
          query && failures > 0 ? (used.get(query) ?? 0) + readRetryDelay(failures - 1) : 0;
        const startedAt = Date.now();
        try {
          return await withDeadline(queryFn(context), Math.max(0, READ_BUDGET_MS - spent));
        } catch (error) {
          const total = spent + Date.now() - startedAt;
          if (query) used.set(query, total);
          if (
            error &&
            typeof error === "object" &&
            total + readRetryDelay(failures) >= READ_BUDGET_MS
          )
            outOfTime.add(error);
          throw error;
        }
      };
    }
    return defaulted;
  };
  return client;
}

/**
 * A failed read with nothing to show: the page's error state. When an earlier answer is
 * still on screen, a failed refresh must not replace it. An earlier "none" (null) does not
 * count: something may exist by now, so the page says it could not check.
 */
export function readFailed(query: { isError: boolean; data?: unknown }): boolean {
  return query.isError && query.data == null;
}

/**
 * There is an answer to show, even when the last refresh failed. Wait with this, not with
 * `isSuccess`: after a failed refresh React Query keeps the data but `isSuccess` is false, so
 * the page would go blank or load forever. With {@link readFailed} it covers every state:
 * failed, answered, or still loading. Keep `isSuccess` where only a fresh read is safe
 * (checkout, payment and one-time writes).
 */
export function hasAnswer(query: { isSuccess: boolean; data?: unknown }): boolean {
  return query.isSuccess || query.data != null;
}
