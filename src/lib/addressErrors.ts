/** Stable code the database raises when an open booking still uses the address. */
export const ADDRESS_IN_USE_BY_OPEN_BOOKING = "ADDRESS_IN_USE_BY_OPEN_BOOKING";

/** Pin coordinates are not inside the zone named on the address row (#1098). */
export const ADDRESS_PIN_OUTSIDE_CHOSEN_AREA = "ADDRESS_PIN_OUTSIDE_CHOSEN_AREA";

/** i18n key for a failed address delete (web and mobile share it). */
export function addressDeleteErrorKey(error: unknown): string {
  const message =
    error && typeof error === "object" && "message" in error
      ? String((error as { message?: unknown }).message ?? "")
      : String(error ?? "");
  if (message.includes(ADDRESS_IN_USE_BY_OPEN_BOOKING)) return "addresses.inUseByOpenBooking";
  return "common.somethingWentWrong";
}

/** i18n key for a failed address save when the map pin and chosen area disagree. */
export function addressSaveErrorKey(error: unknown): string {
  const message =
    error && typeof error === "object" && "message" in error
      ? String((error as { message?: unknown }).message ?? "")
      : String(error ?? "");
  if (message.includes(ADDRESS_PIN_OUTSIDE_CHOSEN_AREA)) {
    return "addresses.pinOutsideChosenArea";
  }
  return "common.somethingWentWrong";
}

type AddressSaveTranslator = (
  key: string,
  options?: { area?: string },
) => string;

/** User-facing save failure copy, including the chosen area for pin mismatch. */
export function addressSaveErrorMessage(
  t: AddressSaveTranslator,
  error: unknown,
  areaLabel?: string | null,
): string {
  const key = addressSaveErrorKey(error);
  if (key === "addresses.pinOutsideChosenArea" && areaLabel?.trim()) {
    return t(key, { area: areaLabel });
  }
  if (key === "common.somethingWentWrong") {
    return t("setup.saveFailed");
  }
  return t(key);
}
