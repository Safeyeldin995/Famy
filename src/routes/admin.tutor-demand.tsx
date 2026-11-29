import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { QueryError } from "@/components/famio/QueryError";
import { adminDate } from "@/components/admin/adminPresentation";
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

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-extrabold">{t("adminTutorDemand.title")}</h1>
      <div className="flex flex-wrap gap-2">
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
      </div>
      {rows.length === 0 ? (
        <p className="rounded-2xl border border-border bg-surface p-5 text-center text-sm text-muted-foreground">
          {t("adminTutorDemand.empty")}
        </p>
      ) : (
        <ul className="space-y-2">
          {rows.map((row, index) => {
            const details = [
              pick(ar, row.subject_name_ar, row.subject_name_en),
              pick(ar, row.curriculum_name_ar, row.curriculum_name_en),
              pick(ar, row.level_label_ar, row.level_label_en),
            ].filter(Boolean);
            return (
              <li
                key={`${row.service_id}-${index}`}
                className="flex min-h-14 flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-bold">
                    {pick(ar, row.service_name_ar, row.service_name_en)}
                    {details.length ? ` · ${details.join(" · ")}` : ""}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {row.service_mode === "online"
                      ? t("adminTutorDemand.online")
                      : t("adminTutorDemand.inPerson")}
                    {" · "}
                    {t("adminTutorDemand.lastRequest", {
                      date: adminDate(row.last_requested_at, i18n.language, false),
                    })}
                  </p>
                </div>
                <div className="text-end">
                  <p className="text-base font-extrabold tabular-nums">
                    {t("adminTutorDemand.customers", { count: row.customers })}
                  </p>
                  <p className="text-xs tabular-nums text-muted-foreground">
                    {t("adminTutorDemand.requests", { count: row.open_requests })}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
