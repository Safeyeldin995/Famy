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
export type ElderCareCompanionRange = { min: number; max: number };

/** Companion hourly price range (EGP) from the server; null when unset. */
export function useElderCareCompanionPriceRange() {
  return useQuery({
    queryKey: ["settings", "elder_care_companion_price_range"],
    queryFn: async (): Promise<ElderCareCompanionRange | null> => {
      const { data, error } = await supabase.rpc("elder_care_companion_price_range" as never);
      if (error) throw error;
      const row = (Array.isArray(data) ? data[0] : data) as
        | { min_price?: number | string | null; max_price?: number | string | null }
        | null
        | undefined;
      const min = Number(row?.min_price);
      const max = Number(row?.max_price);
      return Number.isFinite(min) && Number.isFinite(max) && min > 0 && max >= min
        ? { min, max }
        : null;
    },
  });
}
