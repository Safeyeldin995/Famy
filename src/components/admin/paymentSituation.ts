/**
 * Plain-language state of a payment for the admin payments page.
 *
 * A raw payment status alone is misleading: a cash payment on a cancelled booking
 * still reads "pending" in the database, but nothing is owed. This combines the
 * payment, its method, the booking status and the provider ledger into one
 * situation with a short label, an explanation and the one action (if any).
 */

export type PaymentSituation =
  | "review" // transfer receipt waiting for admin review (lesson completed)
  | "reviewAfterLesson" // receipt uploaded, but it can only be confirmed after the lesson (#788)
  | "awaitingProof" // transfer chosen, no receipt yet
  | "awaitingCard" // online card payment not completed
  | "cashAtVisit" // cash, booking still active: provider collects at the visit
  | "cashRecorded" // cash, completed, Famy's share is on the provider's account
  | "cashUnconfirmed" // cash, completed before the ledger, admin must confirm
  | "noPaymentDue" // booking cancelled / no-show before any payment
  | "transferToConfirm" // cancelled / no-show with an unconfirmed receipt: confirm it (then refund) or reject it
  | "refundDue" // money received but the booking was cancelled / no-show: send it back
  | "paid"
  | "rejected"
  | "failed"
  | "refunded"
  | "partiallyRefunded" // refunded after keeping the cancellation fee for the provider
  | "paymobNeedsAction" // Paymob capture shortfall, gateway refund flag, or unmapped order
  | "other";

export type PaymentSituationInput = {
  status?: string | null;
  payment_method_type?: string | null;
  method?: string | null;
  proof_path?: string | null;
  metadata?: Record<string, unknown> | null;
  booking?: { status?: string | null } | null;
};

import { CLOSED_WITHOUT_SERVICE, refundOwed, transferAwaitingConfirmation } from "@/lib/payments/refundOwed";
import { normalizedPaymentProof } from "@/lib/payments/paymentProof";

function methodType(p: PaymentSituationInput) {
  if (p.payment_method_type) return p.payment_method_type;
  if (p.method === "instapay") return "manual_transfer";
  if (p.method === "cash") return "cash";
  if (p.method === "paymob" || p.method === "card") return "online";
  return "";
}

/**
 * @param hasCashLedger whether the booking already has Famy's cash share on the
 *   provider ledger (cash_collected_platform_share).
 */
function paymobNeedsAdminReview(metadata?: Record<string, unknown> | null) {
  if (!metadata || typeof metadata !== "object") return false;
  if (metadata.paymob_resolved_at) return false;
  const shortfall = Number(metadata.capture_shortfall);
  if (Number.isFinite(shortfall) && shortfall > 0.005) return true;
  if (metadata.gateway_refund_recorded_at) return true;
  if (metadata.needs_admin_review === true) return true;
  if (metadata.unmapped_paymob_capture === true) return true;
  return false;
}

export function paymentSituation(
  p: PaymentSituationInput,
  hasCashLedger = false,
): PaymentSituation {
  const meta =
    typeof p.metadata === "object" && p.metadata !== null
      ? (p.metadata as Record<string, unknown>)
      : null;
  if (paymobNeedsAdminReview(meta)) return "paymobNeedsAction";

  const status = p.status ?? "";
  // Already refunded to the customer's wallet (customer cancel, online no-show):
  // never "refund due", or the customer would be paid twice (#518).
  const settledViaWallet =
    meta?.refund_settled_via_wallet === true ||
    meta?.refund_settled_via_wallet === "true" ||
    meta?.wallet_refund_settled === true ||
    meta?.wallet_refund_settled === "true";
  if (settledViaWallet && (status === "captured" || status === "partially_refunded")) {
    const fee = Number(meta?.cancellation_fee ?? 0);
    return status === "partially_refunded" || (Number.isFinite(fee) && fee > 0)
      ? "partiallyRefunded"
      : "refunded";
  }
  const booking = p.booking?.status ?? "";
  const type = methodType(p);
  const proofPath = normalizedPaymentProof(p.proof_path);
  const withProof = { ...p, proof_path: proofPath };

  const closed = CLOSED_WITHOUT_SERVICE.has(booking);
  if (
    transferAwaitingConfirmation({
      paymentStatus: status,
      methodType: type,
      proofPath,
      bookingStatus: booking,
    })
  )
    return "transferToConfirm";
  // Money already with Famy on a booking that will not happen: it goes back to the customer.
  if (
    refundOwed({
      paymentStatus: status,
      methodType: type,
      proofPath,
      bookingStatus: booking,
      metadata:
        typeof p.metadata === "object" && p.metadata !== null
          ? (p.metadata as Record<string, unknown>)
          : undefined,
    })
  )
    return "refundDue";
  if (status === "captured") return "paid";
  if (status === "refunded") return "refunded";
  if (status === "partially_refunded") return "partiallyRefunded";
  if (status === "rejected") return "rejected";
  if (status === "failed") return "failed";

  if (status === "pending" || status === "pending_review" || status === "authorized") {
    if (CLOSED_WITHOUT_SERVICE.has(booking)) return "noPaymentDue";
    if (type === "cash") {
      if (booking !== "completed") return "cashAtVisit";
      return hasCashLedger ? "cashRecorded" : "cashUnconfirmed";
    }
    if (type === "manual_transfer") {
      if (!withProof.proof_path) return "awaitingProof";
      // The server confirms a receipt only after the lesson is completed (#788).
      return booking === "completed" ? "review" : "reviewAfterLesson";
    }
    if (type === "online") return "awaitingCard";
  }
  return "other";
}

export type SituationTone = "action" | "waiting" | "done" | "closed" | "problem";

export function situationTone(s: PaymentSituation): SituationTone {
  switch (s) {
    case "review":
    case "cashUnconfirmed":
    case "refundDue":
    case "transferToConfirm":
    case "paymobNeedsAction":
      return "action";
    case "reviewAfterLesson":
    case "awaitingProof":
    case "awaitingCard":
    case "cashAtVisit":
      return "waiting";
    case "paid":
    case "cashRecorded":
    case "refunded":
    case "partiallyRefunded":
      return "done";
    case "noPaymentDue":
      return "closed";
    case "rejected":
    case "failed":
      return "problem";
    default:
      return "waiting";
  }
}

/** Needs an admin decision: sorted first and counted in the header. */
export function needsAdminAction(s: PaymentSituation) {
  return situationTone(s) === "action";
}
