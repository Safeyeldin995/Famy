export const PREPARATION_NOTES_MAX_LENGTH = 1000;

/** Trim and drop empty strings before persisting or displaying. */
export function normalizePreparationNotes(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function preparationNotesForDisplay(value: string | null | undefined): string | null {
  return normalizePreparationNotes(value);
}

/** Placeholder key for the customer instructions field, by service category. */
export function preparationPlaceholderKey(slug?: string | null) {
  if (slug === "elderly-care") return "pro.profile.preparationNotesPlaceholderElder";
  if (slug === "babysitting") return "pro.profile.preparationNotesPlaceholderBabysitting";
  if (slug === "tutoring" || slug === "quran" || slug === "music" || slug === "languages")
    return "pro.profile.preparationNotesPlaceholderTeaching";
  return "pro.profile.preparationNotesPlaceholderGeneric";
}
