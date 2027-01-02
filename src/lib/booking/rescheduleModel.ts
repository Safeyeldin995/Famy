/**
 * Reschedule rules shared by the web and the app (D6). The app imports this through
 * @shared. Booking times are Africa/Cairo wall times whatever the device time zone,
 * and the customer only picks one of the provider's free slots (see freeSlots.ts).
 *
 * Server side: request_reschedule keeps the session length and the status rule;
 * respond_reschedule('accept') checks the provider's hours and other bookings.
 */
import { cairoDateLabel, cairoTimeLabel } from "../format/cairoTime";
import {
  cairoWallTime,
  filterFixedStartSlots,
  isFixedPackage,
  type PackageService,
} from "../pricing/servicePackages";
import { scheduleTimeChoices } from "../provider/scheduleDate";
import type { FreeSlot } from "./freeSlots";
import type { SlotNoticePolicy } from "./pending-expiry";

export const RESCHEDULABLE_STATUSES = ["pending", "confirmed"] as const;

export function canReschedule(status: string | null | undefined): boolean {
  return (RESCHEDULABLE_STATUSES as readonly string[]).includes(String(status ?? ""));
}

export function canRescheduleBooking(input: {
  status: string | null | undefined;
  serviceMode?: string | null;
  onlineModificationClosed?: boolean;
}): boolean {
  if (!canReschedule(input.status)) return false;
  if (input.serviceMode === "online" && input.onlineModificationClosed) return false;
  return true;
}

/**
 * Notice rule for the reschedule picker (issue #934). A confirmed booking needs only the
 * provider's min_notice_hours, which is what assert_reschedule_slot enforces. A pending
 * booking keeps the creation floor: expire_pending_bookings cancels a pending booking once
 * its start is closer than booking_expiry.min_hours_before_start, so an earlier time would
 * be cancelled right after the move.
 */
export function rescheduleNoticePolicy(status: string | null | undefined): SlotNoticePolicy {
  return String(status ?? "") === "pending" ? "create" : "reschedule";
}

/** Cairo wall-clock "HH:MM" of an instant, whatever the device time zone. */
export function cairoHourMinute(instant: Date): string {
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
export function cairoSlotStart(ymd: string, time: string): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  if (!y || !m || !d || !/^\d{2}:\d{2}$/.test(time)) return new Date(NaN);
  return cairoWallTime(new Date(y, m - 1, d), time);
}

/** The session length the server keeps fixed: a reschedule only moves the start. */
export function rescheduleSessionMs(startAt: string, endAt: string): number {
  return +new Date(endAt) - +new Date(startAt);
}

/** Slot length used to look up the provider's free times for this session. */
export function rescheduleSlotMinutes(sessionMs: number): number {
  return Math.max(30, Math.round(sessionMs / 60000));
}

/** The provider's free slots the customer may move to: never the current start. */
export function rescheduleChoices<T extends Pick<FreeSlot, "start"> & { available?: boolean }>(
  slots: readonly T[],
  currentStartAt: string,
): T[] {
  const current = +new Date(currentStartAt);
  return slots.filter((slot) => slot.available !== false && +slot.start !== current);
}

export type RescheduleCheck = "ok" | "invalid" | "same_time" | "not_free";

/** Client-side check before sending: a real time, not the current one, one of the free slots. */
export function checkRescheduleStart(
  start: Date | null | undefined,
  input: { currentStartAt: string; sessionMs: number; freeSlots: readonly Pick<FreeSlot, "start">[] },
): RescheduleCheck {
  if (!start || !Number.isFinite(+start) || !(input.sessionMs > 0)) return "invalid";
  if (+start === +new Date(input.currentStartAt)) return "same_time";
  if (!input.freeSlots.some((slot) => +slot.start === +start)) return "not_free";
  return "ok";
}

/** The ISO range sent to request_reschedule / respond_reschedule, or null when invalid. */
export function rescheduleProposal(
  start: Date | null | undefined,
  sessionMs: number,
): { start: string; end: string } | null {
  if (!start || !Number.isFinite(+start) || !(sessionMs > 0)) return null;
  return { start: start.toISOString(), end: new Date(+start + sessionMs).toISOString() };
}

/**
 * What the slot lookup needs to offer exactly what booking this service would offer:
 * the session length (unchanged by a reschedule), the fixed start of a fixed package
 * (e.g. overnight babysitting at 18:00 Cairo), and online vs in-home.
 * Mirrors the new-booking screens (useAvailableSlots + filterFixedStartSlots).
 */
export function rescheduleSlotRule(input: {
  startAt: string;
  endAt: string;
  serviceMode?: string | null;
  service?: PackageService | null;
}) {
  const sessionMs = rescheduleSessionMs(input.startAt, input.endAt);
  const service: PackageService = input.service ?? {};
  const fixedStartTime = isFixedPackage(service) ? (service.fixed_start_time ?? null) : null;
  return {
    sessionMs,
    slotMinutes: rescheduleSlotMinutes(sessionMs),
    online: input.serviceMode === "online",
    serviceMode: (input.serviceMode === "online" ? "online" : "in_person") as "online" | "in_person",
    fixedStartTime,
    service,
  };
}

/** The slots offered for a reschedule: free, not the current start, and the package's start only. */
export function rescheduleOfferedSlots<T extends Pick<FreeSlot, "start"> & { available?: boolean }>(
  slots: readonly T[],
  currentStartAt: string,
  service: PackageService | null | undefined,
): T[] {
  return filterFixedStartSlots(rescheduleChoices(slots, currentStartAt), service);
}

/** Times the provider may counter-propose: the package start only, else the usual list. */
export function rescheduleCounterTimes(
  current: string,
  service: PackageService | null | undefined,
): string[] {
  if (isFixedPackage(service) && service?.fixed_start_time) return [service.fixed_start_time.slice(0, 5)];
  return scheduleTimeChoices(current, false);
}

/** One Cairo day line for a proposed interval: «الاثنين 4 يناير، 5 م – 6 م». */
export function formatRescheduleProposalInterval(
  startIso: string,
  endIso: string,
  lang: string,
): string {
  const start = new Date(startIso);
  const end = new Date(endIso);
  const locale = lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB";
  const date = cairoDateLabel(start, locale, { weekday: "long", month: "long", day: "numeric" });
  const sep = lang === "ar" ? "، " : ", ";
  return `${date}${sep}${cairoTimeLabel(start, locale)} – ${cairoTimeLabel(end, locale)}`;
}
