import { slotLookupCalendar } from "../../components/famio/customerDates";

export type BookingWhenSlot = { start: Date; end: Date; label?: string; available?: boolean };

export type RefusedBookingSlot = BookingWhenSlot & { refusedAt: number };

/** Record a refusal at `refusedAt` (defaults to now). Cleared when `slotsDataUpdatedAt` moves past it. */
export function rememberRefusedBookingSlot(
  refused: readonly RefusedBookingSlot[],
  slot: BookingWhenSlot,
  refusedAt = Date.now(),
): RefusedBookingSlot[] {
  const rest = refused.filter((row) => +row.start !== +slot.start);
  return [...rest, { ...slot, refusedAt }];
}

/** Refusals still in force for the schedule list currently on screen. */
export function refusedSlotsStillActive(
  refused: readonly RefusedBookingSlot[],
  slotsDataUpdatedAt: number,
): RefusedBookingSlot[] {
  return refused.filter((row) => slotsDataUpdatedAt <= row.refusedAt);
}

export function isRefusedBookingSlot(
  refused: readonly RefusedBookingSlot[],
  start: Date,
  slotsDataUpdatedAt: number,
): boolean {
  return refusedSlotsStillActive(refused, slotsDataUpdatedAt).some((row) => +row.start === +start);
}

/** Times the customer may still pick (excludes still-active refusals). */
export function bookableBookingSlots<T extends { start: Date }>(
  slots: readonly T[],
  refused: readonly RefusedBookingSlot[],
  slotsDataUpdatedAt: number,
): T[] {
  const active = refusedSlotsStillActive(refused, slotsDataUpdatedAt);
  return slots.filter((slot) => !active.some((row) => +row.start === +slot.start));
}

function refusedOnChosenDay(
  slot: RefusedBookingSlot,
  chosenDay: Date,
  cairoWallSlots: boolean,
): boolean {
  const dayKey = slotLookupCalendar(chosenDay, cairoWallSlots).dateStr;
  const slotKey = slotLookupCalendar(slot.start, cairoWallSlots).dateStr;
  return dayKey === slotKey;
}

/** Merge active refusals on the chosen booking day into the display list, sorted by start time. */
export function displayBookingWhenSlots<T extends BookingWhenSlot>(
  display: readonly T[],
  refused: readonly RefusedBookingSlot[],
  slotsDataUpdatedAt: number,
  chosenDay: Date,
  cairoWallSlots: boolean,
): T[] {
  const active = refusedSlotsStillActive(refused, slotsDataUpdatedAt).filter((slot) =>
    refusedOnChosenDay(slot, chosenDay, cairoWallSlots),
  );
  const rows = [...display];
  for (const slot of active) {
    if (!rows.some((row) => +row.start === +slot.start)) {
      rows.push({ ...slot, available: false } as unknown as T);
    }
  }
  return rows.sort((a, b) => +a.start - +b.start);
}
