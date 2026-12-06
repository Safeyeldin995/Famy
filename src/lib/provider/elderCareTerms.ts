import type { SupabaseClient } from "@supabase/supabase-js";

export type ElderCareCareType = "nurse" | "companion";

export type ElderCareTermsInput = {
  care_type: ElderCareCareType;
  skills: string[];
};

export function elderCareTermsInputValid(
  careType: ElderCareCareType | "" | null | undefined,
): careType is ElderCareCareType {
  return careType === "nurse" || careType === "companion";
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
