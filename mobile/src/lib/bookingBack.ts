/**
 * What "back" does inside the booking flow (issue 793). The system back button (Android
 * hardware or gesture) must behave like the header arrow: one step back, choices kept.
 * Leaving from the first step with choices made asks once before discarding them.
 */
export type BookingBackAction =
  | { type: "step"; to: number }
  | { type: "confirmExit" }
  | { type: "exit" };

export function bookingBackAction(step: number, hasChoices: boolean): BookingBackAction {
  if (step > 0) return { type: "step", to: step - 1 };
  return hasChoices ? { type: "confirmExit" } : { type: "exit" };
}

/** Navigation actions that mean "the user pressed back" (not replace/reset after booking). */
export function isUserBackAction(actionType: string | undefined): boolean {
  return actionType === "GO_BACK" || actionType === "POP" || actionType === "POP_TO_TOP";
}
