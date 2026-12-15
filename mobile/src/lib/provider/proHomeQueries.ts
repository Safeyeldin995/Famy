import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";

export type EligibilityRow = {
  service_id: string;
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

export type SubmitCompletion = { ok: boolean; complete?: boolean; errors?: Record<string, string> };

/** Server check of what the application still misses; the admin-flagged items come from here. */
export function useProviderSubmittable(providerId: string | undefined, enabled: boolean) {
  return useQuery({
    enabled: enabled && !!providerId,
    queryKey: ["provider-submittable", providerId],
    staleTime: 0,
    refetchOnMount: "always",
    queryFn: async (): Promise<SubmitCompletion> => {
      const { data, error } = await supabase.rpc(
        "provider_onboarding_submittable" as never,
        { p_provider_id: providerId } as never,
      );
      if (error) throw error;
      return data as unknown as SubmitCompletion;
    },
  });
}
