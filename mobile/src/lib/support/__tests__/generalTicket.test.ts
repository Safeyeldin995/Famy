import { describe, expect, it } from "vitest";
import {
  providerEarningKind,
  GENERAL_TICKET_CATEGORIES,
  generalTicketErrorKey,
  providerEarningLabelKey,
  supportTicketNumber,
} from "../generalTicket";

describe("general support ticket helpers", () => {
  it("only offers categories that do not need a booking", () => {
    expect([...GENERAL_TICKET_CATEGORIES]).toEqual(["app_issue", "payment", "other"]);
  });

  it("formats a short ticket number", () => {
    expect(supportTicketNumber("0a1b2c3d-4e5f-6789-abcd-ef0123456789")).toBe("#0A1B2C");
  });

  it("maps server errors to clear messages", () => {
    expect(
      generalTicketErrorKey({ message: "You already have an open support request in this category." }),
    ).toBe("helpC.reportAlreadyOpen");
    expect(generalTicketErrorKey(new Error("Authentication required."))).toBe("helpC.reportSignIn");
    expect(generalTicketErrorKey({ message: "network down" })).toBe("helpC.reportFailed");
    expect(generalTicketErrorKey(null)).toBe("helpC.reportFailed");
  });
});

describe("provider earning label", () => {
  it("shows the expected earning before acceptance and the earning after", () => {
    expect(providerEarningLabelKey("pending")).toBe("pro.bookings.expectedEarning");
    expect(providerEarningLabelKey("confirmed")).toBe("pro.bookings.yourEarning");
    expect(providerEarningLabelKey("completed")).toBe("pro.bookings.yourEarning");
    expect(providerEarningLabelKey(undefined)).toBe("pro.bookings.yourEarning");
  });
});

describe("providerEarningKind", () => {
  it("says «الحصة» only for lessons and «الزيارة» for other services", () => {
    expect(providerEarningKind({ teaching_subject_code: "math" })).toBe("lesson");
    expect(providerEarningKind({ service_mode: "online" })).toBe("lesson");
    expect(providerEarningKind({ service: { slug: "quran-lessons" } })).toBe("lesson");
    expect(providerEarningKind({ service: { slug: "babysitting" } })).toBe("visit");
    expect(providerEarningKind({ service: { slug: null } })).toBeUndefined();
    expect(providerEarningLabelKey("pending", "lesson")).toBe("pro.bookings.expectedEarningLesson");
    expect(providerEarningLabelKey("confirmed", "visit")).toBe("pro.bookings.yourEarningVisit");
  });
});
