import { formatNumber } from "@/lib/format";
import { toUIProvider, type UIProvider } from "@/lib/db/adapters";
import { isClosedBetaCategorySlug } from "@/lib/catalog/closedBetaCategories";
import { teacherRoleKey } from "@/lib/tutoring/teachingCapabilities";
export type CustomerProvider = UIProvider & { categorySlugs: string[] };

export function customerRoleLabel(categories: string[], t: (key: string) => string): string {
  const keys = [
    ...(categories.includes("babysitting") || categories.includes("kids")
      ? ["roles.babysitter"]
      : []),
    ...categories.map((slug) => teacherRoleKey(slug)).filter((key): key is string => !!key),
  ];
  return [...new Set(keys)].map((key) => t(key)).join(" · ");
}

/** Preserve both categories when combining category-specific discovery results. */
export function customerProviders(rows: Parameters<typeof toUIProvider>[0][]): CustomerProvider[] {
  const providers = new Map<string, CustomerProvider>();
  for (const row of rows) {
    const p = toUIProvider(row);
    if (!isClosedBetaCategorySlug(p.categorySlug)) continue;
    const existing = providers.get(p.id);
    const categorySlugs = [...new Set([...(existing?.categorySlugs ?? []), p.categorySlug])];
    providers.set(p.id, { ...(existing ?? p), categorySlugs });
  }
  return [...providers.values()];
}

/** Normalize digits in customer-facing free-text descriptions without changing their values. */
export function latinCustomerText<T extends string | null | undefined>(text: T): T {
  if (text == null) return text;
  return text.replace(/[٠-٩۰-۹]/g, (digit) =>
    formatNumber(digit.charCodeAt(0) - (digit <= "٩" ? 0x660 : 0x6f0)),
  ) as T;
}
