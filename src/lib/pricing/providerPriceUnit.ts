import type { TFunction } from "i18next";
import { formatMoneyNumber } from "../format/egp";
import { packageClockLabel } from "../provider/applyServiceSubtitle";
import { isTutoringServiceSlug } from "../tutoring/teachingCapabilities";
import {
  type PackageService,
  isEveningToMorningPackage,
  isFixedPackage,
  packageCrossesMidnight,
  packageDisplayEnd,
  servicePriceUnit,
} from "./servicePackages";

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
    if (isEveningToMorningPackage(service)) {
      return { key: "packages.nightUnit", values: {} };
    }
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
  t: TFunction,
  service: ProviderPriceService | null | undefined,
): string {
  const spec = providerPriceUnit(service);
  if (service?.fixed_start_time && isFixedPackage(service)) {
    const start = packageClockLabel(service.fixed_start_time.slice(0, 5), t);
    const end = packageClockLabel(packageDisplayEnd(service), t);
    if (isEveningToMorningPackage(service)) {
      return t("packages.nightUnit", { start, end });
    }
    if (packageCrossesMidnight(service)) {
      return t(spec.key, { ...spec.values, start, end });
    }
    if (spec.values.start != null || spec.values.end != null) {
      return t(spec.key, { ...spec.values, start, end });
    }
  }
  return t(spec.key, spec.values);
}

export function formatProviderPriceWithAmount(
  t: TFunction,
  amount: number,
  service: ProviderPriceService | null | undefined,
  language = "en",
): string {
  return `${formatMoneyNumber(Number(amount), language)} ${formatProviderPriceUnit(t, service)}`;
}