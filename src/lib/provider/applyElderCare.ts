export type ApplyServiceCategory = {
  id: string;
  category?: { slug?: string | null } | null;
};

export const APPLY_NURSING_DOCUMENT_TYPES = [
  "nursing_syndicate_card",
  "nursing_qualification",
] as const;

export type ApplyNursingDocumentType = (typeof APPLY_NURSING_DOCUMENT_TYPES)[number];

export type ApplyCareType = "nurse" | "companion";

/**
 * Hourly price range for companions («مرافق / مرافقة»), set by the Product Owner.
 * While it is null the companion option stays hidden and elder care applicants apply as nurses.
 * Set it to `{ min, max }` to show the option and to bound the companion price.
 */
export const COMPANION_PRICE_RANGE: { min: number; max: number } | null = null;

export function companionOptionAvailable(
  range: { min: number; max: number } | null = COMPANION_PRICE_RANGE,
): boolean {
  return range !== null && range.min > 0 && range.max >= range.min;
}

export function selectedIncludesElderCare(
  services: ApplyServiceCategory[],
  selectedServiceIds: string[],
): boolean {
  const selected = new Set(selectedServiceIds);
  return services.some((s) => selected.has(s.id) && s.category?.slug === "elderly-care");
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
