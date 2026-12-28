import { describe, expect, it } from "vitest";
import ar from "@/lib/i18n/locales/ar";
import en from "@/lib/i18n/locales/en";
import {
  cairoWallTime,
  packageRuleStart,
  filterFixedStartSlots,
  packageLabel,
  servicePriceUnit,
  serviceQuote,
} from "../servicePackages";
const day = { pricing_model: "fixed", duration_min: 480, fixed_start_time: null };
const night = { pricing_model: "fixed", duration_min: 360, fixed_start_time: "18:00:00" };
describe("fixed package display and quotes", () => {
  it("quotes one rate and exact duration for day and night", () => {
    expect(serviceQuote(day, 1000, 2)).toEqual({ subtotal: 1000, durationMinutes: 480 });
    expect(serviceQuote(night, 900, 8)).toEqual({ subtotal: 900, durationMinutes: 360 });
  });
  it("keeps the hourly path and chosen duration unchanged", () => {
    expect(serviceQuote({ pricing_model: "hourly", duration_min: 60 }, 100, 4)).toEqual({
      subtotal: 400,
      durationMinutes: 240,
    });
    expect(servicePriceUnit({ pricing_model: "hourly" }).key).toBe("pricePicker.hourUnit");
  });
  it("uses duration/start rather than a catalog slug for labels", () => {
    expect(servicePriceUnit(day).key).toBe("packages.fullDayUnit");
    expect(servicePriceUnit(night).key).toBe("packages.overnightUnit");
    expect(
      packageLabel({ pricing_model: "fixed", duration_min: 120, fixed_start_time: "10:00" }),
    ).toEqual({
      key: "packages.timed",
      values: { hours: 2, hoursLabel: "ساعتين", start: "10:00", end: "12:00" },
    });
  });
  it("labels 12-hour overnight elder care through the next morning", () => {
    const elderOvernight = {
      pricing_model: "fixed",
      duration_min: 720,
      fixed_start_time: "18:00:00",
    };
    expect(packageLabel(elderOvernight)).toEqual({
      key: "packages.timedNextDay",
      values: { hours: 12, hoursLabel: "12 ساعة", start: "18:00", end: "06:00" },
    });
    expect(servicePriceUnit(elderOvernight).key).toBe("packages.timedNextDayUnit");
  });
  it("keeps 6-hour night and 8-hour day packages on same-day labels", () => {
    expect(packageLabel(night).key).toBe("packages.overnight");
    expect(
      packageLabel({ pricing_model: "fixed", duration_min: 480, fixed_start_time: "08:00" }).values
        .end,
    ).toBe("16:00");
  });
  it.each([
    ["2026-01-15", "16:00:00.000Z"],
    ["2026-07-15", "15:00:00.000Z"],
  ])("honors Cairo's offset on %s", (day, end) => {
    const [y, m, d] = day.split("-").map(Number);
    expect(cairoWallTime(new Date(y, m - 1, d), "18:00").toISOString()).toBe(`${day}T${end}`);
  });
  it("supports 24:00 as the next day's boundary", () => {
    expect(cairoWallTime(new Date(2026, 0, 15), "24:00").toISOString()).toBe(
      "2026-01-15T22:00:00.000Z",
    );
  });
  it("filters available instants to 18:00 Cairo without inventing slots", () => {
    const slots = [
      { start: new Date("2026-07-15T14:00:00Z") },
      { start: new Date("2026-07-15T15:00:00Z") },
    ];
    expect(filterFixedStartSlots(slots, night)).toEqual([slots[1]]);
    expect(filterFixedStartSlots([], night)).toEqual([]);
    expect(filterFixedStartSlots(slots, day)).toBe(slots);
    expect(
      filterFixedStartSlots(slots, { pricing_model: "hourly", fixed_start_time: "18:00" }),
    ).toBe(slots);
  });
});

it.each(["ar", "en"])(
  "never shows a wall-clock hour above 24 in rendered package labels (%s)",
  (language) => {
    const packs = (language === "ar" ? ar : en).packages;
    const samples = [
      packageLabel({ pricing_model: "fixed", duration_min: 720, fixed_start_time: "18:00" }),
      packageLabel(night),
      packageLabel({ pricing_model: "fixed", duration_min: 480, fixed_start_time: "08:00" }),
      packageLabel(day),
    ];
    const render = (template: string, values: Record<string, unknown>) =>
      template.replace(/\{\{(\w+)\}\}/g, (_, key: string) =>
        values[key] == null ? "" : String(values[key]),
      );
    for (const sample of samples) {
      const bodyKey = sample.key.replace("packages.", "") as keyof typeof packs;
      const unitKey = `${bodyKey}Unit` as keyof typeof packs;
      const text =
        render(String(packs[bodyKey]), sample.values ?? {}) +
        render(String(packs[unitKey]), sample.values ?? {});
      expect(text).not.toMatch(/(2[5-9]|[3-9]\d):[0-5]\d/);
    }
  },
);

it("aligns overnight to 18:00 even when availability begins earlier", () => {
  expect(packageRuleStart("09:00:00", "18:00:00")).toBe("18:00:00");
  expect(packageRuleStart("19:00:00", "18:00:00")).toBeNull();
  expect(packageRuleStart("09:00:00")).toBe("09:00:00");
});
