import { describe, expect, it } from "vitest";
import { reconcileAppliedCheckoutPromo } from "../reconcileAppliedCheckoutPromo";

const applied = { id: "p1", code: "SAVE10", discount: 25, validatedSubtotal: 250 };

describe("reconcileAppliedCheckoutPromo", () => {
  it("keeps promo when subtotal is unchanged", async () => {
    await expect(
      reconcileAppliedCheckoutPromo(applied, 250, async () => ({
        ok: true,
        promo_code_id: "p1",
        discount_amount: 99,
      })),
    ).resolves.toEqual({
      promo: applied,
      promoInvalidated: false,
      subtotalChanged: false,
    });
  });

  it("recomputes discount when subtotal changes and code still valid", async () => {
    await expect(
      reconcileAppliedCheckoutPromo(applied, 300, async () => ({
        ok: true,
        promo_code_id: "p1",
        discount_amount: 30,
      })),
    ).resolves.toEqual({
      promo: { id: "p1", code: "SAVE10", discount: 30, validatedSubtotal: 300 },
      promoInvalidated: false,
      subtotalChanged: true,
    });
  });

  it("clears promo when code fails at the new subtotal", async () => {
    await expect(
      reconcileAppliedCheckoutPromo(applied, 300, async () => ({
        ok: false,
        reason: "expired",
      })),
    ).resolves.toEqual({
      promo: null,
      promoInvalidated: true,
      promoInvalidReason: "expired",
      subtotalChanged: true,
    });
  });

  it("revalidates against validatedSubtotal when UI subtotal already matches server", async () => {
    await expect(
      reconcileAppliedCheckoutPromo(applied, 300, async () => ({
        ok: true,
        promo_code_id: "p1",
        discount_amount: 30,
      })),
    ).resolves.toEqual({
      promo: { id: "p1", code: "SAVE10", discount: 30, validatedSubtotal: 300 },
      promoInvalidated: false,
      subtotalChanged: true,
    });
  });
});