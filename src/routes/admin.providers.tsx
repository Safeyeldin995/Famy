import { AdminLink as Link } from "@/components/admin/AdminNavigation";
import { createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
import { useContext, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  useAdminCategories,
  useAdminProviders,
  useSetProviderActive,
  useAdminIdentityConflicts,
  type AdminProviderFilter,
} from "@/lib/db/admin-queries";
import { Search, ChevronRight, ShieldCheck, ChevronLeft } from "lucide-react";
import { AdminQueryError } from "@/components/admin/AdminQueryError";
import { AdminReasonSheet } from "@/components/admin/AdminReasonSheet";
import { AdminConfirmModal } from "@/components/admin/AdminConfirmModal";
import { adminErrorText } from "@/lib/admin/adminErrorText";
import { toast } from "sonner";
import { AdminPendingCertificates } from "@/components/admin/AdminPendingCertificates";
import { AdminPendingNursingDocuments } from "@/components/admin/AdminPendingNursingDocuments";
import { adminLocationLabel } from "@/components/admin/adminLocationLabel";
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

const FILTER_KEYS: { key: AdminProviderFilter; labelKey: string }[] = [
  { key: "pending", labelKey: "admin.providers.filterPending" },
  { key: "verified", labelKey: "admin.providers.filterVerified" },
  { key: "suspended", labelKey: "admin.providers.filterSuspended" },
  { key: "all", labelKey: "admin.providers.filterAll" },
];

function ProviderManagement() {
  const nav = useNavigate();
  const { t } = useTranslation();
  const queueParam = useRouterState({
    select: (state) => (state.location.search as Record<string, unknown>).queue,
  });
  const queue = isProviderWorkQueueKey(queueParam) ? queueParam : undefined;
  // «مقدمو الخدمة» in the sidebar opens the whole directory, «طلبات الانضمام» the pending ones.
  const view = useRouterState({
    select: (state) => (state.location.search as Record<string, unknown>).view as string | undefined,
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
  const q = useAdminProviders(
    queue ? "all" : filter,
    queue,
    debouncedQuery,
    page,
    undefined,
    categorySlug || undefined,
  );
  const conflictsQ = useAdminIdentityConflicts();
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

  return (
    <div className="space-y-4 px-4 py-5 sm:px-6">
      <div>
        {queue && (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            <span className="font-bold">{t("adminWorkQueue." + queue)}</span>
            <Link
              to={"/admin/providers" as const}
              search={{} as any}
              className="focus-ring inline-flex min-h-11 items-center rounded-xl border border-border px-3 text-sm font-bold"
            >
              {t("adminReview.clearQueue")}
            </Link>
          </div>
        )}
      </div>
      <AdminPendingNursingDocuments />
      <AdminPendingCertificates />

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex min-h-11 min-w-[240px] flex-1 items-center gap-2 rounded-xl border border-border bg-surface px-3">
          <Search className="h-4 w-4 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("admin.providers.searchPlaceholder")}
            className="min-h-11 w-full bg-transparent text-sm outline-none"
          />
        </div>
        {!queue && (
          <div className="flex gap-1 rounded-xl border border-border bg-surface p-1">
            {FILTER_KEYS.map((f) => (
              <button
                key={f.key}
                onClick={() => setFilter(f.key)}
                className={`focus-ring min-h-11 rounded-lg px-3 py-2 text-xs font-bold ${filter === f.key ? "bg-brand text-brand-foreground" : "text-muted-foreground"}`}
              >
                {t(f.labelKey)}
              </button>
            ))}
          </div>
        )}
      </div>
      {!queue && doorSlugs.length > 0 && (
        <div className="flex flex-wrap gap-1 rounded-xl border border-border bg-surface p-1">
          <button
            type="button"
            onClick={() => setCategorySlug("")}
            className={`focus-ring min-h-11 rounded-lg px-3 py-2 text-xs font-bold ${categorySlug === "" ? "bg-brand text-brand-foreground" : "text-muted-foreground"}`}
          >
            {t("admin.providers.filterAllDoors")}
          </button>
          {doorSlugs.map((slug) => (
            <button
              key={slug}
              type="button"
              onClick={() => setCategorySlug(slug)}
              className={`focus-ring min-h-11 rounded-lg px-3 py-2 text-xs font-bold ${categorySlug === slug ? "bg-brand text-brand-foreground" : "text-muted-foreground"}`}
            >
              {categoryName(slug)}
            </button>
          ))}
        </div>
      )}

      {(conflictsQ.data ?? []).length > 0 && (
        <section
          className="rounded-2xl border border-coral/30 bg-coral/5 p-4"
          aria-label={t("adminReview.identityConflicts")}
        >
          <h2 className="text-sm font-extrabold text-brand-text">
            {t("adminReview.identityConflicts")}
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {t("adminReview.identityConflictsHint")}
          </p>
          <ul className="mt-2 space-y-2">
            {conflictsQ.data!.map((conflict: any) => (
              <li
                key={`${conflict.user_id}-${conflict.issue_code}`}
                className="rounded-xl bg-surface p-3 text-xs"
              >
                <div className="font-bold">{conflict.full_name || conflict.user_id}</div>
                <div className="font-semibold text-brand-text">
                  {String(
                    t(
                      `adminReview.identityConflictTypes.${conflict.issue_code}`,
                      t("adminReview.identityConflictTypes.unknown"),
                    ),
                  )}
                </div>
                {conflict.provider_id && (
                  <Link
                    to={"/admin/provider/$id" as const}
                    params={{ id: conflict.provider_id }}
                    className="focus-ring mt-1 inline-flex min-h-11 items-center font-bold text-brand-text underline"
                  >
                    {t("adminReview.reviewApplication")}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {q.isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-muted" />
          ))}
        </div>
      ) : q.isError ? (
        <AdminQueryError
          message={t("admin.providers.loadError")}
          error={q.error}
          onRetry={() => q.refetch()}
        />
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("admin.providers.noResults")}</p>
      ) : (
        <>
        <ul className="divide-y divide-border/60 rounded-2xl border border-border/60 bg-surface shadow-sm">
          {rows.map((p: any) => {
            // Suspending sets is_verified and is_active to false, so the state comes from onboarding_status.
            const suspended = p.onboarding_status === "SUSPENDED";
            const approved = p.onboarding_status === "APPROVED";
            return (
              <li key={p.id} className="px-5 py-4" data-testid="admin-row">
                <div
                  className="flex cursor-pointer items-start justify-between gap-3"
                  onClick={(e) => {
                    // The whole row opens the application; real links and buttons keep their own handling.
                    if ((e.target as HTMLElement).closest("a,button")) return;
                    void nav({ to: "/admin/provider/$id" as never, params: { id: p.id } as never });
                  }}
                >
                  <Link
                    to={"/admin/provider/$id" as const}
                    params={{ id: p.id }}
                    className="focus-ring min-w-0 flex-1"
                  >
                    <p className="break-words text-sm font-bold">
                      {p.profile?.full_name || t("admin.providers.unnamed")}
                    </p>
                    {!p.is_verified && !suspended ? (
                      <p className="text-xs font-semibold text-amber-800">
                        {p.resubmitted_at
                          ? t("admin.providers.queueResubmitted")
                          : t("admin.providers.queueNew")}
                        {" · "}
                        {t("admin.providers.waitingHours", {
                          hours: Math.max(
                            1,
                            Math.round(
                              (Date.now() -
                                new Date(p.resubmitted_at ?? p.submitted_at ?? p.created_at).getTime()) /
                                3600000,
                            ),
                          ),
                        })}
                      </p>
                    ) : null}
                    <p className="break-words text-xs text-muted-foreground">
                      {adminLocationLabel(p.city, currentLang(), t)} ·{" "}
                      {t("admin.providers.hourlyRate", { rate: p.hourly_rate })} ·{" "}
                      {t("admin.providers.yearsExp", { years: p.years_experience })}
                    </p>
                    <p dir="ltr" className="mt-1 text-xs text-muted-foreground">
                      {p.profile?.phone}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-3 text-xs font-semibold">
                      <span className="text-brand-text">
                        {t("admin.providers.trust", {
                          score: Math.round(Number(p.trust?.score ?? 0)),
                        })}
                      </span>
                      <span className="text-amber-800">
                        ★ {Number(p.ratings?.rating_avg ?? 0).toFixed(1)}
                      </span>
                      <span className="text-muted-foreground">
                        {t("admin.providers.jobs", { count: Number(p.ratings?.rating_count ?? 0) })}
                      </span>
                    </div>
                  </Link>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span
                      className={`rounded-full px-2 py-1 text-xs font-bold ${p.is_verified ? "bg-[#e5f5ec] text-[#14734a]" : "bg-[#fff4dc] text-[#8a5600]"}`}
                    >
                      {p.is_verified
                        ? t("admin.providers.verified")
                        : String(
                            t(
                              "pro.onboardingWizard.status." + p.onboarding_status,
                              p.onboarding_status || t("admin.providers.pending"),
                            ),
                          )}
                    </span>
                    {suspended && (
                      <span className="rounded-full bg-coral/10 px-2 py-0.5 text-xs font-bold uppercase text-brand-text">
                        {t("admin.providers.suspended")}
                      </span>
                    )}
                    <ChevronRight className="rtl-flip mt-1 h-4 w-4 text-muted-foreground" />
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {!approved && !suspended ? (
                    <Link
                      to={"/admin/provider/$id" as const}
                      params={{ id: p.id }}
                      className="focus-ring inline-flex min-h-11 items-center rounded-xl bg-brand px-4 text-sm font-bold text-brand-foreground"
                    >
                      {t("adminReview.reviewApplication")}
                    </Link>
                  ) : (
                    <button
                      disabled={setActive.isPending}
                      onClick={() => setSuspendTarget({ id: p.id, active: suspended })}
                      className={`focus-ring inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold disabled:opacity-50 ${
                        suspended
                          ? "bg-brand text-brand-foreground"
                          : "border border-coral text-brand-text"
                      }`}
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      {suspended ? t("admin.providers.unsuspend") : t("admin.providers.suspend")}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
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
        {total > pageSize ? (
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>{t("admin.auditLog.pageOf", { page: page + 1, totalPages, total })}</span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                className="focus-ring inline-flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 font-semibold disabled:opacity-40"
              >
                <ChevronLeft className="rtl-flip h-3.5 w-3.5" /> {t("admin.auditLog.prev")}
              </button>
              <button
                type="button"
                disabled={page + 1 >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="focus-ring inline-flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 font-semibold disabled:opacity-40"
              >
                {t("admin.auditLog.next")} <ChevronRight className="rtl-flip h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ) : null}
        </>
      )}
    </div>
  );
}
