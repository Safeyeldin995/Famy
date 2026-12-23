import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/**
 * The provider work queues that have their own tab under «مقدمو الخدمة»
 * (/admin/providers?queue=...). Each tab lists exactly what its badge counts.
 */
export const PROVIDER_QUEUE_TABS = [
  "pending_documents",
  "pending_teaching_groups",
  "pending_certificates",
] as const;
export type ProviderQueueTab = (typeof PROVIDER_QUEUE_TABS)[number];

export function isProviderQueueTab(value: unknown): value is ProviderQueueTab {
  return PROVIDER_QUEUE_TABS.includes(value as ProviderQueueTab);
}

/** Applications in review: their certificates are decided on the application page. */
const IN_REVIEW = new Set(["SUBMITTED", "UNDER_REVIEW"]);

type ProviderName = { profile: { full_name: string | null } | null } | null;

export type PendingDocumentRow = {
  id: string;
  provider_id: string;
  type: string;
  created_at: string | null;
  provider: ProviderName;
};

export type PendingCertificateProvider = {
  provider_id: string;
  full_name: string | null;
  onboarding_status: string | null;
  titles: string[];
};

async function queueProviderIds(queue: string): Promise<string[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase.rpc as any)("admin_work_queue_provider_ids", {
    p_queue: queue,
  });
  if (error) throw error;
  return ((data ?? []) as { provider_id: string }[]).map((row) => row.provider_id);
}

/**
 * «مستندات للمراجعة»: one row per pending document of an approved provider. The
 * providers come from admin_work_queue_provider_ids('pending_documents'), the
 * same rule as the pending_documents count, and the count is per document.
 */
export function usePendingDocumentQueue(opts: { enabled?: boolean } = {}) {
  return useQuery({
    enabled: opts.enabled ?? true,
    queryKey: ["admin", "provider-queue", "pending_documents"],
    queryFn: async () => {
      const providerIds = await queueProviderIds("pending_documents");
      if (providerIds.length === 0) return [] as PendingDocumentRow[];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from("provider_documents")
        .select("id, provider_id, type, created_at, provider:providers(profile:profiles(full_name))")
        .eq("status", "pending")
        .in("provider_id", providerIds)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return (data ?? []) as PendingDocumentRow[];
    },
  });
}

/**
 * «شهادات للمراجعة»: providers with a certificate waiting for a decision
 * (admin_work_queue_provider_ids('pending_certificates')), without applications
 * in review. Those are counted once, in «طلبات الانضمام», and their
 * certificates are decided on the application page. The sidebar badge is the
 * length of this list.
 */
export function usePendingCertificateQueue(opts: { enabled?: boolean } = {}) {
  return useQuery({
    enabled: opts.enabled ?? true,
    queryKey: ["admin", "provider-queue", "pending_certificates"],
    queryFn: async () => {
      const providerIds = await queueProviderIds("pending_certificates");
      if (providerIds.length === 0) return [] as PendingCertificateProvider[];
      const [providers, certificates] = await Promise.all([
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (supabase as any)
          .from("providers")
          .select("id, onboarding_status, profile:profiles(full_name)")
          .in("id", providerIds),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (supabase as any)
          .from("provider_certificates")
          .select("provider_id, title, created_at")
          .eq("status", "pending")
          .in("provider_id", providerIds)
          .order("created_at", { ascending: true }),
      ]);
      if (providers.error) throw providers.error;
      if (certificates.error) throw certificates.error;
      const titles = new Map<string, string[]>();
      for (const row of (certificates.data ?? []) as { provider_id: string; title: string }[]) {
        titles.set(row.provider_id, [...(titles.get(row.provider_id) ?? []), row.title]);
      }
      return (
        (providers.data ?? []) as {
          id: string;
          onboarding_status: string | null;
          profile: { full_name: string | null } | null;
        }[]
      )
        .filter((row) => !IN_REVIEW.has(row.onboarding_status ?? ""))
        .map((row) => ({
          provider_id: row.id,
          full_name: row.profile?.full_name ?? null,
          onboarding_status: row.onboarding_status,
          titles: titles.get(row.id) ?? [],
        }))
        .sort((a, b) => (a.full_name ?? "").localeCompare(b.full_name ?? ""));
    },
    refetchInterval: 60_000,
  });
}
