export const SESSION_DURATIONS_MIN = [45, 60, 90, 120, 180] as const;
export type SessionDurationMin = (typeof SESSION_DURATIONS_MIN)[number];
export const DEFAULT_SESSION_DURATION_MIN: SessionDurationMin = 120;

export const LESSON_SESSION_DURATIONS_MIN = [45, 60, 90] as const;

/**
 * Categories that follow the teaching rules (subjects, grades or levels,
 * capability prices, online allowed). Quran and music became their own
 * categories on 28 Nov 2026; they were part of "tutoring" before.
 */
export const TEACHING_CATEGORY_SLUGS = ["tutoring", "quran", "music", "languages"] as const;

export type TeachingCategorySlug = (typeof TEACHING_CATEGORY_SLUGS)[number];

export function isTutoringCategorySlug(
  slug: string | null | undefined,
): slug is TeachingCategorySlug {
  return slug === "tutoring" || slug === "quran" || slug === "music" || slug === "languages";
}

/** i18n key for the teacher role shown to customers: «محفظ قرآن», «مدرس موسيقى» or «مدرس خصوصي». */
export function teacherRoleKey(slug: string | null | undefined): string | null {
  if (slug === "quran") return "roles.quranTeacher";
  if (slug === "music") return "roles.musicTeacher";
  if (slug === "languages") return "roles.languageTeacher";
  if (slug === "tutoring") return "roles.teacher";
  return null;
}

/** Gender-neutral role line for a provider profile (provider gender is not exposed to customers). */
export function neutralTeacherRoleKey(slug: string | null | undefined): string | null {
  if (slug === "quran") return "roles.quranTeaching";
  if (slug === "music") return "roles.musicTeaching";
  if (slug === "languages") return "roles.languageTeaching";
  if (slug === "tutoring") return "roles.tutoringTeaching";
  return null;
}

export function isTutoringServiceSlug(slug: string | null | undefined): boolean {
  return (
    slug === "homework-support" ||
    slug === "school-subject-tutoring" ||
    slug === "language-tutoring" ||
    slug === "quran-lessons" ||
    slug === "music-lessons" ||
    slug === "language-learning"
  );
}

export function allowedDurationsForSubject(
  maxSessionDurationMin: number,
  serviceAllowed: number[] | null | undefined,
): SessionDurationMin[] {
  const allowed = (serviceAllowed?.length ? serviceAllowed : [...SESSION_DURATIONS_MIN]).filter(
    (value): value is SessionDurationMin =>
      (SESSION_DURATIONS_MIN as readonly number[]).includes(value),
  );
  return allowed.filter((duration) => duration <= maxSessionDurationMin);
}

export type TeachingCapabilityLabelInput = {
  subject: string;
  curriculum: string;
  level: string;
  durationMin: number;
  price: number;
};

export function formatTeachingCapabilityLine(input: TeachingCapabilityLabelInput): string {
  return `${input.subject} · ${input.curriculum} · ${input.level} — ${input.durationMin} min — EGP ${input.price}`;
}

export type TutoringSessionQuote = {
  durationMin: number;
  sessionPrice: number;
  subtotal: number;
  labelKey: "bookFlow.sessionLine";
};

export function tutoringSessionQuote(
  durationMin: number,
  sessionPrice: number,
): TutoringSessionQuote {
  return {
    durationMin,
    sessionPrice,
    subtotal: sessionPrice,
    labelKey: "bookFlow.sessionLine",
  };
}

export function bookingFlowQuotesMatch(
  step: TutoringSessionQuote,
  summary: TutoringSessionQuote,
  payment: TutoringSessionQuote,
): boolean {
  return (
    step.durationMin === summary.durationMin &&
    step.durationMin === payment.durationMin &&
    step.sessionPrice === summary.sessionPrice &&
    step.sessionPrice === payment.sessionPrice &&
    step.subtotal === summary.subtotal &&
    step.subtotal === payment.subtotal
  );
}

export type TeachingCapabilityOption = {
  id: string;
  providerId: string;
  serviceId: string;
  curriculumId: string;
  levelId: string;
  subjectCode: string;
  subjectNameEn: string;
  subjectNameAr: string;
  curriculumCode: string;
  curriculumNameEn: string;
  curriculumNameAr: string;
  levelCode: string;
  levelNameEn: string;
  levelNameAr: string;
  durationMin: number;
  /** At-home session price (whole EGP). */
  price: number;
  /** Online session price when set; null = use `price` for online lessons. */
  onlineSessionPrice?: number | null;
  status: string;
  maxSessionDurationMin: number;
  /** Languages: who the tutor teaches with this capability (kids, adults or all). */
  audience?: "kids" | "adults" | "all";
  /**
   * Whether this capability can be taught online: its service and its category
   * both allow online lessons (music is at home only — #641). Undefined = not loaded.
   */
  onlineAllowed?: boolean;
  /** The capability's section (quran, languages, …). Undefined = not loaded. */
  categorySlug?: string | null;
};

/**
 * Online flag of a capability from its embedded service and category. Fails closed:
 * a category the viewer can't read (switched off) or that has online switched off
 * means the capability is not offered online.
 */
export function capabilityOnlineAllowed(
  service:
    | {
        online_allowed: boolean | null;
        category: { online_allowed: boolean | null } | null;
      }
    | null
    | undefined,
): boolean {
  if (!service || service.online_allowed === false) return false;
  if (!service.category) return false;
  return service.category.online_allowed !== false;
}

/** Online contexts (online profile, online cards, online matching): hide capabilities that can't be taught online. */
export function onlineTeachingCapabilities<T extends { onlineAllowed?: boolean }>(
  caps: readonly T[],
): T[] {
  return caps.filter((cap) => cap.onlineAllowed !== false);
}

export function localizedTaxonomyName(
  row: { name_en?: string | null; name_ar?: string | null },
  lang: "en" | "ar",
): string {
  if (lang === "ar") return row.name_ar || row.name_en || "";
  return row.name_en || row.name_ar || "";
}
