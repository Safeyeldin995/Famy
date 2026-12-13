export type OnboardingReference = {
  full_name: string;
  relationship: string;
  phone: string;
  notes: string;
};

export function isReferenceComplete(ref: OnboardingReference): boolean {
  return Boolean(ref.full_name.trim() && ref.relationship.trim() && ref.phone.trim());
}

export function isReferenceEmpty(ref: OnboardingReference): boolean {
  return ![ref.full_name, ref.relationship, ref.phone, ref.notes].some((value) => value.trim());
}

export function buildReferencesPayload(
  ref1: OnboardingReference,
  ref2: OnboardingReference,
): { ok: true; references: OnboardingReference[] } | { ok: false; error: "ref1" | "ref2" } {
  // References are optional (PO, December 2026); a reference that is started must be complete.
  if (!isReferenceEmpty(ref1) && !isReferenceComplete(ref1)) return { ok: false, error: "ref1" };
  if (!isReferenceEmpty(ref2) && !isReferenceComplete(ref2)) return { ok: false, error: "ref2" };
  return { ok: true, references: [ref1, ref2].filter((ref) => !isReferenceEmpty(ref)) };
}

export function showSecondReference(
  ref: OnboardingReference,
  expanded: boolean,
  saved: boolean,
): boolean {
  return expanded || saved || !isReferenceEmpty(ref);
}
