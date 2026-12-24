import type { CustomerBookingStep } from "./customerSteps";
import type { BookingScreen } from "./bookingScreens";
import { bookingScreenForStep } from "./bookingScreens";

export type BookingFieldHint = {
  screen: BookingScreen;
  messageKey: string;
  focusId: string;
};

export type BookingFieldHintContext = {
  recipientReady?: boolean;
  /** Person chosen but the required questions are not answered yet. */
  recipientDetailsReady?: boolean;
  babysittingDetails?: boolean;
  supervisionRequired?: boolean;
  supervisionReady?: boolean;
  /** Online lesson for a child under 12: the parent has not ticked the confirmation. */
  parentConfirmationMissing?: boolean;
};

export function bookingFieldHintForStep(
  step: CustomerBookingStep,
  tutoring: boolean,
  ctx?: BookingFieldHintContext,
): BookingFieldHint | null {
  const screen = bookingScreenForStep(step, tutoring);
  if (step === "forWhom") {
    if (ctx?.recipientReady === false) {
      return { screen, messageKey: "bookingUx.chooseRecipient", focusId: "booking-recipient" };
    }
    if (ctx?.recipientDetailsReady === false) {
      return {
        screen,
        messageKey: ctx.babysittingDetails
          ? "bookingUx.answerBabysittingDetails"
          : "bookingUx.chooseRecipientDetails",
        focusId: "booking-recipient",
      };
    }
    if (ctx?.supervisionRequired && ctx?.supervisionReady === false) {
      return { screen, messageKey: "bookingUx.chooseSupervision", focusId: "booking-supervision" };
    }
    return {
      screen,
      messageKey: ctx?.parentConfirmationMissing
        ? "bookingUx.confirmParentSupervision"
        : "bookingUx.chooseRecipient",
      focusId: "booking-recipient",
    };
  }
  const map: Partial<Record<CustomerBookingStep, Omit<BookingFieldHint, "screen">>> = {
    service: { messageKey: "bookingUx.chooseService", focusId: "booking-services" },
    duration: { messageKey: "bookingUx.chooseSession", focusId: "booking-services" },
    schedule: { messageKey: "bookingUx.chooseTime", focusId: "booking-schedule" },
    address: { messageKey: "bookingUx.chooseAddress", focusId: "booking-addresses" },
    requirements: { messageKey: "bookingUx.chooseRequirements", focusId: "booking-requirements" },
    payment: { messageKey: "bookingUx.choosePayment", focusId: "booking-payment" },
  };
  const hit = map[step];
  if (!hit) return null;
  return { screen, ...hit };
}
