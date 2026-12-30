import type { MyProviderQueryDeps } from "@/lib/provider/fetchMyProvider";
import { MY_PROVIDER_SCALAR_COLUMNS } from "@/lib/provider/myProviderSelect";

/** Scalar names from a Supabase select string (ignores relation embeds). */
export function scalarColumnsFromSelect(select: string): string[] {
  const beforeRelations = select.split(/\bprofile:/)[0] ?? select;
  return beforeRelations
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

/** Pre-#1079 web select (regression tests only). */
export const LEGACY_MY_PROVIDER_SELECT_WITHOUT_BOOKING_RULES = `${MY_PROVIDER_SCALAR_COLUMNS.filter(
  (column) =>
    column !== "buffer_minutes" &&
    column !== "min_notice_hours" &&
    column !== "max_advance_days" &&
    column !== "max_children_per_booking",
).join(", ")}, profile:profiles(*), ratings:ratings_summary(*), trust:trust_scores(*)`;

export function createMyProviderQueryFake(fullRow: Record<string, unknown>): {
  lastSelect: () => string;
  deps: MyProviderQueryDeps;
} {
  let lastSelect = "";
  return {
    lastSelect: () => lastSelect,
    deps: {
      getUserId: async () => "user-1",
      load: (_userId, select) => {
        lastSelect = select;
        const keys = scalarColumnsFromSelect(select);
        const data = Object.fromEntries(keys.map((key) => [key, fullRow[key]]));
        return Promise.resolve({ data, error: null });
      },
    },
  };
}