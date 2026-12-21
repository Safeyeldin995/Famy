import { cairoDateOfInstant, cairoStartOfDayIso } from "@/lib/offers/launchOffers";
import { cairoDatePlusDays } from "@/lib/online/onlineWebCairoTime";

import type { AdminBookingDay } from "./adminBookingDay";

export * from "./adminBookingDay";

/** [from, to) as ISO instants for a day switch, in Cairo time. */
export function adminBookingDayRange(
  day: AdminBookingDay,
  now: Date = new Date(),
): { from: string; to: string } {
  const today = cairoDateOfInstant(now.toISOString());
  const startYmd = day === "tomorrow" ? cairoDatePlusDays(today, 1) : today;
  const endYmd = cairoDatePlusDays(startYmd, day === "week" ? 7 : 1);
  return { from: cairoStartOfDayIso(startYmd)!, to: cairoStartOfDayIso(endYmd)! };
}
