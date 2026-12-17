/**
 * The server's missing-items list (provider_onboarding_requirements, returned by
 * provider_submit_onboarding as `missing`, attached by useSubmitOnboarding as
 * `completionMissing`) mapped to where the apply wizard
 * asks for each item. This only says WHERE to send the applicant; WHAT is required
 * stays on the server (no client copy of the rules).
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

const PLACES: Record<string, [ApplyStepNumber, string, string]> = {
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
  gender_required: [2, "apply-gender", "services"],
  elder_care_type_required: [2, "apply-care-type", "services"],
  elder_care_companion_unavailable: [2, "apply-care-type", "services"],
  experience_incomplete: [2, "apply-services", "services"],
  duplicate_reference_phones: [3, "apply-agree", "agreement"],
  national_id_required: [3, "apply-id-front", "idFront"],
  nursing_documents_required: [3, "apply-nursing-nursing_syndicate_card", "nursing"],
  accuracy_confirmation_required: [3, "apply-agree", "agreement"],
};

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

/**
 * Every missing code a refused submit carries: the full `completionMissing` list when the
 * server sent it, else the one-per-section `completionErrors` (older servers, or the phone
 * check that raises before the list).
 */
export function readMissingCodes(error: unknown): string[] {
  if (!error || typeof error !== "object") return [];
  const e = error as { completionMissing?: unknown; completionErrors?: unknown };
  const missing = stringList(e.completionMissing);
  if (missing.length > 0) return missing;
  const errors = e.completionErrors;
  if (!errors || typeof errors !== "object") return [];
  return stringList(Object.values(errors as Record<string, unknown>));
}

/** Each missing code once, in wizard order; unknown codes go to the last step. */
export function serverMissingItems(codes: string[]): ServerMissingItem[] {
  return [...new Set(codes)]
    .map((code) => {
      const [step, targetId, anchor] = PLACES[code] ?? [3, "apply-agree", "agreement"];
      return { code, step, targetId, anchor };
    })
    .sort((a, b) => a.step - b.step);
}

export function serverMissingLabelKey(code: string) {
  return `pro.onboardingWizard.errors.${code}`;
}
