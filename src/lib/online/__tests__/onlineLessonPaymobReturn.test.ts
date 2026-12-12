import { describe, expect, it } from "vitest";
import { onlineLessonDetailGuidance, onlineLessonPaymobReturnState } from "../onlineLessonDetailUx";
import {
  onlineLessonPaymentDeadline,
  parseOnlinePaymentDeadlineSettings,
} from "../onlineLessonPaymentDeadline";
import { onlineTutorHeadCopy } from "../onlineTutorHead";

const base = {
  paymobReturn: true,
  paymobSuccess: undefined,
  status: "confirmed",
  paymentCaptured: false,
  paymentLoading: false,
  polling: true,
};

describe("onlineLessonPaymobReturnState", () => {
  it("is neutral «checking» while the webhook has not landed yet", () => {
    expect(onlineLessonPaymobReturnState(base)).toBe("checking");
    expect(onlineLessonPaymobReturnState({ ...base, polling: false, paymentLoading: true })).toBe(
      "checking",
    );
  });

  it("fails only after polling ends without a capture", () => {
    expect(onlineLessonPaymobReturnState({ ...base, polling: false })).toBe("failed");
  });

  it("fails at once when Paymob returns success=false", () => {
    expect(onlineLessonPaymobReturnState({ ...base, paymobSuccess: false })).toBe("failed");
  });

  it("shows nothing once captured, without a Paymob return, or off the confirmed step", () => {
    expect(onlineLessonPaymobReturnState({ ...base, paymentCaptured: true })).toBe("none");
    expect(onlineLessonPaymobReturnState({ ...base, paymobReturn: false })).toBe("none");
    expect(onlineLessonPaymobReturnState({ ...base, status: "cancelled" })).toBe("none");
  });
});

describe("online payment deadline settings", () => {
  it("reads booking_expiry_settings() confirm → pay values", () => {
    expect(
      parseOnlinePaymentDeadlineSettings({
        confirmed_unpaid_hours_after_confirm: 3,
        confirmed_unpaid_minutes_before_start: "30",
      }),
    ).toEqual({ hoursAfterConfirm: 3, minutesBeforeStart: 30 });
  });

  it("falls back to 2 hours / 60 minutes when missing or invalid", () => {
    expect(parseOnlinePaymentDeadlineSettings(null)).toEqual({
      hoursAfterConfirm: 2,
      minutesBeforeStart: 60,
    });
    expect(
      parseOnlinePaymentDeadlineSettings({
        confirmed_unpaid_hours_after_confirm: -1,
        confirmed_unpaid_minutes_before_start: "x",
      }),
    ).toEqual({ hoursAfterConfirm: 2, minutesBeforeStart: 60 });
  });

  it("uses the earlier of confirm + hours and start − minutes", () => {
    const confirmed = "2030-06-01T10:00:00.000Z";
    const start = "2030-06-01T20:00:00.000Z";
    expect(onlineLessonPaymentDeadline(confirmed, start).toISOString()).toBe(
      "2030-06-01T12:00:00.000Z",
    );
    expect(
      onlineLessonPaymentDeadline(confirmed, start, {
        hoursAfterConfirm: 12,
        minutesBeforeStart: 120,
      }).toISOString(),
    ).toBe("2030-06-01T18:00:00.000Z");
  });

  it("passes the settings into the «ادفع قبل» guidance", () => {
    const common = {
      status: "confirmed",
      paymentCaptured: false,
      paidHeld: false,
      confirmedAt: "2030-06-01T10:00:00.000Z",
      startAt: new Date("2030-06-01T20:00:00.000Z"),
      endAt: new Date("2030-06-01T21:00:00.000Z"),
      now: new Date("2030-05-01T10:00:00.000Z").getTime(),
      locale: "en-GB",
    };
    const byDefault = onlineLessonDetailGuidance(common);
    const custom = onlineLessonDetailGuidance({
      ...common,
      deadlineSettings: { hoursAfterConfirm: 4, minutesBeforeStart: 60 },
    });
    expect(byDefault?.messageKey).toBe("onlineWeb.lessonDetail.payBy");
    expect(custom?.messageKey).toBe("onlineWeb.lessonDetail.payBy");
    expect(byDefault?.messageParams?.time).not.toBe(custom?.messageParams?.time);
  });

  it("passes a rejected receipt into the «ادفع قبل» guidance", () => {
    const common = {
      status: "confirmed",
      paymentCaptured: false,
      paidHeld: false,
      confirmedAt: "2030-06-01T10:00:00.000Z",
      startAt: new Date("2030-06-01T20:00:00.000Z"),
      endAt: new Date("2030-06-01T21:00:00.000Z"),
      now: new Date("2030-05-01T10:00:00.000Z").getTime(),
      locale: "en-GB",
    };
    const byDefault = onlineLessonDetailGuidance(common);
    // Rejected at 13:00: 2 hours to pay again, so the deadline moves from 12:00 to 15:00.
    const rejected = onlineLessonDetailGuidance({ ...common, receiptRejectedAt: "2030-06-01T13:00:00.000Z" });
    expect(rejected?.messageKey).toBe("onlineWeb.lessonDetail.payBy");
    expect(rejected?.messageParams?.time).not.toBe(byDefault?.messageParams?.time);
    expect(rejected?.messageParams?.time).toMatch(/6:00/);
  });
});

describe("onlineTutorHeadCopy", () => {
  it("puts the tutor's name in the title and description", () => {
    const copy = onlineTutorHeadCopy("سارة أحمد");
    expect(copy.ar.title).toContain("سارة أحمد");
    expect(copy.ar.description).toContain("سارة أحمد");
    expect(copy.en.title).toContain("سارة أحمد");
  });

  it("keeps the generic title without a name", () => {
    expect(onlineTutorHeadCopy(null).ar.title).toBe("مدرس أونلاين | محفظ قرآن ومدرس لغات | فامي");
  });
});
