import type { JourneySteps } from "./wj-fixtures";

/** Record an open issue and keep going; the journey fails once at the end with the full list. */
export function recordKnownFault(
  steps: JourneySteps,
  issue: number,
  message: string,
  picture?: string,
) {
  steps.recordKnownFault(issue, message, picture);
}

/** Unknown product/test breakage: stop immediately. */
export function haltJourney(message: string): never {
  throw new Error(message);
}
