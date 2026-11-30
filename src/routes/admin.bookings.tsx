import { createFileRoute } from "@tanstack/react-router";
import { ADMIN_PROBLEM_BOOKING_KINDS, type AdminProblemBookingKind } from "@/lib/db/admin-wallet-ops-queries";
import { AdminBookingsRoute } from "@/pages/admin.bookings";

export const Route = createFileRoute("/admin/bookings")({
  component: AdminBookingsRoute,
  validateSearch: (
    search: Record<string, unknown>,
  ): { status?: string; statuses?: string; booking?: string; filter?: string } => ({
    ...(typeof search.booking === "string" ? { booking: search.booking } : {}),
    ...(search.filter === "lifecycle_attention" ||
    ADMIN_PROBLEM_BOOKING_KINDS.includes(search.filter as AdminProblemBookingKind)
      ? { filter: search.filter as string }
      : {}),
    ...(typeof search.status === "string" ? { status: search.status } : {}),
    ...(search.statuses === "disputed,no_show" ? { statuses: search.statuses } : {}),
  }),
});
