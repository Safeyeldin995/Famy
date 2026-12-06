/** Closed-beta customer/provider category policy (Issue #78). */
export const CLOSED_BETA_CATEGORY_SLUGS = [
  "babysitting",
  "tutoring",
  "quran",
  "music",
  "languages",
  "elderly-care",
] as const;

export type ClosedBetaCategorySlug = (typeof CLOSED_BETA_CATEGORY_SLUGS)[number];

export function isClosedBetaCategorySlug(
  slug: string | null | undefined,
): slug is ClosedBetaCategorySlug {
  return (
    slug === "babysitting" ||
    slug === "tutoring" ||
    slug === "quran" ||
    slug === "music" ||
    slug === "languages" ||
    slug === "elderly-care"
  );
}

export function isClosedBetaCategoryRow(row: { slug?: string | null } | null | undefined) {
  return isClosedBetaCategorySlug(row?.slug ?? null);
}

/**
 * False only when the row's category is switched off by admin (categories.is_active).
 * New customers and new provider services skip such categories; existing rows stay readable.
 */
export function isLiveCategoryRow(row: unknown): boolean {
  const category = (row as { category?: { is_active?: boolean | null } | null } | null)?.category;
  return category?.is_active !== false;
}
