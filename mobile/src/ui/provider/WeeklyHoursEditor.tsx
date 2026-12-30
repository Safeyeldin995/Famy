import { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Check } from "lucide-react-native";
import { scheduleTimeChoices, timeChoiceLabel } from "@shared/provider/scheduleDate";
import { BottomSheetSelect } from "./BottomSheetSelect";
import {
  allEnabledDaysMatchWeekday,
  changeWorkingTime,
  copyDayToAll,
  hasMultiplePeriodsOnAnyDay,
  hasSharedWorkingHours,
  resolveSameHoursUntick,
  setSharedWorkingHours,
  type WorkingRule,
} from "@shared/provider/setupHelpers";

import { Text } from "@/ui/Text";
import { ConfirmSheet } from "@/ui/ConfirmSheet";
import { colors, radius, selectionControl, space } from "@/ui/theme";

const chipOrder = [6, 0, 1, 2, 3, 4, 5];
const dayKeys = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

export function WeeklyHoursEditor({
  value,
  onChange,
  sameHours,
  onSameHoursChange,
  disabled = false,
  hoursSavedAt = 0,
}: {
  value: WorkingRule[];
  onChange: (value: WorkingRule[]) => void;
  sameHours: boolean;
  onSameHoursChange: (value: boolean) => void;
  disabled?: boolean;
  hoursSavedAt?: number;
}) {
  const { t, i18n } = useTranslation();
  const direction = {
    direction: "ltr" as const,
    flexDirection: i18n.language.startsWith("ar") ? ("row-reverse" as const) : ("row" as const),
  };
  const sortedRows = [...value].sort(
    (a, b) =>
      chipOrder.indexOf(a.weekday) - chipOrder.indexOf(b.weekday) ||
      a.start_time.localeCompare(b.start_time),
  );
  const rows = sameHours ? sortedRows.slice(0, 1) : sortedRows;
  // Per-day hours before «نفس المواعيد كل يوم» was ticked, so unticking in the same
  // visit brings them back.
  const perDayBeforeShared = useRef<WorkingRule[] | null>(null);
  const sharedBaseline = useRef<WorkingRule[] | null>(null);
  const [confirmShared, setConfirmShared] = useState(false);

  useEffect(() => {
    if (!hoursSavedAt) return;
    perDayBeforeShared.current = null;
    sharedBaseline.current = null;
  }, [hoursSavedAt]);
  const [confirmCopyDay, setConfirmCopyDay] = useState(false);
  const firstRow = sortedRows[0];
  const copySourceWeekday = firstRow?.weekday;
  const copySourceDayLabel =
    copySourceWeekday == null ? "" : t(`providerProfileV3.days.d${copySourceWeekday}`);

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

  const applyCopyDay = () => {
    if (copySourceWeekday == null) return;
    onChange(copyDayToAll(value, copySourceWeekday));
  };

  const pressCopyDay = () => {
    if (copySourceWeekday == null) return;
    if (!allEnabledDaysMatchWeekday(value, copySourceWeekday)) {
      setConfirmCopyDay(true);
      return;
    }
    applyCopyDay();
  };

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

  const toggleSameHours = () => {
    if (sameHours) {
      onSameHoursChange(false);
      onChange(resolveSameHoursUntick(value, perDayBeforeShared.current, sharedBaseline.current));
      perDayBeforeShared.current = null;
      sharedBaseline.current = null;
      return;
    }
    // Days that already share one time need no question.
    if (value.length > 1 && !hasSharedWorkingHours(value)) {
      setConfirmShared(true);
      return;
    }
    applyShared();
  };

  const toggleDay = (weekday: number) => {
    if (value.some((row) => row.weekday === weekday)) {
      onChange(value.filter((row) => row.weekday !== weekday));
      return;
    }
    onChange([
      ...value,
      {
        weekday,
        start_time: sameHours ? (firstRow?.start_time ?? "09:00") : "09:00",
        end_time: sameHours ? (firstRow?.end_time ?? "17:00") : "17:00",
      },
    ]);
  };

  const selectTime = (row: WorkingRule, key: "start_time" | "end_time", next: string) => {
    onChange(changeWorkingTime(value, row, key, next, sameHours));
  };

  return (
    <View style={{ gap: space.md }}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={t("providerSetup.sameHours")}
        accessibilityState={{ checked: sameHours, disabled }}
        disabled={disabled}
        onPress={toggleSameHours}
        style={[
          direction,
          { minHeight: 44, alignItems: "center", gap: space.md, opacity: disabled ? 0.5 : 1 },
        ]}
      >
        <View
          style={{
            width: 22,
            height: 22,
            borderRadius: 6,
            borderWidth: 1,
            borderColor: sameHours ? colors.brand : colors.border,
            backgroundColor: sameHours ? colors.brand : colors.surface,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {sameHours && <Check size={14} color="white" />}
        </View>
        <Text weight="bold">{t("providerSetup.sameHours")}</Text>
      </Pressable>
      {!sameHours && firstRow ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("scheduleUi.copyDayHoursToAll", { day: copySourceDayLabel })}
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={pressCopyDay}
          style={{
            minHeight: 44,
            alignSelf: "flex-start",
            paddingHorizontal: space.md,
            borderRadius: radius.lg,
            backgroundColor: colors.surface2,
            justifyContent: "center",
          }}
        >
          <Text weight="bold" tone="brand" size="sm">
            {t("scheduleUi.copyDayHoursToAll", { day: copySourceDayLabel })}
          </Text>
        </Pressable>
      ) : null}
      <View style={[direction, { flexWrap: "wrap", gap: space.sm }]}>
        {chipOrder.map((weekday) => {
          const on = value.some((row) => row.weekday === weekday);
          return (
            <Pressable
              key={weekday}
              accessibilityRole="button"
              accessibilityLabel={t(`pro.schedule.days.${dayKeys[weekday]}`)}
              accessibilityState={{ selected: on, disabled }}
              disabled={disabled}
              onPress={() => toggleDay(weekday)}
              style={{
                ...direction,
                gap: space.sm,
                opacity: disabled ? 0.5 : 1,
                minHeight: 44,
                minWidth: 44,
                paddingHorizontal: space.sm,
                borderRadius: radius.pill,
                ...(on
                  ? selectionControl.selected
                  : {
                      backgroundColor: colors.surface2,
                      borderWidth: 2,
                      borderColor: "transparent",
                    }),
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {on && <Check size={14} color={colors.brand} />}
              <Text weight="bold" tone={on ? "brand" : "muted"} size="sm">
                {t(`pro.schedule.days.${dayKeys[weekday]}`)}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {rows.map((row, index) => (
        <View key={`${row.weekday}-${index}`} style={{ gap: space.sm }}>
          {!sameHours && (
            <Text weight="bold" tone="muted" size="sm">
              {t(`pro.schedule.days.${dayKeys[row.weekday]}`)}
            </Text>
          )}
          <View style={[direction, { gap: space.md }]}>
            {(["start_time", "end_time"] as const).map((key) => (
              <BottomSheetSelect
                key={key}
                disabled={disabled}
                label={t(key === "start_time" ? "pro.schedule.start" : "pro.schedule.end")}
                value={row[key]}
                options={scheduleTimeChoices(row[key], key === "end_time").map((time) => ({
                  value: time,
                  label: timeChoiceLabel(time, i18n.language),
                }))}
                onChange={(time) => selectTime(row, key, time)}
              />
            ))}
          </View>
        </View>
      ))}
      <ConfirmSheet
        visible={confirmShared}
        title={sharedConfirmBody()}
        confirmLabel={t("scheduleUi.yes")}
        cancelLabel={t("scheduleUi.no")}
        onCancel={() => setConfirmShared(false)}
        onConfirm={() => {
          setConfirmShared(false);
          applyShared();
        }}
      />
      <ConfirmSheet
        visible={confirmCopyDay}
        title={t("scheduleUi.copyDayConfirm", { day: copySourceDayLabel })}
        confirmLabel={t("scheduleUi.yes")}
        cancelLabel={t("scheduleUi.no")}
        onCancel={() => setConfirmCopyDay(false)}
        onConfirm={() => {
          setConfirmCopyDay(false);
          applyCopyDay();
        }}
      />
    </View>
  );
}

export { hasSharedWorkingHours };
