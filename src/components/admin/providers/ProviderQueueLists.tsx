import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { AdminLink as Link } from "@/components/admin/AdminNavigation";
import { AdminResponsiveTable, type AdminColumn } from "@/components/admin/AdminTable";
import { AdminEmptyState } from "@/components/admin/AdminEmptyState";
import { AdminQueryError } from "@/components/admin/AdminQueryError";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import { adminDate } from "@/components/admin/adminPresentation";
import { providerStatusTone } from "@/components/admin/providers/providerStatus";
import { documentName } from "@/components/admin/providers/reviewItems";
import {
  usePendingCertificateQueue,
  usePendingDocumentQueue,
  type PendingCertificateProvider,
  type PendingDocumentRow,
} from "@/lib/db/admin-provider-queues";
import { currentLang } from "@/lib/i18n";

function Loading() {
  return (
    <div className="space-y-2" role="status" aria-busy="true">
      {Array.from({ length: 3 }).map((_, i) => (
        <div key={i} className="h-16 animate-pulse rounded-xl bg-muted" />
      ))}
    </div>
  );
}

const nameLink = "focus-ring inline-flex min-h-11 items-center break-words font-bold";

/** «مستندات للمراجعة»: one row per pending document, the number its badge shows. */
export function PendingDocumentQueue() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const q = usePendingDocumentQueue();
  if (q.isPending) return <Loading />;
  if (q.isError)
    return (
      <AdminQueryError
        message={t("admin.providers.loadError")}
        error={q.error}
        onRetry={() => q.refetch()}
      />
    );
  if (q.data.length === 0) return <AdminEmptyState title={t("admin.providers.noResults")} />;
  const columns: AdminColumn<PendingDocumentRow>[] = [
    {
      key: "provider",
      header: t("adminReview.columnProvider"),
      primary: true,
      cell: (row) => (
        <Link
          to={"/admin/provider/$id" as const}
          params={{ id: row.provider_id }}
          hash="admin-provider-documents"
          className={nameLink}
        >
          {row.provider?.profile?.full_name || t("admin.provider.unnamed")}
        </Link>
      ),
    },
    { key: "document", header: t("adminReview.documents"), cell: (row) => documentName(t, row) },
    {
      key: "uploaded",
      header: t("adminReview.uploadedAt"),
      nowrap: true,
      cell: (row) => (row.created_at ? adminDate(row.created_at, currentLang(), false) : "—"),
    },
  ];
  return (
    <AdminResponsiveTable
      rows={q.data}
      columns={columns}
      rowKey={(row) => row.id}
      rowTestId="admin-row"
      onRowClick={(row) =>
        void nav({
          to: "/admin/provider/$id" as never,
          params: { id: row.provider_id } as never,
          hash: "admin-provider-documents",
        })
      }
    />
  );
}

/**
 * «شهادات للمراجعة»: providers with a certificate waiting, without applications
 * in review (those are decided with the application). Same list as its badge.
 */
export function PendingCertificateQueue() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const q = usePendingCertificateQueue();
  if (q.isPending) return <Loading />;
  if (q.isError)
    return (
      <AdminQueryError
        message={t("admin.providers.loadError")}
        error={q.error}
        onRetry={() => q.refetch()}
      />
    );
  if (q.data.length === 0) return <AdminEmptyState title={t("admin.providers.noResults")} />;
  const columns: AdminColumn<PendingCertificateProvider>[] = [
    {
      key: "provider",
      header: t("adminReview.columnProvider"),
      primary: true,
      cell: (row) => (
        <Link
          to={"/admin/provider/$id" as const}
          params={{ id: row.provider_id }}
          hash="admin-provider-credentials"
          className={nameLink}
        >
          {row.full_name || t("admin.provider.unnamed")}
        </Link>
      ),
    },
    {
      key: "status",
      header: t("adminReview.columnStatus"),
      badge: true,
      cell: (row) => (
        <AdminStatusBadge tone={providerStatusTone(row.onboarding_status ?? "")} className="text-[13px]">
          {row.onboarding_status
            ? String(t("pro.onboardingWizard.status." + row.onboarding_status, row.onboarding_status))
            : t("admin.providers.pending")}
        </AdminStatusBadge>
      ),
    },
    {
      key: "certificates",
      header: t("adminReview.certificates"),
      cell: (row) => <span className="break-words">{row.titles.join(t("adminReview.listComma"))}</span>,
    },
  ];
  return (
    <AdminResponsiveTable
      rows={q.data}
      columns={columns}
      rowKey={(row) => row.provider_id}
      rowTestId="admin-row"
      onRowClick={(row) =>
        void nav({
          to: "/admin/provider/$id" as never,
          params: { id: row.provider_id } as never,
          hash: "admin-provider-credentials",
        })
      }
    />
  );
}
