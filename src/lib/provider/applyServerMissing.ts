import type { SupabaseClient } from "@supabase/supabase-js";
import type { SubmitCompletion } from "./changesHomeModel";
import { isEgyptGovernorateCode } from "../geo/egyptGovernorates";
import { resumeApplyStep } from "./applyServiceDoors";

/**
 * The server's missing-items list (provider_onboarding_requirements, returned by
 * provider_onboarding_submittable (useProviderSubmittable) and by a refused
 * provider_submit_onboarding as `missing`)
 * mapped to where the apply wizard asks for each item. This only says WHERE to send the
 * applicant; WHAT is required stays on the server (no client copy of the rules). The web and
 * app wizards both read readiness through this file.
 */
export type ApplyStepNumber = 1 | 2 | 3;
export type ServerMissingItem = {
  /** Server code, also the i18n key under pro.onboardingWizard.errors. */
  code: string;
  step: ApplyStepNumber;
  /** Web field id to focus. */
  targetId: string;
  /** Mobile section anchor (the sections the app wizard measures). */
  anchor: string;
};

/**
 * Every code provider_onboarding_requirements can return (plus phone_unverified, raised by
 * provider_submit_onboarding), with the step, web field and app section that ask for it.
 * A unit test fails when the SQL list gains a code that is not here.
 */
export const APPLY_REQUIREMENT_PLACES: Readonly<
  Record<string, readonly [ApplyStepNumber, string, string]>
> = {
  legal_name_required: [1, "apply-name", "top"],
  phone_required: [1, "apply-name", "top"],
  phone_unverified: [1, "apply-name", "top"],
  personal_details_incomplete: [1, "apply-birth-date", "top"],
  profile_photo_required: [1, "apply-photo", "top"],
  governorate_required: [1, "apply-governorate", "top"],
  service_required: [2, "apply-services", "services"],
  provider_price_invalid: [2, "apply-services", "services"],
  zone_required: [2, "apply-zones", "zones"],
  babysitting_details_required: [2, "apply-babysitting", "services"],
  teaching_required: [2, "apply-teaching", "apply-teaching"],
  gender_required: [2, "apply-gender", "services"],
  elder_care_type_required: [2, "apply-care-type", "services"],
  elder_care_companion_unavailable: [2, "apply-care-type", "services"],
  elder_care_nurse_only_service: [2, "apply-care-type", "services"],
  experience_incomplete: [2, "apply-services", "services"],
  duplicate_reference_phones: [3, "apply-agree", "agreement"],
  national_id_required: [3, "apply-id-front", "idFront"],
  nursing_documents_required: [3, "apply-nursing-nursing_syndicate_card", "nursing"],
  accuracy_confirmation_required: [3, "apply-agree", "agreement"],
};

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

/** Codes from a completion object: the full `missing` list, else one per section in `errors`. */
export function requirementCodes(completion: unknown): string[] {
  if (!completion || typeof completion !== "object") return [];
  const c = completion as { missing?: unknown; errors?: unknown };
  const missing = stringList(c.missing);
  if (missing.length > 0) return missing;
  if (!c.errors || typeof c.errors !== "object") return [];
  return stringList(Object.values(c.errors as Record<string, unknown>));
}

/**
 * Every missing code a refused submit carries: the full `completionMissing` list when the
 * server sent it, else the one-per-section `completionErrors` (older servers, or the phone
 * check that raises before the list).
 */
export function readMissingCodes(error: unknown): string[] {
  if (!error || typeof error !== "object") return [];
  const e = error as { completionMissing?: unknown; completionErrors?: unknown };
  return requirementCodes({ missing: e.completionMissing, errors: e.completionErrors });
}

/** Each missing code once, in wizard order; unknown codes go to the last step. */
export function serverMissingItems(codes: string[]): ServerMissingItem[] {
  return [...new Set(codes)]
    .map((code) => {
      const [step, targetId, anchor] = APPLY_REQUIREMENT_PLACES[code] ?? [
        3,
        "apply-agree",
        "agreement",
      ];
      return { code, step, targetId, anchor };
    })
    .sort((a, b) => a.step - b.step);
}

export function serverMissingLabelKey(code: string) {
  return `pro.onboardingWizard.errors.${code}`;
}

/**
 * The items that stop the applicant at `step`: Next needs this step and the ones before it;
 * submit (step 3) needs everything. The first item is where the wizard sends the applicant.
 */
export function applyBlockingItems(step: number, items: ServerMissingItem[]): ServerMissingItem[] {
  return step >= 3 ? items : items.filter((item) => item.step <= step);
}

/** The draft fields the wizard shows for the items the applicant fills in on screen. */
export type ApplyFilledDraft = {
  name: string;
  birthDate?: string | null;
  governorate: string;
  hasPhoto?: boolean;
  zones: string[];
  services: string[];
  gender?: string;
  maxChildren?: number | null;
  ageGroups?: string[];
  front: boolean;
  back: boolean;
  nursingSyndicate: boolean;
  nursingQualification: boolean;
  agreed: boolean;
};

/**
 * True once the applicant has filled in, on screen, the field a server item points to. It does
 * not decide what is required (the server does); it only stops showing an item the applicant has
 * just answered. The server checks again on Next and on submit.
 */
export function applyItemFilled(code: string, draft: ApplyFilledDraft): boolean {
  switch (code) {
    case "legal_name_required":
      return !!draft.name.trim();
    case "personal_details_incomplete":
      return !!draft.birthDate;
    case "governorate_required":
      return isEgyptGovernorateCode(draft.governorate);
    case "profile_photo_required":
      return !!draft.hasPhoto;
    case "zone_required":
      return draft.zones.length > 0;
    case "service_required":
      return draft.services.length > 0;
    case "gender_required":
      return !!draft.gender;
    case "babysitting_details_required":
      return (draft.maxChildren ?? 1) >= 1 && (draft.ageGroups?.length ?? 0) > 0;
    case "national_id_required":
      return draft.front && draft.back;
    case "nursing_documents_required":
      return draft.nursingSyndicate && draft.nursingQualification;
    case "accuracy_confirmation_required":
      return draft.agreed;
    default:
      return false;
  }
}

/**
 * The server items the wizard lists at `step`: those that stop it, minus the ones the applicant
 * has filled in since the server answered (`answered` is the draft the server's list was read
 * for). An item the server still lists for a field that was already filled stays visible.
 */
export function applyShownItems(
  step: number,
  items: ServerMissingItem[],
  draft: ApplyFilledDraft,
  answered: ApplyFilledDraft,
): ServerMissingItem[] {
  return applyBlockingItems(step, items).filter(
    (item) => !applyItemFilled(item.code, draft) || applyItemFilled(item.code, answered),
  );
}

/** Where a returning applicant continues: the first step the server still misses something in. */
export function applyResumeStep(codes: string[]): ApplyStepNumber {
  const items = serverMissingItems(codes);
  return resumeApplyStep({
    basicsReady: !items.some((item) => item.step === 1),
    servicesReady: !items.some((item) => item.step === 2),
  });
}

/**
 * The server's current answer for the applicant (provider_onboarding_submittable): the call
 * behind useProviderSubmittable on web and app, also used by the apply wizards after a save.
 */
export async function fetchProviderSubmittable(
  client: Pick<SupabaseClient, "rpc">,
  providerId: string,
): Promise<SubmitCompletion> {
  const { data, error } = await client.rpc("provider_onboarding_submittable", {
    p_provider_id: providerId,
  });
  if (error) throw error;
  return data as unknown as SubmitCompletion;
}
