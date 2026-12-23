import { createFileRoute } from "@tanstack/react-router";
import { AdminBookingsRoute } from "@/pages/admin.bookings";
import { isAdminBookingDay, isAdminBookingDayField } from "@/lib/admin/adminBookingDay";
import {
  isAdminBookingQueueFilter,
  type AdminBookingsSearch,
} from "@/lib/admin/adminBookingsSearch";

export const Route = createFileRoute("/admin/bookings")({
  component: AdminBookingsRoute,
  validateSearch: (search: Record<string, unknown>): AdminBookingsSearch => ({
    ...(typeof search.booking === "string" ? { booking: search.booking } : {}),
    ...(isAdminBookingDay(search.day) ? { day: search.day } : {}),
    ...(isAdminBookingDayField(search.dayField) ? { dayField: search.dayField } : {}),
    ...(isAdminBookingQueueFilter(search.filter) ? { filter: search.filter } : {}),
    ...(typeof search.status === "string" ? { status: search.status } : {}),
    ...(search.statuses === "disputed,no_show" ? { statuses: search.statuses } : {}),
    ...(typeof search.category === "string" ? { category: search.category } : {}),
  }),
});
