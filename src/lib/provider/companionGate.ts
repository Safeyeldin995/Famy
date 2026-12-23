import { readFailed } from "../query/readPolicy";

type QueryState = { isPending: boolean; isError: boolean; data?: unknown };

/** The apply flow waits for the companion flag and, when on, its price range. */
export function companionGateStatus(
  allow: QueryState,
  range: QueryState,
): "ready" | "loading" | "error" {
  if (readFailed(allow)) return "error";
  if (allow.isPending) return "loading";
  if (!allow.data) return "ready";
  if (readFailed(range)) return "error";
  return range.isPending ? "loading" : "ready";
}
