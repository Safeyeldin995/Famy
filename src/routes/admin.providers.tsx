import { AdminLink as Link } from "@/components/admin/AdminNavigation";
import { createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  useAdminCategories,
  useAdminProviders,
  useSetProviderActive,
  type AdminProviderFilter,
} from "@/lib/db/admin-queries";
import { Search, ChevronRight, ChevronLeft } from "lucide-react";
import { AdminQueryError } from "@/components/admin/AdminQueryError";
import { AdminReasonSheet } from "@/components/admin/AdminReasonSheet";
import { AdminConfirmModal } from "@/components/admin/AdminConfirmModal";
import { AdminPage } from "@/components/admin/AdminPage";
import { AdminResponsiveTable, type AdminColumn } from "@/components/admin/AdminTable";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import { AdminEmptyState } from "@/components/admin/AdminEmptyState";
import { ProviderAlerts } from "@/components/admin/providers/ProviderAlerts";
import {
  PendingCertificateQueue,
  PendingDocumentQueue,
} from "@/components/admin/providers/ProviderQueueLists";
import { isProviderQueueTab } from "@/lib/db/admin-provider-queues";
import { ProviderTabs } from "@/components/admin/providers/ProviderTabs";
import { providerStatusTone } from "@/components/admin/providers/providerStatus";
import { adminErrorText } from "@/lib/admin/adminErrorText";
import { toast } from "sonner";
import { adminLocationLabel } from "@/components/admin/adminLocationLabel";
import { governorateName } from "@/lib/geo/egyptGovernorates";
import { currentLang } from "@/lib/i18n";
import { isProviderWorkQueueKey } from "@/lib/db/admin-work-queue";
import {
  visibleHomeDoors,
  type HomeCategoryId,
  homeCategoryDbSlug,
} from "@/lib/catalog/homeCategories";

export const Route = createFileRoute("/admin/providers")({ component: ProviderManagement });

function useDebounced(value: string, ms: number) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), ms);
    return () => window.clearTimeout(id);
  }, [value, ms]);
  return debounced;
}

function ProviderManagement() {
  const nav = useNavigate();
  const { t } = useTranslation();
  const queueParam = useRouterState({
    select: (state) => (state.location.search as Record<string, unknown>).queue,
  });
  const queue = isProviderWorkQueueKey(queueParam) ? queueParam : undefined;
  // Documents, subject groups and certificates are tabs under «مقدمو الخدمة»: the
  // tab strip names the list, and each lists exactly what its badge counts.
  const queueTab = isProviderQueueTab(queue) ? queue : undefined;
  // «مقدمو الخدمة» in the sidebar opens the whole directory, «طلبات الانضمام» the pending ones.
  const view = useRouterState({
    select: (state) =>
      (state.location.search as Record<string, unknown>).view as string | undefined,
  });
  const defaultFilter: AdminProviderFilter = view === "all" ? "all" : "pending";
  const [filter, setFilter] = useState<AdminProviderFilter>(defaultFilter);
  useEffect(() => setFilter(defaultFilter), [defaultFilter]);
  const [categorySlug, setCategorySlug] = useState<HomeCategoryId | "">("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const debouncedQuery = useDebounced(query, 300);
  // Admin sees every door, including sections switched off for customers (e.g. school tutoring).
  const categoriesQ = useAdminCategories();
  const doorSlugs = visibleHomeDoors((categoriesQ.data ?? []).map((row) => row.slug));
  // Documents and certificates have lists of their own (one row per counted item).
  const ownList = queueTab === "pending_documents" || queueTab === "pending_certificates";
  // Not fetched on those tabs: their own lists replace the providers table.
  const q = useAdminProviders(
    queue ? "all" : filter,
    queue,
    debouncedQuery,
    page,
    undefined,
    categorySlug || undefined,
    { enabled: !ownList },
  );
  const setActive = useSetProviderActive();
  const [suspendTarget, setSuspendTarget] = useState<{ id: string; active: boolean } | null>(null);

  useEffect(() => {
    setPage(0);
  }, [debouncedQuery, filter, queue, categorySlug]);

  const categoryName = (slug: HomeCategoryId) => {
    const row = (categoriesQ.data ?? []).find((c) => c.slug === homeCategoryDbSlug(slug));
    const lang = currentLang();
    if (!row) return slug;
    return lang === "ar" ? row.name_ar || row.name_en : row.name_en || row.name_ar;
  };

  const rows = (q.data?.items ?? []) as any[];
  const total = q.data?.total ?? 0;
  const pageSize = 50;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const waiting = (p: any) => {
    const since = new Date(p.resubmitted_at ?? p.submitted_at ?? p.created_at).getTime();
    const hours = Math.max(0, Math.floor((Date.now() - since) / 3600000));
    return t("adminReview.waitingSince", {
      since:
        hours >= 48
          ? t("adminReview.sinceDays", { count: Math.floor(hours / 24) })
          : t("adminReview.sinceHours", { count: hours }),
    });
  };
  // Suspending sets is_verified and is_active to false, so the state comes from onboarding_status.
  const isSuspended = (p: any) => p.onboarding_status === "SUSPENDED";
  const isApproved = (p: any) => p.onboarding_status === "APPROVED";

  const columns: AdminColumn<any>[] = [
    {
      key: "name",
      header: t("adminReview.columnProvider"),
      primary: true,
      className: "min-w-36",
      cell: (p) => (
        <div className="min-w-0">
          <Link
            to={"/admin/provider/$id" as const}
            params={{ id: p.id }}
            className="focus-ring inline-flex min-h-11 items-center break-words font-bold"
          >
            {p.profile?.full_name || t("admin.providers.unnamed")}
          </Link>
          {p.profile?.phone ? (
            <p className="text-[13px] font-normal text-muted-foreground">
              <bdi dir="ltr">{p.profile.phone}</bdi>
            </p>
          ) : null}
          {isApproved(p) && p.customer_bookable === false ? (
            <p className="mt-1 text-[13px] font-bold text-amber-800">
              {p.customer_visibility_reason_ar
                ? String(p.customer_visibility_reason_ar)
                : t("admin.providers.notCustomerVisible")}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: "status",
      header: t("adminReview.columnStatus"),
      badge: true,
      cell: (p) => (
        <div>
          <AdminStatusBadge tone={providerStatusTone(p.onboarding_status)} className="text-[13px]">
            {p.onboarding_status
              ? String(t("pro.onboardingWizard.status." + p.onboarding_status, p.onboarding_status))
              : t("admin.providers.pending")}
          </AdminStatusBadge>
          {!p.is_verified && !isSuspended(p) ? (
            <p className="mt-1 text-[13px] text-muted-foreground">
              {p.resubmitted_at
                ? t("admin.providers.queueResubmitted")
                : t("admin.providers.queueNew")}
              {" · "}
              {waiting(p)}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: "place",
      header: t("adminReview.columnPlace"),
      cell: (p) => (
        <div>
          <p>
            {governorateName(p.governorate, currentLang()) ||
              adminLocationLabel(p.city, currentLang(), t)}
          </p>
          <p className="text-[13px] text-muted-foreground">
            {t("adminReview.yearsExperience", {
              count: Math.round(Number(p.years_experience ?? 0)),
            })}
          </p>
        </div>
      ),
    },
    {
      key: "record",
      header: t("adminReview.columnRecord"),
      cell: (p) => (
        <div>
          <p>
            ★ {Number(p.ratings?.rating_avg ?? 0).toFixed(1)} ·{" "}
            {t("admin.providers.jobs", { count: Number(p.ratings?.rating_count ?? 0) })}
          </p>
          <p className="text-[13px] text-muted-foreground">
            {t("admin.providers.trust", { score: Math.round(Number(p.trust?.score ?? 0)) })}
          </p>
        </div>
      ),
    },
  ];

  const rowActions = (p: any) =>
    !isApproved(p) && !isSuspended(p) ? (
      <Link
        to={"/admin/provider/$id" as const}
        params={{ id: p.id }}
        className="focus-ring inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-full border border-border px-4 text-[13px] font-bold"
      >
        {t("adminReview.reviewApplication")}
      </Link>
    ) : (
      <button
        type="button"
        disabled={setActive.isPending}
        onClick={() => setSuspendTarget({ id: p.id, active: isSuspended(p) })}
        className={`focus-ring min-h-11 whitespace-nowrap rounded-full border px-4 text-[13px] font-bold disabled:opacity-50 ${
          isSuspended(p) ? "border-foreground" : "border-destructive/40 text-destructive"
        }`}
      >
        {isSuspended(p) ? t("admin.providers.unsuspend") : t("admin.providers.suspend")}
      </button>
    );

  return (
    <AdminPage>
      {queueTab ? null : queue ? (
        <div className="flex flex-wrap items-center gap-2 text-[15px]">
          <span className="font-bold">{t("adminWorkQueue." + queue)}</span>
          <Link
            to={"/admin/providers" as const}
            search={{} as any}
            className="focus-ring inline-flex min-h-11 items-center rounded-full border border-border px-4 text-[13px] font-bold"
          >
            {t("adminReview.clearQueue")}
          </Link>
        </div>
      ) : (
        <ProviderTabs value={filter} onChange={setFilter} />
      )}
      {queueTab ? null : <ProviderAlerts />}

      {queueTab === "pending_documents" ? (
        <PendingDocumentQueue />
      ) : queueTab === "pending_certificates" ? (
        <PendingCertificateQueue />
      ) : null}

      <div className={ownList ? "hidden" : "flex flex-wrap items-center gap-2"}>
        <label className="flex min-h-11 min-w-0 flex-1 basis-60 items-center gap-2 rounded-xl border border-border bg-surface px-3">
          <Search className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("admin.providers.searchPlaceholder")}
            aria-label={t("admin.providers.searchPlaceholder")}
            className="min-h-11 w-full min-w-0 bg-transparent text-[15px] outline-none"
          />
        </label>
        {!queue && doorSlugs.length > 0 ? (
          <select
            value={categorySlug}
            onChange={(e) => setCategorySlug(e.target.value as HomeCategoryId | "")}
            aria-label={t("adminReview.categoryFilter")}
            className="focus-ring min-h-11 rounded-xl border border-border bg-surface px-3 text-[14px] font-bold"
          >
            <option value="">{t("admin.providers.filterAllDoors")}</option>
            {doorSlugs.map((slug) => (
              <option key={slug} value={slug}>
                {categoryName(slug)}
              </option>
            ))}
          </select>
        ) : null}
      </div>

      {ownList ? null : q.isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-16 animate-pulse rounded-xl bg-muted" />
          ))}
        </div>
      ) : q.isError ? (
        <AdminQueryError
          message={t("admin.providers.loadError")}
          error={q.error}
          onRetry={() => q.refetch()}
        />
      ) : rows.length === 0 ? (
        <AdminEmptyState title={t("admin.providers.noResults")} />
      ) : (
        <AdminResponsiveTable
          rows={rows}
          columns={columns}
          rowKey={(p) => p.id}
          actions={rowActions}
          rowTestId="admin-row"
          // Opening a row by clicking anywhere on it, as the list always did.
          onRowClick={(p) =>
            void nav({ to: "/admin/provider/$id" as never, params: { id: p.id } as never })
          }
        />
      )}
      {suspendTarget && !suspendTarget.active && (
        <AdminReasonSheet
          title={t("admin.provider.suspendConfirmTitle")}
          description={t("admin.provider.suspendConfirmBody")}
          fieldLabel={t("admin.provider.suspendReasonLabel")}
          busy={setActive.isPending}
          onClose={() => setSuspendTarget(null)}
          onConfirm={(reason) =>
            setActive.mutate(
              { id: suspendTarget.id, active: false, reason },
              {
                onSuccess: () => {
                  setSuspendTarget(null);
                  toast.success(t("admin.provider.suspendedToast"));
                },
                onError: (error) =>
                  toast.error(adminErrorText(t, error, t("admin.provider.suspendError"))),
              },
            )
          }
        />
      )}
      <AdminConfirmModal
        open={!!suspendTarget && suspendTarget.active}
        title={t("admin.provider.unsuspendConfirmTitle")}
        body={t("admin.provider.unsuspendConfirmBody")}
        confirmLabel={t("admin.provider.unsuspendProvider")}
        busy={setActive.isPending}
        onCancel={() => setSuspendTarget(null)}
        onConfirm={() =>
          suspendTarget &&
          setActive.mutate(
            { id: suspendTarget.id, active: true },
            {
              onSuccess: () => {
                setSuspendTarget(null);
                toast.success(t("admin.provider.unsuspendedToast"));
              },
              onError: (error) =>
                toast.error(adminErrorText(t, error, t("admin.provider.suspendError"))),
            },
          )
        }
      />
      {!ownList && total > pageSize ? (
        <div className="flex items-center justify-between text-[13px] text-muted-foreground">
          <span>{t("admin.auditLog.pageOf", { page: page + 1, totalPages, total })}</span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="focus-ring inline-flex items-center gap-1 rounded-lg border border-border min-h-11 px-3 py-1.5 font-semibold disabled:opacity-40"
            >
              <ChevronLeft className="rtl-flip h-3.5 w-3.5" /> {t("admin.auditLog.prev")}
            </button>
            <button
              type="button"
              disabled={page + 1 >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="focus-ring inline-flex items-center gap-1 rounded-lg border border-border min-h-11 px-3 py-1.5 font-semibold disabled:opacity-40"
            >
              {t("admin.auditLog.next")} <ChevronRight className="rtl-flip h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : null}
    </AdminPage>
  );
}
