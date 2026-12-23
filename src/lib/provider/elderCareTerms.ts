import type { SupabaseClient } from "@supabase/supabase-js";

export type ElderCareCareType = "nurse" | "companion";

export type ElderCareTermsInput = {
  care_type: ElderCareCareType;
  skills: string[];
};

/** «زيارة تمريض منزلية»: nurses only. The database refuses it for a companion everywhere. */
export const NURSE_ONLY_ELDER_SERVICE = "elderly-companionship";

/** False only for the nursing visit with a companion; every other service is open to both. */
export function careTypeOffersService(
  careType: ElderCareCareType | "" | null | undefined,
  serviceSlug: string | null | undefined,
): boolean {
  return careType !== "companion" || serviceSlug !== NURSE_ONLY_ELDER_SERVICE;
}

/** Matches `public.settings` value for `elder_care_allow_companions` and the settings query. */
export function elderCareAllowCompanionsFromSetting(value: unknown): boolean {
  if (value === true || value === "true") return true;
  if (value === false || value === "false") return false;
  if (value && typeof value === "object" && "enabled" in (value as object)) {
    return Boolean((value as { enabled?: boolean }).enabled);
  }
  return false;
}

export function selectableElderCareCareTypes(
  allowCompanions: boolean,
): readonly ElderCareCareType[] {
  return allowCompanions ? ["nurse", "companion"] : ["nurse"];
}

export function elderCareTermsInputValid(
  careType: ElderCareCareType | "" | null | undefined,
  options?: { allowCompanions?: boolean },
): careType is ElderCareCareType {
  const allowCompanions = options?.allowCompanions ?? true;
  if (careType === "nurse") return true;
  if (careType === "companion") return allowCompanions;
  return false;
}

export async function saveProviderElderCareTerms(
  client: Pick<SupabaseClient, "rpc">,
  terms: ElderCareTermsInput,
) {
  const { error } = await client.rpc("provider_set_elder_care_terms", {
    p_care_type: terms.care_type,
    p_skills: terms.skills,
  });
  if (error) throw error;
}

export function careTypeFromSnapshot(value: string | null | undefined): ElderCareCareType | "" {
  if (value === "nurse" || value === "companion") return value;
  return "";
}
