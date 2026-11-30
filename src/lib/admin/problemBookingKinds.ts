/** Home "problem" cards in the admin (admin_ops_problem_booking_ids kinds). Light module for route options. */
export type AdminProblemBookingKind = "stuck_pending" | "stuck_active" | "attendance_failed";
export const ADMIN_PROBLEM_BOOKING_KINDS: AdminProblemBookingKind[] = [
  "stuck_pending",
  "stuck_active",
  "attendance_failed",
];
