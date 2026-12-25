import { useMemo } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Clock } from "lucide-react-native";
import { filterFixedStartSlots, type PackageService } from "@shared/pricing/servicePackages";
import {
  bookingDayCount,
  bookingDayPage,
  bookingDayPageCount,
  bookingDayWindow,
} from "@shared/booking/bookingDayWindow";
import {
  bookingTimeLabel,
  bookingWhenValues,
  deviceTimeDiffersFromCairo,
} from "@shared/booking/bookingLabels";
import { hasAnswer, readFailed } from "@shared/query/readPolicy";
import {
  slotsForDayFromWindow,
  type AvailableSlotsLoadOpts,
  type AvailableSlotsWindowBundle,
} from "@shared/booking/availableSlotsWindow";
import { Text } from "../Text";
import { colors, radius, selectionControl, space } from "../theme";
import { QueryState } from "../Page";
import type { SlotNoticePolicy } from "@shared/booking/pending-expiry";
type Slot = { start: Date; end: Date; label: string };
type WindowQuery = {
  data?: AvailableSlotsWindowBundle;
  isLoading?: boolean;
  isFetching: boolean;
  isError: boolean;
  isSuccess?: boolean;
  refetch: () => unknown;
};
type Props = {
  providerId: string;
  serviceId: string;
  addressId: string;
  service: PackageService;
  durationMinutes: number;
  /** Provider's max_advance_days; 14 days while unknown (bookingDayWindow). */
  maxAdvanceDays?: number | null;
  cairoTime: boolean;
  locale: string;
  date: Date;
  selected: Slot | null;
  slots: Slot[];
  loading: boolean;
  error: boolean;
  onRetry: () => unknown;
  onDateChange: (date: Date) => void;
  onTimeChange: (slot: Slot) => void;
  serviceMode?: "in_person" | "online";
  rescheduleBookingId?: string | null;
  noticePolicy?: SlotNoticePolicy;
  schedulePage: number;
  onSchedulePageChange: (page: number) => void;
  slotWindow: WindowQuery;
  slotLoadOpts: AvailableSlotsLoadOpts;
};
function Day({
  day,
  index,
  windowReady,
  windowFailed,
  freeCount,
  ...props
}: Props & { day: Date; index: number; windowReady: boolean; windowFailed: boolean; freeCount: number }) {
  const loading = !windowReady && !windowFailed;
  const disabled =
    loading ||
    index >= bookingDayCount(props.maxAdvanceDays) ||
    (windowReady && freeCount === 0);
  const selected = props.date.toDateString() === day.toDateString();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={day.toLocaleDateString(props.locale, {
        weekday: "long",
        month: "long",
        day: "numeric",
      })}
      accessibilityState={{ selected, disabled, busy: loading }}
      disabled={disabled}
      onPress={() => props.onDateChange(day)}
      style={{
        width: 58,
        height: 72,
        borderRadius: radius.lg,
        justifyContent: "center",
        alignItems: "center",
        gap: space.xs,
        opacity: disabled ? 0.4 : 1,
        ...(selected
          ? selectionControl.selected
          : { ...selectionControl.unselected, borderWidth: 0 }),
      }}
    >
      <Text size="xs" weight="bold" tone={selected ? "brand" : "muted"}>
        {day.toLocaleDateString(props.locale, { weekday: "short" })}
      </Text>
      <Text size="xxl" weight="heavy" tone={selected ? "brand" : "default"}>
        {day.toLocaleDateString(props.locale, { day: "numeric" })}
      </Text>
    </Pressable>
  );
}
export function CustomerBookingWhen(props: Props) {
  const { t } = useTranslation();
  const days = useMemo(() => bookingDayWindow(props.maxAdvanceDays), [props.maxAdvanceDays]);
  const pageCount = bookingDayPageCount(days.length);
  const visible = bookingDayPage(days, props.schedulePage);
  const windowReady = hasAnswer(props.slotWindow);
  const windowFailed = readFailed(props.slotWindow);
  const freeCountFor = (day: Date) => {
    if (!props.slotWindow.data) return 0;
    return filterFixedStartSlots(
      slotsForDayFromWindow(
        props.slotWindow.data,
        day,
        props.durationMinutes,
        props.slotLoadOpts,
      ),
      props.service,
    ).length;
  };
  const display = props.slotWindow.data
  ? filterFixedStartSlots(
      slotsForDayFromWindow(props.slotWindow.data, props.date, props.durationMinutes, {
        ...props.slotLoadOpts,
        includeUnavailable: true,
      }),
      props.service,
    )
  : props.slots;
  return (
    <View style={{ gap: space.md }}>
      <Text size="sm" weight="bold">
        {props.date.toLocaleDateString(props.locale, { month: "long" })}
      </Text>
      <ScrollView
        horizontal
        style={{ flexGrow: 0, height: 76 }}
        contentContainerStyle={{ gap: space.sm }}
        accessibilityLabel={t("bookFlow.datesLabel")}
      >
        {visible.map(({ day, index }) => (
          <Day
            key={day.toDateString()}
            {...props}
            day={day}
            index={index}
            windowReady={windowReady}
            windowFailed={windowFailed}
            freeCount={freeCountFor(day)}
          />
        ))}
      </ScrollView>
      {pageCount > 1 ? (
        <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.sm }}>
          {[
            { key: "bookFlow.earlierDays", step: -1, off: props.schedulePage <= 0 },
            { key: "bookFlow.laterDays", step: 1, off: props.schedulePage >= pageCount - 1 },
          ].map((b) => (
            <Pressable
              key={b.key}
              accessibilityRole="button"
              accessibilityLabel={t(b.key)}
              accessibilityState={{ disabled: b.off }}
              disabled={b.off}
              style={{ minHeight: 44, justifyContent: "center", opacity: b.off ? 0.4 : 1 }}
              onPress={() =>
                props.onSchedulePageChange(
                  Math.min(pageCount - 1, Math.max(0, props.schedulePage + b.step)),
                )
              }
            >
              <Text tone="brand" weight="heavy">
                {t(b.key)}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      <Text size="sm" weight="bold">
        {t("bookFlow.timesLabel")}
      </Text>
      {props.cairoTime && deviceTimeDiffersFromCairo() ? (
        <Text size="sm" tone="muted">
          {t("bookFlow.cairoTimeNote")}
        </Text>
      ) : null}
      <QueryState
        query={{ isLoading: props.loading, isError: props.error, refetch: props.onRetry }}
      >
        {!props.slots.length && <Text tone="muted">{t("customerRound2.noSlots")}</Text>}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
          {display.map((slot) => {
            const available = props.slots.find((s) => +s.start === +slot.start);
            const selected = props.selected != null && +props.selected.start === +slot.start;
            return (
              <Pressable
                key={slot.start.toISOString()}
                accessibilityRole="button"
                accessibilityLabel={bookingTimeLabel(slot.start, props.locale, props.cairoTime)}
                accessibilityState={{ selected, disabled: !available }}
                disabled={!available}
                onPress={() => available && props.onTimeChange(available)}
                style={{
                  width: "31.5%",
                  height: 48,
                  borderRadius: radius.time,
                  alignItems: "center",
                  justifyContent: "center",
                  ...(selected
                    ? selectionControl.selected
                    : { ...selectionControl.unselected, borderWidth: 0 }),
                }}
              >
                <Text
                  weight="bold"
                  tone={selected ? "brand" : available ? "default" : "muted"}
                  style={{ textDecorationLine: available ? "none" : "line-through" }}
                >
                  {bookingTimeLabel(slot.start, props.locale, props.cairoTime)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </QueryState>
      {props.selected && (
        <View
          style={{
            flexDirection: "row",
            gap: space.md,
            alignItems: "center",
            paddingHorizontal: space.lg,
            paddingVertical: space.md,
            borderRadius: 14,
            backgroundColor: colors.brandTint,
          }}
        >
          <Clock size={18} color={colors.brand} />
          <Text weight="bold" tone="brand" style={{ flex: 1 }}>
            {t(
              "customerBooking.whenSummary",
              bookingWhenValues(props.date, props.selected, props.locale, props.cairoTime),
            )}
          </Text>
        </View>
      )}
    </View>
  );
}