import { AdminFilterPills } from "@/components/admin/AdminFilterPills";
import { AdminPage } from "@/components/admin/AdminPage";
import { AdminLink as Link } from "@/components/admin/AdminNavigation";
import { AdminCustomerCard } from "@/components/admin/AdminCustomerCard";
import { adminDate } from "@/components/admin/adminPresentation";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAdminCustomers, type AdminCustomerFilter } from "@/lib/db/admin-queries";
import { formatEGP } from "@/lib/utils";
import { AdminQueryState } from "@/components/admin/AdminQueryState";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import {
  OpsList,
  OpsPager,
  OpsToolbar,
  opsButton,
} from "@/components/admin/ops/OpsKit";
import { useOpsCustomerTabCounts } from "@/components/admin/ops/opsCounts";

export const Route = createFileRoute("/admin/customers")({ component: CustomerManagement });

const FILTER_KEYS: { key: AdminCustomerFilter; labelKey: string }[] = [
  { key: "all", labelKey: "admin.providers.filterAll" },
  { key: "active", labelKey: "admin.customers.filterActive" },
  { key: "suspended", labelKey: "admin.providers.filterSuspended" },
  { key: "has_bookings", labelKey: "admin.customers.filterHasBookings" },
  { key: "no_bookings", labelKey: "admin.customers.filterNoBookings" },
];

const PAGE_SIZE = 50;

function useDebounced(value: string, ms: number) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), ms);
    return () => window.clearTimeout(id);
  }, [value, ms]);
  return debounced;
}

function CustomerManagement() {
  const { t, i18n } = useTranslation();
  const [filter, setFilter] = useState<AdminCustomerFilter>("all");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const debouncedQuery = useDebounced(query, 300);
  const q = useAdminCustomers(filter, debouncedQuery, page);
  const countsQ = useOpsCustomerTabCounts(debouncedQuery);

  useEffect(() => {
    setPage(0);
  }, [debouncedQuery, filter]);

  const rows = (q.data?.items ?? []) as any[];
  const total = q.data?.total ?? 0;

  return (
    <AdminPage>
      <AdminFilterPills
        value={filter}
        onChange={setFilter}
        options={FILTER_KEYS.map((f) => ({
          value: f.key,
          label: t(f.labelKey),
          count: countsQ.data?.[f.key],
        }))}
      />
      <OpsToolbar
        search={query}
        onSearch={setQuery}
        placeholder={t("admin.customers.searchPlaceholder")}
      />

      <AdminQueryState
        isLoading={q.isLoading}
        isError={q.isError}
        error={q.error}
        onRetry={() => q.refetch()}
        errorMessage={t("admin.customers.loadError")}
        isEmpty={rows.length === 0}
        emptyTitle={t("admin.customers.noResults")}
      >
        <OpsList
          label={t("admin.customers.customer")}
          rows={rows}
          rowKey={(c: any) => c.id}
          columns={[
            {
              key: "customer",
              header: t("admin.customers.customer"),
              cell: (c: any) => (
                <div>
                  <p className="font-bold">{c.full_name || t("admin.provider.unnamed")}</p>
                  <bdi dir="ltr" className="text-[13px] text-muted-foreground">
                    {c.phone || "—"}
                  </bdi>
                </div>
              ),
            },
            {
              key: "registered",
              header: t("admin.customers.registered"),
              cell: (c: any) => adminDate(c.created_at, i18n.language, false),
            },
            {
              key: "bookings",
              header: t("admin.customers.totalBookings"),
              cell: (c: any) => (
                <div className="tabular-nums">
                  <p className="font-bold">{c.totalBookings}</p>
                  <p className="text-[13px] text-muted-foreground">
                    {t("admin.ops.completedCancelled", {
                      completed: c.completedBookings,
                      cancelled: c.cancelledBookings,
                    })}
                  </p>
                </div>
              ),
            },
            {
              key: "spent",
              header: t("admin.customers.totalSpent"),
              cell: (c: any) => (
                <span className="font-bold tabular-nums">
                  {formatEGP(Number(c.totalSpent || 0), undefined, i18n.language)}
                </span>
              ),
            },
            {
              key: "status",
              header: t("admin.customers.status"),
              cell: (c: any) => (
                <AdminStatusBadge tone={c.is_suspended ? "problem" : "ok"}>
                  {c.is_suspended ? t("admin.providers.suspended") : t("admin.customers.active")}
                </AdminStatusBadge>
              ),
            },
          ]}
          card={(c: any) => <AdminCustomerCard customer={c} />}
          actions={(c: any) => (
            <Link to="/admin/customer/$id" params={{ id: c.id }} className={opsButton}>
              {t("admin.customers.view")}
            </Link>
          )}
        />
        <div className="mt-4">
          <OpsPager page={page} pageSize={PAGE_SIZE} total={total} onPage={setPage} />
        </div>
      </AdminQueryState>
    </AdminPage>
  );
}
