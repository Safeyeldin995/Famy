import type { HomeDoorId } from "@/lib/catalog/homeCategories";

/** Solid fills from app v4 (marketing site only). */
export const LANDING_SERVICE_COLORS: Record<HomeDoorId, string> = {
  babysitting: "#CDEFF2",
  quran: "#BFE8D2",
  "elderly-care": "#CFE0FF",
  languages: "#E4D4FF",
  music: "#FFC9DC",
  tutoring: "#E4D4FF",
};

/** Icon and accent strokes for service tiles (app v4). */
export const LANDING_SERVICE_ACCENTS: Record<HomeDoorId, string> = {
  babysitting: "#2E9AA6",
  quran: "#2E8B5B",
  "elderly-care": "#3D6FD1",
  languages: "#7A4FD6",
  music: "#D2437A",
  tutoring: "#7A4FD6",
};

export { CUSTOMER_BOOKING_PATH } from "@/components/site/landingServiceDestinations";