/**
 * What "back" does inside the booking flow (issue 793 / #1096). Browser and header
 * back must walk one step at a time and keep draft answers in session storage.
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