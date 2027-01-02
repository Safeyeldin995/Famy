/**
 * Why a booking day shows no free times, where the first bookable day is, and copy keys —
 * shared by the website and the app (@shared/booking/slotDayPresentation).
 */
import { slotLookupCalendar } from "../../components/famio/customerDates";
import { cairoDateLabel } from "@/lib/format/cairoTime";
import { arabicHoursBeforeLabel } from "../i18n/arabicHours";
import { filterFixedStartSlots, type PackageService } from "../pricing/servicePackages";
import { bookingDayWindow, BOOKING_DAYS_PAGE } from "./bookingDayWindow";
import {
  availableSlotsWindowQueryKey,
  blockedOn,
  loadAvailableSlotsWindow,
  normalizeSlotLoadOpts,
  optsForWindowKey,
  rulesForWeekday,
  slotsForDayFromWindow,
  vacationsOnDay,
  type AvailableSlotsLoadOpts,
  type AvailableSlotsWindowBundle,
  type SlotWindowDeps,
} from "./availableSlotsWindow";
import {
  parseBookingExpirySettings,
  slotMinNoticeHours,
  type SlotNoticePolicy,
} from "./pending-expiry";

export type SlotDayEmptyReason =
  | { kind: "has_slots" }
  | { kind: "provider_inactive" }
  | { kind: "vacation_mode" }
  | { kind: "vacation" }
  | { kind: "day_off" }
  | { kind: "fully_booked" }
  | { kind: "min_notice"; noticeHours: number };

export function bookableSlotsForDay(
  bundle: AvailableSlotsWindowBundle,
  day: Date,
  slotMinutes: number,
  opts: AvailableSlotsLoadOpts = {},
  service?: PackageService | null,
) {
  const slots = slotsForDayFromWindow(bundle, day, slotMinutes, opts);
  return filterFixedStartSlots(
    slots.filter((slot) => slot.available !== false),
    service ?? {},
  );
}

export const bookableSlotsOnDay = bookableSlotsForDay;

function structuralEmptyReason(
  bundle: AvailableSlotsWindowBundle,
  day: Date,
  opts: AvailableSlotsLoadOpts,
): Exclude<SlotDayEmptyReason, { kind: "has_slots" | "fully_booked" | "min_notice" }> | null {
  const provider = bundle.provider;
  if (!provider || provider.is_active === false) return { kind: "provider_inactive" };
  if (provider.vacation_mode) return { kind: "vacation_mode" };
  const cairoWallSlots = !!opts.cairoTime;
  const { dateStr, weekday } = slotLookupCalendar(day, cairoWallSlots);
  if (vacationsOnDay(bundle.vacations, dateStr).length > 0) return { kind: "vacation" };
  const exceptions = blockedOn(bundle.exceptions, dateStr);
  if (exceptions.some((e) => !e.start_time || !e.end_time)) return { kind: "day_off" };
  const rules = rulesForWeekday(bundle.rules, weekday);
  if (!rules.length && !opts.fixedStartTime) return { kind: "day_off" };
  return null;
}

function resolvedNoticeHours(bundle: AvailableSlotsWindowBundle, opts: AvailableSlotsLoadOpts) {
  const noticePolicy: SlotNoticePolicy = opts.noticePolicy ?? "create";
  const expiry = parseBookingExpirySettings(bundle.expiryValue);
  return slotMinNoticeHours(noticePolicy, bundle.provider?.min_notice_hours ?? 0, expiry);
}

/** Why a day has no bookable times; shared by web, app, online and reschedule pickers. */
export function classifySlotDayEmpty(
  bundle: AvailableSlotsWindowBundle,
  day: Date,
  slotMinutes: number,
  opts: AvailableSlotsLoadOpts = {},
  service?: PackageService | null,
): SlotDayEmptyReason {
  if (bookableSlotsForDay(bundle, day, slotMinutes, opts, service).length > 0) {
    return { kind: "has_slots" };
  }

  const structural = structuralEmptyReason(bundle, day, opts);
  if (structural) return structural;

  const gridIgnoringNotice = slotsForDayFromWindow(bundle, day, slotMinutes, {
    ...opts,
    includeUnavailable: true,
    ignoreMinNotice: true,
  });
  if (!gridIgnoringNotice.length) return { kind: "day_off" };

  const openStarts = filterFixedStartSlots(
    slotsForDayFromWindow(bundle, day, slotMinutes, { ...opts, ignoreMinNotice: true }).filter(
      (slot) => slot.available !== false,
    ),
    service ?? {},
  );
  if (openStarts.length === 0) return { kind: "fully_booked" };

  return { kind: "min_notice", noticeHours: resolvedNoticeHours(bundle, opts) };
}

/** @deprecated Use classifySlotDayEmpty */
export const slotDayEmptyReason = classifySlotDayEmpty;

export function firstBookableDayInWindow(
  bundle: AvailableSlotsWindowBundle,
  days: readonly Date[],
  slotMinutes: number,
  opts: AvailableSlotsLoadOpts = {},
  service?: PackageService | null,
): Date | null {
  for (const day of days) {
    if (bookableSlotsForDay(bundle, day, slotMinutes, opts, service).length > 0) return day;
  }
  return null;
}

export function nextBookableDayAfter(
  bundle: AvailableSlotsWindowBundle,
  days: readonly Date[],
  afterDay: Date,
  slotMinutes: number,
  opts: AvailableSlotsLoadOpts = {},
  service?: PackageService | null,
): Date | null {
  const key = afterDay.toDateString();
  const start = days.findIndex((d) => d.toDateString() === key);
  if (start < 0)
    return firstBookableDayInWindow(bundle, days, slotMinutes, opts, service);
  return firstBookableDayInWindow(bundle, days.slice(start + 1), slotMinutes, opts, service);
}

type SlotsQueryCache = {
  fetchQuery<T>(options: {
    queryKey: readonly unknown[];
    queryFn: () => Promise<T>;
    retry?: boolean | number;
  }): Promise<T>;
};

/** Walk booking-window pages (14 days each) without one network load per day. */
export async function findFirstBookableDay(
  cache: SlotsQueryCache,
  deps: SlotWindowDeps,
  providerId: string,
  maxAdvanceDays: number | null | undefined,
  slotMinutes: number,
  opts: AvailableSlotsLoadOpts,
  service?: PackageService | null,
  now?: Date,
): Promise<Date | null> {
  const loadOpts = normalizeSlotLoadOpts({ ...opts, ...(now ? { fixedNow: now } : {}) });
  const days = bookingDayWindow(maxAdvanceDays, now ?? loadOpts.fixedNow ?? new Date());
  for (let offset = 0; offset < days.length; offset += BOOKING_DAYS_PAGE) {
    const pageDays = days.slice(offset, offset + BOOKING_DAYS_PAGE);
    const bundle = await cache.fetchQuery({
      queryKey: availableSlotsWindowQueryKey(
        providerId,
        pageDays,
        slotMinutes,
        optsForWindowKey(loadOpts),
      ),
      queryFn: () => loadAvailableSlotsWindow(deps, providerId, pageDays, slotMinutes, loadOpts),
      retry: false,
    });
    const hit = firstBookableDayInWindow(bundle, pageDays, slotMinutes, loadOpts, service);
    if (hit) return hit;
  }
  return null;
}

export async function findNextBookableDayAfter(
  cache: SlotsQueryCache,
  deps: SlotWindowDeps,
  providerId: string,
  afterDay: Date,
  maxAdvanceDays: number | null | undefined,
  slotMinutes: number,
  opts: AvailableSlotsLoadOpts,
  service?: PackageService | null,
  now?: Date,
): Promise<Date | null> {
  const loadOpts = normalizeSlotLoadOpts({ ...opts, ...(now ? { fixedNow: now } : {}) });
  const days = bookingDayWindow(maxAdvanceDays, now ?? loadOpts.fixedNow ?? new Date());
  const index = days.findIndex((d) => d.toDateString() === afterDay.toDateString());
  if (index < 0) {
    return findFirstBookableDay(
      cache,
      deps,
      providerId,
      maxAdvanceDays,
      slotMinutes,
      opts,
      service,
      now,
    );
  }
  for (
    let offset = Math.floor(index / BOOKING_DAYS_PAGE) * BOOKING_DAYS_PAGE;
    offset < days.length;
    offset += BOOKING_DAYS_PAGE
  ) {
    const pageDays = days.slice(offset, offset + BOOKING_DAYS_PAGE);
    const bundle = await cache.fetchQuery({
      queryKey: availableSlotsWindowQueryKey(
        providerId,
        pageDays,
        slotMinutes,
        optsForWindowKey(loadOpts),
      ),
      queryFn: () => loadAvailableSlotsWindow(deps, providerId, pageDays, slotMinutes, loadOpts),
      retry: false,
    });
    const pageStart = Math.floor(index / BOOKING_DAYS_PAGE) * BOOKING_DAYS_PAGE;
    const slice = offset === pageStart ? pageDays.slice(Math.max(0, index - offset + 1)) : pageDays;
    const hit = firstBookableDayInWindow(bundle, slice, slotMinutes, loadOpts, service);
    if (hit) return hit;
  }
  return null;
}

export function slotDayEmptyMessageKey(reason: SlotDayEmptyReason): string | null {
  switch (reason.kind) {
    case "has_slots":
      return null;
    case "min_notice":
      return "bookingSlots.minNoticeToday";
    case "day_off":
      return "bookingSlots.dayOff";
    case "vacation":
    case "vacation_mode":
      return "bookingSlots.vacation";
    case "fully_booked":
      return "bookingSlots.fullyBooked";
    case "provider_inactive":
      return "customerRound2.noSlots";
    default:
      return "customerRound2.noSlots";
  }
}

export function slotDayEmptyMessageParams(
  reason: SlotDayEmptyReason,
  language: string,
): Record<string, string | number> {
  if (reason.kind === "min_notice") {
    const hoursLabel = language.startsWith("ar")
      ? arabicHoursBeforeLabel(reason.noticeHours)
      : reason.noticeHours === 1
        ? "1 hour"
        : `${reason.noticeHours} hours`;
    return { hoursLabel, hours: reason.noticeHours };
  }
  return {};
}

export function nearestBookableDayLabel(
  day: Date,
  locale: string,
  t: (key: string, opts?: Record<string, unknown>) => string,
  when?: string,
): string {
  const label =
    when ??
    cairoDateLabel(day, locale, {
      weekday: "short",
      month: "short",
      day: "numeric",
    });
  return t("bookingSlots.nearestAvailable", { when: label });
}