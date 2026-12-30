/**
 * Why a booking day shows no free times, and where the first bookable day is, shared by
 * the website and the app (@shared/booking/slotDayPresentation).
 */
import { slotLookupCalendar } from "../../components/famio/customerDates";
import {
  parseBookingExpirySettings,
  slotMinNoticeHours,
  type SlotNoticePolicy,
} from "./pending-expiry";
import { slotClock } from "./freeSlots";
import {
  slotsForDayFromWindow,
  type AvailableSlotsLoadOpts,
  type AvailableSlotsWindowBundle,
} from "./availableSlotsWindow";

export type SlotDayEmptyReason =
  | { kind: "has_slots" }
  | { kind: "vacation" }
  | { kind: "day_off" }
  | { kind: "fully_booked" }
  | { kind: "min_notice"; noticeHours: number };

export function bookableSlotsForDay(
  bundle: AvailableSlotsWindowBundle,
  day: Date,
  slotMinutes: number,
  opts: AvailableSlotsLoadOpts = {},
) {
  return slotsForDayFromWindow(bundle, day, slotMinutes, opts).filter((slot) => slot.available !== false);
}

/** Ordered empty-day reasons for copy and the nearest-bookable button. */
export function slotDayEmptyReason(
  bundle: AvailableSlotsWindowBundle,
  day: Date,
  slotMinutes: number,
  opts: AvailableSlotsLoadOpts = {},
  now: Date = new Date(),
): SlotDayEmptyReason {
  const provider = bundle.provider;
  if (!provider || provider.is_active === false) return { kind: "day_off" };
  if (provider.vacation_mode) return { kind: "vacation" };

  const cairoWallSlots = !!opts.cairoTime;
  const { dateStr } = slotLookupCalendar(day, cairoWallSlots);
  if (bundle.vacations.some((v) => dateStr >= v.start_date && dateStr <= v.end_date)) {
    return { kind: "vacation" };
  }

  const exceptions = bundle.exceptions.filter(
    (e) =>
      e.is_blocked &&
      dateStr >= e.date &&
      dateStr <= (e.end_date ?? e.date) &&
      (!e.start_time || !e.end_time),
  );
  if (exceptions.length > 0) return { kind: "day_off" };

  const bookable = bookableSlotsForDay(bundle, day, slotMinutes, { ...opts, now });
  if (bookable.length > 0) return { kind: "has_slots" };

  const atTime = slotClock(day, cairoWallSlots);
  const dayStart = atTime(0, 0);
  const ignoringNotice = slotsForDayFromWindow(bundle, day, slotMinutes, {
    ...opts,
    now,
    earliestAllowedAt: dayStart,
    includeUnavailable: true,
  });
  const openStarts = ignoringNotice.filter((slot) => slot.available === true);
  if (openStarts.length > 0) {
    const noticePolicy: SlotNoticePolicy = opts.noticePolicy ?? "create";
    const expiry = parseBookingExpirySettings(bundle.expiryValue);
    const noticeHours = slotMinNoticeHours(noticePolicy, provider.min_notice_hours, expiry);
    return { kind: "min_notice", noticeHours };
  }

  if (ignoringNotice.length === 0) return { kind: "day_off" };
  return { kind: "fully_booked" };
}

export function firstBookableDayInWindow(
  bundle: AvailableSlotsWindowBundle,
  days: readonly Date[],
  slotMinutes: number,
  opts: AvailableSlotsLoadOpts = {},
  now: Date = new Date(),
): Date | null {
  for (const day of days) {
    if (bookableSlotsForDay(bundle, day, slotMinutes, { ...opts, now }).length > 0) {
      return day;
    }
  }
  return null;
}

export function firstBookableSlotInWindow(
  bundle: AvailableSlotsWindowBundle,
  days: readonly Date[],
  slotMinutes: number,
  opts: AvailableSlotsLoadOpts = {},
  now: Date = new Date(),
) {
  const day = firstBookableDayInWindow(bundle, days, slotMinutes, opts, now);
  if (!day) return null;
  const slot = bookableSlotsForDay(bundle, day, slotMinutes, { ...opts, now })[0];
  return slot ? { day, slot } : null;
}

export function slotDayEmptyMessageKey(reason: SlotDayEmptyReason): string | null {
  switch (reason.kind) {
    case "has_slots":
      return null;
    case "min_notice":
      return "bookingSlots.minNoticeToday";
    case "vacation":
      return "bookingSlots.vacation";
    case "day_off":
      return "bookingSlots.dayOff";
    case "fully_booked":
      return "bookingSlots.fullyBooked";
    default:
      return "customerRound2.noSlots";
  }
}