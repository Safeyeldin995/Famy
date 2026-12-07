/** Provider setup sections (/pro/setup/$item). Kept apart from the form so route options stay light. */
export const setupItems = [
  "photo",
  "about",
  "babysitting",
  "elder-care",
  "subjects",
  "reference",
  "personal",
  "hours",
] as const;
export type SetupItem = (typeof setupItems)[number];
