/** Read-only counts for the tab badges of the operations pages. */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { AdminCustomerFilter } from "@/lib/db/admin-queries";

async function countBookings(statuses?: string[]) {
  let q: any = supabase.from("bookings").select("id", { count: "exact", head: true });
  if (statuses) q = q.in("status", statuses);
  const { count, error } = await q;
  if (error) throw error;
  return (count ?? 0) as number;
}

/** Keyed under ["admin","bookings"], so every booking action refreshes it. */
export function useOpsBookingTabCounts(activeNow: string[]) {
  return useQuery({
    queryKey: ["admin", "bookings", "tab-counts"],
    queryFn: async () => {
      const [all, problems, pending, active_now] = await Promise.all([
        countBookings(),
        countBookings(["disputed", "no_show"]),
        countBookings(["pending"]),
        countBookings(activeNow),
      ]);
      return { "": all, problems, pending, active_now };
    },
  });
}

const CUSTOMER_FILTERS: AdminCustomerFilter[] = [
  "all",
  "active",
  "suspended",
  "has_bookings",
  "no_bookings",
];

export function useOpsCustomerTabCounts(query: string) {
  const q = query.trim();
  return useQuery({
    queryKey: ["admin", "customers", "tab-counts", q],
    queryFn: async () => {
      const totals = await Promise.all(
        CUSTOMER_FILTERS.map(async (filter) => {
          const { data, error } = await (supabase.rpc as any)("admin_customers_list", {
            p_query: q,
            p_filter: filter,
            p_limit: 1,
            p_offset: 0,
          });
          if (error) throw error;
          return [filter, Number((data as { total: number }).total ?? 0)] as const;
        }),
      );
      return Object.fromEntries(totals) as Record<AdminCustomerFilter, number>;
    },
  });
}
