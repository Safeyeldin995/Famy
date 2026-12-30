import type { BookingCancellationRow } from "@/lib/db/cancellation-queries";
import { refundedToWallet, transferAwaitingConfirmation } from "@/lib/payments/refundOwed";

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
  lines.push(
    fee > 0
      ? input.t("onlineWeb.cancelled.fee", { amount: input.formatAmount(fee) })
      : input.t("onlineWeb.cancelled.noFee"),
  );
  if (!input.isProviderView && input.payment) {
    const metadata =
      input.payment.metadata && typeof input.payment.metadata === "object"
        ? (input.payment.metadata as Record<string, unknown>)
        : null;
    const payLike = {
      paymentStatus: input.payment.status,
      methodType: input.payment.payment_method_type,
      metadata,
      bookingStatus: input.bookingStatus,
      proofPath: input.payment.proof_path ?? null,
    };
    if (refundedToWallet(payLike)) {
      lines.push(input.t("payment.refundedToWallet"));
    } else if (transferAwaitingConfirmation(payLike)) {
      lines.push(input.t("payment.cancelledTransferUnderReview"));
    }
  }
  return { title, lines };
}