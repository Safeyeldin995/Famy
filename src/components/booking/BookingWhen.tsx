import { bookingTimeLabel, bookingWhenValues } from "@/lib/booking/bookingLabels";
import { useMemo, useState } from "react";
import { Clock } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useAvailableSlots, useSlotDayPresentation } from "@/lib/db/queries";
import { bookingHoursDurationParams } from "@/lib/i18n/arabicHours";
import { formatProviderNextSlotLine } from "@/lib/booking/providerNextSlot";
import { slotDayEmptyMessageKey } from "@/lib/booking/slotDayPresentation";
import {
  bookingDayCount,
  bookingDayPage,
  bookingDayPageCount,
  bookingDayPageOf,
  bookingDayWindow,
} from "@/lib/booking/bookingDayWindow";
import { filterFixedStartSlots, type PackageService } from "@/lib/pricing/servicePackages";
import { hasAnswer, readFailed } from "@/lib/query/readPolicy";
import { QueryError } from "@/components/famio/QueryError";
import type { BookSlot } from "@/components/famio/BookScheduleStep";
import type { SlotNoticePolicy } from "@/lib/booking/pending-expiry";
import {
  bookableBookingSlots,
  displayBookingWhenSlots,
  type RefusedBookingSlot,
} from "@/lib/booking/bookingRefusedSlot";

type Props = {
  providerId: string;
  serviceId: string;
  addressId: string | null;
  service: PackageService;
  durationMinutes: number;
  /** Provider's max_advance_days; 14 days while unknown (bookingDayWindow). */
  maxAdvanceDays?: number | null;
  cairoTime: boolean;
  locale: string;
  date: Date | null;
  time: string | null;
  slots: BookSlot[];
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  onDateChange: (date: Date) => void;
  onTimeChange: (slot: BookSlot) => void;
  /** Online lessons look up the tutor's online settings, not the saved address (D6). */
  serviceMode?: "in_person" | "online";
  /**
   * Reschedule: the booking being moved. Its own settings and notice rule apply, and it
   * does not block its own neighbouring slots (useAvailableSlots).
   */
  rescheduleBookingId?: string | null;
  /** Notice rule for the slots; new bookings use the default ("create"). */
  noticePolicy?: SlotNoticePolicy;
  /** Times refused by the server until the schedule list reload succeeds. */
  refusedSlots?: readonly RefusedBookingSlot[];
  slotsDataUpdatedAt?: number;
};

function DatePill({ day, index, ...props }: Props & { day: Date; index: number }) {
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
  const unavailable =
    index >= bookingDayCount(props.maxAdvanceDays) ||
    (hasAnswer(slots) && filterFixedStartSlots(slots.data ?? [], props.service).length === 0);
  const selected = props.date?.toDateString() === day.toDateString();
  return (
    <button
      type="button"
      disabled={unavailable || loading}
      aria-busy={loading}
      aria-pressed={selected}
      aria-label={day.toLocaleDateString(props.locale, {
        weekday: "long",
        month: "long",
        day: "numeric",
      })}
      className={`booking-date ${selected ? "on" : ""} ${unavailable ? "off" : loading ? "animate-pulse" : ""}`}
      onClick={() => props.onDateChange(day)}
    >
      <small>{day.toLocaleDateString(props.locale, { weekday: "short" })}</small>
      <b>{day.toLocaleDateString(props.locale, { day: "numeric" })}</b>
    </button>
  );
}

export function BookingWhen(props: Props) {
  const { t, i18n } = useTranslation();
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
  const dayPresentation = useSlotDayPresentation(
    props.providerId,
    props.date,
    props.durationMinutes,
    {
      serviceId: props.serviceId,
      addressId: props.addressId,
      cairoTime: props.cairoTime,
      fixedStartTime: props.service.fixed_start_time,
      serviceMode: props.serviceMode,
      rescheduleBookingId: props.rescheduleBookingId,
      noticePolicy: props.noticePolicy,
    },
  );
  const emptyKey = slotDayEmptyMessageKey(dayPresentation.reason);
  const emptyParams =
    dayPresentation.reason.kind === "min_notice"
      ? bookingHoursDurationParams(dayPresentation.reason.noticeHours, i18n.language)
      : undefined;
  const nearestWhen =
    dayPresentation.nearest &&
    formatProviderNextSlotLine(dayPresentation.nearest.slot, props.locale, props.cairoTime);

  const displaySlots = displayBookingWhenSlots(
    candidates.isSuccess
      ? filterFixedStartSlots(candidates.data ?? [], props.service)
      : props.slots,
    refused,
    slotsAge,
    props.date ?? new Date(),
    props.cairoTime,
  );

  // The whole window up to max_advance_days, shown 14 days at a time.
  const days = useMemo(() => bookingDayWindow(props.maxAdvanceDays), [props.maxAdvanceDays]);
  const pageCount = bookingDayPageCount(days.length);
  const [page, setPage] = useState(() => bookingDayPageOf(days, props.date));
  const visible = bookingDayPage(days, page);
  const selected = bookable.find((slot) => slot.label === props.time);
  return (
    <div className="booking-section">
      <span className="apply-label">
        {(props.date ?? visible[0]?.day ?? new Date()).toLocaleDateString(props.locale, {
          month: "long",
        })}
      </span>
      <div
        id="booking-date"
        tabIndex={-1}
        className="booking-dates"
        aria-label={t("bookFlow.datesLabel")}
      >
        {visible.map(({ day, index }) => (
          <DatePill key={day.toDateString()} day={day} index={index} {...props} />
        ))}
      </div>
      {pageCount > 1 && (
        <div className="flex justify-between gap-2" data-testid="booking-date-pages">
          <button
            type="button"
            className="booking-add"
            disabled={page <= 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
          >
            {t("bookFlow.earlierDays")}
          </button>
          <button
            type="button"
            className="booking-add"
            disabled={page >= pageCount - 1}
            onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
          >
            {t("bookFlow.laterDays")}
          </button>
        </div>
      )}
      <span className="apply-label">{t("bookFlow.timesLabel")}</span>
      {props.loading ? (
        <p role="status">{t("common.loading")}</p>
      ) : props.error ? (
        <QueryError onRetry={props.onRetry} />
      ) : bookable.length === 0 ? (
        <div className="apply-note">
          <p>
            {emptyKey
              ? t(emptyKey, {
                  hoursLabel:
                    emptyParams?.hoursLabel ??
                    String(
                      dayPresentation.reason.kind === "min_notice"
                        ? dayPresentation.reason.noticeHours
                        : "",
                    ),
                })
              : t("customerRound2.noSlots")}
          </p>
          {dayPresentation.nearest && nearestWhen ? (
            <button
              type="button"
              className="booking-add"
              onClick={() => {
                props.onDateChange(dayPresentation.nearest!.day);
                document.getElementById("booking-date")?.focus();
              }}
            >
              {t("bookingSlots.nearestAvailable", { when: nearestWhen })}
            </button>
          ) : dayPresentation.reason.kind !== "has_slots" ? (
            <p className="text-sm text-muted-foreground">{t("bookingSlots.noDaysInRange")}</p>
          ) : (
            <button
              type="button"
              className="booking-add"
              onClick={() => document.getElementById("booking-date")?.focus()}
            >
              {t("bookingUx.changeDate")}
            </button>
          )}
        </div>
      ) : null}
      {!props.loading && !props.error && displaySlots.length > 0 && (
        <div className="booking-times">
          {displaySlots.map((slot) => (
            <button
              type="button"
              key={slot.start.toISOString()}
              disabled={
                ("available" in slot && slot.available === false) ||
                !bookable.some((available) => +available.start === +slot.start)
              }
              aria-pressed={props.time === slot.label}
              className={`booking-time ${props.time === slot.label ? "on" : ""}`}
              onClick={() => {
                const available = bookable.find((item) => +item.start === +slot.start);
                if (available) props.onTimeChange(available);
              }}
            >
              {bookingTimeLabel(slot.start, props.locale, props.cairoTime)}
            </button>
          ))}
        </div>
      )}
      {selected && (
        <div className="booking-when">
          <Clock size={18} aria-hidden="true" />
          <span>
            {t(
              "customerBooking.whenSummary",
              bookingWhenValues(
                props.date ?? selected.start,
                selected,
                props.locale,
                props.cairoTime,
              ),
            )}
          </span>
        </div>
      )}
    </div>
  );
}
