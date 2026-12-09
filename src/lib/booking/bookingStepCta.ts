import type { BookingScreen } from "./bookingScreens";

/** Primary footer labels for the four customer booking screens (final step keeps confirm). */
export function bookingScreenPrimaryCtaKey(
  screen: BookingScreen,
  reviewing: boolean,
  /** Online lessons are paid up front: only then does the step before review say "pay". */
  prepaid = false,
): string {
  if (screen === "review") return "customerBooking.confirm";
  if (reviewing) return "customerBooking.next";
  const keys: Record<Exclude<BookingScreen, "review">, string> = {
    service: "bookFlow.ctaPickWhen",
    when: "bookFlow.ctaConfirmVisit",
    whereWho: prepaid ? "bookFlow.ctaReviewPay" : "bookFlow.ctaReviewConfirm",
  };
  return keys[screen];
}
