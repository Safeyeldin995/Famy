import type { TFunction } from "i18next";

const MAX_CATEGORY_NAME_LEN = 80;
const MIN_SORT = 0;
const MAX_SORT = 1000;

export function validateCategoryEdit(
  input: { name_en: string; name_ar: string; sort_order: number | "" },
  t: TFunction,
): Record<string, string> {
  const errors: Record<string, string> = {};
  const nameEn = input.name_en.trim();
  const nameAr = input.name_ar.trim();
  if (!nameEn) errors.name_en = t("admin.settings.categoryNameEnRequired");
  else if (nameEn.length > MAX_CATEGORY_NAME_LEN)
    errors.name_en = t("admin.settings.categoryNameTooLong");
  if (!nameAr) errors.name_ar = t("admin.settings.categoryNameArRequired");
  else if (nameAr.length > MAX_CATEGORY_NAME_LEN)
    errors.name_ar = t("admin.settings.categoryNameTooLong");
  if (input.sort_order !== "") {
    const sort = input.sort_order;
    if (!Number.isInteger(sort) || sort < MIN_SORT || sort > MAX_SORT) {
      errors.sort_order = t("admin.settings.categorySortInvalid");
    }
  }
  return errors;
}
