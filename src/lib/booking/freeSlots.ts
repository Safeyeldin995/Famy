/**
 * One rule for the provider's free slots on a day, shared by the web and the app
 * (the app imports it through @shared). The booking flow and the reschedule picker
 * both use it, so a customer sees the same free times in both places.
 *
 * Pure: the caller loads availability_rules, blocked exceptions, busy ranges and the
 * provider's notice/advance/buffer settings, then this builds the candidate slots.
 * The server (check_booking_slot) stays the final authority.
 */
import { cairoWallTime, packageRuleStart } from "../pricing/servicePackages";

/** Flexible services offer a start every 30 minutes; fixed-start packages keep lesson-length steps. */
export const FLEX_SLOT_GRID_MINUTES = 30;

export type FreeSlot = { label: string; start: Date; end: Date; available?: boolean };
export type AvailabilityRule = { start_time: string; end_time: string };
export type BlockedWindow = { start_time: string | null; end_time: string | null };
export type BusyRange = { start_at: string; end_at: string };

/**
 * The instant of a wall time on the picked day. With `cairoTime` the wall time is
 * Africa/Cairo whatever the device time zone; without it, the device's own clock.
 */
export function slotClock(day: Date, cairoTime: boolean) {
  return (hour: number, minute: number): Date => {
    if (cairoTime) return cairoWallTime(day, `${hour}:${minute}`);
    const value = new Date(day);
    value.setHours(hour, minute, 0, 0);
    return value;
  };
}

export function buildCandidateSlots(input: {
  rules: readonly AvailabilityRule[];
  /** Blocked partial-day exceptions for this day (full-day blocks are handled by the caller). */
  exceptions: readonly BlockedWindow[];
  booked: readonly BusyRange[];
  atTime: (hour: number, minute: number) => Date;
  slotMinutes: number;
  earliestAllowed: Date;
  latestAllowed: Date;
  bufferMs: number;
  fixedStartTime?: string | null;
  includeUnavailable?: boolean;
  cairoTime?: boolean;
}): FreeSlot[] {
  const { atTime, slotMinutes, bufferMs } = input;
  const flexGrid = !input.fixedStartTime;
  const stepMs = (flexGrid ? FLEX_SLOT_GRID_MINUTES : slotMinutes) * 60000;
  const slots: FreeSlot[] = [];
  const seenStarts = new Set<number>();
  for (const rule of input.rules) {
    const alignedStart = packageRuleStart(rule.start_time, input.fixedStartTime);
    if (!alignedStart) continue;
    const [sh, sm] = alignedStart.split(":").map(Number);
    const [eh, em] = rule.end_time.split(":").map(Number);
    let cursor = atTime(sh, sm);
    if (flexGrid) {
      const startMin = sh * 60 + sm;
      const rem = startMin % FLEX_SLOT_GRID_MINUTES;
      if (rem) cursor = new Date(+cursor + (FLEX_SLOT_GRID_MINUTES - rem) * 60000);
    }
    const ruleEnd = atTime(eh, em);

    while (+cursor + slotMinutes * 60000 <= +ruleEnd) {
      const slotEnd = new Date(+cursor + slotMinutes * 60000);
      const withinWindow = cursor >= input.earliestAllowed && cursor <= input.latestAllowed;
      const overlapsBooking = input.booked.some((b) => {
        const bs = +new Date(b.start_at) - bufferMs;
        const be = +new Date(b.end_at) + bufferMs;
        return +cursor < be && +slotEnd > bs;
      });
      const overlapsException = input.exceptions.some((e) => {
        if (!e.start_time || !e.end_time) return true;
        const [xsh, xsm] = e.start_time.split(":").map(Number);
        const [xeh, xem] = e.end_time.split(":").map(Number);
        return +cursor < +atTime(xeh, xem) && +slotEnd > +atTime(xsh, xsm);
      });
      const available = withinWindow && !overlapsBooking && !overlapsException;
      const showTaken =
        input.includeUnavailable && withinWindow && overlapsBooking && !overlapsException;
      // Opt-in presentation only: show unavailable taken times, not notice or exception noise.
      if (available || showTaken) {
        const startKey = +cursor;
        if (!seenStarts.has(startKey)) {
          seenStarts.add(startKey);
          slots.push({
            label: cursor.toLocaleTimeString([], {
              hour: "numeric",
              minute: "2-digit",
              ...(input.cairoTime ? { timeZone: "Africa/Cairo" } : {}),
            }),
            start: new Date(cursor),
            end: slotEnd,
            ...(input.includeUnavailable ? { available } : {}),
          });
        }
      }
      cursor = new Date(+cursor + stepMs);
    }
  }
  return slots.sort((a, b) => +a.start - +b.start);
}

/** "HH:MM[:SS]" -> minutes after midnight ("24:00" -> 1440). */
function clockMinutes(value: string): number {
  const [h, m] = value.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

/**
 * End wall time ("HH:MM") on the next day when a fixed start plus the session crosses
 * midnight (elderly-overnight-assistance: 18:00 + 12 h -> "06:00"); null otherwise.
 * A session ending exactly at 24:00 (overnight babysitting 18:00 + 6 h) does not cross.
 */
export function overnightEnd(
  fixedStartTime: string | null | undefined,
  slotMinutes: number,
): string | null {
  if (!fixedStartTime) return null;
  const end = clockMinutes(fixedStartTime) + slotMinutes;
  if (end <= 1440) return null;
  const next = end - 1440;
  return `${String(Math.floor(next / 60)).padStart(2, "0")}:${String(next % 60).padStart(2, "0")}`;
}

/**
 * The one candidate slot of a fixed start that runs past midnight, with the server's
 * rule (check_booking_slot, 20261206130000_elder_care_part_a.sql): a rule on the day
 * from <= the start to 24:00, a rule on the next day from 00:00 to >= the end, no
 * vacation or blocked exception on either part, no booking (with buffer) overlapping.
 * The caller has already returned [] for a vacation or full-day block on the first day.
 */
export function buildOvernightSlots(input: {
  fixedStartTime: string;
  slotMinutes: number;
  dayRules: readonly AvailabilityRule[];
  nextDayRules: readonly AvailabilityRule[];
  /** Blocked windows on the first day (partial). */
  dayExceptions: readonly BlockedWindow[];
  /** Blocked windows on the next day; a null start/end blocks the whole day. */
  nextDayExceptions: readonly BlockedWindow[];
  nextDayVacation: boolean;
  booked: readonly BusyRange[];
  atTime: (hour: number, minute: number) => Date;
  atTimeNext: (hour: number, minute: number) => Date;
  earliestAllowed: Date;
  latestAllowed: Date;
  bufferMs: number;
  includeUnavailable?: boolean;
  cairoTime?: boolean;
}): FreeSlot[] {
  const endTime = overnightEnd(input.fixedStartTime, input.slotMinutes);
  if (!endTime) return [];
  const startMin = clockMinutes(input.fixedStartTime);
  const endMin = clockMinutes(endTime);
  const valid = (r: AvailabilityRule) => clockMinutes(r.end_time) > clockMinutes(r.start_time);
  const dayOk = input.dayRules.some(
    (r) => valid(r) && clockMinutes(r.start_time) <= startMin && clockMinutes(r.end_time) >= 1440,
  );
  const nextOk = input.nextDayRules.some(
    (r) => valid(r) && clockMinutes(r.start_time) <= 0 && clockMinutes(r.end_time) >= endMin,
  );
  if (!dayOk || !nextOk) return [];

  const start = input.atTime(Math.floor(startMin / 60), startMin % 60);
  const end = new Date(+start + input.slotMinutes * 60000);
  // check_booking_slot requires both the elapsed length and the Cairo wall-clock end
  // (e.g. 06:00). On a DST night 720 minutes from 18:00 ends at 07:00 or 05:00 Cairo:
  // the server refuses it, so it is never offered.
  const cairoEnd = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Cairo",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(end);
  if (cairoEnd !== endTime) return [];
  const overlaps = (e: BlockedWindow, from: number, to: number) =>
    !e.start_time ||
    !e.end_time ||
    (from < clockMinutes(e.end_time) && to > clockMinutes(e.start_time));
  const blocked =
    input.nextDayVacation ||
    input.dayExceptions.some((e) => overlaps(e, startMin, 1440)) ||
    input.nextDayExceptions.some((e) => overlaps(e, 0, endMin));
  const busy = input.booked.some(
    (b) =>
      +start < +new Date(b.end_at) + input.bufferMs &&
      +end > +new Date(b.start_at) - input.bufferMs,
  );
  const withinWindow = start >= input.earliestAllowed && start <= input.latestAllowed;
  const available = withinWindow && !blocked && !busy;
  if (!available && !input.includeUnavailable) return [];
  return [
    {
      label: start.toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit",
        ...(input.cairoTime ? { timeZone: "Africa/Cairo" } : {}),
      }),
      start,
      end,
      ...(input.includeUnavailable ? { available } : {}),
    },
  ];
}
