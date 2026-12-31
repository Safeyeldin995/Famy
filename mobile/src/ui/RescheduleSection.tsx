import { useMemo, useState } from "react";
import { radius, space } from "./theme";
import { Pressable, View } from "react-native";
import { useTranslation } from "react-i18next";
import { useRescheduleAction, useRescheduleRequests } from "@/lib/rescheduleQueries";
import { dateTime } from "@/lib/presentation";
import { joinUiParts } from "@shared/format/uiJoin";
import { Field, QueryState, ui } from "./Page";
import { Text } from "./Text";
import { Button } from "./Button";
import { DateField } from "./DateField";
import { BottomSheetSelect } from "./provider/BottomSheetSelect";
import { timeChoiceLabel } from "@shared/provider/scheduleDate";
import type { PackageService } from "@shared/pricing/servicePackages";
import { formatBookingDurationLabel } from "@/lib/bookingDuration";
import { rescheduleErrorKey } from "@/lib/serverErrorMessages";
import {
  useAvailableSlots,
  useBookingSchedulingSettings,
  useNearestBookableDayAfter,
  useSlotDayEmptyReason,
} from "@/lib/bookingQueries";
import { CustomerBookingWhen } from "./customer/BookingWhen";
import { cairoYmd } from "@shared/online/onlineWebCairoTime";
import { cairoPickerToday } from "@shared/booking/bookingDayWindow";
import {
  cairoHourMinute,
  cairoSlotStart,
  canRescheduleBooking,
  checkRescheduleStart,
  rescheduleCounterTimes,
  rescheduleOfferedSlots,
  rescheduleNoticePolicy,
  rescheduleProposal,
  rescheduleSlotRule,
} from "@shared/booking/rescheduleModel";

function rescheduleErrorMessage(error: unknown, t: (key: string) => string) {
  return t(rescheduleErrorKey(error));
}

export function RescheduleSection({
  booking,
  viewer = "customer",
  onlineModificationClosed = false,
}: {
  booking: {
    id: string;
    customer_id: string;
    status: string;
    start_at: string;
    end_at: string;
    provider_id?: string | null;
    service_id?: string | null;
    address_id?: string | null;
    service_mode?: string | null;
    /** The booked service row: pricing_model / duration_min / fixed_start_time. */
    service?: PackageService | null;
  };
  viewer?: "customer" | "provider";
  onlineModificationClosed?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const requests = useRescheduleRequests(booking.id);
  const action = useRescheduleAction(booking.id);
  // The server refuses any change in session length: a reschedule only moves the start.
  // Offer exactly what booking this service would offer (length, fixed start, mode).
  const rule = rescheduleSlotRule({
    startAt: booking.start_at,
    endAt: booking.end_at,
    serviceMode: booking.service_mode,
    service: booking.service,
  });
  const sessionMs = rule.sessionMs;
  const initial = new Date(booking.start_at);
  // Booking times are Cairo times, like the customer's slots, even on a phone abroad.
  const [date, setDate] = useState(() => cairoYmd(initial));
  const [time, setTime] = useState(() => cairoHourMinute(initial));
  const [reason, setReason] = useState("");
  // The customer picks from the provider's real free times, like when booking (issue 748).
  // Cairo's today, whatever the device's calendar date (bookingDayWindow).
  const [pickDay, setPickDay] = useState(() => cairoPickerToday());
  const [pickSlot, setPickSlot] = useState<{ start: Date; end: Date; label: string } | null>(null);
  const online = rule.online;
  const slotSource = viewer === "customer" && !!booking.provider_id;
  // A confirmed booking needs only the provider's notice; a pending one keeps the creation floor.
  const noticePolicy = rescheduleNoticePolicy(booking.status);
  // This booking's settings, even if the provider no longer passes today's marketplace checks.
  const bookingSettings = useBookingSchedulingSettings(slotSource ? booking.id : undefined);
  const freeSlots = useAvailableSlots(
    slotSource ? booking.provider_id! : undefined,
    pickDay,
    rule.slotMinutes,
    {
      serviceId: booking.service_id ?? null,
      addressId: online ? null : (booking.address_id ?? null),
      serviceMode: rule.serviceMode,
      cairoTime: true,
      fixedStartTime: rule.fixedStartTime,
      // The booking's own settings and notice rule; it does not block its own neighbouring
      // slots (as on accept).
      rescheduleBookingId: booking.id,
      noticePolicy,
    },
  );
  const [form, setForm] = useState<"" | "request" | "reject" | "withdraw" | "counter">("");
  const [history, setHistory] = useState(false);
  const open = requests.data?.find((row) => row.status === "pending");
  const requestedByCustomer = open ? open.requested_by === booking.customer_id : false;
  const awaitingMe = open
    ? viewer === "customer"
      ? !requestedByCustomer
      : requestedByCustomer
    : false;
  const isMine = open ? !awaitingMe : false;
  const respondClosed =
    onlineModificationClosed &&
    booking.service_mode === "online" &&
    booking.status === "confirmed";
  const eligible = canRescheduleBooking({
    status: booking.status,
    serviceMode: booking.service_mode,
    onlineModificationClosed,
  });
  const start = cairoSlotStart(date, time);
  const counter = rescheduleProposal(start, sessionMs);
  const valid = !!counter;
  const choices = rescheduleOfferedSlots(freeSlots.data ?? [], booking.start_at, rule.service);
  const slotLoadOpts = useMemo(
    () => ({
      serviceId: booking.service_id ?? null,
      addressId: online ? null : (booking.address_id ?? null),
      serviceMode: rule.serviceMode,
      cairoTime: true as const,
      fixedStartTime: rule.fixedStartTime,
      rescheduleBookingId: booking.id,
      noticePolicy,
    }),
    [
      booking.service_id,
      booking.address_id,
      booking.id,
      online,
      rule.serviceMode,
      rule.fixedStartTime,
      noticePolicy,
    ],
  );
  const slotDayEmptyQ = useSlotDayEmptyReason(
    slotSource ? booking.provider_id! : undefined,
    pickDay,
    rule.slotMinutes,
    slotLoadOpts,
    rule.service,
    slotSource &&
      !freeSlots.isLoading &&
      !freeSlots.isFetching &&
      !freeSlots.isError &&
      choices.length === 0,
  );
  const nearestBookableQ = useNearestBookableDayAfter(
    slotSource ? booking.provider_id! : undefined,
    pickDay,
    rule.slotMinutes,
    slotLoadOpts,
    bookingSettings.data?.max_advance_days,
    rule.service,
    slotSource &&
      !freeSlots.isLoading &&
      !freeSlots.isFetching &&
      choices.length === 0 &&
      !!slotDayEmptyQ.reason &&
      slotDayEmptyQ.reason.kind !== "has_slots",
  );
  const requestOk =
    checkRescheduleStart(pickSlot?.start, {
      currentStartAt: booking.start_at,
      sessionMs,
      freeSlots: choices,
    }) === "ok";
  const durationLabel = formatBookingDurationLabel(
    booking.start_at,
    booking.end_at,
    i18n.language,
    t,
  );
  if (!eligible && !requests.data?.length && !requests.isError) return null;
  const perform = (input: Parameters<typeof action.mutate>[0]) =>
    action.mutate(input, {
      onSuccess: () => {
        setForm("");
        setReason("");
      },
    });
  return (
    <View style={[ui.card, { borderRadius: radius.card, gap: space.md }]}>
      <Text weight="bold">{t("reschedule.title")}</Text>
      <QueryState query={requests}>
        {open ? (
          <>
            <Text>
              {joinUiParts(
                [
                  dateTime(open.proposed_start_at, i18n.language),
                  dateTime(open.proposed_end_at, i18n.language),
                ],
                i18n.language,
              )}
            </Text>
            {!!open.request_reason && (
              <Text size="sm" tone="muted">
                {open.request_reason}
              </Text>
            )}
            {awaitingMe ? (
              <View style={{ gap: space.sm }}>
                <View style={{ flexDirection: "row", gap: space.sm }}>
                  {!respondClosed ? (
                    <Button
                      style={{ flex: 1 }}
                      label={t("reschedule.accept")}
                      disabled={action.isPending}
                      onPress={() => perform({ type: "accept", requestId: open.id })}
                    />
                  ) : null}
                  <Button
                    style={{ flex: 1 }}
                    variant="secondary"
                    label={t("reschedule.reject")}
                    disabled={action.isPending}
                    onPress={() => setForm("reject")}
                  />
                </View>
                {viewer === "provider" && !respondClosed ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t("reschedule.proposeOther")}
                    style={{ minHeight: 44, justifyContent: "center" }}
                    onPress={() => setForm("counter")}
                  >
                    <Text tone="brand" weight="heavy">
                      {t("reschedule.proposeOther")}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ) : (
              <>
                <Text size="sm" tone="muted">
                  {t("reschedule.waiting")}
                </Text>
                {isMine ? (
                  <Button
                    variant="secondary"
                    label={t("reschedule.withdraw")}
                    onPress={() => setForm("withdraw")}
                    disabled={action.isPending}
                  />
                ) : null}
              </>
            )}
          </>
        ) : eligible && !form ? (
          viewer === "customer" ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("reschedule.requestButton")}
              style={{ minHeight: 44, justifyContent: "center" }}
              onPress={() => setForm("request")}
            >
              <Text tone="brand" weight="heavy">
                {t("reschedule.requestButton")}
              </Text>
            </Pressable>
          ) : (
            <Text size="sm" tone="muted">
              {t("reschedule.noneOpen")}
            </Text>
          )
        ) : null}
        {form === "request" && !open && viewer === "customer" && slotSource && (
          <>
            <Text weight="bold">{t("reschedule.pickNewTime")}</Text>
            <CustomerBookingWhen
              providerId={booking.provider_id!}
              serviceId={booking.service_id ?? ""}
              addressId={online ? "" : (booking.address_id ?? "")}
              service={rule.service}
              durationMinutes={rule.slotMinutes}
              maxAdvanceDays={bookingSettings.data?.max_advance_days}
              cairoTime
              serviceMode={rule.serviceMode}
              rescheduleBookingId={booking.id}
              noticePolicy={noticePolicy}
              locale={i18n.language === "ar" ? "ar-EG-u-nu-latn" : "en-GB"}
              date={pickDay}
              selected={pickSlot}
              slots={choices}
              loading={freeSlots.isLoading || freeSlots.isFetching}
              error={freeSlots.isError}
              onRetry={() => freeSlots.refetch()}
              slotEmptyReason={slotDayEmptyQ.reason}
              nearestBookableDay={nearestBookableQ.data ?? null}
              nearestDayLoading={nearestBookableQ.isFetching}
              onOpenNearestDay={
                nearestBookableQ.data
                  ? () => {
                      setPickDay(nearestBookableQ.data!);
                      setPickSlot(null);
                    }
                  : undefined
              }
              onDateChange={(day) => {
                setPickDay(day);
                setPickSlot(null);
              }}
              onTimeChange={setPickSlot}
            />
            <Text size="sm" tone="muted">
              {t("reschedule.needsApproval")}
            </Text>
            <Field label={t("reschedule.reasonOptional")} value={reason} onChangeText={setReason} />
            <Button
              label={t("reschedule.sendRequest")}
              loading={action.isPending}
              disabled={!requestOk}
              onPress={() => {
                const proposal = requestOk ? rescheduleProposal(pickSlot?.start, sessionMs) : null;
                if (proposal) perform({ type: "request", ...proposal, reason });
              }}
            />
          </>
        )}
        {form === "counter" && open && viewer === "provider" && !respondClosed && (
          <>
            <DateField label={t("reschedule.proposedTime")} value={date} onChange={setDate} />
            <BottomSheetSelect
              label={t("pro.schedule.start")}
              value={time}
              options={rescheduleCounterTimes(time, rule.service).map((value) => ({
                value,
                label: timeChoiceLabel(value, i18n.language),
              }))}
              onChange={setTime}
            />
            <Text size="sm" tone="muted">
              {t("reschedule.sameDuration", { duration: durationLabel })}
            </Text>
            <Field label={t("reschedule.reasonOptional")} value={reason} onChangeText={setReason} />
            <Button
              label={t("reschedule.sendProposal")}
              disabled={!valid}
              loading={action.isPending}
              onPress={() => {
                if (counter) perform({ type: "counter", requestId: open.id, ...counter, reason });
              }}
            />
          </>
        )}
        {(form === "reject" || form === "withdraw") && open && (
          <>
            <Text weight="bold">
              {t(form === "reject" ? "reschedule.rejectTitle" : "reschedule.withdrawTitle")}
            </Text>
            {form === "reject" && (
              <Field
                label={t("reschedule.rejectReasonPlaceholder")}
                value={reason}
                onChangeText={setReason}
              />
            )}
            <Button
              label={t(form === "reject" ? "reschedule.reject" : "reschedule.withdraw")}
              disabled={form === "reject" && !reason.trim()}
              loading={action.isPending}
              onPress={() => perform({ type: form, requestId: open.id, reason })}
            />
          </>
        )}
        {!!form && (
          <Button
            variant="secondary"
            label={t("common.cancel")}
            disabled={action.isPending}
            onPress={() => setForm("")}
          />
        )}
        {!!requests.data?.length && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("reschedule.history")}
            style={{ minHeight: 44, justifyContent: "center" }}
            onPress={() => setHistory(!history)}
          >
            <Text size="sm" weight="bold">
              {t("reschedule.history")}
            </Text>
          </Pressable>
        )}
        {history &&
          requests.data?.map((row) => (
            <Text key={row.id} size="xs" tone="muted">
              {joinUiParts(
                [
                  t(
                    row.requested_by === booking.customer_id
                      ? "reschedule.byCustomer"
                      : "reschedule.byProvider",
                  ),
                  dateTime(row.proposed_start_at, i18n.language),
                  dateTime(row.proposed_end_at, i18n.language),
                  t(`reschedule.status.${row.status}`),
                ],
                i18n.language,
              )}
            </Text>
          ))}
      </QueryState>
      {action.isError && (
        <Text tone="danger" accessibilityLiveRegion="polite">
          {rescheduleErrorMessage(action.error, t)}
        </Text>
      )}
    </View>
  );
}
