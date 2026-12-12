type QueryLike = {
  isError: boolean;
  isPending?: boolean;
  isLoading?: boolean;
  refetch: () => unknown;
};

/**
 * One loading/error state for several queries a screen depends on.
 * Retry refetches every query so a single failed request cannot leave the screen blank.
 */
export function combineQueries(queries: readonly QueryLike[]) {
  const isError = queries.some((q) => q.isError);
  const isLoading = !isError && queries.some((q) => q.isLoading || q.isPending);
  return {
    isError,
    isLoading,
    isPending: isLoading,
    refetch: () => Promise.all(queries.map((q) => q.refetch())),
  };
}
