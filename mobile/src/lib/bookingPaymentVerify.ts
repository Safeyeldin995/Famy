import { bookingPaymentQueryStatuses } from "@shared/payments/bookingPaymentVisibility";
import { supabase } from "./supabase";

/** Confirms a payment row exists for this booking (after duplicate-insert errors). */
export async function bookingHasRecordedPayment(bookingId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from("payments")
    .select("id")
    .eq("booking_id", bookingId)
    .in("status", bookingPaymentQueryStatuses({ includeRefunded: false }))
    .limit(1);
  if (error) {
    console.error("[payment.insert] verify existing failed:", error);
    return false;
  }
  return (data?.length ?? 0) > 0;
}