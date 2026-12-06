export type ApplyServiceCategory = {
  id: string;
  category?: { slug?: string | null } | null;
};

export const APPLY_NURSING_DOCUMENT_TYPES = [
  "nursing_syndicate_card",
  "nursing_qualification",
] as const;

export type ApplyNursingDocumentType = (typeof APPLY_NURSING_DOCUMENT_TYPES)[number];

export function selectedIncludesElderCare(
  services: ApplyServiceCategory[],
  selectedServiceIds: string[],
): boolean {
  const selected = new Set(selectedServiceIds);
  return services.some((s) => selected.has(s.id) && s.category?.slug === "elderly-care");
}

export function applyIdentityStepReady(
  draft: {
    front: boolean;
    back: boolean;
    agreed: boolean;
    nursingSyndicate: boolean;
    nursingQualification: boolean;
  },
  services: ApplyServiceCategory[],
  selectedServiceIds: string[],
): boolean {
  if (!draft.front || !draft.back || !draft.agreed) return false;
  if (!selectedIncludesElderCare(services, selectedServiceIds)) return true;
  return draft.nursingSyndicate && draft.nursingQualification;
}

export function nursingCapturedFromDocuments(documents: { type: string; status: string }[]): {
  nursingSyndicate: boolean;
  nursingQualification: boolean;
} {
  const ok = (type: ApplyNursingDocumentType) =>
    documents.some((d) => d.type === type && d.status !== "rejected");
  return {
    nursingSyndicate: ok("nursing_syndicate_card"),
    nursingQualification: ok("nursing_qualification"),
  };
}
