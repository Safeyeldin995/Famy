/** The door a teaching subject belongs to, from its stable code (#705). */
export type TaxonomyDoor = "quran" | "music" | "languages" | "school";

export const TAXONOMY_DOORS: TaxonomyDoor[] = ["quran", "music", "languages", "school"];

export function subjectDoor(code: string): TaxonomyDoor {
  if (code.startsWith("quran_")) return "quran";
  if (code.startsWith("music_")) return "music";
  if (code.startsWith("lang_")) return "languages";
  return "school";
}

/** Groups rows by door, keeping each door's original order; empty doors are dropped. */
export function groupSubjectsByDoor<T extends { code: string }>(
  rows: T[],
): Array<{ door: TaxonomyDoor; rows: T[] }> {
  return TAXONOMY_DOORS.map((door) => ({
    door,
    rows: rows.filter((r) => subjectDoor(r.code) === door),
  })).filter((g) => g.rows.length > 0);
}
