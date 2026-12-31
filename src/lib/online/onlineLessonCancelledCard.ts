import type { BookingCancellationRow } from "@/lib/db/cancellation-queries";
import {
  moneyConfirmed,
  moneyHeld,
  refundedToWallet,
  transferAwaitingConfirmation,
  walletRefundAmount,
} from "@/lib/payments/refundOwed";
import { walletRefundOnCustomerCancel } from "@/lib/customerWallet/cancellationPolicy";

export type OnlineLessonCancelledCard = {
  title: string;
  lines: string[];
  detailsMissing?: boolean;
};

export function onlineLessonCancelledCard(
  input: {
    cancellation: BookingCancellationRow | null | undefined;
    cancellationLoading: boolean;
    cancellationFailed: boolean;
    isProviderView: boolean;
    payment:
      | {
          status?: string | null;
          payment_method_type?: string | null;
          metadata?: unknown;
          proof_path?: string | null;
        }
      | null
      | undefined;
    bookingStatus: string;
    bookingTotal?: number;
    formatAmount: (n: number) => string;
    t: (key: string, params?: Record<string, unknown>) => string;
  },
): OnlineLessonCancelledCard | null {
  if (input.bookingStatus !== "cancelled") return null;
  const cancellation = input.cancellation;
  const wasRequest = cancellation?.previous_status === "pending";
  const title = wasRequest
    ? input.t("onlineWeb.cancelled.requestTitle")
    : input.t("onlineWeb.cancelled.lessonTitle");
  const lines: string[] = [];
  if (input.cancellationLoading) {
    return { title, lines: [input.t("common.loading")] };
  }
  if (input.cancellationFailed || !cancellation) {
    return {
      title,
      lines: [input.t("onlineWeb.lessonDetail.cancelledDetailsLoadError")],
      detailsMissing: true,
    };
  }
  const byCustomer = cancellation.cancelled_by_role === "customer";
  const who = byCustomer
    ? input.isProviderView
      ? input.t("onlineWeb.cancelled.byStudent")
      : input.t("onlineWeb.cancelled.byYou")
    : cancellation.cancelled_by_role === "provider"
      ? input.isProviderView
        ? input.t("onlineWeb.cancelled.byYou")
        : input.t("onlineWeb.cancelled.byTutor")
      : cancellation.cancelled_by_role === "admin"
        ? input.t("onlineWeb.cancelled.byAdmin")
        : input.t("onlineWeb.cancelled.bySystem");
  lines.push(who);
  const fee = Number((cancellation as { cancellation_fee?: number | string | null }).cancellation_fee ?? 0);
  const metadata =
    input.payment?.metadata && typeof input.payment.metadata === "object"
      ? (input.payment.metadata as Record<string, unknown>)
      : null;
  const payLike = input.payment
    ? {
        paymentStatus: input.payment.status,
        methodType: input.payment.payment_method_type,
        metadata,
        bookingStatus: input.bookingStatus,
        proofPath: input.payment.proof_path ?? null,
      }
    : null;
  const customerPaid =
    !!payLike && (moneyConfirmed(payLike) || moneyHeld(payLike) || refundedToWallet(payLike));

  if (fee > 0) {
    lines.push(input.t("onlineWeb.cancelled.fee", { amount: input.formatAmount(fee) }));
  } else if (!customerPaid) {
    lines.push(input.t("onlineWeb.cancelled.noFee"));
  }

  if (!input.isProviderView && payLike) {
    if (transferAwaitingConfirmation(payLike)) {
      lines.push(input.t("payment.cancelledTransferUnderReview"));
    } else if (customerPaid && refundedToWallet(payLike)) {
      const total = Math.max(Number(input.bookingTotal ?? 0), 0);
      const refund =
        walletRefundAmount(payLike) ??
        (total > 0 ? walletRefundOnCustomerCancel(total, fee) : null);
      if (refund != null && refund > 0) {
        lines.push(
          input.t("onlineWeb.cancelled.refundedToWallet", {
            amount: input.formatAmount(refund),
          }),
        );
      }
    }
  }
  return { title, lines };
}