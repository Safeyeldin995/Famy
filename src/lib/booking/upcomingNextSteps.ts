import { cancellationHoursParams } from "@/lib/i18n/arabicHours";
import { walletCheckoutInfo } from "@/lib/payments/walletCheckoutInfo";

/**
 * #618: what the upcoming-booking page says about payment and cancelling,
 * from the real payment row and the cancellation policy of the booking's mode,
 * never fixed text. Card-paid bookings never read "nothing is charged yet".
 */
export type NextStepPayment = {
  status?: string | null;
  payment_method_type?: string | null;
  amount?: number | string | null;
  metadata?: unknown;
} | null;

export type NextStepPolicy = {
  fee_mode: "fixed" | "percent";
  fee_value: number;
  free_cancel_hours: number;
} | null;

export type TextLine = { key: string; params: Record<string, string | number> };

export function upcomingPaymentLine(
  payment: NextStepPayment,
  formatMoney: (amount: number) => string,
): TextLine | null {
  if (!payment) return null;
  const amount = Number(payment.amount ?? 0);
  const method = payment.payment_method_type ?? "";
  if (payment.status === "captured") {
    const wallet = walletCheckoutInfo(payment.metadata);
    if (wallet?.walletOnly) {
      return {
        key: "bookingDetail.paidFromWallet",
        params: { amount: formatMoney(wallet.walletSpent) },
      };
    }
    if (method === "online" && !wallet) {
      return { key: "bookingDetail.paidByCard", params: { amount: formatMoney(amount) } };
    }
    if (method === "cash") return { key: "bookingDetail.payCashAfter", params: {} };
    return { key: "bookingDetail.paidAmount", params: { amount: formatMoney(amount) } };
  }
  if (method === "cash") return { key: "bookingDetail.payCashAfter", params: {} };
  if (method === "manual_transfer" && payment.status === "pending_review") {
    return { key: "bookingDetail.transferInReview", params: {} };
  }
  return null;
}

/**
 * Headline under the booking title. A pending booking asks for the customer's action;
 * once the payment is captured (card, InstaPay or wallet-only) the booking is paid.
 */
export function upcomingHeadlineKey(
  status: string | null | undefined,
  payment: NextStepPayment,
): "customerDetail.pending" | "bookingDetail.allSetPaid" | "bookingDetail.allSet" {
  if (status === "pending") return "customerDetail.pending";
  const paid =
    payment?.status === "captured" || walletCheckoutInfo(payment?.metadata)?.walletOnly === true;
  return paid ? "bookingDetail.allSetPaid" : "bookingDetail.allSet";
}

export function upcomingPolicyLine(
  policy: NextStepPolicy,
  formatMoney: (amount: number) => string,
): TextLine | null {
  if (!policy) return null;
  if (policy.fee_value <= 0) return { key: "bookFlow.policyFree", params: {} };
  const fee =
    policy.fee_mode === "percent" ? `${policy.fee_value}%` : formatMoney(policy.fee_value);
  if (policy.free_cancel_hours <= 0) return { key: "bookFlow.policyFeeAlways", params: { fee } };
  return {
    key: "bookFlow.policyFreeUntil",
    params: { ...cancellationHoursParams(policy.free_cancel_hours), fee },
  };
}
