import { isTutoringCategorySlug } from "./teachingCapabilities";

/** Tutoring services the customer can book online right now (matches OnlineLessonRequestForm). */
export function onlineTutoringServicesBookableNow<T extends ProviderServiceRow>(
  providerServices: readonly T[],
  bookableIds: ReadonlyMap<string, unknown> | null | undefined,
): T[] {
  if (!bookableIds) return [];
  return providerServices.filter((row) => {
    const id = row.service?.id;
    return !!id && bookableIds.has(id) && isTutoringCategorySlug(row.service?.category?.slug);
  });
}

type ProviderServiceRow = {
  service?: {
    id?: string;
    category?: { slug?: string | null } | null;
    name_ar?: string;
    name_en?: string;
    slug?: string;
  } | null;
};
