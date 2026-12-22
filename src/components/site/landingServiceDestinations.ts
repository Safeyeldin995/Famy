import type { HomeDoorId } from "@/lib/catalog/homeCategories";

export const CUSTOMER_BOOKING_PATH = "/online";

const ONLINE_LANDING_DOORS = new Set<HomeDoorId>(["quran", "languages"]);
// Teaching opens the tutoring category (in-home); online lessons stay on the hero «/online».
const IN_HOME_CATEGORY_DOORS = new Set<HomeDoorId>([
  "babysitting",
  "elderly-care",
  "music",
  "tutoring",
]);

/** Per-service entry from the public landing (hero CTA stays on {@link CUSTOMER_BOOKING_PATH}). */
export function landingDoorPath(id: HomeDoorId): string {
  if (ONLINE_LANDING_DOORS.has(id)) return "/online";
  if (IN_HOME_CATEGORY_DOORS.has(id)) return `/category/${id}`;
  return CUSTOMER_BOOKING_PATH;
}
