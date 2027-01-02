import type { AppliedCheckoutPromo } from "../promo/reconcileAppliedCheckoutPromo";
import { reconcileAppliedCheckoutPromo } from "../promo/reconcileAppliedCheckoutPromo";
import type { ServiceDeliveryMode } from "../online/serviceMode";
import { capabilitySessionPriceFromOption } from "./capabilitySessionPrice";
import type { TeachingCapabilityOption } from "./teachingCapabilities";
import {
  gateTutoringCapabilityRefreshBeforeSubmit,
  type TutoringCapabilitySubmitBlockReason,
} from "./tutoringCapabilitySubmitGate";

export type OnlineLessonRefreshSubmitNotice =
  TutoringCapabilitySubmitBlockReason | "promo_invalidated";

export type OnlineLessonRefreshSubmitResult =
  | { proceed: true; capability: TeachingCapabilityOption; promo: AppliedCheckoutPromo | null }
  | {
      proceed: false;
      notice: OnlineLessonRefreshSubmitNotice;
      capability: TeachingCapabilityOption | null;
      promo: AppliedCheckoutPromo | null;
      promoInvalidReason?: string;
    };

async function reconcilePromoForSubmit(
  appliedPromo: AppliedCheckoutPromo | null,
  subtotal: number,
  validatePromo: (
    code: string,
    subtotal: number,
  ) => Promise<{
    ok: boolean;
    promo_code_id?: string;
    discount_amount?: number;
    reason?: string;
  }>,
) {
  return reconcileAppliedCheckoutPromo(appliedPromo, subtotal, async (code, nextSubtotal) => {
    const result = await validatePromo(code, nextSubtotal);
    if (result.ok && result.promo_code_id != null && result.discount_amount != null) {
      return {
        ok: true,
        promo_code_id: result.promo_code_id,
        discount_amount: result.discount_amount,
      };
    }
    return { ok: false, reason: result.reason ?? "not_found" };
  });
}

export async function resolveOnlineLessonRefreshBeforeSubmit(input: {
  refetch: { isError: boolean; data?: readonly TeachingCapabilityOption[] | null };
  capabilityId: string;
  previousCapability: TeachingCapabilityOption;
  mode: ServiceDeliveryMode;
  eligibleCaps: (caps: readonly TeachingCapabilityOption[]) => readonly TeachingCapabilityOption[];
  appliedPromo: AppliedCheckoutPromo | null;
  validatePromo: (
    code: string,
    subtotal: number,
  ) => Promise<{
    ok: boolean;
    promo_code_id?: string;
    discount_amount?: number;
    reason?: string;
  }>;
}): Promise<OnlineLessonRefreshSubmitResult> {
  const gate = gateTutoringCapabilityRefreshBeforeSubmit(
    input.refetch,
    input.capabilityId,
    input.previousCapability,
    input.mode,
    input.eligibleCaps,
  );
  if (gate.ok) {
    const subtotal = capabilitySessionPriceFromOption(gate.capability, input.mode);
    const reconciled = await reconcilePromoForSubmit(
      input.appliedPromo,
      subtotal,
      input.validatePromo,
    );
    if (reconciled.promoInvalidated) {
      return {
        proceed: false,
        notice: "promo_invalidated",
        capability: gate.capability,
        promo: null,
        promoInvalidReason: reconciled.promoInvalidReason,
      };
    }
    if (reconciled.subtotalChanged) {
      return {
        proceed: false,
        notice: "session_price_changed",
        capability: gate.capability,
        promo: reconciled.promo,
      };
    }
    return { proceed: true, capability: gate.capability, promo: reconciled.promo };
  }
  if (gate.reason === "load_failed" || gate.reason === "capability_unavailable") {
    return { proceed: false, notice: gate.reason, capability: null, promo: input.appliedPromo };
  }
  const fresh = gate.capability;
  if (!fresh) {
    return {
      proceed: false,
      notice: "capability_unavailable",
      capability: null,
      promo: input.appliedPromo,
    };
  }
  const nextSubtotal = capabilitySessionPriceFromOption(fresh, input.mode);
  const reconciled = await reconcilePromoForSubmit(
    input.appliedPromo,
    nextSubtotal,
    input.validatePromo,
  );
  return {
    proceed: false,
    notice: reconciled.promoInvalidated ? "promo_invalidated" : "session_price_changed",
    capability: fresh,
    promo: reconciled.promo,
    promoInvalidReason: reconciled.promoInvalidReason,
  };
}
