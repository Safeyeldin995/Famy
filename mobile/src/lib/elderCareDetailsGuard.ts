/** Elder-care details belong only to elderly-care bookings; notes alone never qualify. */
export function isElderCareBooking(categorySlug: string | null | undefined): boolean {
  return categorySlug === "elderly-care";
}

function caregiverGenderWorthShowing(preference?: string | null): boolean {
  const p = (preference ?? "").toLowerCase();
  return p === "male" || p === "female";
}

export function hasElderCareDetailsToShow(input: {
  categorySlug?: string | null;
  hasParsedDetails: boolean;
  hasElder: boolean;
  caregiverGenderPreference?: string | null;
}): boolean {
  if (!isElderCareBooking(input.categorySlug)) return false;
  return Boolean(
    input.hasParsedDetails ||
    input.hasElder ||
    caregiverGenderWorthShowing(input.caregiverGenderPreference),
  );
}
