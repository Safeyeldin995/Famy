import { useState } from "react";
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
import { scheduleTimeChoices, timeChoiceLabel } from "@shared/provider/scheduleDate";
import { formatBookingDurationLabel } from "@/lib/bookingDuration";
import { rescheduleErrorKey } from "@/lib/serverErrorMessages";
import { useAvailableSlots, useProviderBookingSettings } from "@/lib/bookingQueries";
import { CustomerBookingWhen } from "./customer/BookingWhen";
import { cairoWallTime } from "@shared/pricing/servicePackages";
import { cairoYmd } from "@shared/online/onlineWebCairoTime";

/** Cairo wall-clock "HH:MM" of an instant, whatever the device time zone. */
function cairoHourMinute(instant: Date): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Africa/Cairo",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(instant)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.hour}:${parts.minute}`;
}

/** The instant of a Cairo calendar day ("YYYY-MM-DD") and wall time ("HH:MM"). */
function cairoSlotStart(ymd: string, time: string): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  if (!y || !m || !d || !/^\d{2}:\d{2}$/.test(time)) return new Date(NaN);
  return cairoWallTime(new Date(y, m - 1, d), time);
}

function rescheduleErrorMessage(error: unknown, t: (key: string) => string) {
  return t(rescheduleErrorKey(error));
}

export function RescheduleSection({
  booking,
  viewer = "customer",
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
  };
  viewer?: "customer" | "provider";
}) {
  const { t, i18n } = useTranslation();
  const requests = useRescheduleRequests(booking.id);
  const action = useRescheduleAction(booking.id);
  // The server refuses any change in session length: a reschedule only moves the start.
  const sessionMs = +new Date(booking.end_at) - +new Date(booking.start_at);
  const initial = new Date(booking.start_at);
  // Booking times are Cairo times, like the customer's slots, even on a phone abroad.
  const [date, setDate] = useState(() => cairoYmd(initial));
  const [time, setTime] = useState(() => cairoHourMinute(initial));
  const [reason, setReason] = useState("");
  // The customer picks from the provider's real free times, like when booking (issue 748).
  const [pickDay, setPickDay] = useState(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  });
  const [pickSlot, setPickSlot] = useState<{ start: Date; end: Date; label: string } | null>(null);
  const online = booking.service_mode === "online";
  const slotSource = viewer === "customer" && !!booking.provider_id;
  const providerSettings = useProviderBookingSettings(
    slotSource ? booking.provider_id! : undefined,
    {
      serviceId: booking.service_id ?? null,
      addressId: online ? null : (booking.address_id ?? null),
    },
  );
  const freeSlots = useAvailableSlots(
    slotSource ? booking.provider_id! : undefined,
    pickDay,
    Math.max(30, Math.round((+new Date(booking.end_at) - +new Date(booking.start_at)) / 60000)),
    {
      serviceId: booking.service_id ?? null,
      addressId: online ? null : (booking.address_id ?? null),
      cairoTime: true,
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
  const eligible = ["pending", "confirmed"].includes(booking.status);
  const start = cairoSlotStart(date, time);
  const valid = Number.isFinite(+start) && sessionMs > 0;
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
                  <Button
                    style={{ flex: 1 }}
                    label={t("reschedule.accept")}
                    disabled={action.isPending}
                    onPress={() => perform({ type: "accept", requestId: open.id })}
                  />
                  <Button
                    style={{ flex: 1 }}
                    variant="secondary"
                    label={t("reschedule.reject")}
                    disabled={action.isPending}
                    onPress={() => setForm("reject")}
                  />
                </View>
                {viewer === "provider" ? (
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
              service={{}}
              durationMinutes={Math.max(30, Math.round(sessionMs / 60000))}
              maxAdvanceDays={providerSettings.data?.max_advance_days ?? 12}
              cairoTime
              locale={i18n.language === "ar" ? "ar-EG-u-nu-latn" : "en-GB"}
              date={pickDay}
              selected={pickSlot}
              slots={(freeSlots.data ?? []).filter(
                (slot) => +slot.start !== +new Date(booking.start_at),
              )}
              loading={freeSlots.isLoading || freeSlots.isFetching}
              error={freeSlots.isError}
              onRetry={() => freeSlots.refetch()}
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
              disabled={!pickSlot || sessionMs <= 0}
              onPress={() => {
                if (pickSlot && sessionMs > 0)
                  perform({
                    type: "request",
                    start: pickSlot.start.toISOString(),
                    end: new Date(+pickSlot.start + sessionMs).toISOString(),
                    reason,
                  });
              }}
            />
          </>
        )}
        {form === "counter" && open && viewer === "provider" && (
          <>
            <DateField label={t("reschedule.proposedTime")} value={date} onChange={setDate} />
            <BottomSheetSelect
              label={t("pro.schedule.start")}
              value={time}
              options={scheduleTimeChoices(time, false).map((value) => ({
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
                if (valid)
                  perform({
                    type: "counter",
                    requestId: open.id,
                    start: start.toISOString(),
                    end: new Date(+start + sessionMs).toISOString(),
                    reason,
                  });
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
