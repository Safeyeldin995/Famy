/**
 * Local building blocks for the operations pages (bookings, customers, cases
 * and reports), on top of the shared admin pieces: one search with one filter
 * menu, and one list with a detail row under an item. The list is a table from
 * `md` up and cards below it, and only one of the two is in the page.
 */
import { useSyncExternalStore, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { SlidersHorizontal } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { AdminSearchBar } from "@/components/admin/AdminSearchBar";
import {
  AdminTable,
  AdminTableHead,
  AdminTableTd,
  AdminTableTh,
} from "@/components/admin/AdminTable";

export function OpsCard({
  children,
  title,
  actions,
  className = "",
  id,
  label,
}: {
  children: ReactNode;
  title?: ReactNode;
  actions?: ReactNode;
  className?: string;
  id?: string;
  label?: string;
}) {
  return (
    <section
      id={id}
      aria-label={label}
      className={`min-w-0 rounded-[18px] bg-surface p-4 ${className}`}
    >
      {title || actions ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title ? <h2 className="text-[17px] font-bold">{title}</h2> : <span />}
          {actions}
        </div>
      ) : null}
      {children}
    </section>
  );
}

/** One search box and, when the page has filters, one filter menu. */
export function OpsToolbar({
  search,
  onSearch,
  placeholder,
  activeFilters = 0,
  filters,
  actions,
}: {
  search?: string;
  onSearch?: (value: string) => void;
  placeholder?: string;
  activeFilters?: number;
  filters?: ReactNode;
  actions?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center gap-2">
      {onSearch ? (
        <AdminSearchBar
          value={search ?? ""}
          onChange={onSearch}
          placeholder={placeholder}
          className="min-w-0 flex-1 basis-56"
        />
      ) : null}
      {filters ? (
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="focus-ring flex min-h-11 items-center gap-2 rounded-full border border-border bg-surface px-3 text-[15px] font-bold"
            >
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              {t("admin.ops.filter")}
              {activeFilters > 0 ? (
                <span className="rounded-full bg-brand px-1.5 text-[13px] text-brand-foreground">
                  {activeFilters}
                </span>
              ) : null}
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-72 space-y-3 rounded-[18px] p-4">
            {filters}
          </PopoverContent>
        </Popover>
      ) : null}
      {actions}
    </div>
  );
}

export function OpsSelect({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <label className="block text-[13px] font-bold">
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
        className="focus-ring mt-1 h-11 w-full rounded-xl border border-border bg-surface px-3 text-[15px] font-medium"
      >
        {children}
      </select>
    </label>
  );
}

export const opsButton =
  "focus-ring inline-flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-surface px-3 text-[14px] font-bold disabled:opacity-50";
export const opsPrimary = `${opsButton} !border-brand !bg-brand !text-brand-foreground`;
export const opsDanger = `${opsButton} !border-destructive/40 !text-destructive`;
export const opsInput =
  "focus-ring w-full rounded-xl border border-border bg-surface px-3 py-2 text-[15px]";

function subscribeNarrow(onChange: () => void) {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const mq = window.matchMedia("(max-width: 767px)");
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}
const readNarrow = () =>
  typeof window !== "undefined" && !!window.matchMedia?.("(max-width: 767px)").matches;

/** True below 768px. Only one layout is in the page, so forms and ids exist once. */
export function useNarrow() {
  return useSyncExternalStore(subscribeNarrow, readNarrow, () => false);
}

export type OpsColumn<T> = {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  className?: string;
};

export function OpsList<T>({
  rows,
  columns,
  rowKey,
  actions,
  detail,
  card,
  rowAttrs,
  label,
}: {
  rows: T[];
  columns: OpsColumn<T>[];
  rowKey: (row: T) => string;
  actions?: (row: T) => ReactNode;
  /** Open panel under the row, or null when closed. */
  detail?: (row: T) => ReactNode;
  /** A page's own phone card; the default stacks the columns. */
  card?: (row: T) => ReactNode;
  /** Extra data attributes for a row, e.g. what a sidebar badge counts. */
  rowAttrs?: (row: T) => Record<`data-${string}`, string | boolean | undefined>;
  label: string;
}) {
  const { t } = useTranslation();
  const narrow = useNarrow();
  const details = new Map(rows.map((row) => [rowKey(row), detail?.(row) ?? null]));
  const anyOpen = [...details.values()].some(Boolean);
  if (narrow && card) {
    return (
      <ul aria-label={label} className="grid gap-3">
        {rows.map((row) => (
          <li key={rowKey(row)} data-testid="admin-row" {...rowAttrs?.(row)} className="min-w-0">
            {card(row)}
          </li>
        ))}
      </ul>
    );
  }
  if (narrow) {
    return (
      <ul aria-label={label} className="grid gap-3">
        {rows.map((row) => (
          <li
            key={rowKey(row)}
            data-testid="admin-row"
            {...rowAttrs?.(row)}
            className="min-w-0 space-y-3 rounded-[18px] bg-surface p-4 [overflow-wrap:anywhere]"
          >
            {columns.map((c) => (
              <div key={c.key} className="min-w-0 text-[14px]">
                <p className="text-[13px] text-muted-foreground">{c.header}</p>
                {c.cell(row)}
              </div>
            ))}
            {actions ? (
              <div className="flex flex-wrap gap-2 [&>*]:flex-1">{actions(row)}</div>
            ) : null}
            {details.get(rowKey(row))}
          </li>
        ))}
      </ul>
    );
  }
  return (
    <AdminTable className={anyOpen ? "!max-h-none" : ""}>
      <AdminTableHead>
        {columns.map((c) => (
          <AdminTableTh key={c.key}>{c.header}</AdminTableTh>
        ))}
        {actions ? <AdminTableTh>{t("admin.ops.actions")}</AdminTableTh> : null}
      </AdminTableHead>
      {rows.map((row) => {
        const open = details.get(rowKey(row));
        return (
          <tbody
            key={rowKey(row)}
            data-testid="admin-row"
            {...rowAttrs?.(row)}
            className="border-t border-border"
          >
            <tr>
              {columns.map((c) => (
                <AdminTableTd key={c.key} className={`break-words !align-top ${c.className ?? ""}`}>
                  {c.cell(row)}
                </AdminTableTd>
              ))}
              {actions ? (
                <AdminTableTd className="!align-top">
                  <div className="flex flex-col items-stretch gap-2 xl:flex-row xl:flex-wrap xl:items-center">
                    {actions(row)}
                  </div>
                </AdminTableTd>
              ) : null}
            </tr>
            {open ? (
              <tr>
                <td colSpan={columns.length + (actions ? 1 : 0)} className="bg-background p-3">
                  {open}
                </td>
              </tr>
            ) : null}
          </tbody>
        );
      })}
    </AdminTable>
  );
}

export function OpsPager({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const { t } = useTranslation();
  if (total <= pageSize) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-muted-foreground">
      <span>
        {t("admin.auditLog.pageOf", {
          page: page + 1,
          totalPages: Math.max(1, Math.ceil(total / pageSize)),
          total,
        })}
      </span>
      <div className="flex gap-2">
        <button
          type="button"
          className={opsButton}
          disabled={page === 0}
          onClick={() => onPage(Math.max(0, page - 1))}
        >
          {t("admin.auditLog.prev")}
        </button>
        <button
          type="button"
          className={opsButton}
          disabled={(page + 1) * pageSize >= total}
          onClick={() => onPage(page + 1)}
        >
          {t("admin.auditLog.next")}
        </button>
      </div>
    </div>
  );
}

export function OpsSkeleton() {
  return (
    <div className="space-y-2">
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="h-16 animate-pulse rounded-[18px] bg-surface" />
      ))}
    </div>
  );
}
