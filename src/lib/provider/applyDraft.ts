import { needsServicePrice, buildPriceOptions } from "./priceOptions";
import {
  normalizeApplyWorkMode,
  serviceAllowedForMode,
  servicesForMode,
  type ApplyWorkMode,
} from "./applyWorkMode";
import {
  COMPANION_PRICE_RANGE,
  companionOptionAvailable,
  selectedIncludesElderCare,
  type ApplyCareType,
} from "./applyElderCare";
import { buildApplyReadiness, type ApplyReadinessItem } from "./applyReadiness";

export type ApplyService = {
  id: string;
  slug?: string | null;
  name_en: string;
  name_ar: string;
  category?: { slug?: string | null; online_allowed?: boolean | null } | null;
  online_allowed?: boolean | null;
  provider_pricing_allowed?: boolean | null;
  minimum_price?: number | null;
  maximum_price?: number | null;
  pricing_model?: string | null;
  duration_min?: number | null;
  fixed_start_time?: string | null;
};

export type ApplyDraft = {
  name: string;
  /** How the provider will work; online only needs no service zone. */
  mode: ApplyWorkMode;
  /** Governorate of residence (code); required for every provider. */
  governorate: string;
  zones: string[];
  services: string[];
  prices: Record<string, number | null>;
  front: boolean;
  back: boolean;
  agreed: boolean;
  nursingSyndicate: boolean;
  nursingQualification: boolean;
  /** Elder care only: asked in step 2 so the server can set care_type. */
  careType: ApplyCareType | null;
  /** Date of birth as YYYY-MM-DD, empty until chosen. */
  birthDate: string;
  hasPhoto: boolean;
  /** Babysitting only: most children in one booking (1 to 6). */
  maxChildren: number | null;
  /** Babysitting only: child age group codes the applicant cares for. */
  ageGroups: string[];
  /** Elder care only: "male" or "female", empty until chosen. */
  gender: string;
};

/** Work areas are asked in step 2 (next to the work mode); every other item keeps its own step. */
export function applyItemStep(item: ApplyReadinessItem): 1 | 2 | 3 {
  return item.id === "area" ? 2 : item.step;
}

/** The choices shown for elder care. The companion option stays hidden until its price range is set. */
export function elderCareChoices(range = COMPANION_PRICE_RANGE): ApplyCareType[] {
  return companionOptionAvailable(range) ? ["companion", "nurse"] : ["nurse"];
}

/** Services with the companion price range applied, so the price check follows the chosen care type. */
export function withCareTypeRange(
  services: ApplyService[],
  draft: Pick<ApplyDraft, "careType" | "services">,
  range = COMPANION_PRICE_RANGE,
): ApplyService[] {
  if (draft.careType !== "companion" || !companionOptionAvailable(range) || !range) return services;
  return services.map((s) =>
    selectedIncludesElderCare([s], [s.id]) && s.slug !== "elderly-overnight-assistance"
      ? { ...s, minimum_price: range.min, maximum_price: range.max }
      : s,
  );
}

export function applyReadinessFor(
  draft: ApplyDraft,
  services: ApplyService[],
  range: { min: number; max: number } | null = COMPANION_PRICE_RANGE,
) {
  return buildApplyReadiness(draft, withCareTypeRange(services, draft, range));
}

export function applyStepReady(
  step: number,
  draft: ApplyDraft,
  services: ApplyService[],
  range: { min: number; max: number } | null = COMPANION_PRICE_RANGE,
) {
  return applyReadinessFor(draft, services, range)
    .filter((item) => applyItemStep(item) === step)
    .every((item) => item.ok);
}

/** Saved services that are no longer in the draft (approved ones stay; only the admin removes them). */
export function servicesToRemove(
  saved: { service_id: string; status?: string | null }[],
  catalog: { id: string }[],
  draftServiceIds: string[],
): string[] {
  return saved
    .filter(
      (row) =>
        catalog.some((s) => s.id === row.service_id) &&
        !draftServiceIds.includes(row.service_id) &&
        row.status !== "approved",
    )
    .map((row) => row.service_id);
}

export function initialStepperPrice(min: number | null, max: number | null) {
  const options = buildPriceOptions(min, max);
  if (!options.length) return Math.min(max ?? Infinity, Math.max(50, min ?? 50));
  const midpoint = (min! + max!) / 2;
  return options.reduce((best, price) =>
    Math.abs(price - midpoint) < Math.abs(best - midpoint) ? price : best,
  );
}

export { needsServicePrice, normalizeApplyWorkMode, serviceAllowedForMode, servicesForMode };
export type { ApplyWorkMode };
