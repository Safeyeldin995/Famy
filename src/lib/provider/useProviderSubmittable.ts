import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchProviderSubmittable } from "./applyServerMissing";

export function useProviderSubmittable(providerId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["provider-submittable", providerId],
    enabled,
    staleTime: 0,
    refetchOnMount: "always",
    queryFn: () => fetchProviderSubmittable(supabase, providerId),
  });
}
