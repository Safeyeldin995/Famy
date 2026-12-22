import { useTranslation } from "react-i18next";
import { transferAwaitingConfirmation } from "@/lib/payments/refundOwed";
import { useBookingPayment } from "@/lib/db/payment-queries";
import { refundedToWallet } from "@/lib/payments/refundOwed";

/** The payment fields the notice needs (the customer's payments row). */
type PaymentForNotice = { status?: string | null; metadata?: unknown } | null | undefined;

/** True when the closed booking's amount already went back to the customer's wallet. */
export function closedBookingRefundedToWallet(
  payment: PaymentForNotice,
  bookingStatus: string | undefined,
): boolean {
  if (!payment) return false;
  const metadata =
    payment.metadata && typeof payment.metadata === "object"
      ? (payment.metadata as Record<string, unknown>)
      : null;
  return refundedToWallet({ paymentStatus: payment.status, metadata, bookingStatus });
}

/**
 * Closed booking page (no payment actions there): say when Famy already returned the
 * amount to the wallet. The test id sits on a plain element: the shared Card drops it.
 */
export function ClosedBookingWalletRefund({
  bookingId,
  bookingStatus,
}: {
  bookingId: string;
  bookingStatus?: string;
}) {
  const { t } = useTranslation();
  const q = useBookingPayment(bookingId, { includeRefunded: true });
  const payment = q.data as PaymentForNotice;
  const row = payment as { status?: string; payment_method_type?: string; proof_path?: string | null } | null;
  // A receipt Famy has not confirmed yet: no refund is promised as done (policy: never
  // refund unconfirmed money); the customer is told it is being checked.
  if (
    transferAwaitingConfirmation({
      paymentStatus: row?.status,
      methodType: row?.payment_method_type,
      proofPath: row?.proof_path,
      bookingStatus,
    })
  ) {
    return (
      <div
        data-testid="closed-booking-transfer-unconfirmed"
        role="status"
        className="mt-4 rounded-[1.75rem] border border-border/50 bg-surface-elevated p-4 shadow-sm"
      >
        <p className="text-sm font-bold text-foreground">{t("payment.cancelledTransferUnderReview")}</p>
      </div>
    );
  }
  if (!closedBookingRefundedToWallet(payment, bookingStatus)) return null;
  return (
    <div
      data-testid="closed-booking-wallet-refund"
      role="status"
      className="mt-4 rounded-[1.75rem] border border-border/50 bg-surface-elevated p-4 shadow-sm"
    >
      <p className="text-sm font-bold text-foreground">{t("payment.refundedToWallet")}</p>
    </div>
  );
}
