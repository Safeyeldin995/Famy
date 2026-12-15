import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { ElderCareCareType } from "@/lib/provider/elderCareTerms";

/** Care type (nurse or companion) per provider, for elder-care cards, profiles and booking. */
export function useElderCareProviderTypes(providerIds: string[], enabled = true) {
  const ids = [...new Set(providerIds.filter(Boolean))].sort();
  return useQuery({
    queryKey: ["elder-care-provider-terms", ids],
    enabled: enabled && ids.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("elder_care_provider_terms", {
        p_provider_ids: ids,
      } as never);
      if (error) throw error;
      const map: Record<string, ElderCareCareType | null> = {};
      for (const row of (data ?? []) as { provider_id: string; care_type: ElderCareCareType | null }[])
        map[row.provider_id] = row.care_type;
      return map;
    },
  });
}
