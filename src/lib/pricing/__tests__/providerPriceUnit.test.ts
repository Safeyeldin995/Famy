import { describe, expect, it } from "vitest";
import ar from "@/lib/i18n/locales/ar";
import en from "@/lib/i18n/locales/en";
import { LAUNCH_PROVIDER_SERVICES } from "../launchProviderServices";
import { formatProviderPriceUnit, providerPriceUnit } from "../providerPriceUnit";

function translateUnit(
  language: "ar" | "en",
  spec: { key: string; values: Record<string, unknown> },
) {
  const packs = language === "ar" ? ar : en;
  const path = spec.key.split(".");
  let node: unknown = packs;
  for (const part of path) node = (node as Record<string, unknown>)?.[part];
  const template = String(node ?? spec.key);
  return template.replace(/\{\{(\w+)\}\}/g, (_, name: string) =>
    spec.values[name] == null ? "" : String(spec.values[name]),
  );
}

describe("providerPriceUnit", () => {
  it.each(LAUNCH_PROVIDER_SERVICES.map((row) => [row.slug, row] as const))(
    "matches the catalog unit for %s",
    (_slug, service) => {
      expect(providerPriceUnit(service).key).toBe(service.expectedUnitKey);
    },
  );

  it.each(["ar", "en"] as const)(
    "renders a non-empty unit for every launch service (%s)",
    (language) => {
      for (const service of LAUNCH_PROVIDER_SERVICES) {
        const text = translateUnit(language, providerPriceUnit(service));
        expect(text.trim().length).toBeGreaterThan(3);
        expect(text).not.toBe("pricePicker.unknownUnit");
      }
    },
  );

  it("never labels care services with the lesson unit", () => {
    const careSlugs = new Set([
      "hourly-babysitting",
      "full-day-babysitting",
      "overnight-babysitting",
      "elderly-companionship",
      "elderly-daily-assistance",
      "elderly-overnight-assistance",
      "elderly-doctor-escort",
    ]);
    for (const service of LAUNCH_PROVIDER_SERVICES.filter((row) => careSlugs.has(row.slug))) {
      const arUnit = translateUnit("ar", providerPriceUnit(service));
      expect(arUnit).not.toContain("الحصة");
      expect(providerPriceUnit(service).key).not.toBe("pricePicker.sessionUnit");
    }
  });

  it("does not guess session for an unknown service", () => {
    expect(providerPriceUnit({ slug: "mystery", pricing_model: "hourly" }).key).toBe(
      "pricePicker.hourUnit",
    );
    expect(providerPriceUnit({ slug: "hourly-babysitting", pricing_model: null }).key).toBe(
      "pricePicker.unknownUnit",
    );
    expect(providerPriceUnit({ slug: null, pricing_model: "hourly" }).key).toBe(
      "pricePicker.unknownUnit",
    );
  });

  it("uses the next-day package unit for 12-hour overnight elder care", () => {
    const unit = providerPriceUnit({
      slug: "elderly-overnight-assistance",
      pricing_model: "fixed",
      duration_min: 720,
      fixed_start_time: "18:00:00",
    });
    expect(unit.key).toBe("packages.timedNextDayUnit");
    expect(translateUnit("ar", unit)).toContain("18:00");
    expect(translateUnit("ar", unit)).toContain("06:00");
    expect(translateUnit("ar", unit)).toContain("ليلة");
  });
});