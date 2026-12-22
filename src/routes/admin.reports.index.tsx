import { AdminFilterPills } from "@/components/admin/AdminFilterPills";
import { AdminPage } from "@/components/admin/AdminPage";
import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { FileSpreadsheet } from "lucide-react";
import {
  financeRangeForDays,
  statementRangeForPreset,
  type StatementPreset,
} from "@/lib/settlement/cairoSettlementWeek";
import { useAdminReports } from "@/lib/db/admin-daily-ops-queries";
import { AdminQueryError } from "@/components/admin/AdminQueryError";
import {
  OpsCard,
  OpsSelect,
  OpsSkeleton,
  OpsToolbar,
  opsInput,
  opsPrimary,
} from "@/components/admin/ops/OpsKit";
import { adminDate } from "@/components/admin/adminPresentation";
import { formatEGP } from "@/lib/utils";
import { useLang } from "@/components/famio/LanguageToggle";
import { downloadReportsCsv } from "@/lib/admin/reportsExport";

export const Route = createFileRoute("/admin/reports/")({ component: AdminReportsPage });

type ReportGroup = "day" | "week" | "month";

const METRIC_KEYS = [
  "bookings_created",
  "bookings_completed",
  "bookings_cancelled",
  "revenue",
  "platform_commission",
  "cash_collected",
  "card_received",
  "instapay_received",
  "refunds_total",
  "cancellation_fees",
] as const;

function AdminReportsPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const [preset, setPreset] = useState<StatementPreset>("thisMonth");
  const [fromDay, setFromDay] = useState("");
  const [toDay, setToDay] = useState("");
  const [group, setGroup] = useState<ReportGroup>("day");
  const [anchor, setAnchor] = useState(() => new Date().toISOString());

  const range = useMemo(() => {
    if (preset === "custom") return financeRangeForDays(fromDay, toDay);
    return statementRangeForPreset(preset, new Date(anchor));
  }, [preset, fromDay, toDay, anchor]);

  const q = useAdminReports(range?.from, range?.to, group);

  const columnLabels = useMemo(
    () => ({
      bucket_start: t("admin.reports.colPeriod"),
      bookings_created: t("admin.reports.colCreated"),
      bookings_completed: t("admin.reports.colCompleted"),
      bookings_cancelled: t("admin.reports.colCancelled"),
      revenue: t("admin.reports.colRevenue"),
      platform_commission: t("admin.reports.colCommission"),
      cash_collected: t("admin.reports.colCash"),
      card_received: t("admin.reports.colCard"),
      instapay_received: t("admin.reports.colInstapay"),
      refunds_total: t("admin.reports.colRefunds"),
      cancellation_fees: t("admin.reports.colFees"),
      totals: t("admin.reports.totals"),
    }),
    [t],
  );

  const formatBucket = (iso: string) => adminDate(iso, lang, false);

  const formatMetric = (key: (typeof METRIC_KEYS)[number], value: number) => {
    if (
      key === "bookings_created" ||
      key === "bookings_completed" ||
      key === "bookings_cancelled"
    ) {
      return value.toLocaleString("en-US");
    }
    return formatEGP(value);
  };

  return (
    <AdminPage>
      <AdminFilterPills
        value={preset}
        onChange={(key) => {
          setPreset(key);
          setAnchor(new Date().toISOString());
        }}
        options={[
          { value: "thisMonth" as StatementPreset, label: t("admin.statement.thisMonth") },
          { value: "lastMonth" as StatementPreset, label: t("admin.statement.lastMonth") },
          { value: "custom" as StatementPreset, label: t("admin.statement.custom") },
        ]}
      />
      {preset === "custom" ? (
        <div className="flex flex-wrap gap-2">
          <input
            type="date"
            value={fromDay}
            onChange={(e) => setFromDay(e.target.value)}
            className={`${opsInput} !w-auto`}
            aria-label={t("admin.statement.from")}
          />
          <input
            type="date"
            value={toDay}
            onChange={(e) => setToDay(e.target.value)}
            className={`${opsInput} !w-auto`}
            aria-label={t("admin.statement.to")}
          />
        </div>
      ) : null}
      <OpsToolbar
        filters={
          <OpsSelect
            label={t("admin.ops.groupBy")}
            value={group}
            onChange={(value) => setGroup(value as ReportGroup)}
          >
            {(["day", "week", "month"] as const).map((g) => (
              <option key={g} value={g}>
                {t(`admin.reports.group.${g}`)}
              </option>
            ))}
          </OpsSelect>
        }
        actions={
          <button
            type="button"
            className={opsPrimary}
            disabled={!q.data?.buckets.length}
            onClick={() => q.data && downloadReportsCsv(q.data, columnLabels, "famy_reports.csv")}
          >
            <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
            {t("admin.reports.exportExcel")}
          </button>
        }
      />
      {q.isLoading ? (
        <OpsSkeleton />
      ) : q.isError ? (
        <AdminQueryError message={t("admin.reports.loadError")} onRetry={() => q.refetch()} />
      ) : q.data ? (
        <>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
            {METRIC_KEYS.map((key) => (
              <li key={key} className="min-w-0 rounded-[18px] bg-surface p-4">
                <p className="text-[13px] font-bold text-muted-foreground">{columnLabels[key]}</p>
                <p className="mt-1 break-words text-[17px] font-bold tabular-nums" dir="ltr">
                  {formatMetric(key, Number(q.data!.totals[key] ?? 0))}
                </p>
              </li>
            ))}
          </ul>
          <OpsCard className="!p-0">
            <div
              tabIndex={0}
              role="region"
              aria-label={t("adminNav.reports")}
              className="focus-ring max-h-[75dvh] overflow-auto rounded-[18px]"
            >
              <table className="w-full text-[14px]">
                <thead className="sticky top-0 bg-surface-2">
                  <tr>
                    <th className="p-3 text-start text-[13px]">{columnLabels.bucket_start}</th>
                    {METRIC_KEYS.map((key) => (
                      <th key={key} className="p-3 text-start text-[13px]">
                        {columnLabels[key]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {q.data.buckets.map((row) => (
                    <tr key={row.bucket_start} className="border-t border-border/60">
                      <td className="whitespace-nowrap p-3">{formatBucket(row.bucket_start)}</td>
                      {METRIC_KEYS.map((key) => (
                        <td key={key} className="whitespace-nowrap p-3 tabular-nums">
                          {formatMetric(key, Number(row[key] ?? 0))}
                        </td>
                      ))}
                    </tr>
                  ))}
                  <tr className="border-t border-border bg-surface-2 font-bold">
                    <td className="p-3">{columnLabels.totals}</td>
                    {METRIC_KEYS.map((key) => (
                      <td key={key} className="whitespace-nowrap p-3 tabular-nums">
                        {formatMetric(key, Number(q.data!.totals[key] ?? 0))}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </OpsCard>
        </>
      ) : null}
    </AdminPage>
  );
}
