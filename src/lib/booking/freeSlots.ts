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
  const slots: FreeSlot[] = [];
  for (const rule of input.rules) {
    const alignedStart = packageRuleStart(rule.start_time, input.fixedStartTime);
    if (!alignedStart) continue;
    const [sh, sm] = alignedStart.split(":").map(Number);
    const [eh, em] = rule.end_time.split(":").map(Number);
    let cursor = atTime(sh, sm);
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
      // Opt-in presentation only: the normal booking query still returns available slots only.
      if (available || input.includeUnavailable) {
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
      cursor = new Date(+cursor + slotMinutes * 60000);
    }
  }
  return slots;
}
