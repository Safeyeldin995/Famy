import { onlineLessonJourneyIndex } from "./onlineLessonJourney";
import {
  onlineLessonPaymentDeadline,
  type OnlinePaymentDeadlineSettings,
} from "./onlineLessonPaymentDeadline";
import { sessionJoinWindow } from "@/lib/livekit/sessionAccess";

export type OnlineLessonDetailGuidance = {
  messageKey: string;
  messageParams?: Record<string, string>;
  showJoinDisabled?: boolean;
  joinOpensAt?: Date;
};

export function onlineLessonDetailGuidance(input: {
  status: string;
  /** Who reads the guidance: the tutor never sees the customer's "pay" or "waiting for the tutor" copy. */
  viewer?: "customer" | "provider";
  paymentCaptured: boolean;
  paidHeld: boolean;
  /** When the tutor accepted: `bookings.status_changed_at` while status is confirmed. */
  confirmedAt: string | null | undefined;
  /** From `booking_expiry_settings()`; defaults when not loaded yet. */
  deadlineSettings?: OnlinePaymentDeadlineSettings;
  /** Latest rejected transfer receipt (payments.reviewed_at): 2 hours to pay again. */
  receiptRejectedAt?: string | null;
  startAt: Date;
  endAt: Date;
  now?: number;
  locale: string;
}): OnlineLessonDetailGuidance | null {
  if (input.status === "cancelled") return null;
  const now = input.now ?? Date.now();
  const journey = onlineLessonJourneyIndex(
    input.status,
    input.paymentCaptured,
    now,
    input.startAt.toISOString(),
    input.endAt.toISOString(),
  );

  if (journey === 0) {
    return {
      messageKey:
        input.viewer === "provider"
          ? "onlineLesson.journey.next.providerRequested"
          : "onlineLesson.journey.next.requested",
    };
  }

  if (journey === 1 && input.viewer === "provider") {
    return { messageKey: "onlineLesson.journey.next.providerConfirmed" };
  }

  if (journey === 1 && input.confirmedAt) {
    const deadline = onlineLessonPaymentDeadline(
      input.confirmedAt,
      input.startAt.toISOString(),
      input.deadlineSettings,
      input.receiptRejectedAt,
    );
    const time = new Intl.DateTimeFormat(input.locale, {
      timeZone: "Africa/Cairo",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(deadline);
    return {
      messageKey: "onlineWeb.lessonDetail.payBy",
      messageParams: { time },
    };
  }

  if (journey === 1) {
    return { messageKey: "onlineLesson.journey.next.confirmed" };
  }

  const join = sessionJoinWindow(input.startAt, input.endAt, new Date(now));
  const opensLabel = new Intl.DateTimeFormat(input.locale, {
    timeZone: "Africa/Cairo",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(join.opensAt);

  if (
    (journey === 2 || journey === 3) &&
    input.paymentCaptured &&
    !join.open &&
    now < join.opensAt.getTime()
  ) {
    return {
      messageKey: "onlineWeb.lessonDetail.joinFrom",
      messageParams: { time: opensLabel },
      showJoinDisabled: true,
      joinOpensAt: join.opensAt,
    };
  }

  if (input.paidHeld && !input.paymentCaptured) {
    return { messageKey: "payment.awaitingReview" };
  }

  if (journey === 2) {
    return { messageKey: "onlineLesson.journey.next.paid" };
  }
  if (journey === 3) {
    return {
      messageKey: join.open
        ? "onlineLesson.journey.next.ready"
        : "onlineLesson.journey.next.startingSoon",
    };
  }
  if (journey === 4) {
    return { messageKey: "onlineLesson.journey.next.inLesson" };
  }
  if (journey === 5) {
    return { messageKey: "onlineLesson.journey.next.done" };
  }

  return null;
}

export type OnlineLessonPaymobReturnState = "none" | "checking" | "failed";

/**
 * After a Paymob card redirect the webhook can land a few seconds later.
 * «checking» while the page still polls for the capture (pay panel hidden);
 * «failed» only when Paymob said `success=false` or polling ended without capture.
 */
export function onlineLessonPaymobReturnState(input: {
  paymobReturn: boolean;
  /** Paymob's `success` query param on the return URL, when present. */
  paymobSuccess: boolean | undefined;
  status: string;
  paymentCaptured: boolean;
  paymentLoading: boolean;
  polling: boolean;
}): OnlineLessonPaymobReturnState {
  if (!input.paymobReturn || input.paymentCaptured || input.status !== "confirmed") return "none";
  if (input.paymentLoading) return "checking";
  if (input.paymobSuccess === false) return "failed";
  return input.polling ? "checking" : "failed";
}

/**
 * Copy for a tutor cancelling a lesson. cancel_booking records no fee for the provider and
 * refunds what the customer paid; before payment nothing was charged, so no refund is promised.
 */
export function providerCancelCopyKeys(customerPaid: boolean): { body: string; done: string } {
  return customerPaid
    ? { body: "onlineWeb.cancel.providerBody", done: "onlineWeb.cancel.providerDone" }
    : { body: "onlineWeb.cancel.providerBodyUnpaid", done: "onlineWeb.cancel.providerDoneUnpaid" };
}
