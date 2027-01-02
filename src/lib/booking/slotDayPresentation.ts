/**
 * Why a booking day shows no free times, where the first bookable day is, and copy keys —
 * shared by the website and the app (@shared/booking/slotDayPresentation).
 */
import { slotLookupCalendar } from "../../components/famio/customerDates";
import { arabicHoursBeforeLabel } from "../i18n/arabicHours";
import { cairoDateLabel } from "../format/cairoTime";
import { cairoBookingDayKey, providerUpcomingDayLabel } from "../provider/providerJobsList";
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
import { slotClock } from "./freeSlots";

export type SlotDayEmptyReason =
  | { kind: "has_slots" }
  | { kind: "provider_inactive" }
  | { kind: "vacation_mode" }
  | { kind: "vacation" }
  | { kind: "day_off" }
  | { kind: "hours_ended" }
  | { kind: "duration_fit" }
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

function structuralEmptyReason(
  bundle: AvailableSlotsWindowBundle,
  day: Date,
  opts: AvailableSlotsLoadOpts,
):
  | Exclude<
      SlotDayEmptyReason,
      { kind: "has_slots" | "fully_booked" | "min_notice" | "hours_ended" | "duration_fit" }
    >
  | null {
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

function lastWorkingEndOnDay(
  bundle: AvailableSlotsWindowBundle,
  day: Date,
  opts: AvailableSlotsLoadOpts,
): Date | null {
  const cairoWallSlots = !!opts.cairoTime;
  const { weekday } = slotLookupCalendar(day, cairoWallSlots);
  const rules = rulesForWeekday(bundle.rules, weekday);
  if (!rules.length) return null;
  const atTime = slotClock(day, cairoWallSlots);
  let lastEnd: Date | null = null;
  for (const rule of rules) {
    const [eh, em] = rule.end_time.split(":").map(Number);
    const end = atTime(eh, em);
    if (!lastEnd || +end > +lastEnd) lastEnd = end;
  }
  return lastEnd;
}

function reasonWhenSlotGridEmpty(
  bundle: AvailableSlotsWindowBundle,
  day: Date,
  slotMinutes: number,
  opts: AvailableSlotsLoadOpts,
): Extract<SlotDayEmptyReason, { kind: "hours_ended" | "duration_fit" }> {
  const now = opts.fixedNow ?? new Date();
  const cairoWallSlots = !!opts.cairoTime;
  const gridFullDay = slotsForDayFromWindow(bundle, day, slotMinutes, {
    ...opts,
    includeUnavailable: true,
    ignoreMinNotice: true,
    earliestFromDayStart: true,
  });
  if (gridFullDay.length === 0) {
    return { kind: "duration_fit" };
  }
  const lastEnd = lastWorkingEndOnDay(bundle, day, opts);
  if (
    selectedDayIsTodayInCairo(day, now, cairoWallSlots) &&
    lastEnd &&
    +now >= +lastEnd
  ) {
    return { kind: "hours_ended" };
  }
  return { kind: "duration_fit" };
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
  if (!gridIgnoringNotice.length) return reasonWhenSlotGridEmpty(bundle, day, slotMinutes, opts);

  const openStarts = filterFixedStartSlots(
    slotsForDayFromWindow(bundle, day, slotMinutes, { ...opts, ignoreMinNotice: true }).filter(
      (slot) => slot.available !== false,
    ),
    service ?? {},
  );
  if (openStarts.length === 0) return { kind: "fully_booked" };

  return { kind: "min_notice", noticeHours: resolvedNoticeHours(bundle, opts) };
}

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

type SlotsQueryCache = {
  fetchQuery<T>(options: {
    queryKey: readonly unknown[];
    queryFn: () => Promise<T>;
    retry?: boolean | number;
  }): Promise<T>;
};

/** Walk booking-window pages (14 days each) without one network load per day. */
async function findBookableDayInWindow(
  cache: SlotsQueryCache,
  deps: SlotWindowDeps,
  providerId: string,
  maxAdvanceDays: number | null | undefined,
  slotMinutes: number,
  opts: AvailableSlotsLoadOpts,
  service?: PackageService | null,
  now?: Date,
  afterDay?: Date | null,
): Promise<Date | null> {
  const loadOpts = normalizeSlotLoadOpts({ ...opts, ...(now ? { fixedNow: now } : {}) });
  const anchor = now ?? loadOpts.fixedNow ?? new Date();
  const days = bookingDayWindow(maxAdvanceDays, anchor);
  let startIndex = 0;
  if (afterDay) {
    const index = days.findIndex((d) => d.toDateString() === afterDay.toDateString());
    startIndex = index < 0 ? 0 : index + 1;
  }
  if (startIndex >= days.length) return null;
  for (
    let offset = Math.floor(startIndex / BOOKING_DAYS_PAGE) * BOOKING_DAYS_PAGE;
    offset < days.length;
    offset += BOOKING_DAYS_PAGE
  ) {
    const pageDays = days.slice(offset, offset + BOOKING_DAYS_PAGE);
    const pageStart = Math.floor(startIndex / BOOKING_DAYS_PAGE) * BOOKING_DAYS_PAGE;
    const slice =
      offset === pageStart ? pageDays.slice(Math.max(0, startIndex - offset)) : pageDays;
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
    const hit = firstBookableDayInWindow(bundle, slice, slotMinutes, loadOpts, service);
    if (hit) return hit;
  }
  return null;
}

export function findFirstBookableDay(
  cache: SlotsQueryCache,
  deps: SlotWindowDeps,
  providerId: string,
  maxAdvanceDays: number | null | undefined,
  slotMinutes: number,
  opts: AvailableSlotsLoadOpts,
  service?: PackageService | null,
  now?: Date,
): Promise<Date | null> {
  return findBookableDayInWindow(
    cache,
    deps,
    providerId,
    maxAdvanceDays,
    slotMinutes,
    opts,
    service,
    now,
    null,
  );
}

export function findNextBookableDayAfter(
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
  return findBookableDayInWindow(
    cache,
    deps,
    providerId,
    maxAdvanceDays,
    slotMinutes,
    opts,
    service,
    now,
    afterDay,
  );
}

export type SlotDayEmptyMessageContext = {
  day?: Date;
  cairoTime?: boolean;
  now?: Date;
};

export function selectedDayIsTodayInCairo(day: Date, now: Date, cairoTime: boolean): boolean {
  return (
    slotLookupCalendar(day, cairoTime).dateStr === slotLookupCalendar(now, cairoTime).dateStr
  );
}

export function slotDayEmptyMessageKey(
  reason: SlotDayEmptyReason,
  context?: SlotDayEmptyMessageContext,
): string | null {
  switch (reason.kind) {
    case "has_slots":
      return null;
    case "min_notice": {
      const day = context?.day;
      const now = context?.now ?? new Date();
      const cairoTime = context?.cairoTime ?? true;
      if (day && !selectedDayIsTodayInCairo(day, now, cairoTime)) {
        return "bookingSlots.minNoticeThisDay";
      }
      return "bookingSlots.minNoticeToday";
    }
    case "hours_ended":
      return "bookingSlots.hoursEnded";
    case "duration_fit":
      return "bookingSlots.durationFit";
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
  cairoTime: boolean,
  t: (key: string, opts?: Record<string, unknown>) => string,
  now = new Date(),
): string {
  const language = locale.startsWith("ar") ? "ar" : "en";
  const label = cairoTime
    ? (() => {
        const dayKey = cairoBookingDayKey(day);
        if (dayKey === cairoBookingDayKey(now)) {
          return language.startsWith("ar") ? "اليوم" : "Today";
        }
        return providerUpcomingDayLabel(dayKey, language, now);
      })()
    : cairoDateLabel(day, locale, { weekday: "short", month: "short", day: "numeric" });
  return t("bookingSlots.nearestAvailable", { when: label });
}