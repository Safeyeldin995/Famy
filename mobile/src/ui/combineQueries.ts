import { readFailed } from "@shared/query/readPolicy";

type QueryLike = {
  isError: boolean;
  data?: unknown;
  isLoading?: boolean;
  refetch: () => unknown;
};

/**
 * One loading/error state for several queries a screen depends on.
 * Uses isLoading only: a disabled query stays isPending forever and must not block the screen.
 * Retry refetches the failed queries only; disabled queries are never forced to run.
 */
export function combineQueries(queries: readonly QueryLike[]) {
  const isError = queries.some(readFailed);
  const isLoading = !isError && queries.some((q) => q.isLoading);
  return {
    isError,
    isLoading,
    isPending: isLoading,
    refetch: () =>
      Promise.all(
        queries
          // Only failed queries are retried: refetch() would force a disabled query to run.
          .filter((q) => q.isError)
          .map((q) => q.refetch()),
      ),
  };
}
