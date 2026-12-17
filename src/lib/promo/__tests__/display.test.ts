import { describe, expect, it } from "vitest";
import { promoDescription, promoDiscountLabel } from "../display";

const t = (key: string, opts?: Record<string, unknown>) => `${key}:${JSON.stringify(opts ?? {})}`;

describe("promo display (shared web and app)", () => {
  it("formats the percent value with the language's digits", () => {
    expect(promoDiscountLabel({ discount_type: "percentage", discount_value: 15 }, t, "en")).toBe(
      'promoCodes.discountPercent:{"value":"15"}',
    );
    expect(promoDiscountLabel({ discount_type: "percentage", discount_value: 15 }, t, "ar")).toBe(
      'promoCodes.discountPercent:{"value":"15"}',
    );
  });

  it("formats fixed amounts as EGP in the given language", () => {
    expect(promoDiscountLabel({ discount_type: "fixed", discount_value: 50 }, t, "en")).toBe(
      'promoCodes.discountFixed:{"amount":"EGP 50"}',
    );
    expect(promoDiscountLabel({ discount_type: "fixed", discount_value: 50 }, t, "ar")).toBe(
      'promoCodes.discountFixed:{"amount":"50 ج.م"}',
    );
  });

  it("falls back to the other language when the chosen description is empty", () => {
    const en = { description_en: "Summer", description_ar: "صيف" };
    expect(promoDescription(en, "ar")).toBe("صيف");
    expect(promoDescription(en, "en")).toBe("Summer");
    expect(promoDescription({ description_en: null, description_ar: "صيف" }, "en")).toBe("صيف");
    expect(promoDescription({ description_en: "Summer", description_ar: null }, "ar")).toBe(
      "Summer",
    );
  });
});
