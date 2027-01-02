import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Clock } from "lucide-react-native";
import { useAvailableSlots } from "@/lib/bookingQueries";
import { filterFixedStartSlots, type PackageService } from "@shared/pricing/servicePackages";
import {
  bookingDayCount,
  bookingDayPage,
  bookingDayPageCount,
  bookingDayPageOf,
  bookingDayWindow,
} from "@shared/booking/bookingDayWindow";
import {
  bookingTimeLabel,
  bookingWhenValues,
  deviceTimeDiffersFromCairo,
} from "@shared/booking/bookingLabels";
import { hasAnswer, readFailed } from "@shared/query/readPolicy";
import { Text } from "../Text";
import { colors, radius, selectionControl, space } from "../theme";
import { QueryState } from "../Page";
import type { SlotNoticePolicy } from "@shared/booking/pending-expiry";
import {
  bookableBookingSlots,
  displayBookingWhenSlots,
  type RefusedBookingSlot,
} from "@shared/booking/bookingRefusedSlot";
import {
  nearestBookableDayLabel,
  slotDayEmptyMessageKey,
  slotDayEmptyMessageParams,
  type SlotDayEmptyReason,
} from "@shared/booking/slotDayPresentation";
type Slot = { start: Date; end: Date; label: string };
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
  /** Online lessons look up the tutor's online settings, not the saved address (D6). */
  serviceMode?: "in_person" | "online";
  /**
   * Reschedule: the booking being moved. Its own settings and notice rule apply, and it
   * does not block its own neighbouring slots (useAvailableSlots).
   */
  rescheduleBookingId?: string | null;
  /** Notice rule for the slots; new bookings use the default ("create"). */
  noticePolicy?: SlotNoticePolicy;
  refusedSlots?: readonly RefusedBookingSlot[];
  slotsDataUpdatedAt?: number;
  slotEmptyReason?: SlotDayEmptyReason | null;
  nearestBookableDay?: Date | null;
  nearestDayLoading?: boolean;
  onOpenNearestDay?: () => void;
};
function Day({ day, index, ...props }: Props & { day: Date; index: number }) {
  const slots = useAvailableSlots(props.providerId, day, props.durationMinutes, {
    serviceId: props.serviceId,
    addressId: props.addressId,
    cairoTime: props.cairoTime,
    fixedStartTime: props.service.fixed_start_time,
    serviceMode: props.serviceMode,
    rescheduleBookingId: props.rescheduleBookingId,
    noticePolicy: props.noticePolicy,
  });
  // Not open until its times are known, so a tap never lands on a day that then turns off.
  // A day that failed with no answer opens: picking it shows the error with a retry.
  const loading = !hasAnswer(slots) && !readFailed(slots);
  const disabled =
    loading ||
    index >= bookingDayCount(props.maxAdvanceDays) ||
    (hasAnswer(slots) && !filterFixedStartSlots(slots.data ?? [], props.service).length);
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
  // The whole window up to max_advance_days, shown 14 days at a time (same rule as web).
  const days = useMemo(() => bookingDayWindow(props.maxAdvanceDays), [props.maxAdvanceDays]);
  const pageCount = bookingDayPageCount(days.length);
  const [page, setPage] = useState(() => bookingDayPageOf(days, props.date));
  useEffect(() => {
    setPage(bookingDayPageOf(days, props.date));
  }, [days, props.date]);
  const visible = bookingDayPage(days, page);
  const candidates = useAvailableSlots(props.providerId, props.date, props.durationMinutes, {
    serviceId: props.serviceId,
    addressId: props.addressId,
    cairoTime: props.cairoTime,
    fixedStartTime: props.service.fixed_start_time,
    serviceMode: props.serviceMode,
    rescheduleBookingId: props.rescheduleBookingId,
    noticePolicy: props.noticePolicy,
    includeUnavailable: true,
  });
  const slotsAge = props.slotsDataUpdatedAt ?? 0;
  const refused = props.refusedSlots ?? [];
  const bookable = bookableBookingSlots(props.slots, refused, slotsAge);
  const display = displayBookingWhenSlots(
    candidates.isSuccess
      ? filterFixedStartSlots(candidates.data ?? [], props.service)
      : props.slots,
    refused,
    slotsAge,
    props.date,
    props.cairoTime,
  );
  const nearestDayButtonLabel = useMemo(
    () =>
      props.nearestBookableDay
        ? nearestBookableDayLabel(
            props.nearestBookableDay,
            props.locale,
            props.cairoTime,
            t,
          )
        : null,
    [props.nearestBookableDay, props.locale, props.cairoTime, t],
  );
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
          <Day key={day.toDateString()} {...props} day={day} index={index} />
        ))}
      </ScrollView>
      {pageCount > 1 ? (
        <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.sm }}>
          {[
            { key: "bookFlow.earlierDays", step: -1, off: page <= 0 },
            { key: "bookFlow.laterDays", step: 1, off: page >= pageCount - 1 },
          ].map((b) => (
            <Pressable
              key={b.key}
              accessibilityRole="button"
              accessibilityLabel={t(b.key)}
              accessibilityState={{ disabled: b.off }}
              disabled={b.off}
              style={{ minHeight: 44, justifyContent: "center", opacity: b.off ? 0.4 : 1 }}
              onPress={() => setPage((p) => Math.min(pageCount - 1, Math.max(0, p + b.step)))}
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
        {!bookable.length ? (
          <View style={{ gap: space.sm }} testID="booking-empty-day">
            <Text tone="muted">
              {props.slotEmptyReason &&
              slotDayEmptyMessageKey(props.slotEmptyReason, {
                day: props.date ?? undefined,
                cairoTime: props.cairoTime,
              })
                ? t(
                    slotDayEmptyMessageKey(props.slotEmptyReason, {
                      day: props.date ?? undefined,
                      cairoTime: props.cairoTime,
                    })!,
                    slotDayEmptyMessageParams(props.slotEmptyReason, props.locale),
                  )
                : t("customerRound2.noSlots")}
            </Text>
            {props.nearestDayLoading ? (
              <Text tone="muted">{t("bookFlow.scanningDates")}</Text>
            ) : props.nearestBookableDay && props.onOpenNearestDay && nearestDayButtonLabel ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={nearestDayButtonLabel}
                onPress={props.onOpenNearestDay}
                style={{
                  minHeight: 44,
                  justifyContent: "center",
                  paddingHorizontal: space.md,
                }}
              >
                <Text weight="bold" tone="brand">
                  {nearestDayButtonLabel}
                </Text>
              </Pressable>
            ) : props.slotEmptyReason &&
              props.slotEmptyReason.kind !== "has_slots" &&
              !props.nearestBookableDay ? (
              <Text tone="muted">{t("bookingSlots.noDaysInRange")}</Text>
            ) : null}
          </View>
        ) : null}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
          {display.map((slot) => {
            const available = bookable.find((s) => +s.start === +slot.start);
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
