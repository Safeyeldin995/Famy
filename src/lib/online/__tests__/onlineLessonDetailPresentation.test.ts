import { describe, expect, it } from "vitest";
import {
  onlineLessonCancelHintKey,
  onlineLessonChatAvailable,
  onlineLessonDetailHeadlineKey,
  onlineLessonDetailNextLine,
  onlineLessonMainAction,
  onlineLessonPrimaryActionCount,
} from "../onlineLessonDetailPresentation";

const start = new Date("2030-06-01T14:00:00.000Z");
const end = new Date("2030-06-01T15:00:00.000Z");

describe("onlineLessonDetailHeadlineKey", () => {
  it("uses the teacher-approval headline for a pending customer request", () => {
    expect(
      onlineLessonDetailHeadlineKey({
        status: "pending",
        viewer: "customer",
        paymentCaptured: false,
        paidHeld: false,
        journeyIndex: 0,
      }),
    ).toBe("onlineWeb.lessonDetail.headline.awaitingTeacher");
  });
});

describe("onlineLessonMainAction", () => {
  it("offers pay once when confirmed and unpaid", () => {
    expect(
      onlineLessonMainAction({
        viewer: "customer",
        status: "confirmed",
        paymentCaptured: false,
        paidHeld: false,
        paymobReturn: false,
        paymobFailed: undefined,
        paymentLoading: false,
        paymobPolling: false,
        startAt: start,
        endAt: end,
      }),
    ).toBe("pay");
  });

  it("offers join when payment is captured and the window is open", () => {
    const lessonStart = new Date(Date.now() + 5 * 60_000);
    const lessonEnd = new Date(lessonStart.getTime() + 60 * 60_000);
    expect(
      onlineLessonMainAction({
        viewer: "customer",
        status: "confirmed",
        paymentCaptured: true,
        paidHeld: true,
        paymobReturn: false,
        paymobFailed: undefined,
        paymentLoading: false,
        paymobPolling: false,
        startAt: lessonStart,
        endAt: lessonEnd,
        joinAuthOk: true,
      }),
    ).toBe("join");
  });

  it("offers join to the tutor when the session join is authorized", () => {
    const lessonStart = new Date(Date.now() + 5 * 60_000);
    const lessonEnd = new Date(lessonStart.getTime() + 60 * 60_000);
    expect(
      onlineLessonMainAction({
        viewer: "provider",
        status: "confirmed",
        paymentCaptured: true,
        paidHeld: true,
        paymobReturn: false,
        paymobFailed: undefined,
        paymentLoading: false,
        paymobPolling: false,
        startAt: lessonStart,
        endAt: lessonEnd,
        joinAuthOk: true,
      }),
    ).toBe("join");
  });

  it("shows accept for a provider on a pending request", () => {
    expect(
      onlineLessonMainAction({
        viewer: "provider",
        status: "pending",
        paymentCaptured: false,
        paidHeld: false,
        paymobReturn: false,
        paymobFailed: undefined,
        paymentLoading: false,
        paymobPolling: false,
        startAt: start,
        endAt: end,
      }),
    ).toBe("accept");
  });

  it("shows no primary action while Paymob is still being checked", () => {
    expect(
      onlineLessonMainAction({
        viewer: "customer",
        status: "confirmed",
        paymentCaptured: false,
        paidHeld: false,
        paymobReturn: true,
        paymobFailed: undefined,
        paymentLoading: false,
        paymobPolling: true,
        startAt: start,
        endAt: end,
      }),
    ).toBeNull();
  });
});

describe("onlineLessonPrimaryActionCount", () => {
  it("is zero or one depending on the resolved action", () => {
    expect(onlineLessonPrimaryActionCount(null)).toBe(0);
    expect(onlineLessonPrimaryActionCount("pay")).toBe(1);
    expect(onlineLessonPrimaryActionCount("join")).toBe(1);
    expect(onlineLessonPrimaryActionCount(null, { showDisabledJoin: true })).toBe(0);
  });
});

describe("online lesson quiet list helpers", () => {
  it("hides chat while the booking is still pending", () => {
    expect(onlineLessonChatAvailable("pending")).toBe(false);
    expect(onlineLessonChatAvailable("confirmed")).toBe(true);
  });
});

describe("onlineLessonDetailNextLine", () => {
  const t = (key: string) => key;

  it("nudges the tutor to write the report instead of the customer rating line", () => {
    expect(
      onlineLessonDetailNextLine({
        status: "completed",
        viewer: "provider",
        createdAt: "2030-01-01T10:00:00Z",
        startAt: start,
        endAt: end,
        paymentCaptured: true,
        paidHeld: true,
        confirmedAt: "2030-01-02T10:00:00Z",
        guidance: { messageKey: "onlineLesson.journey.next.done" },
        locale: "ar-EG",
        providerReportPending: true,
        t,
      }),
    ).toBe("lessonReport.write.title");
  });

  it("shows nothing to the tutor once the report exists", () => {
    expect(
      onlineLessonDetailNextLine({
        status: "completed",
        viewer: "provider",
        createdAt: "2030-01-01T10:00:00Z",
        startAt: start,
        endAt: end,
        paymentCaptured: true,
        paidHeld: true,
        confirmedAt: "2030-01-02T10:00:00Z",
        guidance: { messageKey: "onlineLesson.journey.next.done" },
        locale: "ar-EG",
        providerReportPending: false,
        t,
      }),
    ).toBeNull();
  });
});

describe("onlineLessonCancelHintKey", () => {
  it("treats a pending request as free unless a fee would apply after acceptance", () => {
    expect(onlineLessonCancelHintKey({ pending: true, fee: 0, feeReady: true })).toBe(
      "onlineWeb.lessonDetail.cancelHint.requestFree",
    );
    expect(onlineLessonCancelHintKey({ pending: true, fee: 80, feeReady: true })).toBe(
      "onlineWeb.lessonDetail.cancelHint.requestFeeAfterAccept",
    );
  });
});