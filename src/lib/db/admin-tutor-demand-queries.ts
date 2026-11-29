import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type TutorDemandRow = {
  service_id: string;
  service_name_ar: string | null;
  service_name_en: string | null;
  subject_name_ar: string | null;
  subject_name_en: string | null;
  curriculum_name_ar: string | null;
  curriculum_name_en: string | null;
  level_label_ar: string | null;
  level_label_en: string | null;
  service_mode: string;
  open_requests: number;
  customers: number;
  last_requested_at: string;
};

export type TutorDemandCategory = { id: string; slug: string; name_ar: string; name_en: string };

export type TutorDemandItem = TutorDemandRow & { category: TutorDemandCategory | null };

export type TutorDemandFilters = { categoryId: string; mode: "all" | "online" | "in_person" };

/** Most-wanted first: open requests, then distinct customers, then the latest request. */
export function sortTutorDemand(items: TutorDemandItem[]): TutorDemandItem[] {
  return [...items].sort(
    (a, b) =>
      b.open_requests - a.open_requests ||
      b.customers - a.customers ||
      b.last_requested_at.localeCompare(a.last_requested_at),
  );
}

export function filterTutorDemand(
  items: TutorDemandItem[],
  { categoryId, mode }: TutorDemandFilters,
): TutorDemandItem[] {
  return items.filter(
    (item) =>
      (categoryId === "all" || item.category?.id === categoryId) &&
      (mode === "all" || item.service_mode === mode),
  );
}

export function useAdminTutorDemand() {
  return useQuery({
    queryKey: ["admin", "tutor-demand"],
    queryFn: async (): Promise<TutorDemandItem[]> => {
      const { data, error } = await (supabase.rpc as any)("admin_tutor_demand_summary");
      if (error) throw error;
      const rows = ((data ?? []) as TutorDemandRow[]).map((row) => ({
        ...row,
        open_requests: Number(row.open_requests ?? 0),
        customers: Number(row.customers ?? 0),
      }));
      const serviceIds = [...new Set(rows.map((row) => row.service_id))];
      const categories = new Map<string, TutorDemandCategory | null>();
      if (serviceIds.length) {
        const { data: services, error: servicesError } = await supabase
          .from("services")
          .select("id, category:categories(id, slug, name_ar, name_en)")
          .in("id", serviceIds);
        if (servicesError) throw servicesError;
        for (const service of (services ?? []) as {
          id: string;
          category: TutorDemandCategory | null;
        }[]) {
          categories.set(service.id, service.category ?? null);
        }
      }
      return sortTutorDemand(
        rows.map((row) => ({ ...row, category: categories.get(row.service_id) ?? null })),
      );
    },
  });
}
