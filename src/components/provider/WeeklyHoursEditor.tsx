import { useEffect, useRef, useState } from "react";
import { scheduleTimeChoices, timeChoiceLabel } from "@/lib/provider/scheduleDate";
import { Check } from "lucide-react";
import { useTranslation } from "react-i18next";
import { BottomSheetSelect } from "@/components/famio/BottomSheetSelect";
import { CheckChip } from "@/components/famio/CheckChip";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  changeWorkingTime,
  hasMultiplePeriodsOnAnyDay,
  hasSharedWorkingHours,
  resolveSameHoursUntick,
  setSharedWorkingHours,
  type WorkingRule,
} from "@/lib/provider/setupHelpers";

const chipOrder = [6, 0, 1, 2, 3, 4, 5];
const dayKeys = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
export function WeeklyHoursEditor({
  value,
  onChange,
  sameHours,
  onSameHoursChange,
  hoursSavedAt = 0,
}: {
  value: WorkingRule[];
  onChange: (value: WorkingRule[]) => void;
  sameHours: boolean;
  onSameHoursChange: (value: boolean) => void;
  /** Bumps after a successful save so a saved schedule forgets the pre-shared snapshot. */
  hoursSavedAt?: number;
}) {
  const { t, i18n } = useTranslation();
  const sortedRows = [...value].sort(
    (a, b) =>
      chipOrder.indexOf(a.weekday) - chipOrder.indexOf(b.weekday) ||
      a.start_time.localeCompare(b.start_time),
  );
  const firstRow = sortedRows[0];
  const perDayBeforeShared = useRef<WorkingRule[] | null>(null);
  const sharedBaseline = useRef<WorkingRule[] | null>(null);
  const [confirmShared, setConfirmShared] = useState(false);

  useEffect(() => {
    if (!hoursSavedAt) return;
    perDayBeforeShared.current = null;
    sharedBaseline.current = null;
  }, [hoursSavedAt]);

  const sharedConfirmBody = () =>
    t(
      hasMultiplePeriodsOnAnyDay(value)
        ? "scheduleUi.sameHoursConfirmMulti"
        : "scheduleUi.sameHoursConfirm",
      {
        start: timeChoiceLabel(firstRow?.start_time ?? "09:00", i18n.language),
        end: timeChoiceLabel(firstRow?.end_time ?? "17:00", i18n.language),
      },
    );

  const applyShared = () => {
    perDayBeforeShared.current = value.map((row) => ({ ...row }));
    onSameHoursChange(true);
    const next = setSharedWorkingHours(
      value,
      firstRow?.start_time ?? "09:00",
      firstRow?.end_time ?? "17:00",
    );
    sharedBaseline.current = next.map((row) => ({ ...row }));
    onChange(next);
  };

  const toggleSameHours = (checked: boolean) => {
    if (!checked) {
      onSameHoursChange(false);
      onChange(resolveSameHoursUntick(value, perDayBeforeShared.current, sharedBaseline.current));
      perDayBeforeShared.current = null;
      sharedBaseline.current = null;
      return;
    }
    if (value.length > 1 && !hasSharedWorkingHours(value)) {
      setConfirmShared(true);
      return;
    }
    applyShared();
  };

  return (
    <div className="space-y-4">
      <label className="apply-agree min-h-11">
        <input
          className="sr-only peer"
          type="checkbox"
          checked={sameHours}
          onChange={(event) => toggleSameHours(event.target.checked)}
        />
        <span
          aria-hidden="true"
          className={`apply-checkbox peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-brand ${sameHours ? "on" : ""}`}
        >
          {sameHours && <Check size={14} />}
        </span>
        {t("providerSetup.sameHours")}
      </label>
      <div className="flex flex-wrap gap-2">
        {chipOrder.map((weekday) => (
          <CheckChip
            key={weekday}
            selected={value.some((row) => row.weekday === weekday)}
            onClick={() =>
              onChange(
                value.some((row) => row.weekday === weekday)
                  ? value.filter((row) => row.weekday !== weekday)
                  : [
                      ...value,
                      {
                        weekday,
                        start_time: sameHours ? (firstRow?.start_time ?? "09:00") : "09:00",
                        end_time: sameHours ? (firstRow?.end_time ?? "17:00") : "17:00",
                      },
                    ],
              )
            }
          >
            {t(`pro.schedule.days.${dayKeys[weekday]}`)}
          </CheckChip>
        ))}
      </div>
      {(sameHours ? sortedRows.slice(0, 1) : sortedRows).map((row, index) => (
        <div key={`${row.weekday}-${index}`} className="space-y-2">
          {!sameHours && (
            <p className="apply-label">{t(`pro.schedule.days.${dayKeys[row.weekday]}`)}</p>
          )}
          <div className="grid grid-cols-2 gap-3">
            {(["start_time", "end_time"] as const).map((key) => {
              const values = scheduleTimeChoices(row[key], key === "end_time");
              return (
                <BottomSheetSelect
                  key={key}
                  label={t(key === "start_time" ? "pro.schedule.start" : "pro.schedule.end")}
                  value={row[key]}
                  options={values.map((time) => ({
                    value: time,
                    label: timeChoiceLabel(time, i18n.language),
                  }))}
                  onChange={(time) => onChange(changeWorkingTime(value, row, key, time, sameHours))}
                />
              );
            })}
          </div>
        </div>
      ))}
      <AlertDialog open={confirmShared} onOpenChange={(open) => !open && setConfirmShared(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("providerSetup.sameHours")}</AlertDialogTitle>
            <AlertDialogDescription>{sharedConfirmBody()}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11">{t("scheduleUi.no")}</AlertDialogCancel>
            <AlertDialogAction
              className="min-h-11"
              onClick={() => {
                setConfirmShared(false);
                applyShared();
              }}
            >
              {t("scheduleUi.yes")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
