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
import {
  pendingResponseDeadline,
  type BookingExpirySettings,
} from "@/lib/booking/pending-expiry";
import { formatDate, formatTime } from "@/lib/format";
import { ONLINE_WEB_TIME_ZONE } from "@/lib/online/onlineWebCairoTime";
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
  hasReview?: boolean;
  /** Tutor-only: a completed lesson still needs a written report. */
  providerReportPending?: boolean;
  now?: number;
  t: (key: string, params?: Record<string, unknown>) => string;
}): string | null {
  const now = input.now ?? Date.now();
  if (input.status === "cancelled") return null;
  if (input.status === "completed" && input.viewer === "provider") {
    if (input.providerReportPending) {
      return input.t("lessonReport.write.title");
    }
    return null;
  }
  if (input.status === "pending") {
    const deadline = pendingResponseDeadline(
      input.createdAt,
      input.startAt.toISOString(),
      input.expirySettings,
    );
    const locale = input.locale;
    const dateLabel = formatDate(
      deadline,
      { weekday: "short", day: "numeric", month: "short" },
      locale,
      ONLINE_WEB_TIME_ZONE,
    );
    const timeLabel = formatTime(deadline, locale, ONLINE_WEB_TIME_ZONE);
    const when = `${dateLabel} ${timeLabel}`;
    if (input.viewer === "customer") {
      return input.t("onlineWeb.lessonDetail.teacherRespondsBy", { time: when });
    }
    if (input.viewer === "provider") {
      return input.t("onlineWeb.lessonDetail.respondBy", { time: when });
    }
  }
  if (input.guidance?.messageKey === "onlineLesson.journey.next.done") {
    if (input.viewer === "provider") return null;
    if (input.hasReview) return null;
  }
  if (input.guidance?.messageKey === "onlineLesson.journey.next.ready") {
    const endLabel = formatTime(input.endAt, input.locale, ONLINE_WEB_TIME_ZONE);
    return input.t("onlineWeb.lessonDetail.lessonEndsAt", { time: endLabel });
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
  joinAuthOk?: boolean;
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

  const canPay =
    input.viewer === "customer" &&
    canPayBookingNow({ status: input.status, serviceMode: "online" }) &&
    !input.paidHeld &&
    !input.paymentCaptured;

  if (canPay && input.status === "confirmed") {
    return "pay";
  }

  const captured = input.paymentCaptured;
  const join = sessionJoinWindow(input.startAt, input.endAt, new Date(now));
  if (
    captured &&
    join.open &&
    input.joinAuthOk !== false &&
    input.status !== "cancelled" &&
    input.status !== "completed"
  ) {
    return "join";
  }

  return null;
}

export function onlineLessonCancelHintKey(input: {
  pending: boolean;
  fee: number | null;
  feeReady: boolean;
}): string | null {
  if (!input.feeReady) return null;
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

export function onlineLessonCancelActionVisible(input: {
  viewer: OnlineLessonViewer;
  status: string;
}): boolean {
  if (input.viewer === "customer") {
    return ["pending", "confirmed"].includes(input.status);
  }
  return input.viewer === "provider" && input.status === "confirmed";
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
