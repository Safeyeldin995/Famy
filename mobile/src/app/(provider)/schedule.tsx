import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useTranslation } from "react-i18next";
import { usePreventRemove } from "expo-router";
import { scheduleRuleLabel } from "@/lib/provider/scheduleRuleLabel";
import { ConfirmSheet } from "@/ui/ConfirmSheet";
import { Trash2 } from "lucide-react-native";
import {
  editableWorkingRules,
  hasSharedWorkingHours,
  type WorkingRule,
} from "@shared/provider/setupHelpers";
import {
  useMyProvider,
  useProviderAvailability,
  useReplaceAvailability,
  useUpdateProvider,
  useProviderVacations,
  useAddVacation,
  useDeleteVacation,
  useProviderExceptions,
  useAddException,
  useDeleteException,
  useProviderBookings,
} from "@/lib/provider/queries";
import { WeeklyHoursEditor } from "@/ui/provider/WeeklyHoursEditor";
import { ScheduleWeekPreview } from "@/ui/provider/ScheduleWeekPreview";
import { ScheduleDateSheet } from "@/ui/provider/ScheduleDateSheet";
import { proCard } from "@/ui/provider/cards";
import { Page, QueryState, ActionError } from "@/ui/Page";
import { ProviderHeader } from "@/ui/provider/ProviderHeader";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { colors, radius, selectionControl, space } from "@/ui/theme";
import { useToast } from "@/ui/Toast";
import {
  providerBookingRulesNumericPatch,
  readProviderBookingRules,
  type ProviderBookingRules,
} from "@shared/provider/providerBookingRules";

const NOTICE_HOURS = [0, 1, 2, 3, 4, 6, 12, 24] as const;
const BUFFER_MINUTES = [0, 15, 30, 60] as const;

function RuleChipRow({
  values,
  selected,
  unitKey,
  disabled,
  onSelect,
}: {
  values: readonly number[];
  selected: number;
  unitKey: "hoursUnit" | "minutes";
  disabled?: boolean;
  onSelect: (value: number) => void;
}) {
  const { t, i18n } = useTranslation();
  return (
    <ScrollView
      horizontal
      style={{ flexGrow: 0 }}
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ flexDirection: "row", gap: space.sm, paddingVertical: space.xs }}
    >
      {values.map((value) => {
        const active = selected === value;
        const label = scheduleRuleLabel(value, unitKey, i18n.language, t);
        return (
          <Pressable
            key={value}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ selected: active, disabled }}
            disabled={disabled}
            onPress={() => onSelect(value)}
            style={{
              minHeight: 44,
              paddingHorizontal: space.md + 2,
              borderRadius: radius.pill,
              alignItems: "center",
              justifyContent: "center",
              ...(active
                ? selectionControl.selected
                : { backgroundColor: colors.surface2, borderWidth: 2, borderColor: "transparent" }),
              opacity: disabled ? 0.5 : 1,
            }}
          >
            <Text weight="bold" tone={active ? "brand" : "default"}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export default function ProviderSchedule() {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const p = useMyProvider();
  const provider = p.data;
  const availQ = useProviderAvailability(provider?.id as string | undefined);
  const save = useReplaceAvailability();
  const updateProv = useUpdateProvider();
  const providerId = provider?.id as string | undefined;
  const vacations = useProviderVacations(providerId);
  const exceptions = useProviderExceptions(providerId);
  const bookingsQ = useProviderBookings(providerId);
  const addVacation = useAddVacation();
  const deleteVacation = useDeleteVacation();
  const addException = useAddException();
  const deleteException = useDeleteException();
  const deleteBusy = deleteVacation.isPending || deleteException.isPending;
  const [dateSheet, setDateSheet] = useState<"vacation" | "holiday" | null>(null);
  const [rules, setRules] = useState<ProviderBookingRules | null>(null);
  const [rulesBaseline, setRulesBaseline] = useState<ProviderBookingRules | null>(null);
  const rulesTouchedRef = useRef(false);
  const [rows, setRows] = useState<WorkingRule[]>([]);
  const [loadedRows, setLoadedRows] = useState<WorkingRule[]>([]);
  const [sameHours, setSameHours] = useState(true);
  const [saved, setSaved] = useState(false);
  const [confirmVacation, setConfirmVacation] = useState(false);
  const [leaveRepeat, setLeaveRepeat] = useState<null | (() => void)>(null);
  const [leaving, setLeaving] = useState(false);
  const rowsKey = (list: WorkingRule[]) =>
    JSON.stringify(
      [...list]
        .sort((a, b) => a.weekday - b.weekday || a.start_time.localeCompare(b.start_time))
        .map((r) => [r.weekday, r.start_time, r.end_time]),
    );
  // Working hours save with «حفظ الجدول»; everything below saves on tap. Leaving
  // with unsaved hours asks first, so nothing is lost silently.
  const hoursDirty = rowsKey(rows) !== rowsKey(loadedRows);

  usePreventRemove(hoursDirty && !leaving, ({ repeat }) => setLeaveRepeat(() => repeat));
  useEffect(() => {
    if (!leaving || !leaveRepeat) return;
    const repeat = leaveRepeat;
    setLeaveRepeat(null);
    repeat();
  }, [leaving, leaveRepeat]);

  const leave = () => setLeaving(true);

  useEffect(() => {
    if (!availQ.data) return;
    const loaded = editableWorkingRules(availQ.data);
    setRows(loaded);
    setLoadedRows(loaded);
    setSameHours(hasSharedWorkingHours(availQ.data as WorkingRule[]));
  }, [availQ.data]);

  const loadedRules = readProviderBookingRules(provider);
  const rulesReady = loadedRules !== null && rulesBaseline !== null;

  useEffect(() => {
    if (!provider || rulesTouchedRef.current) return;
    const loaded = readProviderBookingRules(provider);
    if (!loaded) return;
    setRules(loaded);
    setRulesBaseline(loaded);
  }, [
    provider?.id,
    provider?.buffer_minutes,
    provider?.min_notice_hours,
    provider?.max_advance_days,
  ]);

  const handleSave = (onDone?: () => void) => {
    if (!provider?.id || availQ.isPending || availQ.isError || save.isPending) return;
    setSaved(false);
    const savedRows = rows;
    save.mutate(
      {
        providerId: String(provider.id),
        rules: rows.map((r) => ({
          weekday: r.weekday,
          start_time: r.start_time,
          end_time: r.end_time,
        })),
      },
      {
        onSuccess: () => {
          setSaved(true);
          setLoadedRows(savedRows);
          toast.show(t("pro.common.saved"));
          onDone?.();
        },
      },
    );
  };

  const hoursSavedAt = save.isSuccess && save.submittedAt ? save.submittedAt : 0;
  const vacation = !!provider?.vacation_mode;
  const rulesBusy =
    updateProv.isPending || !provider?.id || !rulesReady || !rules || !rulesBaseline;
  const persistRules = (patch: Partial<ProviderBookingRules>) => {
    if (!rules || !rulesBaseline || !provider?.id || updateProv.isPending) return;
    const previous = rules;
    const next = { ...rules, ...patch };
    const savePatch = providerBookingRulesNumericPatch(rulesBaseline, next);
    if (!savePatch) return;
    rulesTouchedRef.current = true;
    setRules(next);
    updateProv.mutate(savePatch, {
      onSuccess: () => {
        rulesTouchedRef.current = false;
        setRulesBaseline(next);
      },
      onError: () => {
        setRules(previous);
        toast.show(t("pro.common.saveFailed"), "error");
      },
    });
  };
  const dateLabel = (value: string, weekday = false) => {
    const [year, month, day] = value.split("-").map(Number);
    return new Intl.DateTimeFormat(i18n.language.startsWith("ar") ? "ar-EG-u-nu-latn" : "en-GB", {
      timeZone: "UTC",
      day: "numeric",
      month: "long",
      ...(weekday ? { weekday: "long" as const } : {}),
    }).format(new Date(Date.UTC(year, month - 1, day)));
  };

  return (
    <Page
      title={t("pro.schedule.title")}
      header={<ProviderHeader title={t("pro.schedule.title")} />}
      queries={[p, availQ, vacations, exceptions, bookingsQ]}
      backgroundColor={colors.surface2}
    >
      <QueryState query={availQ}>
        <View style={proCard.card}>
          <Text weight="heavy">{t("scheduleUi.hours")}</Text>
          <ScheduleWeekPreview
            vacationDates={
              new Set(
                (vacations.data ?? []).flatMap((v) => {
                  const dates: string[] = [];
                  let cur = v.start_date;
                  while (cur <= v.end_date) {
                    dates.push(cur);
                    const [y, m, d] = cur.split("-").map(Number);
                    const next = new Date(Date.UTC(y, m - 1, d + 1));
                    cur = next.toISOString().slice(0, 10);
                  }
                  return dates;
                }),
              )
            }
            exceptionDates={new Set((exceptions.data ?? []).map((e) => e.date))}
            bookingDays={
              new Set(
                (bookingsQ.data ?? [])
                  .filter((b) => b.status !== "cancelled")
                  .map((b) =>
                    new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(
                      new Date(b.start_at),
                    ),
                  ),
              )
            }
          />
          <WeeklyHoursEditor
            value={rows}
            onChange={setRows}
            sameHours={sameHours}
            onSameHoursChange={setSameHours}
            hoursSavedAt={hoursSavedAt}
            disabled={availQ.isPending || availQ.isError || save.isPending}
          />
        </View>
      </QueryState>
      {hoursDirty ? (
        <Text tone="brand" weight="bold" accessibilityLiveRegion="polite">
          {t("scheduleUi.unsaved")}
        </Text>
      ) : null}
      <Button
        label={t(save.isPending ? "pro.common.saving" : "pro.schedule.saveSchedule")}
        loading={save.isPending}
        disabled={!provider?.id || availQ.isPending || availQ.isError}
        onPress={() => handleSave()}
      />
      {save.isError ? <ActionError error={save.error} /> : null}
      {saved && !save.isError ? (
        <Text tone="brand" weight="bold">
          {t("pro.common.saved")}
        </Text>
      ) : null}
      <View style={[proCard.card, { gap: space.lg }]}>
        <View style={{ gap: space.sm }}>
          <Text weight="heavy">{t("pro.schedule.minNoticeQuestion")}</Text>
          <Text size="xs" tone="muted">
            {t("pro.schedule.minNoticeHelper")}
          </Text>
          <RuleChipRow
            values={NOTICE_HOURS}
            selected={rules?.min_notice_hours ?? NOTICE_HOURS[0]}
            unitKey="hoursUnit"
            disabled={rulesBusy}
            onSelect={(min_notice_hours) => persistRules({ min_notice_hours })}
          />
        </View>
        <View style={{ gap: space.sm }}>
          <Text weight="heavy">{t("pro.schedule.bufferQuestion")}</Text>
          <Text size="xs" tone="muted">
            {t("pro.schedule.bufferHelper")}
          </Text>
          <RuleChipRow
            values={BUFFER_MINUTES}
            selected={rules?.buffer_minutes ?? BUFFER_MINUTES[0]}
            unitKey="minutes"
            disabled={rulesBusy}
            onSelect={(buffer_minutes) => persistRules({ buffer_minutes })}
          />
        </View>
      </View>
      <View style={[proCard.card, { marginTop: space.lg }]}>
        <Pressable
          accessibilityRole="switch"
          accessibilityLabel={t("pro.schedule.vacationMode")}
          accessibilityState={{ checked: vacation, disabled: updateProv.isPending }}
          onPress={() =>
            vacation
              ? updateProv.mutate(
                  { vacation_mode: false },
                  { onError: () => toast.show(t("pro.common.saveFailed"), "error") },
                )
              : setConfirmVacation(true)
          }
          disabled={updateProv.isPending}
          style={{
            minHeight: 44,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <Text weight="bold">{t("scheduleUi.vacation")}</Text>
          <Text
            weight="bold"
            tone={vacation ? "brand" : "muted"}
            style={{
              backgroundColor: vacation ? colors.brandTint : colors.surface2,
              borderRadius: 999,
              paddingHorizontal: space.md,
              paddingVertical: space.sm,
            }}
          >
            {t(vacation ? "scheduleUi.on" : "scheduleUi.off")}
          </Text>
        </Pressable>
        <Text tone="muted" size="sm">
          {t("pro.schedule.vacationSub")}
        </Text>
        {vacation ? (
          <Text tone="brand" weight="bold" size="sm">
            {t("scheduleUi.vacationOnBanner")}
          </Text>
        ) : null}
      </View>
      <ConfirmSheet
        visible={confirmVacation}
        title={t("scheduleUi.vacationConfirmTitle")}
        body={t("scheduleUi.vacationConfirmBody")}
        confirmLabel={t("scheduleUi.vacationConfirmYes")}
        cancelLabel={t("scheduleUi.back")}
        loading={updateProv.isPending}
        onCancel={() => setConfirmVacation(false)}
        onConfirm={() =>
          updateProv.mutate(
            { vacation_mode: true },
            {
              onError: () => toast.show(t("pro.common.saveFailed"), "error"),
              onSettled: () => setConfirmVacation(false),
            },
          )
        }
      />
      <ConfirmSheet
        visible={leaveRepeat !== null && !leaving}
        title={t("scheduleUi.unsavedTitle")}
        confirmLabel={t("scheduleUi.saveAndLeave")}
        cancelLabel={t("scheduleUi.leaveWithoutSaving")}
        loading={save.isPending}
        onCancel={leave}
        onDismiss={() => setLeaveRepeat(null)}
        onConfirm={() => handleSave(leave)}
      />
      {(["vacation", "holiday"] as const).map((kind) => {
        const query = kind === "vacation" ? vacations : exceptions;
        const items = query.data ?? [];
        return (
          <View key={kind} style={{ gap: space.sm }}>
            <View
              style={{
                minHeight: 44,
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <Text weight="heavy">
                {t(kind === "vacation" ? "scheduleUi.vacations" : "scheduleUi.holidays")}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("scheduleUi.add")}
                onPress={() => setDateSheet(kind)}
                style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: space.md }}
              >
                <Text weight="bold" tone="brand">
                  {t("scheduleUi.add")}
                </Text>
              </Pressable>
            </View>
            <QueryState query={query}>
              <View style={[proCard.card, { paddingVertical: 0 }]}>
                {items.map((item) => (
                  <View
                    key={item.id}
                    style={{
                      minHeight: 64,
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: space.sm,
                      borderBottomWidth: 1,
                      borderBottomColor: colors.border,
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text weight="bold" size="sm">
                        {"start_date" in item
                          ? t("scheduleUi.dateRange", {
                              start: dateLabel(item.start_date),
                              end: dateLabel(item.end_date),
                            })
                          : dateLabel(item.date, true)}
                      </Text>
                      {item.reason ? (
                        <Text tone="muted" size="xs">
                          {item.reason}
                        </Text>
                      ) : null}
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t("common.delete")}
                      disabled={deleteBusy}
                      onPress={() =>
                        kind === "vacation"
                          ? deleteVacation.mutate({ id: item.id, providerId: providerId! })
                          : deleteException.mutate({ id: item.id, providerId: providerId! })
                      }
                      style={{
                        width: 44,
                        height: 44,
                        alignItems: "center",
                        justifyContent: "center",
                        opacity: deleteBusy ? 0.4 : 1,
                      }}
                    >
                      <Trash2 size={18} color={colors.muted} />
                    </Pressable>
                  </View>
                ))}
              </View>
            </QueryState>
          </View>
        );
      })}
      <ActionError
        error={
          updateProv.error ||
          addVacation.error ||
          addException.error ||
          deleteVacation.error ||
          deleteException.error
        }
      />
      {dateSheet ? (
        <ScheduleDateSheet
          range={dateSheet === "vacation"}
          busy={dateSheet === "vacation" ? addVacation.isPending : addException.isPending}
          error={dateSheet === "vacation" ? addVacation.isError : addException.isError}
          onClose={() => setDateSheet(null)}
          onSave={(start, end, reason) => {
            if (!providerId) return;
            if (dateSheet === "vacation")
              addVacation.mutate(
                { providerId, start_date: start, end_date: end, reason },
                { onSuccess: () => setDateSheet(null) },
              );
            else
              addException.mutate(
                { providerId, date: start, reason },
                { onSuccess: () => setDateSheet(null) },
              );
          }}
        />
      ) : null}
    </Page>
  );
}
