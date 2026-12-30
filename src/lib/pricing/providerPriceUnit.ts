import { isTutoringServiceSlug } from "../tutoring/teachingCapabilities";
import { type PackageService, isFixedPackage, servicePriceUnit } from "./servicePackages";

export type ProviderPriceService = PackageService & {
  slug?: string | null;
  category?: { slug?: string | null } | null;
};

export type PriceUnitSpec = { key: string; values: Record<string, unknown> };

/** Shared provider price unit for web and mobile (issue #1067). */
export function providerPriceUnit(service: ProviderPriceService | null | undefined): PriceUnitSpec {
  const slug = service?.slug?.trim() || null;
  const pricingModel = service?.pricing_model?.trim() || null;

  if (!slug || !pricingModel) {
    return { key: "pricePicker.unknownUnit", values: {} };
  }

  if (isTutoringServiceSlug(slug)) {
    return { key: "pricePicker.sessionUnit", values: {} };
  }

  if (service && isFixedPackage(service)) {
    return servicePriceUnit(service);
  }

  if (pricingModel === "hourly") {
    return { key: "pricePicker.hourUnit", values: {} };
  }

  if (pricingModel === "per_visit") {
    return { key: "packages.perVisitUnit", values: {} };
  }

  return { key: "pricePicker.unknownUnit", values: {} };
}

export function formatProviderPriceUnit(
  t: (key: string, values?: Record<string, unknown>) => string,
  service: ProviderPriceService | null | undefined,
): string {
  const spec = providerPriceUnit(service);
  return t(spec.key, spec.values);
}
