import type { AddressInput } from "./bookingQueries";

const blank = (v: unknown) => !String(v ?? "").trim();

/** True when the address form holds nothing the customer typed or picked. */
export function addressIsEmpty(value: AddressInput): boolean {
  return (
    blank(value.street) &&
    blank(value.area) &&
    value.lat == null &&
    value.lng == null &&
    blank(value.building) &&
    blank(value.floor) &&
    blank(value.apartment)
  );
}

/** True when the address form still matches the saved address. */
export function addressIsUnchanged(
  value: AddressInput,
  saved: Partial<AddressInput> & { line1?: string | null },
): boolean {
  const same = (a: unknown, b: unknown) => String(a ?? "").trim() === String(b ?? "").trim();
  return (
    same(value.street, saved.street ?? saved.line1) &&
    same(value.area, saved.area) &&
    same(value.lat, saved.lat) &&
    same(value.lng, saved.lng) &&
    same(value.building, saved.building) &&
    same(value.floor, saved.floor) &&
    same(value.apartment, saved.apartment)
  );
}

/**
 * Editing the name from the profile must not demand a full in-zone address.
 * First-time setup (no saved name yet) keeps the address requirement.
 */
export function canSaveNameOnly(input: {
  editingProfile: boolean;
  value: AddressInput;
  saved: (Partial<AddressInput> & { line1?: string | null }) | null | undefined;
}): boolean {
  if (!input.editingProfile) return false;
  if (addressIsEmpty(input.value)) return true;
  return !!input.saved && addressIsUnchanged(input.value, input.saved);
}
