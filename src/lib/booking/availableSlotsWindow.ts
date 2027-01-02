/**
 * One network batch per schedule strip page: settings, rules, vacations, exceptions,
 * booking expiry (when applicable) and a single provider_busy_ranges span. Days and
 * times are derived on the device with the same rules as the former per-day loader.
 */
import { slotLookupCalendar } from "../../components/famio/customerDates";
import { BOOKING_DAYS_PAGE, cairoPickerToday } from "./bookingDayWindow";
import {
  buildCandidateSlots,
  buildOvernightSlots,
  overnightEnd,
  slotClock,
  type AvailabilityRule,
  type BlockedWindow,
  type BusyRange,
  type FreeSlot,
} from "./freeSlots";
import {
  parseBookingExpirySettings,
  slotMinNoticeHours,
  type SlotNoticePolicy,
} from "./pending-expiry";
import { isOffline } from "../query/readPolicy";

export type ProviderBookingSettings = {
  is_active?: boolean;
  vacation_mode: boolean;
  min_notice_hours: number;
  max_advance_days: number;
  buffer_minutes: number;
};

export type AvailableSlotsLoadOpts = {
  serviceId?: string | null;
  addressId?: string | null;
  cairoTime?: boolean;
  fixedStartTime?: string | null;
  includeUnavailable?: boolean;
  serviceMode?: "in_person" | "online";
  rescheduleBookingId?: string | null;
  noticePolicy?: SlotNoticePolicy;
  /** Presentation / tests: freeze "now" for notice and advance bounds. */
  fixedNow?: Date;
  /** Presentation: treat minimum notice as zero on this day (still respects busy times). */
  ignoreMinNotice?: boolean;
  /** Presentation: earliest slot start is the day's Cairo midnight, not now (empty-day classification). */
  earliestFromDayStart?: boolean;
};

export function slotAddressKey(addressId?: string | null) {
  return addressId ? addressId : null;
}

export function normalizeSlotLoadOpts(opts: AvailableSlotsLoadOpts): AvailableSlotsLoadOpts {
  return { ...opts, addressId: slotAddressKey(opts.addressId) };
}

/** Fields that affect the shared window load (not per-day presentation). */
export function optsForWindowKey(opts: AvailableSlotsLoadOpts): AvailableSlotsLoadOpts {
  const normalized = normalizeSlotLoadOpts(opts);
  return {
    serviceId: normalized.serviceId,
    addressId: normalized.addressId,
    cairoTime: normalized.cairoTime,
    fixedStartTime: normalized.fixedStartTime,
    serviceMode: normalized.serviceMode,
    rescheduleBookingId: normalized.rescheduleBookingId,
    noticePolicy: normalized.noticePolicy,
  };
}

/** The 14-day booking strip page that contains `day` (shared slot-window cache key). */
export function bookingPageDaysContaining(day: Date): Date[] {
  const today = cairoPickerToday();
  const normalized = new Date(day);
  normalized.setHours(0, 0, 0, 0);
  const todayStart = new Date(today);
  todayStart.setHours(0, 0, 0, 0);
  const dayIndex = Math.round((+normalized - +todayStart) / 86400000);
  if (dayIndex < 0) return [normalized];
  const pageStart = Math.floor(dayIndex / BOOKING_DAYS_PAGE) * BOOKING_DAYS_PAGE;
  return Array.from({ length: BOOKING_DAYS_PAGE }, (_, offset) => {
    const d = new Date(todayStart);
    d.setDate(d.getDate() + pageStart + offset);
    return d;
  });
}

type AvailabilityRuleRow = AvailabilityRule & { weekday: number };
type VacationRow = { start_date: string; end_date: string };
type ExceptionRow = BlockedWindow & {
  is_blocked: boolean;
  date: string;
  end_date: string | null;
};

export type AvailableSlotsWindowBundle = {
  provider: ProviderBookingSettings | null;
  rules: AvailabilityRuleRow[];
  vacations: VacationRow[];
  exceptions: ExceptionRow[];
  booked: BusyRange[];
  expiryValue: unknown;
};

type SlotQueryResult = Promise<{ data: unknown; error: { message: string } | null }>;

/** Minimal Supabase surface for slot window reads (tests supply a narrow mock). */
export type SlotWindowSupabase = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- chained Postgrest builder; tests stub with thenables.
  from: (table: string) => any;
  rpc: (
    name: string,
    args: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { message: string } | null }>;
};

export type SlotWindowDeps = {
  supabase: SlotWindowSupabase;
  fetchProviderBookingSettings: (
    providerId: string,
    opts?: {
      serviceId?: string;
      addressId?: string;
      serviceMode?: "in_person" | "online";
    },
  ) => Promise<ProviderBookingSettings | null>;
  fetchBookingSchedulingSettings: (bookingId: string) => Promise<ProviderBookingSettings | null>;
};

export function providerBookingSettingsQueryKey(
  providerId: string,
  opts?: {
    serviceId?: string | null;
    addressId?: string | null;
    serviceMode?: "in_person" | "online";
  },
) {
  return [
    "provider-booking-settings",
    providerId,
    opts?.serviceId ?? null,
    opts?.addressId ?? null,
    ...(opts?.serviceMode ? [opts.serviceMode] : []),
  ] as const;
}

export function blockedOn(exceptions: readonly ExceptionRow[], day: string) {
  return exceptions.filter((e) => e.is_blocked && e.date <= day && (e.end_date ?? e.date) >= day);
}

export function vacationsOnDay(vacations: readonly VacationRow[], dateStr: string) {
  return vacations.filter((v) => v.start_date <= dateStr && v.end_date >= dateStr);
}

export function rulesForWeekday(rules: readonly AvailabilityRuleRow[], weekday: number) {
  return rules.filter((r) => r.weekday === weekday);
}

function sortedDays(days: Date[]) {
  return [...days].sort((a, b) => +a - +b);
}

function busyRangeForDays(days: Date[], slotMinutes: number, opts: AvailableSlotsLoadOpts) {
  const cairoWallSlots = !!opts.cairoTime;
  const ordered = sortedDays(days);
  const first = ordered[0]!;
  const last = ordered[ordered.length - 1]!;
  const atTimeFirst = slotClock(first, cairoWallSlots);
  const from = cairoWallSlots
    ? atTimeFirst(0, 0)
    : (() => {
        const d = new Date(first);
        d.setHours(0, 0, 0, 0);
        return d;
      })();
  let busyEndDay = last;
  if (overnightEnd(opts.fixedStartTime, slotMinutes)) {
    const next = new Date(last);
    next.setDate(next.getDate() + 1);
    busyEndDay = next;
  }
  const atTimeEnd = slotClock(busyEndDay, cairoWallSlots);
  const to = cairoWallSlots
    ? new Date(+atTimeEnd(24, 0) - 1)
    : (() => {
        const d = new Date(busyEndDay);
        d.setHours(23, 59, 59, 999);
        return d;
      })();
  return { from, to, exceptionCutoffCal: slotLookupCalendar(busyEndDay, cairoWallSlots) };
}

/** Loads shared scheduling data for all `days` in at most six parallel reads. */
export async function loadAvailableSlotsWindow(
  deps: SlotWindowDeps,
  providerId: string,
  days: Date[],
  slotMinutes: number,
  opts: AvailableSlotsLoadOpts = {},
): Promise<AvailableSlotsWindowBundle> {
  if (isOffline()) throw new TypeError("Failed to fetch");
  if (!days.length) throw new Error("loadAvailableSlotsWindow requires at least one day");
  const ordered = sortedDays(days);
  const cairoWallSlots = !!opts.cairoTime;
  const firstStr = slotLookupCalendar(ordered[0]!, cairoWallSlots).dateStr;
  const { from, to, exceptionCutoffCal } = busyRangeForDays(ordered, slotMinutes, opts);
  const vacLastStr = exceptionCutoffCal.dateStr;
  const rescheduleBookingId = opts.rescheduleBookingId ?? null;
  const noticePolicy: SlotNoticePolicy = opts.noticePolicy ?? "create";

  const settingsPromise = rescheduleBookingId
    ? deps.fetchBookingSchedulingSettings(rescheduleBookingId)
    : deps.fetchProviderBookingSettings(providerId, {
        serviceId: opts.serviceId ?? undefined,
        addressId: opts.addressId ?? undefined,
        serviceMode: opts.serviceMode,
      });

  const [provider, rulesRes, vacRes, excRes, bookingsRes, expiryRes] = await Promise.all([
    settingsPromise,
    deps.supabase
      .from("availability_rules")
      .select("weekday, start_time, end_time")
      .eq("provider_id", providerId) as SlotQueryResult,
    deps.supabase
      .from("provider_vacations")
      .select("start_date, end_date")
      .eq("provider_id", providerId)
      .lte("start_date", vacLastStr)
      .gte("end_date", firstStr) as SlotQueryResult,
    deps.supabase
      .from("availability_exceptions")
      .select("start_time, end_time, is_blocked, date, end_date")
      .eq("provider_id", providerId)
      .lte("date", exceptionCutoffCal.dateStr) as SlotQueryResult,
    deps.supabase.rpc("provider_busy_ranges", {
      p_provider_id: providerId,
      p_from: from.toISOString(),
      p_to: to.toISOString(),
      ...(rescheduleBookingId ? { p_exclude_booking_id: rescheduleBookingId } : {}),
    }),
    (noticePolicy === "create"
      ? deps.supabase.from("settings").select("value").eq("key", "booking_expiry").maybeSingle()
      : Promise.resolve({ data: null, error: null })) as SlotQueryResult,
  ]);

  if (rulesRes.error) throw rulesRes.error;
  if (vacRes.error) throw vacRes.error;
  if (excRes.error) throw excRes.error;
  if (bookingsRes.error) throw bookingsRes.error;
  if (expiryRes.error) throw expiryRes.error;

  return {
    provider,
    rules: (rulesRes.data ?? []) as AvailabilityRuleRow[],
    vacations: (vacRes.data ?? []) as VacationRow[],
    exceptions: (excRes.data ?? []) as ExceptionRow[],
    booked: (bookingsRes.data ?? []) as BusyRange[],
    expiryValue: (expiryRes.data as { value?: unknown } | null)?.value ?? null,
  };
}

export function slotsForDayFromWindow(
  bundle: AvailableSlotsWindowBundle,
  day: Date,
  slotMinutes: number,
  opts: AvailableSlotsLoadOpts = {},
): FreeSlot[] {
  const provider = bundle.provider;
  if (!provider || provider.is_active === false) return [];
  if (provider.vacation_mode) return [];

  const cairoWallSlots = !!opts.cairoTime;
  const { dateStr, weekday } = slotLookupCalendar(day, cairoWallSlots);
  if (vacationsOnDay(bundle.vacations, dateStr).length > 0) return [];

  const exceptions = blockedOn(bundle.exceptions, dateStr);
  if (exceptions.some((e) => !e.start_time || !e.end_time)) return [];

  const noticePolicy: SlotNoticePolicy = opts.noticePolicy ?? "create";
  const now = opts.fixedNow ?? new Date();
  const expiry = parseBookingExpirySettings(bundle.expiryValue);
  const noticeHours = opts.ignoreMinNotice
    ? 0
    : slotMinNoticeHours(noticePolicy, provider.min_notice_hours, expiry);
  const atTime = slotClock(day, cairoWallSlots);
  const earliestAllowed = opts.earliestFromDayStart
    ? atTime(0, 0)
    : new Date(now.getTime() + noticeHours * 3600000);
  const latestAllowed = new Date(now.getTime() + provider.max_advance_days * 86400000);
  const bufferMs = provider.buffer_minutes * 60000;
  const nightEnd = overnightEnd(opts.fixedStartTime, slotMinutes);
  const nextDay = new Date(day);
  nextDay.setDate(nextDay.getDate() + 1);
  const nextCal = slotLookupCalendar(nextDay, cairoWallSlots);
  const atTimeNext = slotClock(nextDay, cairoWallSlots);
  const rules = rulesForWeekday(bundle.rules, weekday);

  if (nightEnd && opts.fixedStartTime) {
    return buildOvernightSlots({
      fixedStartTime: opts.fixedStartTime,
      slotMinutes,
      dayRules: rules,
      nextDayRules: rulesForWeekday(bundle.rules, nextCal.weekday),
      dayExceptions: exceptions,
      nextDayExceptions: blockedOn(bundle.exceptions, nextCal.dateStr),
      nextDayVacation: vacationsOnDay(bundle.vacations, nextCal.dateStr).length > 0,
      booked: bundle.booked,
      atTime,
      atTimeNext,
      earliestAllowed,
      latestAllowed,
      bufferMs,
      includeUnavailable: opts.includeUnavailable,
      cairoTime: opts.cairoTime,
    });
  }

  return buildCandidateSlots({
    rules,
    exceptions,
    booked: bundle.booked,
    atTime,
    slotMinutes,
    earliestAllowed,
    latestAllowed,
    bufferMs,
    fixedStartTime: opts.fixedStartTime,
    includeUnavailable: opts.includeUnavailable,
    cairoTime: opts.cairoTime,
  });
}

export function availableSlotsWindowQueryKey(
  providerId: string,
  days: readonly Date[],
  slotMinutes: number,
  opts: AvailableSlotsLoadOpts = {},
) {
  const ordered = sortedDays([...days]);
  return [
    "available-slots-window",
    providerId,
    ordered.map((d) => d.toDateString()).join("|"),
    slotMinutes,
    opts.serviceId ?? null,
    slotAddressKey(opts.addressId),
    opts.cairoTime ?? false,
    opts.fixedStartTime ?? null,
    ...(opts.serviceMode ? [opts.serviceMode] : []),
    ...(opts.rescheduleBookingId ? ["reschedule", opts.rescheduleBookingId] : []),
    ...(opts.noticePolicy === "reschedule" ? ["notice", "reschedule"] : []),
  ] as const;
}

type SlotsQueryCache = {
  fetchQuery<T>(options: {
    queryKey: readonly unknown[];
    queryFn: () => Promise<T>;
    retry?: boolean | number;
  }): Promise<T>;
  invalidateQueries(options: {
    queryKey: readonly unknown[];
    exact?: boolean;
    refetchType?: "none" | "active" | "all" | "inactive";
  }): Promise<unknown>;
};

export function windowKeyForDay(
  providerId: string,
  day: Date,
  slotMinutes: number,
  opts: AvailableSlotsLoadOpts,
) {
  const normalized = normalizeSlotLoadOpts(opts);
  const pageDays = bookingPageDaysContaining(day);
  return {
    pageDays,
    queryKey: availableSlotsWindowQueryKey(
      providerId,
      pageDays,
      slotMinutes,
      optsForWindowKey(normalized),
    ),
  };
}

export async function querySlotsForDay(
  cache: SlotsQueryCache,
  deps: SlotWindowDeps,
  providerId: string,
  day: Date,
  slotMinutes: number,
  opts: AvailableSlotsLoadOpts,
): Promise<FreeSlot[]> {
  const normalized = normalizeSlotLoadOpts(opts);
  const { pageDays, queryKey } = windowKeyForDay(providerId, day, slotMinutes, normalized);
  if (isOffline()) throw new TypeError("Failed to fetch");
  const bundle = await cache.fetchQuery({
    queryKey,
    queryFn: () => loadAvailableSlotsWindow(deps, providerId, pageDays, slotMinutes, normalized),
    retry: false,
  });
  return slotsForDayFromWindow(bundle, day, slotMinutes, normalized);
}

export function invalidateWindowForDay(
  cache: SlotsQueryCache,
  providerId: string,
  day: Date,
  slotMinutes: number,
  opts: AvailableSlotsLoadOpts,
) {
  const { queryKey } = windowKeyForDay(providerId, day, slotMinutes, opts);
  return cache.invalidateQueries({ queryKey, exact: true, refetchType: "none" });
}
