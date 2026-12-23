import { describe, expect, it } from "vitest";
import {
  careTermsToSave,
  servicesForCareType,
  withCareType,
  withoutNurseOnlyServices,
  type ApplyDraft,
  type ApplyService,
} from "../applyDraft";
import { careTypeOffersService } from "../elderCareTerms";

const elder = (id: string, slug: string): ApplyService => ({
  id,
  slug,
  name_en: id,
  name_ar: id,
  category: { slug: "elderly-care" },
});
const services = [
  elder("visit", "elderly-companionship"),
  elder("daily", "elderly-daily-assistance"),
  elder("overnight", "elderly-overnight-assistance"),
  elder("escort", "elderly-doctor-escort"),
];
const ids = (rows: ApplyService[]) => rows.map((s) => s.id);

describe("the home nursing visit is for nurses only", () => {
  it("a companion keeps daily care, overnight and doctor escort", () => {
    expect(ids(servicesForCareType(services, "companion"))).toEqual([
      "daily",
      "overnight",
      "escort",
    ]);
    expect(servicesForCareType(services, "nurse")).toHaveLength(4);
    expect(servicesForCareType(services, null)).toHaveLength(4);
    expect(careTypeOffersService("companion", "elderly-companionship")).toBe(false);
    expect(careTypeOffersService("nurse", "elderly-companionship")).toBe(true);
    expect(careTypeOffersService("companion", "hourly-babysitting")).toBe(true);
  });

  it("choosing companion drops a visit that was already picked or restored", () => {
    const draft = { careType: "companion" as const, services: ["visit", "daily"], name: "A" };
    expect(withoutNurseOnlyServices(draft, services).services).toEqual(["daily"]);
    const nurse = { ...draft, careType: "nurse" as const };
    expect(withoutNurseOnlyServices(nurse, services)).toBe(nurse);
  });

  it("a price outside the new type's range starts again inside it", () => {
    const priced = services.map((s) => ({ ...s, minimum_price: 280, maximum_price: 1200 }));
    const draft = {
      careType: "nurse",
      services: ["daily", "visit"],
      prices: { daily: 700, visit: 700 },
    } as unknown as ApplyDraft;
    const range = { min: 100, max: 200 };
    const companion = withCareType(draft, "companion", priced, range);
    expect(companion.services).toEqual(["daily"]);
    expect(companion.prices.daily).toBeGreaterThanOrEqual(100);
    expect(companion.prices.daily).toBeLessThanOrEqual(200);
    expect(withCareType(companion, "companion", priced, range).prices).toEqual(companion.prices);
    expect(withCareType(companion, "nurse", priced, range).prices.daily).toBeGreaterThanOrEqual(
      280,
    );
  });

  it("saves the care type when elder care is picked, or when a saved visit must go", () => {
    const saved = (id: string) => [{ service_id: id }];
    const companion = { careType: "companion" as const };
    expect(careTermsToSave({ ...companion, services: ["daily"] }, services, [])).toBe("companion");
    expect(careTermsToSave({ ...companion, services: [] }, services, saved("visit"))).toBe(
      "companion",
    );
    expect(careTermsToSave({ ...companion, services: [] }, services, saved("daily"))).toBeNull();
    expect(careTermsToSave({ careType: null, services: ["daily"] }, services, [])).toBeNull();
  });
});
