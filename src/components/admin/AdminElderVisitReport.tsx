import { useTranslation } from "react-i18next";
import { useElderVisitReport } from "@/lib/elderVisitReports/queries";
import type { ElderVisitReport } from "@/lib/elderVisitReports/elderVisitReports";

function ReportBody({ report }: { report: ElderVisitReport }) {
  const { t } = useTranslation();
  const rows: { label: string; value: string }[] = [];
  if (report.blood_pressure_systolic != null && report.blood_pressure_diastolic != null) {
    rows.push({
      label: t("elderVisitReport.bp"),
      value: `${report.blood_pressure_systolic}/${report.blood_pressure_diastolic}`,
    });
  }
  if (report.blood_sugar != null) {
    rows.push({ label: t("elderVisitReport.sugar"), value: String(report.blood_sugar) });
  }
  if (report.temperature_c != null) {
    rows.push({ label: t("elderVisitReport.temp"), value: String(report.temperature_c) });
  }
  if (report.pulse != null) {
    rows.push({ label: t("elderVisitReport.pulse"), value: String(report.pulse) });
  }
  rows.push({
    label: t("elderVisitReport.condition"),
    value: t(`elderVisitReport.conditions.${report.general_condition}`),
  });
  if (report.medications_other) {
    rows.push({ label: t("elderVisitReport.medsOther"), value: report.medications_other });
  }
  if (report.notes) {
    rows.push({ label: t("elderVisitReport.notes"), value: report.notes });
  }
  const urgent = report.general_condition === "needs_doctor";

  return (
    <div
      className={`space-y-2 ${urgent ? "rounded-lg border-2 border-coral bg-coral/5 p-3" : ""}`}
    >
      {urgent ? (
        <p className="text-sm font-bold text-brand-text">{t("elderVisitReport.conditions.needs_doctor")}</p>
      ) : null}
      {rows.map((row) => (
        <p key={row.label}>
          <span className="text-muted-foreground">{row.label}:</span> {row.value}
        </p>
      ))}
    </div>
  );
}

export function AdminElderVisitReport({ bookingId }: { bookingId: string }) {
  const { t } = useTranslation();
  const q = useElderVisitReport(bookingId, true);

  if (q.isLoading) {
    return <p className="text-xs text-muted-foreground">{t("common.loading")}</p>;
  }
  if (q.isError) {
    return (
      <p className="text-xs text-destructive">
        {t("elderVisitReport.loadError")}{" "}
        <button type="button" className="font-semibold underline" onClick={() => void q.refetch()}>
          {t("common.tryAgain")}
        </button>
      </p>
    );
  }
  if (!q.data) {
    return <p className="text-xs text-muted-foreground">{t("elderVisitReport.waiting")}</p>;
  }

  return (
    <div className="mb-3 space-y-2 rounded-xl border border-border/60 bg-surface p-3 text-xs">
      <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
        {t("elderVisitReport.viewTitle")}
      </p>
      <ReportBody report={q.data} />
    </div>
  );
}