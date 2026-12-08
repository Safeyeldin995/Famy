import { colors } from "../theme";

export type StatusChipTone = "pending" | "confirmed" | "cancelled" | "paymentDue";

const TONE_STYLE: Record<StatusChipTone, { backgroundColor: string; color: string }> = {
  pending: { backgroundColor: colors.chipPendingBg, color: colors.chipPendingFg },
  confirmed: { backgroundColor: colors.chipConfirmedBg, color: colors.chipConfirmedFg },
  cancelled: { backgroundColor: colors.chipCancelledBg, color: colors.chipCancelledFg },
  paymentDue: { backgroundColor: colors.chipPaymentDueBg, color: colors.chipPaymentDueFg },
};

export function statusChipToneForBooking(status: string): StatusChipTone {
  if (status === "cancelled" || status === "no_show") return "cancelled";
  if (["pending_payment", "awaiting_payment", "payment_failed", "fee_due"].includes(status)) {
    return "paymentDue";
  }
  if (["pending", "completion_requested", "disputed"].includes(status)) return "pending";
  if (
    ["confirmed", "on_the_way", "arrived", "arrival_confirmed", "in_progress", "upcoming", "completed"].includes(
      status,
    )
  ) {
    return "confirmed";
  }
  return "cancelled";
}

/** Single status chip palette used in bookings list, detail, and provider surfaces. */
export function statusChipStyle(status: string) {
  return TONE_STYLE[statusChipToneForBooking(status)];
}

/** @deprecated Use `statusChipStyle` — kept for list parity tests during migration. */
export function bookingStatusStyle(status: string) {
  return statusChipStyle(status);
}