import { categoryAllowsOnlineDiscovery } from "./discoveryOnlineDelivery";
import type { ServiceDeliveryMode } from "@/lib/online/serviceMode";

const storageKey = (categorySlug: string) => `famy:category-delivery:${categorySlug}`;

export function readStoredCategoryDeliveryMode(categorySlug: string): ServiceDeliveryMode | null {
  if (typeof sessionStorage === "undefined") return null;
  const raw = sessionStorage.getItem(storageKey(categorySlug));
  return raw === "online" || raw === "in_person" ? raw : null;
}

export function writeStoredCategoryDeliveryMode(
  categorySlug: string,
  mode: ServiceDeliveryMode,
): void {
  if (typeof sessionStorage === "undefined") return;
  sessionStorage.setItem(storageKey(categorySlug), mode);
}

export function parseCategoryDeliverySearch(raw: unknown): ServiceDeliveryMode | undefined {
  if (raw === "online") return "online";
  if (raw === "in_person") return "in_person";
  return undefined;
}

/** Teaching doors may offer in-home and online when the global switch and category allow it. */
export function categoryOnlineDiscoverable(opts: {
  onlineSessions: boolean;
  onlineSwitchKnown: boolean;
  categorySlug: string;
  categoryOnlineAllowed?: boolean | null;
  categoriesLoaded: boolean;
  signedIn: boolean;
}): boolean {
  if (!opts.signedIn || !opts.onlineSessions || !opts.onlineSwitchKnown) return false;
  if (!opts.categoriesLoaded) return false;
  return categoryAllowsOnlineDiscovery(opts.categorySlug, opts.categoryOnlineAllowed);
}

export function resolveCategoryDeliveryMode(opts: {
  categorySlug: string;
  urlMode?: ServiceDeliveryMode;
  onlineChoosable: boolean;
  hasAddress: boolean;
  /** When false, signed-in customers stay in person until the address query settles. */
  addressSettled?: boolean;
  /** When true, default stays in person even without a saved address. */
  addressLoadFailed?: boolean;
  modeTouched: boolean;
}): ServiceDeliveryMode {
  if (!opts.onlineChoosable) return "in_person";
  if (opts.urlMode) return opts.urlMode;
  const stored = readStoredCategoryDeliveryMode(opts.categorySlug);
  if (stored) return stored;
  if (opts.addressSettled === false) return "in_person";
  if (opts.addressLoadFailed) return "in_person";
  if (!opts.modeTouched && !opts.hasAddress) return "online";
  return "in_person";
}
