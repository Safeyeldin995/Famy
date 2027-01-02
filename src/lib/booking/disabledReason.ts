import type { CustomerBookingStep } from "./customerSteps";
export function bookingDisabledReason(input: {
  step: CustomerBookingStep;
  allowed: boolean;
  submitting: boolean;
  loading?: boolean;
  error?: boolean;
  hasDate?: boolean;
  hasSlots?: boolean;
  hasAddress?: boolean;
  /** Provider does not serve the selected address (distinct from a missing pin). */
  addressOutside?: boolean;
  addressPinMismatch?: boolean;
  supervisionRequired?: boolean;
  hasSupervision?: boolean;
  hasRecipient?: boolean;
  /** Online lesson for a child under 12: the parent has not ticked the confirmation. */
  parentConfirmationMissing?: boolean;
  /** Recipient is chosen but the follow-up questions (tasks, who is home...) are not answered. */
  hasRecipientDetails?: boolean;
  /** Babysitting: missing details are the babysitting questions. */
  babysittingDetails?: boolean;
  /** Quran/music lessons have no curriculum or school grade. */
  lessonService?: boolean;
}): string | null {
  if (input.submitting) return "bookingUx.saving";
  if (input.allowed) return null;
  if (input.error) return "bookingUx.retryLoad";
  if (input.loading) return "bookingUx.loading";
  switch (input.step) {
    case "service":
      return "bookingUx.chooseService";
    case "duration":
      return input.lessonService ? "bookingUx.chooseLessonSession" : "bookingUx.chooseSession";
    case "schedule":
      return !input.hasDate
        ? "bookingUx.chooseDate"
        : !input.hasSlots
          ? "bookingUx.noSlots"
          : "bookingUx.chooseTime";
    case "address":
      return !input.hasAddress
        ? "bookingUx.chooseAddress"
        : input.addressPinMismatch
          ? "bookingUx.pinOutsideChosenArea"
          : input.addressOutside
            ? "bookingUx.outsideArea"
            : "bookingUx.reviewChoices";
    case "forWhom":
      if (input.hasRecipient === false) return "bookingUx.chooseRecipient";
      if (input.supervisionRequired && !input.hasSupervision) return "bookingUx.chooseSupervision";
      if (input.hasRecipientDetails === false) {
        return input.babysittingDetails
          ? "bookingUx.answerBabysittingDetails"
          : "bookingUx.chooseRecipientDetails";
      }
      if (input.parentConfirmationMissing) return "bookingUx.confirmParentSupervision";
      return input.hasRecipient === true ? "bookingUx.reviewChoices" : "bookingUx.chooseRecipient";
    case "requirements":
      return "bookingUx.chooseRequirements";
    case "payment":
      return "bookingUx.choosePayment";
    default:
      return "bookingUx.reviewChoices";
  }
}
