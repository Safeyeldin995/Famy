import { createFileRoute } from "@tanstack/react-router";
import { ADMIN_PROBLEM_BOOKING_KINDS, type AdminProblemBookingKind } from "@/lib/admin/problemBookingKinds";
import { AdminBookingsRoute } from "@/pages/admin.bookings";
import {
  isAdminBookingDay,
  isAdminBookingDayField,
  type AdminBookingDay,
  type AdminBookingDayField,
} from "@/lib/admin/adminBookingDay";

export const Route = createFileRoute("/admin/bookings")({
  component: AdminBookingsRoute,
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    status?: string;
    statuses?: string;
    booking?: string;
    filter?: string;
    day?: AdminBookingDay;
    dayField?: AdminBookingDayField;
  } => ({
    ...(typeof search.booking === "string" ? { booking: search.booking } : {}),
    ...(isAdminBookingDay(search.day) ? { day: search.day } : {}),
    ...(isAdminBookingDayField(search.dayField) ? { dayField: search.dayField } : {}),
    ...(search.filter === "lifecycle_attention" ||
    search.filter === "elder_visit_needs_doctor" ||
    ADMIN_PROBLEM_BOOKING_KINDS.includes(search.filter as AdminProblemBookingKind)
      ? { filter: search.filter as string }
      : {}),
    ...(typeof search.status === "string" ? { status: search.status } : {}),
    ...(search.statuses === "disputed,no_show" ? { statuses: search.statuses } : {}),
  }),
});
