import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { isQaFixtureName } from "@/lib/catalog/qaCatalog";
import type { ServiceZone } from "./serviceZones";

/** Active zones with boundaries for client-side pin ↔ area checks (mirrors resolve_zone). */
export function useActiveServiceZones() {
  return useQuery({
    queryKey: ["active-service-zones"],
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("zones")
        .select("id, name_en, name_ar, boundary_type, polygon, center_lat, center_lng, radius_km")
        .eq("is_active", true)
        .order("name_en");
      if (error) throw error;
      return ((data ?? []) as ServiceZone[]).filter((z) => !isQaFixtureName(z.name_en, z.name_ar));
    },
  });
}
