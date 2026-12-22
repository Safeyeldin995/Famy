import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Stethoscope } from "lucide-react";
import { AdminLink as Link } from "@/components/admin/AdminNavigation";
import { supabase } from "@/integrations/supabase/client";

const NURSING_DOC_TYPES = ["nursing_syndicate_card", "nursing_qualification"] as const;

type PendingNursingDoc = {
  id: string;
  provider_id: string;
  type: string;
  provider: { profile: { full_name: string | null } | null } | null;
};

/** Pending nurse credential uploads (syndicate card and qualification). */
export function AdminPendingNursingDocuments() {
  const { t } = useTranslation();
  const q = useQuery({
    queryKey: ["admin-pending-nursing-documents"],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("provider_documents")
        .select("id, provider_id, type, provider:providers(profile:profiles(full_name))")
        .in("type", [...NURSING_DOC_TYPES])
        .eq("status", "pending")
        .order("created_at", { ascending: true })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as PendingNursingDoc[];
    },
  });
  if (!q.data?.length) return null;
  return (
    <section
      className="grid gap-2 rounded-2xl border border-border bg-surface p-4"
      aria-labelledby="pending-nursing-docs-title"
      data-testid="admin-nursing-doc-queue"
    >
      <h2 id="pending-nursing-docs-title" className="flex items-center gap-2 text-sm font-bold">
        <Stethoscope size={16} aria-hidden />
        {t("admin.providers.nurseVerificationQueue", { count: q.data.length })}
      </h2>
      <ul className="grid gap-1">
        {q.data.map((doc) => (
          <li key={doc.id}>
            <Link
              to={"/admin/provider/$id" as const}
              params={{ id: doc.provider_id }}
              hash="admin-provider-credentials"
              className="focus-ring flex min-h-11 items-center justify-between gap-2 rounded-xl px-2 text-sm hover:bg-surface-2"
            >
              <span className="min-w-0 break-words font-semibold">
                {doc.provider?.profile?.full_name || t("admin.provider.unnamed")}
              </span>
              <span className="min-w-0 break-words text-muted-foreground">
                {t(`providerDocuments.${doc.type}`)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}