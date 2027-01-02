import { describe, expect, it } from "vitest";
import { onlineLessonDetailGuidance, providerCancelCopyKeys } from "../onlineLessonDetailUx";

describe("onlineLessonDetailGuidance", () => {
  it("shows pay-by deadline for confirmed unpaid lessons", () => {
    const startAt = new Date("2030-06-01T14:00:00.000Z");
    const endAt = new Date("2030-06-01T15:00:00.000Z");
    const guidance = onlineLessonDetailGuidance({
      status: "confirmed",
      paymentCaptured: false,
      paidHeld: false,
      confirmedAt: "2030-06-01T10:00:00.000Z",
      startAt,
      endAt,
      now: new Date("2030-05-01T10:00:00.000Z").getTime(),
      locale: "en-GB",
    });
    expect(guidance?.messageKey).toBe("onlineWeb.lessonDetail.payBy");
    expect(guidance?.messageParams?.time).toBeTruthy();
  });

  it("shows done guidance for completed paid lessons", () => {
    const startAt = new Date("2030-06-01T14:00:00.000Z");
    const endAt = new Date("2030-06-01T15:00:00.000Z");
    const guidance = onlineLessonDetailGuidance({
      status: "completed",
      paymentCaptured: true,
      paidHeld: false,
      confirmedAt: "2030-06-01T10:00:00.000Z",
      startAt,
      endAt,
      now: new Date("2030-06-02T10:00:00.000Z").getTime(),
      locale: "en-GB",
    });
    expect(guidance?.messageKey).toBe("onlineLesson.journey.next.done");
    expect(guidance?.showJoinDisabled).toBeUndefined();
  });

  it("returns nothing for a cancelled lesson", () => {
    const startAt = new Date("2030-06-01T14:00:00.000Z");
    const endAt = new Date("2030-06-01T15:00:00.000Z");
    expect(
      onlineLessonDetailGuidance({
        status: "cancelled",
        paymentCaptured: true,
        paidHeld: false,
        confirmedAt: "2030-06-01T10:00:00.000Z",
        startAt,
        endAt,
        now: new Date("2030-06-01T13:50:00.000Z").getTime(),
        locale: "en-GB",
      }),
    ).toBeNull();
  });

  it("does not show join-from after a paid lesson ends", () => {
    const startAt = new Date("2030-06-01T14:00:00.000Z");
    const endAt = new Date("2030-06-01T15:00:00.000Z");
    const guidance = onlineLessonDetailGuidance({
      status: "confirmed",
      paymentCaptured: true,
      paidHeld: false,
      confirmedAt: "2030-06-01T10:00:00.000Z",
      startAt,
      endAt,
      now: new Date("2030-06-01T16:00:00.000Z").getTime(),
      locale: "en-GB",
    });
    expect(guidance?.messageKey).not.toBe("onlineWeb.lessonDetail.joinFrom");
    expect(guidance?.showJoinDisabled).toBeUndefined();
  });
});
describe("onlineLessonDetailGuidance for the tutor", () => {
  const base = {
    paymentCaptured: false,
    paidHeld: false,
    startAt: new Date(Date.now() + 86_400_000),
    endAt: new Date(Date.now() + 90_000_000),
    locale: "ar-EG",
  };
  it("shows tutor copy on a pending request, never the customer's", () => {
    expect(onlineLessonDetailGuidance({ ...base, status: "pending", confirmedAt: null, viewer: "provider" })?.messageKey)
      .toBe("onlineLesson.journey.next.providerRequested");
    expect(onlineLessonDetailGuidance({ ...base, status: "pending", confirmedAt: null })?.messageKey)
      .toBe("onlineLesson.journey.next.requested");
  });
  it("never asks the tutor to pay", () => {
    expect(
      onlineLessonDetailGuidance({ ...base, status: "confirmed", confirmedAt: new Date().toISOString(), viewer: "provider" })
        ?.messageKey,
    ).toBe("onlineLesson.journey.next.providerConfirmed");
  });
});

describe("providerCancelCopyKeys", () => {
  it("promises a full refund only when the customer has paid", () => {
    expect(providerCancelCopyKeys(true)).toEqual({
      body: "onlineWeb.cancel.providerBody",
      done: "onlineWeb.cancel.providerDone",
    });
    expect(providerCancelCopyKeys(false)).toEqual({
      body: "onlineWeb.cancel.providerBodyUnpaid",
      done: "onlineWeb.cancel.providerDoneUnpaid",
    });
  });
});
