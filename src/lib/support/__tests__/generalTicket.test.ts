import { describe, expect, it } from "vitest";
import {
  providerEarningKind,
  GENERAL_TICKET_CATEGORIES,
  generalTicketErrorKey,
  providerEarningLabelKey,
  supportTicketNumber,
  supportTicketNumberMatches,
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

  it("maps a duplicate-key insert failure to the already-open message", () => {
    expect(
      generalTicketErrorKey({ code: "23505", message: "duplicate key value violates unique constraint" }),
    ).toBe("helpC.reportAlreadyOpen");
    expect(generalTicketErrorKey({ message: "duplicate key value violates unique constraint" })).toBe(
      "helpC.reportAlreadyOpen",
    );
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

describe("support ticket number search", () => {
  const id = "0a1b2c3d-4e5f-6789-abcd-ef0123456789";

  it("matches the shown ticket code with or without the leading #, in any case", () => {
    expect(supportTicketNumberMatches("#0A1B2C", id)).toBe(true);
    expect(supportTicketNumberMatches("0a1b2c", id)).toBe(true);
    expect(supportTicketNumberMatches("#0a1b", id)).toBe(true);
    expect(supportTicketNumberMatches("  0A1B2C  ", id)).toBe(true);
  });

  it("does not match other codes or empty input", () => {
    expect(supportTicketNumberMatches("#FFFFFF", id)).toBe(false);
    expect(supportTicketNumberMatches("", id)).toBe(false);
    expect(supportTicketNumberMatches("#", id)).toBe(false);
    expect(supportTicketNumberMatches("0a1b2c", "")).toBe(false);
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
