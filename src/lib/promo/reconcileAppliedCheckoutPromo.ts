export type AppliedCheckoutPromo = {
  id: string;
  discount: number;
  code: string;
  /** Subtotal (session price) used when the code was last validated. */
  validatedSubtotal: number;
};

export type PromoValidationOutcome =
  { ok: true; promo_code_id: string; discount_amount: number } | { ok: false; reason: string };

export type ReconcileAppliedPromoResult = {
  promo: AppliedCheckoutPromo | null;
  /** Promo was dropped because it no longer validates at the new subtotal. */
  promoInvalidated: boolean;
  promoInvalidReason?: string;
  /** Session subtotal changed since the promo was applied. */
  subtotalChanged: boolean;
};

/** Re-validate an applied checkout promo when the lesson subtotal changes (issue #1093). */
export async function reconcileAppliedCheckoutPromo(
  applied: AppliedCheckoutPromo | null,
  nextSubtotal: number,
  validate: (code: string, subtotal: number) => Promise<PromoValidationOutcome>,
): Promise<ReconcileAppliedPromoResult> {
  if (!applied) {
    return { promo: null, promoInvalidated: false, subtotalChanged: false };
  }
  const subtotalChanged = applied.validatedSubtotal !== nextSubtotal;
  if (!subtotalChanged) {
    return { promo: applied, promoInvalidated: false, subtotalChanged: false };
  }
  const result = await validate(applied.code, nextSubtotal);
  if (!result.ok) {
    return {
      promo: null,
      promoInvalidated: true,
      promoInvalidReason: result.reason,
      subtotalChanged: true,
    };
  }
  return {
    promo: {
      id: result.promo_code_id,
      discount: result.discount_amount,
      code: applied.code,
      validatedSubtotal: nextSubtotal,
    },
    promoInvalidated: false,
    subtotalChanged: true,
  };
}
