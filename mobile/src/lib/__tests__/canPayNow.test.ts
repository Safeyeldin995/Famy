import { describe, expect, it } from "vitest";
// D2: the app and the web share one "can pay now" rule (src/lib/booking/canPayNow.ts).
import { bookingAwaitingTeacher, canPayBookingNow } from "@shared/booking/canPayNow";

describe("shared can-pay-now rule (mobile import)", () => {
  it("hides payment for an online lesson until the teacher accepts", () => {
    expect(bookingAwaitingTeacher({ status: "pending", serviceMode: "online" })).toBe(true);
    expect(canPayBookingNow({ status: "pending", serviceMode: "online" })).toBe(false);
    expect(canPayBookingNow({ status: "confirmed", serviceMode: "online" })).toBe(true);
    expect(canPayBookingNow({ status: "pending", serviceMode: "in_person" })).toBe(true);
    expect(canPayBookingNow({ status: "completed", serviceMode: "in_person" })).toBe(false);
  });
});
