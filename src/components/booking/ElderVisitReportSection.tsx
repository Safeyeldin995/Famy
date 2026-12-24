import { useTranslation } from "react-i18next";
import { ClipboardList } from "lucide-react";
import { ICON_STROKE } from "@/lib/icons/constants";
import { useElderVisitReport } from "@/lib/elderVisitReports/queries";
import {
  elderVisitReportExpected,
  elderVisitStarted,
  type ElderVisitReport,
} from "@/lib/elderVisitReports/elderVisitReports";
import { readFailed } from "@/lib/query/readPolicy";
import { v5Card } from "@/lib/web/v5Classes";

/** What the nurse recorded. Shared by the family's card and the admin booking view. */
export function ElderVisitReportBody({ report }: { report: ElderVisitReport }) {
  const { t } = useTranslation();
  const rows: [string, string | number | null][] = [
    [
      "bp",
      report.blood_pressure_systolic != null && report.blood_pressure_diastolic != null
        ? `${report.blood_pressure_systolic}/${report.blood_pressure_diastolic}`
        : null,
    ],
    ["sugar", report.blood_sugar],
    ["temp", report.temperature_c],
    ["pulse", report.pulse],
    ["condition", t(`elderVisitReport.conditions.${report.general_condition}`)],
    ["medsOther", report.medications_other],
    ["notes", report.notes],
  ];
  const urgent = report.general_condition === "needs_doctor";

  return (
    <div
      data-testid={urgent ? "elder-visit-report-urgent" : undefined}
      className={`space-y-2 ${urgent ? "rounded-xl border-2 border-destructive bg-destructive/5 p-3" : ""}`}
    >
      {urgent ? (
        <p className="font-extrabold text-destructive">
          {t("elderVisitReport.conditions.needs_doctor")}
        </p>
      ) : null}
      <dl className="space-y-2">
        {rows.map(([key, value]) =>
          value == null || value === "" ? null : (
            <div key={key} className="grid grid-cols-2 gap-3">
              <dt className="text-muted-foreground">{t(`elderVisitReport.${key}`)}</dt>
              <dd className="whitespace-pre-line break-words font-bold">{value}</dd>
            </div>
          ),
        )}
      </dl>
    </div>
  );
}

/**
 * The visit report on the family's booking page, read only. The notification does not say
 * that a doctor is needed, so this is where a website family learns it: every booking
 * status shows an existing report.
 */
export function ElderVisitReportSection({
  bookingId,
  bookingStatus,
  categorySlug,
}: {
  bookingId: string;
  bookingStatus: string;
  categorySlug?: string | null;
}) {
  const { t } = useTranslation();
  const enabled = categorySlug === "elderly-care";
  const q = useElderVisitReport(bookingId, enabled);
  const expected = elderVisitReportExpected(bookingStatus);
  if (!enabled) return null;
  // Where no report is expected, only an existing one shows, or that it could not be read.
  if (!q.data && !expected && !(readFailed(q) && elderVisitStarted(bookingStatus))) return null;

  return (
    <section
      className={`space-y-3 p-4 text-pro-14 ${v5Card}`}
      aria-labelledby={`visit-report-${bookingId}`}
      data-testid="elder-visit-report-section"
    >
      <h2
        id={`visit-report-${bookingId}`}
        className="flex items-center gap-2 text-pro-16 font-extrabold"
      >
        <ClipboardList className="h-5 w-5 text-brand-text" strokeWidth={ICON_STROKE} aria-hidden />
        {t("elderVisitReport.viewTitle")}
      </h2>
      {q.data ? (
        <ElderVisitReportBody report={q.data} />
      ) : q.isLoading ? (
        <p role="status" className="text-muted-foreground">
          {t("common.loading")}
        </p>
      ) : readFailed(q) ? (
        <div role="alert">
          <p className="font-bold text-destructive">{t("elderVisitReport.loadError")}</p>
          <button
            type="button"
            className="focus-ring inline-flex min-h-11 items-center font-bold text-brand-text underline"
            onClick={() => void q.refetch()}
          >
            {t("common.tryAgain")}
          </button>
        </div>
      ) : (
        <p className="text-muted-foreground">{t("elderVisitReport.waiting")}</p>
      )}
    </section>
  );
}
