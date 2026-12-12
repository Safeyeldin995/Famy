import { isAuthRetryableFetchError } from "@supabase/supabase-js";

/** True for connectivity failures (offline, timeout, DNS); false for server or data errors. */
export function isNetworkError(error: unknown): boolean {
  if (!error) return false;
  if (isAuthRetryableFetchError(error)) return true;
  const e = error as { name?: unknown; message?: unknown };
  if (e.name === "TypeError") return true;
  const message = typeof e.message === "string" ? e.message : "";
  return /network request failed|failed to fetch|network error|timed out|timeout|offline|internet/i.test(
    message,
  );
}
