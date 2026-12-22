import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import {
  useAddVacation,
  useDeleteVacation,
  useProviderAvailability,
  useProviderVacations,
} from "@/lib/db/provider-queries";
import { AdminQueryError } from "@/components/admin/AdminQueryError";
import { AdminConfirmModal } from "@/components/admin/AdminConfirmModal";
import { ScheduleDateSheet } from "@/components/provider/ScheduleDateSheet";
import { workingHoursSummary } from "@/lib/provider/workingHoursSummary";
import { currentLang } from "@/lib/i18n";
import { ReviewCard } from "./ReviewItem";

/** Weekly hours and blocked periods (the admin can add or remove a blocked period). */
export function HoursCard({ providerId }: { providerId: string }) {
  const { t } = useTranslation();
  const hours = useProviderAvailability(providerId);
  const vacations = useProviderVacations(providerId);
  const addVacation = useAddVacation();
  const deleteVacation = useDeleteVacation();
  const [vacationToDelete, setVacationToDelete] = useState<string | null>(null);
  const [showDateSheet, setShowDateSheet] = useState(false);
  const lang = currentLang() === "ar" ? "ar" : "en";
  const displayDate = (value: string) => {
    const date = new Date(`${value}T12:00:00`);
    return Number.isNaN(date.getTime())
      ? value
      : new Intl.DateTimeFormat(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB", {
          day: "numeric",
          month: "long",
          year: "numeric",
        }).format(date);
  };
  return (
    <ReviewCard title={t("adminReview.hours")}>
      <div className="space-y-3">
        <div>
          <h3 className="text-[15px] font-bold">{t("admin.provider.weeklyHours")}</h3>
          {hours.isError && (
            <AdminQueryError
              compact
              message={t("admin.providers.loadError")}
              error={hours.error}
              onRetry={() => hours.refetch()}
            />
          )}
          <ul className="mt-1 space-y-1">
            {workingHoursSummary(hours.data ?? [], t).map((summary) => (
              <li key={summary} className="text-[15px]">
                {summary}
              </li>
            ))}
          </ul>
          {!hours.isLoading && !hours.isError && !hours.data?.length && (
            <p className="text-[15px] text-muted-foreground">{t("admin.provider.noWeeklyHours")}</p>
          )}
        </div>
        <div className="border-t border-border pt-3">
          <h3 className="text-[15px] font-bold">{t("admin.provider.blockedPeriods")}</h3>
          {vacations.isError && (
            <AdminQueryError
              compact
              message={t("admin.providers.loadError")}
              error={vacations.error}
              onRetry={() => vacations.refetch()}
            />
          )}
          <ul className="mt-1 space-y-1">
            {(vacations.data ?? []).map((row: any) => (
              <li
                key={row.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-2 text-[15px]"
              >
                <span>
                  {displayDate(row.start_date)} – {displayDate(row.end_date)} · {row.reason}
                </span>
                <button
                  type="button"
                  disabled={deleteVacation.isPending}
                  onClick={() => setVacationToDelete(row.id)}
                  aria-label={t("admin.provider.deleteVacation")}
                  className="focus-ring grid min-h-11 min-w-11 place-items-center rounded-xl border border-border"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
          <AdminConfirmModal
            open={vacationToDelete != null}
            destructive
            title={t("admin.provider.deleteVacationTitle")}
            body={t("admin.provider.deleteVacationBody")}
            confirmLabel={t("admin.provider.deleteVacationConfirm")}
            busy={deleteVacation.isPending}
            onCancel={() => setVacationToDelete(null)}
            onConfirm={() =>
              vacationToDelete &&
              deleteVacation.mutate(
                { id: vacationToDelete, providerId },
                {
                  onSuccess: () => {
                    setVacationToDelete(null);
                    toast.success(t("admin.provider.vacationDeleted"));
                  },
                  onError: () => toast.error(t("common.somethingWentWrong")),
                },
              )
            }
          />
          <button
            type="button"
            disabled={addVacation.isPending}
            onClick={() => {
              addVacation.reset();
              setShowDateSheet(true);
            }}
            className="focus-ring mt-2 min-h-11 rounded-xl bg-muted px-4 text-[15px] font-bold text-foreground disabled:opacity-50"
          >
            {t("admin.provider.blockPeriod")}
          </button>
          {showDateSheet && (
            <ScheduleDateSheet
              range
              busy={addVacation.isPending}
              error={addVacation.isError}
              onClose={() => {
                setShowDateSheet(false);
                addVacation.reset();
              }}
              onSave={(start, end, reason) => {
                if (!reason.trim()) {
                  toast.error(t("adminReview.reasonRequired"));
                  return;
                }
                addVacation.mutate(
                  { providerId, start_date: start, end_date: end, reason: reason.trim() },
                  {
                    onSuccess: () => setShowDateSheet(false),
                    onError: () => toast.error(t("common.somethingWentWrong")),
                  },
                );
              }}
            />
          )}
        </div>
      </div>
    </ReviewCard>
  );
}
