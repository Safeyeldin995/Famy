// Light module: the admin bookings route reads these in validateSearch, so they must not pull the date helpers.

/** Day switch on the admin bookings list (#767). Days are Cairo calendar days. */
export const ADMIN_BOOKING_DAYS = ["today", "tomorrow", "week"] as const;
export type AdminBookingDay = (typeof ADMIN_BOOKING_DAYS)[number];

/** Which booking time a day filter reads, so each home number opens its own list. */
export const ADMIN_BOOKING_DAY_FIELDS = ["start_at", "created_at", "status_changed_at"] as const;
export type AdminBookingDayField = (typeof ADMIN_BOOKING_DAY_FIELDS)[number];

export function isAdminBookingDay(value: unknown): value is AdminBookingDay {
  return ADMIN_BOOKING_DAYS.includes(value as AdminBookingDay);
}

export function isAdminBookingDayField(value: unknown): value is AdminBookingDayField {
  return ADMIN_BOOKING_DAY_FIELDS.includes(value as AdminBookingDayField);
}
