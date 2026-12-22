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

/**
 * The saves send what is on screen, also an emptied field, so the server's readiness check
 * (provider_onboarding_requirements) judges the same draft the applicant sees. A cleared birth
 * date is sent as null (provider_save_onboarding_section clears it), never left out.
 */
export function applyPersonalPayload(draft: Pick<ApplyDraft, "name" | "birthDate">) {
  return { legal_name: draft.name, date_of_birth: draft.birthDate || null };
}

type SavedAgeGroup = { code: string; years_experience?: number | null; note?: string | null };

/** Babysitting details as shown: max children and every chosen age group, also none. */
export function applyBabysittingPayload(
  draft: Pick<ApplyDraft, "maxChildren" | "ageGroups">,
  saved: SavedAgeGroup[] = [],
) {
  return {
    max_children_per_booking: draft.maxChildren ?? 1,
    age_group_capabilities: draft.ageGroups.map((code) => {
      const row = saved.find((r) => r.code === code);
      return { code, years_experience: row?.years_experience ?? null, note: row?.note ?? null };
    }),
  };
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
