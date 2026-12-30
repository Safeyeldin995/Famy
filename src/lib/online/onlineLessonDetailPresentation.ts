import { chatPhaseForStatus } from "@/lib/db/messaging";
import { canPayBookingNow } from "@/lib/booking/canPayNow";
import {
  paymentCapturedForJoin,
  onlineLessonReportWindow,
  sessionJoinWindow,
} from "@/lib/livekit/sessionAccess";
import {
  type OnlineLessonDetailGuidance,
  onlineLessonPaymobReturnState,
} from "./onlineLessonDetailUx";
import { respondWithinLabel } from "@/lib/booking/pending-expiry";
import type { BookingExpirySettings } from "@/lib/booking/pending-expiry";
import { onlineLessonJourneyIndexFromBooking } from "./onlineLessonProgress";

export type OnlineLessonViewer = "customer" | "provider";

export type OnlineLessonMainAction = "pay" | "join" | "accept";

export function onlineLessonDetailHeadlineKey(input: {
  status: string;
  viewer: OnlineLessonViewer;
  paymentCaptured: boolean;
  paidHeld: boolean;
  journeyIndex: number;
}): string {
  const { status, viewer, paymentCaptured, paidHeld, journeyIndex } = input;
  if (status === "cancelled") {
    return viewer === "provider"
      ? "onlineWeb.lessonDetail.headline.cancelledProvider"
      : "onlineWeb.lessonDetail.headline.cancelledCustomer";
  }
  if (status === "completed" || journeyIndex >= 5) {
    return "onlineWeb.lessonDetail.headline.completed";
  }
  if (viewer === "provider" && status === "pending") {
    return "onlineWeb.lessonDetail.headline.providerPending";
  }
  if (viewer === "provider" && status === "confirmed" && !paymentCaptured) {
    return "onlineWeb.lessonDetail.headline.providerAwaitingPayment";
  }
  if (status === "pending") {
    return "onlineWeb.lessonDetail.headline.awaitingTeacher";
  }
  if (status === "confirmed" && !paidHeld && !paymentCaptured) {
    return "onlineWeb.lessonDetail.headline.payNow";
  }
  if (paidHeld && !paymentCaptured) {
    return "onlineWeb.lessonDetail.headline.paymentReview";
  }
  if (journeyIndex >= 3 && paymentCaptured) {
    return "onlineWeb.lessonDetail.headline.ready";
  }
  if (paymentCaptured) {
    return "onlineWeb.lessonDetail.headline.paid";
  }
  return `status.${status}` as string;
}

export function onlineLessonDetailNextLine(input: {
  status: string;
  viewer: OnlineLessonViewer;
  createdAt: string;
  startAt: Date;
  endAt: Date;
  paymentCaptured: boolean;
  paidHeld: boolean;
  confirmedAt: string | null;
  expirySettings?: BookingExpirySettings;
  guidance: OnlineLessonDetailGuidance | null;
  locale: string;
  now?: number;
  t: (key: string, params?: Record<string, unknown>) => string;
}): string | null {
  const now = input.now ?? Date.now();
  if (input.status === "pending" && input.viewer === "customer") {
    return respondWithinLabel(
      input.createdAt,
      input.startAt.toISOString(),
      input.t,
      input.expirySettings,
      new Date(now),
    );
  }
  if (input.guidance) {
    return input.t(input.guidance.messageKey, input.guidance.messageParams);
  }
  return null;
}

export function onlineLessonChatAvailable(status: string): boolean {
  return chatPhaseForStatus(status) !== "unavailable";
}

export function onlineLessonIssueReportAvailable(
  startAt: string,
  endAt: string,
  now?: number,
): boolean {
  return onlineLessonReportWindow(new Date(startAt), new Date(endAt), new Date(now ?? Date.now()))
    .open;
}

export function onlineLessonMainAction(input: {
  viewer: OnlineLessonViewer;
  status: string;
  paymentCaptured: boolean;
  paidHeld: boolean;
  paymobReturn: boolean;
  paymobFailed: boolean | undefined;
  paymentLoading: boolean;
  paymobPolling: boolean;
  startAt: Date;
  endAt: Date;
  now?: number;
}): OnlineLessonMainAction | null {
  const now = input.now ?? Date.now();
  const paymobState = onlineLessonPaymobReturnState({
    paymobReturn: input.paymobReturn,
    paymobSuccess: input.paymobFailed === true ? false : undefined,
    status: input.status,
    paymentCaptured: input.paymentCaptured,
    paymentLoading: input.paymentLoading,
    polling: input.paymobPolling,
  });
  if (paymobState === "checking") return null;

  if (input.viewer === "provider" && input.status === "pending") {
    return "accept";
  }

  if (input.viewer !== "customer") return null;

  const canPay =
    canPayBookingNow({ status: input.status, serviceMode: "online" }) &&
    !input.paidHeld &&
    !input.paymentCaptured;

  if (canPay && input.status === "confirmed") {
    return "pay";
  }

  const captured = input.paymentCaptured;
  const join = sessionJoinWindow(input.startAt, input.endAt, new Date(now));
  if (captured && join.open && input.status !== "cancelled" && input.status !== "completed") {
    return "join";
  }

  return null;
}

export function onlineLessonCancelHintKey(input: { pending: boolean; fee: number | null }): string {
  if (input.pending) {
    return input.fee != null && input.fee > 0
      ? "onlineWeb.lessonDetail.cancelHint.requestFeeAfterAccept"
      : "onlineWeb.lessonDetail.cancelHint.requestFree";
  }
  if (input.fee != null && input.fee > 0) {
    return "onlineWeb.lessonDetail.cancelHint.lessonFee";
  }
  return "onlineWeb.lessonDetail.cancelHint.lessonFree";
}

export function onlineLessonJourneyForBooking(input: {
  status: string;
  paymentCaptured: boolean;
  startAt: string;
  endAt: string;
  now?: number;
}): number {
  return onlineLessonJourneyIndexFromBooking(input);
}

/** Used in tests: exactly one visible primary CTA, or none. */
export function onlineLessonPrimaryActionCount(
  action: OnlineLessonMainAction | null,
  extras?: { showDisabledJoin?: boolean },
): number {
  if (extras?.showDisabledJoin) return 0;
  return action ? 1 : 0;
}

export function paymentCapturedFromRow(
  payment: { status?: string | null; payment_method_type?: string | null } | null | undefined,
): boolean {
  return paymentCapturedForJoin(payment);
}
