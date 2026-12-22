import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { QueryError } from "@/components/famio/QueryError";
import { adminDate } from "@/components/admin/adminPresentation";
import { AdminResponsiveTable } from "@/components/admin/AdminTable";
import { AdminEmptyState } from "@/components/admin/AdminEmptyState";
import { FilterMenu, settingsCard, settingsScreen } from "@/components/admin/settings/ui";
import {
  filterTutorDemand,
  useAdminTutorDemand,
  type TutorDemandFilters,
  type TutorDemandItem,
} from "@/lib/db/admin-tutor-demand-queries";

export const Route = createFileRoute("/admin/tutor-demand")({
  component: AdminTutorDemand,
});

function pick(ar: boolean, arValue: string | null | undefined, enValue: string | null | undefined) {
  return (ar ? arValue || enValue : enValue || arValue) ?? "";
}

function AdminTutorDemand() {
  const { t, i18n } = useTranslation();
  const ar = i18n.language.startsWith("ar");
  const q = useAdminTutorDemand();
  const [filters, setFilters] = useState<TutorDemandFilters>({ categoryId: "all", mode: "all" });

  const categories = useMemo(() => {
    const seen = new Map<string, NonNullable<TutorDemandItem["category"]>>();
    for (const item of q.data ?? []) if (item.category) seen.set(item.category.id, item.category);
    return [...seen.values()];
  }, [q.data]);

  if (q.isLoading) return <p className="text-sm">{t("common.loading")}</p>;
  if (q.isError) return <QueryError onRetry={() => q.refetch()} />;

  const rows = filterTutorDemand(q.data ?? [], filters);
  const selectClass =
    "focus-ring min-h-11 rounded-xl border border-border bg-surface px-3 text-sm font-semibold";

  const activeCount = (filters.categoryId !== "all" ? 1 : 0) + (filters.mode !== "all" ? 1 : 0);
  const details = (row: TutorDemandItem) =>
    [
      pick(ar, row.service_name_ar, row.service_name_en),
      pick(ar, row.subject_name_ar, row.subject_name_en),
      pick(ar, row.curriculum_name_ar, row.curriculum_name_en),
      pick(ar, row.level_label_ar, row.level_label_en),
    ]
      .filter(Boolean)
      .join(" · ");

  return (
    <div className={settingsScreen}>
      <FilterMenu activeCount={activeCount}>
        <select
          aria-label={t("adminTutorDemand.category")}
          className={selectClass}
          value={filters.categoryId}
          onChange={(e) => setFilters((f) => ({ ...f, categoryId: e.target.value }))}
        >
          <option value="all">{t("adminTutorDemand.allCategories")}</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {pick(ar, c.name_ar, c.name_en)}
            </option>
          ))}
        </select>
        <select
          aria-label={t("adminTutorDemand.mode")}
          className={selectClass}
          value={filters.mode}
          onChange={(e) =>
            setFilters((f) => ({ ...f, mode: e.target.value as TutorDemandFilters["mode"] }))
          }
        >
          <option value="all">{t("adminTutorDemand.allModes")}</option>
          <option value="online">{t("adminTutorDemand.online")}</option>
          <option value="in_person">{t("adminTutorDemand.inPerson")}</option>
        </select>
      </FilterMenu>
      {rows.length === 0 ? (
        <AdminEmptyState title={t("adminTutorDemand.empty")} />
      ) : (
        <div className={settingsCard}>
          <AdminResponsiveTable
            rows={rows}
            rowKey={(row) => `${row.service_id}-${rows.indexOf(row)}`}
            columns={[
              { key: "service", primary: true, header: t("adminSettingsUi.name"), cell: details },
              {
                key: "mode",
                header: t("adminTutorDemand.mode"),
                cell: (row) =>
                  row.service_mode === "online"
                    ? t("adminTutorDemand.online")
                    : t("adminTutorDemand.inPerson"),
              },
              {
                key: "customers",
                header: t("onlineNationwide.adminWaitlistCustomers"),
                nowrap: true,
                cell: (row) => t("adminTutorDemand.customers", { count: row.customers }),
              },
              {
                key: "requests",
                header: t("adminSettingsUi.requests"),
                nowrap: true,
                cell: (row) => t("adminTutorDemand.requests", { count: row.open_requests }),
              },
              {
                key: "latest",
                header: t("onlineNationwide.adminWaitlistLatest"),
                cell: (row) =>
                  t("adminTutorDemand.lastRequest", {
                    date: adminDate(row.last_requested_at, i18n.language, false),
                  }),
              },
            ]}
          />
        </div>
      )}
    </div>
  );
}
