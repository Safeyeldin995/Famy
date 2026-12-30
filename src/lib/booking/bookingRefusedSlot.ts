export type BookingWhenSlot = { start: Date; end: Date; label?: string; available?: boolean };

/** Slot the server or a clash check refused until the schedule reload succeeds. */
export function rememberRefusedBookingSlot(
  refused: readonly BookingWhenSlot[],
  slot: BookingWhenSlot,
): BookingWhenSlot[] {
  if (refused.some((row) => +row.start === +slot.start)) return [...refused];
  return [...refused, slot];
}

export function clearRefusedBookingSlots(): BookingWhenSlot[] {
  return [];
}

export function isRefusedBookingSlot(refused: readonly BookingWhenSlot[], start: Date): boolean {
  return refused.some((row) => +row.start === +start);
}

/** Times the customer may still pick (excludes refused until reload). */
export function bookableBookingSlots<T extends { start: Date }>(
  slots: readonly T[],
  refused: readonly BookingWhenSlot[],
): T[] {
  return slots.filter((slot) => !isRefusedBookingSlot(refused, slot.start));
}

/** Merge refused rows into the display list so they stay crossed out while a reload is pending or failed. */
export function displayBookingWhenSlots<T extends BookingWhenSlot>(
  display: readonly T[],
  refused: readonly BookingWhenSlot[],
): T[] {
  const rows = [...display];
  for (const slot of refused) {
    if (!rows.some((row) => +row.start === +slot.start)) {
      rows.push({ ...slot, available: false } as T);
    }
  }
  return rows;
}
