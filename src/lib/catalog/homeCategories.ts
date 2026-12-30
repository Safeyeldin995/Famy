import { isLessonServiceSlug, type LessonServiceSlug } from "../tutoring/lessonServices";

/**
 * Customer-facing service groups. Since 28 Nov 2026 each group is its own DB
 * category: «دروس» (tutoring: school subjects, languages, homework help),
 * «قرآن» (quran), «موسيقى» (music) and «جليسة أطفال» (babysitting).
 * Quran and music keep the teaching rules (subjects, levels, online).
 */
export type HomeCategoryId =
  | "babysitting"
  | "tutoring"
  | "quran"
  | "music"
  | "languages"
  | "elderly-care";

/** Door order on web home and landing (matches approved marketing layout; app grid uses HOME_TILE_ORDER). */
export const HOME_CATEGORY_IDS: readonly HomeCategoryId[] = [
  "babysitting",
  "quran",
  "elderly-care",
  "languages",
  "music",
  "tutoring",
];

type LessonGroupId = "quran" | "music" | "languages";

const LESSON_GROUPS: Record<LessonGroupId, LessonServiceSlug> = {
  quran: "quran-lessons",
  music: "music-lessons",
  languages: "language-learning",
};

export function isHomeCategoryId(value: string | null | undefined): value is HomeCategoryId {
  return HOME_CATEGORY_IDS.includes(value as HomeCategoryId);
}

/** DB category slug the group's services belong to (each group is its own category). */
export function homeCategoryDbSlug(id: HomeCategoryId): HomeCategoryId {
  return id;
}

/** Lesson service slug for Quran/music groups, else null. */
export function homeCategoryLessonSlug(id: HomeCategoryId): LessonServiceSlug | null {
  return id === "quran" || id === "music" || id === "languages" ? LESSON_GROUPS[id] : null;
}

/** DB category of a lesson service (quran-lessons → quran, music-lessons → music, language-learning → languages). */
export function lessonServiceCategorySlug(
  slug: string | null | undefined,
): LessonGroupId | null {
  if (slug === "quran-lessons") return "quran";
  if (slug === "music-lessons") return "music";
  if (slug === "language-learning") return "languages";
  return null;
}

/**
 * Services shown inside a group. Each group is its own category, so this only
 * guards against a stale cache: lesson groups keep their own service and
 * tutoring never shows a Quran or music service.
 */
export function servicesForHomeCategory<T extends { slug?: string | null }>(
  services: T[],
  id: HomeCategoryId,
): T[] {
  const lesson = homeCategoryLessonSlug(id);
  if (lesson) return services.filter((s) => s.slug === lesson);
  if (id === "tutoring") return services.filter((s) => !isLessonServiceSlug(s.slug));
  return services;
}

/**
 * The customer home shows separate doors (PO, 28–29 Nov 2026): school
 * tutoring, Quran, music, languages and babysitting never share a list on the home.
 */
export type HomeDoorId = HomeCategoryId;

/** Four main app-home tiles (design app v5); other live doors render as strip rows. */
export const HOME_TILE_ORDER: readonly HomeDoorId[] = [
  "babysitting",
  "quran",
  "elderly-care",
  "languages",
];

export const HOME_DOOR_IDS: readonly HomeDoorId[] = HOME_CATEGORY_IDS;

/** A door shows only when its DB category is live. */
export function visibleHomeDoors(categorySlugs: readonly string[]): HomeDoorId[] {
  return HOME_DOOR_IDS.filter((id) => categorySlugs.includes(id));
}

/**
 * A customer link to a group whose DB category is switched off (e.g. school
 * tutoring, hidden at launch on 28 Nov 2026) shows «الخدمة دي مش متاحة دلوقتي».
 * Unknown until the live categories have loaded, so nothing flashes.
 */
export function isHomeCategoryUnavailable(
  slug: string | null | undefined,
  liveCategorySlugs: readonly string[] | undefined,
): boolean {
  if (!liveCategorySlugs || !isHomeCategoryId(slug)) return false;
  return !liveCategorySlugs.includes(slug);
}

/** School tutoring (system, grade, school subjects) is offered only while its category is live. */
export function isSchoolTutoringLive(liveCategorySlugs: readonly string[] | undefined): boolean {
  return Boolean(liveCategorySlugs?.includes("tutoring"));
}

/**
 * Doors on the public landing page. Before the live categories load (and during
 * server render) it shows every group except school tutoring, so the page never
 * promises a service that may be off; once loaded it shows exactly the live ones.
 */
export function landingDoorKeys(liveCategorySlugs: readonly string[] | undefined): HomeDoorId[] {
  if (!liveCategorySlugs) return HOME_DOOR_IDS.filter((id) => id !== "tutoring");
  return visibleHomeDoors(liveCategorySlugs);
}
