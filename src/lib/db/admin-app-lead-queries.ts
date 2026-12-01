import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/** «بلغني» requests from the website (#727). Admins only (RLS). */
export type AppLaunchLead = {
  id: string;
  phone: string;
  area: string;
  door: string;
  full_name: string | null;
  created_at: string;
  contacted_at: string | null;
};

const KEY = ["admin", "app-launch-leads"] as const;

export function useAdminAppLaunchLeads() {
  return useQuery({
    queryKey: KEY,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("app_launch_leads" as never)
        .select("id, phone, area, door, full_name, created_at, contacted_at")
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) throw error;
      return (data ?? []) as unknown as AppLaunchLead[];
    },
  });
}

export function useSetAppLaunchLeadContacted() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, contacted }: { id: string; contacted: boolean }) => {
      const { error } = await supabase.rpc(
        "admin_set_app_launch_lead_contacted" as never,
        {
          p_lead_id: id,
          p_contacted: contacted,
        } as never,
      );
      if (error) throw error;
    },
    onSuccess: () => {
      // Also refreshes the waiting count behind the home card and sidebar badge.
      void qc.invalidateQueries({ queryKey: KEY });
    },
  });
}

/** «بلغني» requests nobody has called yet: home card and sidebar badge (#768). */
export function useAdminAppLeadsWaitingCount(enabled = true) {
  return useQuery({
    queryKey: [...KEY, "waiting-count"],
    enabled,
    queryFn: async () => {
      const { count, error } = await supabase
        .from("app_launch_leads" as never)
        .select("id", { count: "exact", head: true })
        .is("contacted_at", null);
      if (error) throw error;
      return count ?? 0;
    },
    refetchInterval: 60_000,
  });
}
