import { createFileRoute } from "@tanstack/react-router";
import { AdminBookings } from "@/pages/admin.bookings";
import {
  isAdminBookingDay,
  isAdminBookingDayField,
  type AdminBookingDay,
  type AdminBookingDayField,
} from "@/lib/admin/adminDayRange";

export const Route = createFileRoute("/preview/admin/bookings")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { status?: string; booking?: string; day?: AdminBookingDay; dayField?: AdminBookingDayField } => ({
    ...(typeof search.booking === "string" ? { booking: search.booking } : {}),
    ...(isAdminBookingDay(search.day) ? { day: search.day } : {}),
    ...(isAdminBookingDayField(search.dayField) ? { dayField: search.dayField } : {}),
    ...(typeof search.status === "string" ? { status: search.status } : {}),
  }),
  component: PreviewAdminBookings,
});

function PreviewAdminBookings() {
  const search = Route.useSearch();
  return <AdminBookings search={search} />;
}
