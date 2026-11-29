import { useCategories } from "@/lib/db/queries";
import { isSchoolTutoringLive } from "@/lib/catalog/homeCategories";

/**
 * True only while the school tutoring category is on (admin → الإعدادات → الفئات).
 * While it is off (launch, 28 Nov 2026) no customer or provider screen asks for or
 * shows school systems, grades or school subjects. Stored data is kept as it is.
 */
export function useSchoolTutoringLive(): boolean {
  const categoriesQ = useCategories();
  return isSchoolTutoringLive(categoriesQ.data?.map((c) => c.slug));
}
