export const LESSON_SERVICE_SLUGS = ["quran-lessons", "music-lessons", "language-learning"] as const;

/** «تعلم لغات» (29 Nov 2026): a subject per language, skill levels, kids / adults. */
export const LANGUAGE_SERVICE_SLUG = "language-learning";

export const TEACHING_CURRICULUM_NA_CODE = "na";

export type LessonServiceSlug = (typeof LESSON_SERVICE_SLUGS)[number];

export function isLessonServiceSlug(slug: string | null | undefined): slug is LessonServiceSlug {
  return slug === "quran-lessons" || slug === "music-lessons" || slug === "language-learning";
}

export function isLanguageServiceSlug(slug: string | null | undefined): boolean {
  return slug === LANGUAGE_SERVICE_SLUG;
}

/** Who a language capability is for. */
export type LearnerAudience = "kids" | "adults" | "all";

export const LEARNER_AUDIENCES: readonly LearnerAudience[] = ["kids", "adults", "all"];

export function isLearnerAudience(value: unknown): value is LearnerAudience {
  return value === "kids" || value === "adults" || value === "all";
}

/** The audience a learner needs: a child → kids, the customer themself → adults. */
export function audienceForLearner(isChild: boolean): "kids" | "adults" {
  return isChild ? "kids" : "adults";
}

/** True when a capability for `audience` can teach a learner who needs `wanted`. */
export function audienceFits(
  audience: string | null | undefined,
  wanted: "kids" | "adults" | null | undefined,
): boolean {
  if (!wanted) return true;
  const a = isLearnerAudience(audience) ? audience : "all";
  return a === "all" || a === wanted;
}

export function serviceRequiresTeachingCurriculum(slug: string | null | undefined): boolean {
  if (!slug) return true;
  return !isLessonServiceSlug(slug);
}

export function isTeachingCurriculumNa(code: string | null | undefined): boolean {
  return code === TEACHING_CURRICULUM_NA_CODE;
}

export function teachingCapabilityTitleParts(input: {
  subject: string;
  curriculum: string;
  level: string;
  curriculumCode?: string | null;
}): string[] {
  if (isTeachingCurriculumNa(input.curriculumCode)) {
    return [input.subject, input.level];
  }
  return [input.subject, input.curriculum, input.level];
}
