import { lessonServiceCategorySlug } from "@/lib/catalog/homeCategories";
import { isLessonServiceSlug } from "@/lib/tutoring/lessonServices";

export type SearchServiceFilter = "all" | "babysitting" | "tutoring" | "elderly-care" | "top";

export function serviceMatchesSearchContext(opts: {
  serviceSlug: string | null | undefined;
  filter: SearchServiceFilter;
  teachingDoor: string | null;
}): boolean {
  const { serviceSlug, filter, teachingDoor } = opts;
  if (!serviceSlug) return true;
  if (filter === "babysitting") {
    return serviceSlug.includes("babysitting");
  }
  if (filter === "elderly-care") {
    return serviceSlug.includes("elder") || serviceSlug.includes("nurse");
  }
  if (filter !== "tutoring" && !teachingDoor) return true;

  const lessonDoor = lessonServiceCategorySlug(serviceSlug);
  if (lessonDoor) {
    if (teachingDoor) return lessonDoor === teachingDoor;
    return true;
  }
  if (isLessonServiceSlug(serviceSlug)) return false;
  if (teachingDoor) return teachingDoor === "tutoring";
  return true;
}

export function teachingDoorForServiceSlug(serviceSlug: string | null | undefined): string | null {
  return lessonServiceCategorySlug(serviceSlug);
}
