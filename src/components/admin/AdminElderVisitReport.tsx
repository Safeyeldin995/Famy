import { useTranslation } from "react-i18next";
import { useElderVisitReport } from "@/lib/elderVisitReports/queries";
import { ElderVisitReportBody } from "@/components/booking/ElderVisitReportSection";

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
      <ElderVisitReportBody report={q.data} />
    </div>
  );
}
