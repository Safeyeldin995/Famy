import { useState } from "react";
import { Modal, TextInput, View } from "react-native";
import { useTranslation } from "react-i18next";
import { BottomSheetSelect } from "./BottomSheetSelect";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { KeyboardSheetFrame } from "@/ui/KeyboardSheetFrame";
import { colors, fonts, space } from "@/ui/theme";
import { bodyTextInputProps } from "../a11y";
import {
  resolveScheduleRange,
  scheduleMonthDays,
  scheduleRangeErrorKey,
  scheduleToday,
  scheduleYears,
  updateScheduleDate,
} from "@shared/provider/scheduleDate";

type Parts = { year: string; month: string; day: string };
const numbers = (first: number, length: number) =>
  Array.from({ length }, (_, index) => ({
    value: String(first + index),
    label: String(first + index),
  }));

export function ScheduleDateSheet({
  range,
  busy,
  error,
  onClose,
  onSave,
}: {
  range: boolean;
  busy: boolean;
  error: boolean;
  onClose: () => void;
  onSave: (start: string, end: string, reason: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const [start, setStart] = useState<Parts>(() => scheduleToday(new Date()));
  const [chosenEnd, setEnd] = useState<Parts | null>(null);
  const end = chosenEnd ?? start;
  const [reason, setReason] = useState("");
  const [validation, setValidation] = useState("");
  const years = scheduleYears(new Date()).map((year) => ({
    value: String(year),
    label: String(year),
  }));
  const dateField = (side: "start" | "end") => {
    const parts = side === "start" ? start : end;
    return (
      <View key={side} style={{ gap: space.sm }}>
        <Text weight="bold">
          {t(
            side === "end"
              ? "pro.schedule.vacationEnd"
              : range
                ? "pro.schedule.vacationStart"
                : "pro.schedule.holidayDate",
          )}
        </Text>
        <View style={{ flexDirection: "row", gap: space.sm }}>
          {(["day", "month", "year"] as const).map((key) => (
            <BottomSheetSelect
              key={key}
              label={t(`providerSetup.${key}`)}
              value={parts[key]}
              options={
                key === "day"
                  ? numbers(1, scheduleMonthDays(parts.year, parts.month))
                  : key === "month"
                    ? numbers(1, 12)
                    : years
              }
              onChange={(value) =>
                side === "start"
                  ? setStart((current) => updateScheduleDate(current, key, value))
                  : setEnd((current) => updateScheduleDate(current ?? start, key, value))
              }
              disabled={busy}
            />
          ))}
        </View>
      </View>
    );
  };
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardSheetFrame
        title={t(range ? "scheduleUi.vacations" : "scheduleUi.holidays")}
        closeLabel={t("providerApply.close")}
        onClose={onClose}
        backdropColor="rgba(15,13,16,.42)"
        footer={
          <Button
            label={t(busy ? "pro.common.saving" : "pro.schedule.add")}
            disabled={busy}
            onPress={() => {
              const result = resolveScheduleRange(start, end, range, new Date());
              if (result.error) return setValidation(t(scheduleRangeErrorKey(result.error)));
              if (!result.start || !result.end) return;
              setValidation("");
              onSave(result.start, result.end, reason.trim());
            }}
          />
        }
      >
        {dateField("start")}
        {range ? dateField("end") : null}
        <Text weight="bold">{t("scheduleUi.reason")}</Text>
        <TextInput
          {...bodyTextInputProps()}
          accessibilityLabel={t("scheduleUi.reason")}
          value={reason}
          onChangeText={setReason}
          style={{
            minHeight: 52,
            borderRadius: 14,
            borderWidth: 1,
            borderColor: colors.border,
            paddingHorizontal: space.lg,
            fontFamily: (i18n.language === "en" ? fonts.en : fonts.ar).regular,
            color: colors.foreground,
          }}
        />
        {validation ? <Text tone="danger">{validation}</Text> : null}
        {error ? <Text tone="danger">{t("providerApply.saveError")}</Text> : null}
      </KeyboardSheetFrame>
    </Modal>
  );
}
