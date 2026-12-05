/**
 * In-memory drafts for forms inside sheets (web and app). If a sheet closes by
 * mistake, opening it again brings back what was typed. Kept in memory only, never
 * on disk, because these forms can hold a child's health notes (PDPL).
 */
const drafts = new Map<string, string>();

export function readFormDraft<T>(key: string): T | null {
  const raw = drafts.get(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    drafts.delete(key);
    return null;
  }
}

/** Saves the value, or forgets it when it equals the empty form. */
export function saveFormDraft<T>(key: string, value: T, empty: T): void {
  const raw = JSON.stringify(value);
  if (raw === JSON.stringify(empty)) drafts.delete(key);
  else drafts.set(key, raw);
}

export function clearFormDraft(key: string): void {
  drafts.delete(key);
}

export function isFormDirty<T>(value: T, empty: T): boolean {
  return JSON.stringify(value) !== JSON.stringify(empty);
}

/** Draft keys shared by the web and the app. */
export const FORM_DRAFT_KEYS = {
  addChild: "family-member:add-child",
  bookingMember: "family-member:booking",
  newMember: "family-member:new",
} as const;
