import { isTutoringCategorySlug } from "../tutoring/teachingCapabilities";

/**
 * Online / in-person discovery chips apply only to teaching categories, not babysitting,
 * and only where the admin keeps online open for that category (categories.online_allowed;
 * music is at home only at launch). `categoryOnlineAllowed` is the category row's flag:
 * `false` hides online, `undefined`/`null` (unknown or "all categories") keeps the slug rule.
 */
export function categoryAllowsOnlineDiscovery(
  categoryGroup: string | undefined,
  categoryOnlineAllowed?: boolean | null,
): boolean {
  if (categoryOnlineAllowed === false) return false;
  if (!categoryGroup) return true;
  return isTutoringCategorySlug(categoryGroup);
}
