import { describe, expect, it } from "vitest";
import { getBookingErrorMessage } from "../errors";

const t = (key: string) => `t:${key}`;

describe("getBookingErrorMessage", () => {
  it("maps known database codes to their message", () => {
    expect(getBookingErrorMessage({ message: "BOOKING_ONLINE_REGION_CLOSED: closed" }, t)).toContain("ONLINE_REGION_CLOSED");
    expect(getBookingErrorMessage({ message: "BOOKING_PHONE_REQUIRED" }, t)).toContain("PHONE_REQUIRED");
    expect(getBookingErrorMessage({ message: "BOOKING_DEBT_OUTSTANDING" }, t)).toContain("DEBT_OUTSTANDING");
    expect(getBookingErrorMessage({ message: "BOOKING_ONLINE_AGE_MINIMUM" }, t)).toContain("ONLINE_AGE_MINIMUM");
  });
  it("names the tutor's audience when it doesn't fit the learner (#655)", () => {
    expect(getBookingErrorMessage({ message: "BOOKING_AUDIENCE_KIDS_ONLY: This tutor teaches kids only." }, t)).toBe(
      "t:bookFlow.errors.AUDIENCE_KIDS_ONLY",
    );
    expect(getBookingErrorMessage({ message: "BOOKING_AUDIENCE_ADULTS_ONLY: This tutor teaches adults only." }, t)).toBe(
      "t:bookFlow.errors.AUDIENCE_ADULTS_ONLY",
    );
  });
  it("tells an account holder under 18 that an account is for 18 and over", () => {
    // The database answers with this code so that installed app versions show a true sentence.
    const message = "BOOKING_GUARDIAN_CONSENT_REQUIRED: Famy accounts are for people aged 18 and over.";
    expect(getBookingErrorMessage({ message }, t)).toBe("t:bookFlow.errors.ONLINE_AGE_MINIMUM");
  });
  it("treats an overlap conflict as a taken slot", () => {
    expect(getBookingErrorMessage({ message: "conflicting key value violates exclusion constraint", code: "23P01" }, t)).toContain("SLOT_UNAVAILABLE");
  });
  it("never shows a raw server message", () => {
    expect(getBookingErrorMessage({ message: "something internal broke" }, t)).toBe("t:bookFlow.failed");
  });
});
