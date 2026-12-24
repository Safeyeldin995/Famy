import { describe, expect, it } from "vitest";
import { bookingFieldHintForStep } from "../bookingFieldHints";

describe("bookingFieldHintForStep", () => {
  it("points missing supervision at the supervision anchor when the recipient is set", () => {
    expect(
      bookingFieldHintForStep("forWhom", false, {
        recipientReady: true,
        supervisionRequired: true,
        supervisionReady: false,
      }),
    ).toEqual({
      screen: "whereWho",
      messageKey: "bookingUx.chooseSupervision",
      focusId: "booking-supervision",
    });
  });

  it("asks a parent to confirm an online lesson for a child under 12", () => {
    expect(
      bookingFieldHintForStep("forWhom", true, {
        recipientReady: true,
        supervisionRequired: false,
        parentConfirmationMissing: true,
      }),
    ).toMatchObject({
      focusId: "booking-recipient",
      messageKey: "bookingUx.confirmParentSupervision",
    });
  });

  it("keeps the recipient anchor when the recipient is not set", () => {
    expect(
      bookingFieldHintForStep("forWhom", false, {
        recipientReady: false,
        supervisionRequired: true,
        supervisionReady: false,
      }),
    ).toMatchObject({
      focusId: "booking-recipient",
      messageKey: "bookingUx.chooseRecipient",
    });
  });
});