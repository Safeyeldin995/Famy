type QueryState = { isPending: boolean; isError: boolean; data?: unknown };

/** The apply flow waits for the companion flag and, when on, its price range. */
export function companionGateStatus(
  allow: QueryState,
  range: QueryState,
): "ready" | "loading" | "error" {
  if (allow.isError) return "error";
  if (allow.isPending) return "loading";
  if (!allow.data) return "ready";
  if (range.isError) return "error";
  return range.isPending ? "loading" : "ready";
}
