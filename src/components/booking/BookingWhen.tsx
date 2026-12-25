import { bookingTimeLabel, bookingWhenValues } from "@/lib/booking/bookingLabels";
import { useMemo } from "react";
import { Clock } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  bookingDayCount,
  bookingDayPage,
  bookingDayPageCount,
  bookingDayWindow,
} from "@/lib/booking/bookingDayWindow";
import { filterFixedStartSlots, type PackageService } from "@/lib/pricing/servicePackages";
import { hasAnswer, readFailed } from "@/lib/query/readPolicy";
import { QueryError } from "@/components/famio/QueryError";
import type { BookSlot } from "@/components/famio/BookScheduleStep";
import type { SlotNoticePolicy } from "@/lib/booking/pending-expiry";
import {
  slotsForDayFromWindow,
  type AvailableSlotsLoadOpts,
  type AvailableSlotsWindowBundle,
} from "@/lib/booking/availableSlotsWindow";

type Props = {
  providerId: string;
  serviceId: string;
  addressId: string | null;
  service: PackageService;
  durationMinutes: number;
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
  serviceMode?: "in_person" | "online";
  rescheduleBookingId?: string | null;
  noticePolicy?: SlotNoticePolicy;
  schedulePage: number;
  onSchedulePageChange: (page: number) => void;
  slotWindow: {
    data?: AvailableSlotsWindowBundle;
    isFetching: boolean;
    isError: boolean;
    isSuccess?: boolean;
    refetch: () => void;
  };
  slotLoadOpts: AvailableSlotsLoadOpts;
};

function DatePill({
  day,
  index,
  windowReady,
  windowFailed,
  freeCount,
  ...props
}: Props & { day: Date; index: number; windowReady: boolean; windowFailed: boolean; freeCount: number }) {
  const loading = !windowReady && !windowFailed;
  const unavailable =
    index >= bookingDayCount(props.maxAdvanceDays) || (windowReady && freeCount === 0);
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
  const displaySlots = props.slotWindow.data
    ? filterFixedStartSlots(
        slotsForDayFromWindow(props.slotWindow.data, props.date ?? visible[0]!.day, props.durationMinutes, {
          ...props.slotLoadOpts,
          includeUnavailable: true,
        }),
        props.service,
      )
    : props.slots;

  const selected = props.slots.find((slot) => slot.label === props.time);
  return (
    <div className="booking-section">
      <span className="apply-label">
        {(props.date ?? visible[0]?.day ?? new Date()).toLocaleDateString(props.locale, {
          month: "long",
        })}
      </span>
      <div id="booking-date" tabIndex={-1} className="booking-dates" aria-label={t("bookFlow.datesLabel")}>
        {visible.map(({ day, index }) => (
          <DatePill
            key={day.toDateString()}
            day={day}
            index={index}
            windowReady={windowReady}
            windowFailed={windowFailed}
            freeCount={freeCountFor(day)}
            {...props}
          />
        ))}
      </div>
      {pageCount > 1 && (
        <div className="flex justify-between gap-2" data-testid="booking-date-pages">
          <button
            type="button"
            className="booking-add"
            disabled={props.schedulePage <= 0}
            onClick={() => props.onSchedulePageChange(Math.max(0, props.schedulePage - 1))}
          >
            {t("bookFlow.earlierDays")}
          </button>
          <button
            type="button"
            className="booking-add"
            disabled={props.schedulePage >= pageCount - 1}
            onClick={() =>
              props.onSchedulePageChange(Math.min(pageCount - 1, props.schedulePage + 1))
            }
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
      ) : props.slots.length === 0 ? (
        <div className="apply-note">
          <p>{t("customerRound2.noSlots")}</p>
          <button
            type="button"
            className="booking-add"
            onClick={() => document.getElementById("booking-date")?.focus()}
          >
            {t("bookingUx.changeDate")}
          </button>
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
                !props.slots.some((available) => +available.start === +slot.start)
              }
              aria-pressed={props.time === slot.label}
              className={`booking-time ${props.time === slot.label ? "on" : ""}`}
              onClick={() => {
                const available = props.slots.find((item) => +item.start === +slot.start);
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