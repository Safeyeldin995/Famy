import { isSchoolTutoringLive } from "@shared/catalog/homeCategories";
import { useCategories } from "@/lib/queries";

/**
 * True only while the school tutoring category is on (admin → الإعدادات → الفئات).
 * While it is off no screen asks for or shows school systems, grades or school subjects.
 */
export function useSchoolTutoringLive(): boolean {
  const categoriesQ = useCategories();
  return isSchoolTutoringLive(categoriesQ.data?.map((c) => c.slug));
}
