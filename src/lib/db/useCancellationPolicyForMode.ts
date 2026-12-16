import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type CancellationPolicyRow = {
  fee_mode?: string;
  fee_value?: number;
  free_cancel_hours?: number;
} | null;

/** Live cancellation_policy_for() slice for customer-facing copy (web). */
export function useCancellationPolicyForMode(
  serviceMode: "in_person" | "online" = "in_person",
  enabled = true,
) {
  return useQuery({
    enabled,
    queryKey: ["cancellation-policy", serviceMode],
    staleTime: 10 * 60_000,
    queryFn: async (): Promise<CancellationPolicyRow> => {
      // Typed client lags migration; RPC exists in Production (cancellation_policy_for).
      const { data, error } = await (
        supabase as unknown as {
          rpc: (
            fn: string,
            args: { p_service_mode: string },
          ) => ReturnType<typeof supabase.rpc>;
        }
      ).rpc("cancellation_policy_for", { p_service_mode: serviceMode });
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      return (row ?? null) as CancellationPolicyRow;
    },
  });
}