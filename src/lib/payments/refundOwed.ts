/**
 * Money is already with Famy (card captured, or an InstaPay receipt uploaded) but the
 * booking will not happen: it must go back to the customer, minus any cancellation fee.
 * Same rule as the database function admin_record_payment_refund. Shared by the admin
 * page, website and app.
 */
export const CLOSED_WITHOUT_SERVICE = new Set(["cancelled", "no_show"]);

type PaymentLike = {
  paymentStatus?: string | null;
  methodType?: string | null;
  proofPath?: string | null;
  metadata?: Record<string, unknown> | null;
  refundSettledViaWallet?: boolean;
  walletRefundSettled?: boolean;
};

/** The customer has already paid Famy (so a fee can be deducted and the rest refunded). */
export function moneyHeld(p: PaymentLike): boolean {
  const type = p.methodType ?? "";
  if (p.paymentStatus === "captured") return type === "online" || type === "manual_transfer";
  return p.paymentStatus === "pending_review" && type === "manual_transfer" && !!p.proofPath;
}

function settledViaWallet(p: PaymentLike): boolean {
  const meta = p.metadata as
    | {
        refund_settled_via_wallet?: boolean;
        wallet_refund_settled?: boolean | string;
        refund?: { channel?: string } | null;
      }
    | undefined
    | null;
  // Provider cancellations and admin wallet refunds record the refund as
  // metadata.refund = { channel: "customer_wallet", ... } with status "refunded".
  const refundToWallet = p.paymentStatus === "refunded" && meta?.refund?.channel === "customer_wallet";
  return (
    refundToWallet ||
    p.refundSettledViaWallet === true ||
    p.walletRefundSettled === true ||
    meta?.refund_settled_via_wallet === true ||
    meta?.wallet_refund_settled === true ||
    meta?.wallet_refund_settled === "true"
  );
}

/** The booking closed without service and Famy already put the refund in the customer's wallet. */
export function refundedToWallet(p: PaymentLike & { bookingStatus?: string | null }): boolean {
  return CLOSED_WITHOUT_SERVICE.has(p.bookingStatus ?? "") && settledViaWallet(p);
}

function refundAmountFromMetadata(metadata: Record<string, unknown> | null | undefined): number | null {
  if (!metadata) return null;
  const refund = metadata.refund;
  if (refund && typeof refund === "object" && refund !== null && "amount_refunded" in refund) {
    const n = Number((refund as { amount_refunded?: unknown }).amount_refunded);
    if (Number.isFinite(n) && n > 0) return n;
  }
  for (const key of ["wallet_refunded_total", "wallet_refund_portion"] as const) {
    if (key in metadata) {
      const n = Number(metadata[key]);
      if (Number.isFinite(n) && n > 0) return n;
    }
  }
  return null;
}

/** Amount returned to the customer's wallet after cancellation, when Famy recorded it. */
export function walletRefundAmount(
  p: PaymentLike & { bookingStatus?: string | null },
): number | null {
  if (!refundedToWallet(p)) return null;
  return refundAmountFromMetadata(p.metadata ?? null);
}

/**
 * Money Famy has CONFIRMED receiving: a captured card or transfer. An uploaded InstaPay
 * receipt that nobody confirmed yet is not confirmed money, so it is never refunded
 * (policy: never refund money Famy has not confirmed receiving). moneyHeld() above stays
 * as the customer's "I paid" signal on open bookings (receipt sent counts as paid there).
 */
export function moneyConfirmed(p: PaymentLike): boolean {
  const type = p.methodType ?? "";
  return p.paymentStatus === "captured" && (type === "online" || type === "manual_transfer");
}

/** A cancelled / no-show booking with an InstaPay receipt Famy has not confirmed yet. */
export function transferAwaitingConfirmation(p: PaymentLike & { bookingStatus?: string | null }): boolean {
  return (
    CLOSED_WITHOUT_SERVICE.has(p.bookingStatus ?? "") &&
    p.paymentStatus === "pending_review" &&
    p.methodType === "manual_transfer" &&
    !!p.proofPath
  );
}

export function refundOwed(p: PaymentLike & { bookingStatus?: string | null }): boolean {
  if (settledViaWallet(p)) return false;
  if (p.paymentStatus === "refunded" || p.paymentStatus === "partially_refunded") return false;
  return CLOSED_WITHOUT_SERVICE.has(p.bookingStatus ?? "") && moneyConfirmed(p);
}