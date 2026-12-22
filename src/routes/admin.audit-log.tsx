import { adminActor } from "@/components/admin/adminPresentation";
import { AdminPicker } from "@/components/admin/AdminPicker";
import { AdminRelativeTime } from "@/components/admin/AdminRelativeTime";
import { AdminLink as Link } from "@/components/admin/AdminNavigation";
import { CatalogSheet } from "@/components/admin/CatalogControls";
import { AdminResponsiveTable } from "@/components/admin/AdminTable";
import { AdminEmptyState } from "@/components/admin/AdminEmptyState";
import { AdminQueryError } from "@/components/admin/AdminQueryError";
import {
  FilterMenu,
  ListSkeleton,
  rowButton,
  settingsCard,
  settingsScreen,
} from "@/components/admin/settings/ui";
import { operationDate } from "@/components/admin/operations";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  useAdminAuditLogs,
  useAdminAuditLogEntities,
  type AuditLogFilters,
  type AuditLogRow,
} from "@/lib/db/admin-audit-queries";
import { cairoMidnight } from "@/lib/settlement/cairoSettlementWeek";
import { Search, ChevronLeft, ChevronRight } from "lucide-react";

export const Route = createFileRoute("/admin/audit-log")({ component: AdminAuditLog });

const SENSITIVE_KEY_PATTERN = /password|secret|api[_-]?key|credential|authorization/i;
const GUARDIAN_AUDIT_KEYS = new Set(["flag_token", "requested_parent_phone", "parent_email"]);

function maskAuditValue(key: string, value: unknown): unknown {
  if (key === "flag_token") return "[redacted]";
  if (key === "requested_parent_phone" && typeof value === "string" && value.length >= 3) {
    return `***${value.slice(-3)}`;
  }
  if (key === "parent_email" && typeof value === "string") {
    const at = value.indexOf("@");
    if (at > 1) return `${value.slice(0, 1)}***@${value.slice(at + 1)}`;
    return "***";
  }
  return value;
}

/**
 * Recursively strips sensitive-looking keys at every nesting depth, not
 * just the top level — this is the render-time backstop for legacy/
 * malformed audit rows written before server-side redaction existed (or by
 * a future column the deny-list hasn't caught up with yet), since those
 * rows are immutable and can never be rewritten in the database.
 */
function redactDeep(value: any): any {
  if (Array.isArray(value)) return value.map(redactDeep);
  if (value !== null && typeof value === "object") {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      if (GUARDIAN_AUDIT_KEYS.has(k)) {
        out[k] = maskAuditValue(k, v);
        continue;
      }
      if (/token/i.test(k) || SENSITIVE_KEY_PATTERN.test(k)) continue;
      out[k] = redactDeep(v);
    }
    return out;
  }
  return value;
}

function sanitizedEntries(obj: Record<string, any> | null | undefined): [string, any][] {
  if (!obj) return [];
  return Object.entries(redactDeep(obj) as Record<string, any>);
}

function formatValue(v: any): string {
  const redacted = redactDeep(v);
  if (redacted === null || redacted === undefined) return "—";
  if (typeof redacted === "object") return JSON.stringify(redacted);
  return String(redacted);
}

function actionTone(action: string) {
  if (action === "DELETE") return "bg-coral/10 text-brand-text";
  if (action === "INSERT") return "bg-mint/20 text-success";
  return "bg-amber-100 text-amber-700";
}

function AuditDetail({ row }: { row: AuditLogRow }) {
  const { t, i18n } = useTranslation();
  const hasOld = row.old_values && Object.keys(row.old_values).length > 0;
  const hasNew = row.new_values && Object.keys(row.new_values).length > 0;

  if (!hasOld && !hasNew) {
    return <p className="mt-3 text-[13px] text-muted-foreground">{t("admin.auditLog.noDetail")}</p>;
  }

  if (row.action === "UPDATE" && row.diff) {
    const changedKeys = sanitizedEntries(row.diff).map(([k]) => k);
    if (changedKeys.length === 0) {
      return (
        <p className="mt-3 text-[13px] text-muted-foreground">{t("admin.auditLog.noChanges")}</p>
      );
    }
    return (
      <div dir="ltr" className="mt-3 overflow-x-auto rounded-xl border border-border/60">
        <table className="w-full text-left text-[13px] [&_thead]:hidden sm:[&_thead]:table-header-group [&_tbody]:block sm:[&_tbody]:table-row-group [&_tr]:block sm:[&_tr]:table-row [&_td]:block sm:[&_td]:table-cell [&_td]:break-all">
          <thead className="bg-surface-2 text-[13px] font-bold uppercase text-muted-foreground">
            <tr>
              <th className="px-3 py-2">{t("admin.auditLog.field")}</th>
              <th className="px-3 py-2">{t("admin.auditLog.before")}</th>
              <th className="px-3 py-2">{t("admin.auditLog.after")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {changedKeys.map((k) => (
              <tr key={k}>
                <td className="px-3 py-2 font-mono">{k}</td>
                <td className="px-3 py-2 text-muted-foreground">
                  {formatValue(row.old_values?.[k])}
                </td>
                <td className="px-3 py-2 font-semibold">{formatValue(row.new_values?.[k])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  const entries =
    row.action === "DELETE" ? sanitizedEntries(row.old_values) : sanitizedEntries(row.new_values);
  return (
    <div dir="ltr" className="mt-3 overflow-x-auto rounded-xl border border-border/60">
      <table className="w-full text-left text-[13px] [&_thead]:hidden sm:[&_thead]:table-header-group [&_tbody]:block sm:[&_tbody]:table-row-group [&_tr]:block sm:[&_tr]:table-row [&_td]:block sm:[&_td]:table-cell [&_td]:break-all">
        <thead className="bg-surface-2 text-[13px] font-bold uppercase text-muted-foreground">
          <tr>
            <th className="px-3 py-2">{t("admin.auditLog.field")}</th>
            <th className="px-3 py-2">
              {row.action === "DELETE"
                ? t("admin.auditLog.removedValue")
                : t("admin.auditLog.value")}
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border/60">
          {entries.map(([k, v]) => (
            <tr key={k}>
              <td className="px-3 py-2 font-mono">{k}</td>
              <td className="px-3 py-2">{formatValue(v)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AuditDetailSheet({ row, onClose }: { row: AuditLogRow; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  return (
    <CatalogSheet
      title={t("admin.auditLog.details")}
      description={operationDate(row.created_at, i18n.language)}
      onClose={onClose}
    >
      <div className="break-words">
        <p dir="ltr" className="break-all text-[13px]">
          {row.entity} · {row.entity_id}
        </p>
        {row.reason && <p>{row.reason}</p>}
        {row.booking && (
          <Link
            to={"/admin/bookings" as "/admin/bookings"}
            search={{ status: row.booking.status }}
            className="inline-flex min-h-11 items-center text-brand-text"
          >
            {t("admin.auditLog.booking")}
          </Link>
        )}
        <AuditDetail row={row} />
      </div>
    </CatalogSheet>
  );
}

function AdminAuditLog() {
  const { t, i18n } = useTranslation();
  const [filters, setFilters] = useState<AuditLogFilters>({});
  const [page, setPage] = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);
  const metaQ = useAdminAuditLogEntities();
  const q = useAdminAuditLogs(filters, page);

  const setFilter = (patch: Partial<AuditLogFilters>) => {
    setFilters((f) => ({ ...f, ...patch }));
    setPage(0);
    setExpanded(null);
  };

  const total = q.data?.total ?? 0;
  const pageSize = q.data?.pageSize ?? 25;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const activeCount = Object.values(filters).filter(Boolean).length;
  const openRow = q.data?.rows.find((row) => row.id === expanded) ?? null;
  const action = (row: AuditLogRow) =>
    `${t(`adminCatalog.auditActions.${row.action}`, {
      defaultValue: t("adminCatalog.auditActions.other"),
    })} ${t(`adminCatalog.entities.${row.entity}`, {
      defaultValue: t("adminCatalog.entities.other"),
    })}`;

  return (
    <div className={settingsScreen}>
      <FilterMenu activeCount={activeCount}>
        <AdminPicker
          value={filters.action ?? ""}
          onChange={(e) => setFilter({ action: e.target.value || undefined })}
          className="focus-ring h-10 rounded-xl border border-border bg-surface px-3 text-sm"
        >
          <option value="">{t("admin.auditLog.allActions")}</option>
          {(metaQ.data?.actions ?? []).map((a) => (
            <option key={a} value={a}>
              {t(`adminCatalog.auditActions.${a}`, {
                defaultValue: t("adminCatalog.auditActions.other"),
              })}
            </option>
          ))}
        </AdminPicker>
        <AdminPicker
          value={filters.entity ?? ""}
          onChange={(e) => setFilter({ entity: e.target.value || undefined })}
          className="focus-ring h-10 rounded-xl border border-border bg-surface px-3 text-sm"
        >
          <option value="">{t("admin.auditLog.allEntities")}</option>
          {(metaQ.data?.entities ?? []).map((en) => (
            <option key={en} value={en}>
              {t(`adminCatalog.entities.${en}`, { defaultValue: t("adminCatalog.entities.other") })}
            </option>
          ))}
        </AdminPicker>
        <div className="flex h-10 items-center gap-1.5 rounded-xl border border-border bg-surface px-2">
          <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <input
            dir="ltr"
            defaultValue={filters.actorId ?? ""}
            onBlur={(e) => setFilter({ actorId: e.target.value.trim() || undefined })}
            placeholder={t("admin.auditLog.actorIdPlaceholder")}
            aria-label={t("admin.auditLog.actorIdPlaceholder")}
            className="w-full bg-transparent text-[13px] outline-none"
          />
        </div>
        <div className="flex h-10 items-center gap-1.5 rounded-xl border border-border bg-surface px-2">
          <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <input
            dir="ltr"
            defaultValue={filters.bookingId ?? ""}
            onBlur={(e) => setFilter({ bookingId: e.target.value.trim() || undefined })}
            placeholder={t("admin.auditLog.bookingIdPlaceholder")}
            aria-label={t("admin.auditLog.bookingIdPlaceholder")}
            className="w-full bg-transparent text-[13px] outline-none"
          />
        </div>
        <div className="flex h-10 items-center gap-1.5 rounded-xl border border-border bg-surface px-2">
          <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <input
            dir="ltr"
            defaultValue={filters.entityId ?? ""}
            onBlur={(e) => setFilter({ entityId: e.target.value.trim() || undefined })}
            placeholder={t("admin.auditLog.entityIdPlaceholder")}
            aria-label={t("admin.auditLog.entityIdPlaceholder")}
            className="w-full bg-transparent text-[13px] outline-none"
          />
        </div>
        <input
          type="date"
          aria-label={t("admin.auditLog.dateFrom")}
          onChange={(e) =>
            setFilter({
              dateFrom: e.target.value ? cairoDayStartIso(e.target.value) : undefined,
            })
          }
          className="focus-ring h-10 rounded-xl border border-border bg-surface px-3 text-sm"
        />
      </FilterMenu>

      {q.isLoading ? (
        <ListSkeleton />
      ) : q.isError ? (
        <AdminQueryError
          message={t("admin.auditLog.loadError")}
          error={q.error}
          onRetry={() => q.refetch()}
        />
      ) : (q.data?.rows.length ?? 0) === 0 ? (
        <AdminEmptyState title={t("admin.auditLog.noResults")} />
      ) : (
        <>
          <div className={settingsCard}>
            <AdminResponsiveTable
              rows={q.data!.rows}
              rowKey={(row) => row.id}
              columns={[
                {
                  key: "action",
                  primary: true,
                  header: t("adminSettingsUi.action"),
                  cell: (row) => action(row),
                },
                {
                  key: "actor",
                  header: t("adminSettingsUi.actor"),
                  cell: (row) => adminActor(row.actor_name, i18n.language),
                },
                {
                  key: "date",
                  header: t("adminNotif.col.date"),
                  nowrap: true,
                  cell: (row) => (
                    <span title={operationDate(row.created_at, i18n.language)}>
                      <AdminRelativeTime value={row.created_at} />
                    </span>
                  ),
                },
              ]}
              actions={(row) => (
                <button
                  onClick={() => setExpanded(row.id)}
                  aria-haspopup="dialog"
                  className={rowButton}
                >
                  {t("admin.auditLog.details")}
                </button>
              )}
            />
          </div>
          <div className="flex items-center justify-between gap-3 text-[13px] text-muted-foreground">
            <span>{t("admin.auditLog.pageOf", { page: page + 1, totalPages, total })}</span>
            <div className="flex gap-2">
              <button
                disabled={page === 0}
                onClick={() => {
                  setPage((p) => Math.max(0, p - 1));
                  setExpanded(null);
                }}
                className={rowButton}
              >
                <ChevronLeft className="rtl-flip h-3.5 w-3.5" /> {t("admin.auditLog.prev")}
              </button>
              <button
                disabled={page + 1 >= totalPages}
                onClick={() => {
                  setPage((p) => p + 1);
                  setExpanded(null);
                }}
                className={rowButton}
              >
                {t("admin.auditLog.next")} <ChevronRight className="rtl-flip h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </>
      )}
      {openRow && <AuditDetailSheet row={openRow} onClose={() => setExpanded(null)} />}
    </div>
  );
}

/** Start of the chosen day in Cairo time, as an ISO string. */
function cairoDayStartIso(ymd: string) {
  const [y, m, d] = ymd.split("-").map(Number);
  return cairoMidnight(y, m, d).toISOString();
}
