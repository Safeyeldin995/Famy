import {
  ADMIN_PROBLEM_BOOKING_KINDS,
  type AdminProblemBookingKind,
} from "@/lib/admin/problemBookingKinds";
import type { AdminBookingDay, AdminBookingDayField } from "@/lib/admin/adminBookingDay";

/** The bookings list filters, all kept in the URL so links and the sidebar can set them. */
export type AdminBookingsSearch = {
  status?: string;
  statuses?: string;
  booking?: string;
  filter?: string;
  day?: AdminBookingDay;
  dayField?: AdminBookingDayField;
  category?: string;
};

/** Work queues that are not booking statuses; they travel as ?filter=. */
export function isAdminBookingQueueFilter(value: unknown): value is string {
  return (
    value === "lifecycle_attention" ||
    value === "elder_visit_needs_doctor" ||
    ADMIN_PROBLEM_BOOKING_KINDS.includes(value as AdminProblemBookingKind)
  );
}

/** The one status/queue value the page filters by, read from the URL. */
export function bookingStatusFromSearch(search: AdminBookingsSearch): string {
  if (search.filter) return search.filter;
  if (search.statuses) return "problems";
  return search.status ?? "";
}

/** The URL fields for a status/queue value; the other two status fields are cleared. */
export function searchForBookingStatus(
  status: string,
): Pick<AdminBookingsSearch, "status" | "statuses" | "filter"> {
  if (!status) return { status: undefined, statuses: undefined, filter: undefined };
  if (status === "problems")
    return { status: undefined, statuses: "disputed,no_show", filter: undefined };
  if (isAdminBookingQueueFilter(status))
    return { status: undefined, statuses: undefined, filter: status };
  return { status, statuses: undefined, filter: undefined };
}
