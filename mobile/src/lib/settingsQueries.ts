import { useQuery } from "@tanstack/react-query";
import { supabase } from "./supabase";

export function useElderCareAllowCompanions() {
  return useQuery({
    queryKey: ["settings", "elder_care_allow_companions"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("elder_care_allow_companions");
      if (error) throw error;
      return Boolean(data);
    },
  });
}