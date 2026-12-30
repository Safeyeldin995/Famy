import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { fetchProviderSubmittable } from "@shared/provider/applyServerMissing";
import {
  REVIEW_ROUND_START_STATUSES,
  reviewRoundStart,
  type SubmitCompletion,
} from "@shared/provider/changesHomeModel";

export type EligibilityRow = {
  service_id: string;
  service_mode?: string | null;
  is_eligible: boolean;
  failure_reasons?: string[] | null;
  service_name_ar?: string | null;
  service_name_en?: string | null;
};

export function useMyMarketplaceEligibility(providerId: string | undefined) {
  return useQuery({
    enabled: !!providerId,
    queryKey: ["provider-marketplace-eligibility", providerId],
    queryFn: async (): Promise<EligibilityRow[]> => {
      const { data, error } = await supabase.rpc(
        "provider_marketplace_eligibility" as never,
        { p_provider_id: providerId } as never,
      );
      if (error) throw error;
      return ((data as unknown) ?? []) as EligibilityRow[];
    },
  });
}

export function useMyProviderZones(providerId: string | undefined) {
  return useQuery({
    enabled: !!providerId,
    queryKey: ["provider-zones", providerId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("zone_providers")
        .select("zone_id")
        .eq("provider_id", providerId!);
      if (error) throw error;
      return data ?? [];
    },
  });
}

export type { SubmitCompletion };

/** Server check of what the application still misses; the admin-flagged items come from here. */
export function useProviderSubmittable(providerId: string | undefined, enabled: boolean) {
  return useQuery({
    enabled: enabled && !!providerId,
    queryKey: ["provider-submittable", providerId],
    staleTime: 0,
    refetchOnMount: "always",
    queryFn: () => fetchProviderSubmittable(supabase, providerId!),
  });
}

/**
 * When the current review round began: the latest submission or approval
 * (provider_onboarding_events). Rows rejected before it are not highlighted again.
 */
export function useReviewRoundStart(providerId: string | undefined) {
  return useQuery({
    enabled: !!providerId,
    queryKey: ["provider-review-round-start", providerId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("provider_onboarding_events")
        .select("new_status, created_at")
        .eq("provider_id", providerId!)
        .in("new_status", [...REVIEW_ROUND_START_STATUSES])
        .order("created_at", { ascending: false })
        .limit(1);
      if (error) throw error;
      return reviewRoundStart((data ?? []) as { new_status: string | null; created_at: string | null }[]);
    },
  });
}
