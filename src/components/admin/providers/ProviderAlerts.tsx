import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, ChevronDown } from "lucide-react";
import { AdminLink as Link } from "@/components/admin/AdminNavigation";
import { supabase } from "@/integrations/supabase/client";
import { useAdminIdentityConflicts } from "@/lib/db/admin-queries";

const NURSING_DOC_TYPES = ["nursing_syndicate_card", "nursing_qualification"] as const;

type Pending = {
  id: string;
  provider_id: string;
  type?: string;
  title?: string;
  provider: { profile: { full_name: string | null } | null } | null;
};

/** Pending nurse credential uploads (syndicate card and qualification). */
function usePendingNursingDocuments() {
  return useQuery({
    queryKey: ["admin-pending-nursing-documents"],
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from("provider_documents")
        .select("id, provider_id, type, provider:providers(profile:profiles(full_name))")
        .in("type", [...NURSING_DOC_TYPES])
        .eq("status", "pending")
        .order("created_at", { ascending: true })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as Pending[];
    },
  });
}

/** Certificates waiting for a decision, with the same server rule as the sidebar badge. */
function usePendingCertificates() {
  return useQuery({
    queryKey: ["admin-pending-certificates"],
    queryFn: async () => {
      // Same server rule as the «شهادات تحتاج مراجعة» badge (admin_work_queue_provider_ids):
      // deleted accounts, rejected providers and non-provider identities are left out.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const ids = await (supabase.rpc as any)("admin_work_queue_provider_ids", {
        p_queue: "pending_certificates",
      });
      if (ids.error) throw ids.error;
      const providerIds = ((ids.data ?? []) as { provider_id: string }[]).map((r) => r.provider_id);
      if (providerIds.length === 0) return [] as Pending[];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from("provider_certificates")
        .select("id, provider_id, title, provider:providers(profile:profiles(full_name))")
        .eq("status", "pending")
        .in("provider_id", providerIds)
        .order("created_at", { ascending: true })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as Pending[];
    },
  });
}

const rowLink =
  "focus-ring flex min-h-11 flex-wrap items-center justify-between gap-x-3 rounded-xl px-2 text-[14px] hover:bg-muted";

/**
 * One banner above the providers table for everything that needs a look but is
 * not a row of the list. Closed until the admin opens it; hidden when empty.
 */
export function ProviderAlerts() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const nursing = usePendingNursingDocuments().data ?? [];
  const certificates = usePendingCertificates().data ?? [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const conflicts = (useAdminIdentityConflicts().data ?? []) as any[];
  const titles = [
    nursing.length ? t("admin.providers.nurseVerificationQueue", { count: nursing.length }) : null,
    certificates.length
      ? t("providerCredentials.admin.pendingCount", { count: certificates.length })
      : null,
    conflicts.length ? `${t("adminReview.identityConflicts")}: ${conflicts.length}` : null,
  ].filter(Boolean);
  if (titles.length === 0) return null;
  return (
    <section data-testid="admin-provider-alerts" className="rounded-[18px] bg-surface">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="focus-ring flex min-h-12 w-full items-center gap-2 rounded-[18px] px-4 py-2 text-start text-[14px] font-bold"
      >
        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
        <span className="min-w-0 flex-1">{titles.join(" · ")}</span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>
      {open ? (
        <div className="space-y-3 px-3 pb-3">
          {nursing.length ? (
            <ul data-testid="admin-nursing-doc-queue">
              {nursing.map((doc) => (
                <li key={doc.id}>
                  <Link
                    to={"/admin/provider/$id" as const}
                    params={{ id: doc.provider_id }}
                    hash="admin-provider-documents"
                    className={rowLink}
                  >
                    <span className="min-w-0 break-words font-semibold">
                      {doc.provider?.profile?.full_name || t("admin.provider.unnamed")}
                    </span>
                    <span className="text-muted-foreground">
                      {t(`providerDocuments.${doc.type}`)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
          {certificates.length ? (
            <ul>
              {certificates.map((certificate) => (
                <li key={certificate.id}>
                  <Link
                    to={"/admin/provider/$id" as const}
                    params={{ id: certificate.provider_id }}
                    hash="admin-provider-credentials"
                    className={rowLink}
                  >
                    <span className="min-w-0 break-words font-semibold">
                      {certificate.provider?.profile?.full_name || t("admin.provider.unnamed")}
                    </span>
                    <span className="min-w-0 break-words text-muted-foreground">
                      {certificate.title}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
          {conflicts.length ? (
            <ul aria-label={t("adminReview.identityConflicts")}>
              {conflicts.map((conflict) => (
                <li key={`${conflict.user_id}-${conflict.issue_code}`} className="px-2 py-2">
                  <p className="break-words text-[14px] font-bold">
                    {conflict.full_name || conflict.user_id}
                  </p>
                  <p className="text-[13px] text-destructive">
                    {String(
                      t(
                        `adminReview.identityConflictTypes.${conflict.issue_code}`,
                        t("adminReview.identityConflictTypes.unknown"),
                      ),
                    )}
                  </p>
                  {conflict.provider_id ? (
                    <Link
                      to={"/admin/provider/$id" as const}
                      params={{ id: conflict.provider_id }}
                      className="focus-ring inline-flex min-h-11 items-center text-[13px] font-bold text-brand-text underline"
                    >
                      {t("adminReview.reviewApplication")}
                    </Link>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
