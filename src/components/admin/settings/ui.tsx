import { useEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { SlidersHorizontal } from "lucide-react";
import { catalogScreen } from "@/components/admin/CatalogControls";
import { AdminFilterPills } from "@/components/admin/AdminFilterPills";

/** Page root for the growth and settings screens: 15px body, 14px tables, nothing under 13px. */
export const settingsScreen = `${catalogScreen} !text-[15px] sm:!px-7 [&_.text-xs]:text-[13px] [&_th]:text-[13px] [&_td]:text-sm [&_dt]:text-[13px]`;
export const settingsCard = "rounded-[18px] bg-surface p-5";
export const sectionTitle = "text-[17px] font-bold";
export const rowButton =
  "focus-ring inline-flex min-h-11 items-center justify-center gap-1 rounded-xl border border-border px-3 text-[13px] font-bold disabled:opacity-50";
export const rowDangerButton = `${rowButton} border-destructive/40 text-destructive`;
export const primaryButton =
  "focus-ring inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-brand px-4 text-sm font-bold text-brand-foreground disabled:opacity-50";

/** At most one primary action, at the end of the page header row. */
export function PageActions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center justify-end gap-3">{children}</div>;
}

export type StatusFilter = "all" | "active" | "inactive";

/** All / active / inactive tabs, each with its count. */
export function StatusTabs({
  value,
  onChange,
  rows,
}: {
  value: StatusFilter;
  onChange: (value: StatusFilter) => void;
  rows: { is_active: boolean }[];
}) {
  const { t } = useTranslation();
  const active = rows.filter((row) => row.is_active).length;
  return (
    <AdminFilterPills<StatusFilter>
      value={value}
      onChange={onChange}
      options={[
        { value: "all", label: t("admin.providers.filterAll"), count: rows.length },
        { value: "active", label: t("admin.customers.filterActive"), count: active },
        {
          value: "inactive",
          label: t("admin.cancellationReasons.inactive"),
          count: rows.length - active,
        },
      ]}
    />
  );
}

/** The one filter menu of a list; it stays open while a filter is applied. */
export function FilterMenu({
  activeCount,
  children,
}: {
  activeCount: number;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <details className="relative" open={activeCount > 0 || undefined}>
      <summary className="focus-ring flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl border border-border bg-surface px-4 text-sm font-bold [&::-webkit-details-marker]:hidden">
        <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
        {activeCount > 0
          ? t("adminSettingsUi.filterCount", { total: activeCount })
          : t("adminSettingsUi.filter")}
      </summary>
      <div className={`${settingsCard} mt-2 flex flex-wrap items-end gap-3`}>{children}</div>
    </details>
  );
}

/** Create / edit form shown above the list it belongs to. */
export function EditorCard({ title, children }: { title: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView?.({ block: "nearest" });
  }, []);
  return (
    <section ref={ref} className={`${settingsCard} scroll-mt-24 space-y-4`}>
      <h2 className={sectionTitle}>{title}</h2>
      {children}
    </section>
  );
}

export function ListSkeleton() {
  return (
    <div className="space-y-2">
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-14 animate-pulse rounded-[18px] bg-muted" />
      ))}
    </div>
  );
}
