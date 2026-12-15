const KNOWN_MESSAGES: Array<[RegExp, string]> = [
  [/already have an open support request/i, "common.rpcErrors.openSupportRequest"],
  [/already progressed and can no longer be cancelled/i, "common.rpcErrors.bookingProgressed"],
  [/no-show can only be reported while/i, "common.rpcErrors.noShowWindow"],
  [/read-only while under review/i, "common.rpcErrors.underReview"],
  [/BABYSITTING_EXTRA_CHILD_PRICE_INVALID/, "common.rpcErrors.extraChildPriceInvalid"],
  [/ELDER_CARE_TYPE_REQUIRED/, "common.rpcErrors.elderCareTypeRequired"],
  [/ELDER_CARE_SKILL_INVALID/, "common.rpcErrors.elderCareSkillInvalid"],
  [/ELDER_CARE_COMPANION_PRICE_OUT_OF_RANGE/, "common.rpcErrors.elderCareCompanionPriceOutOfRange"],
  [/ELDER_CARE_TYPE_PRICE_OUT_OF_RANGE/, "common.rpcErrors.elderCareTypePriceOutOfRange"],
  [/Provider authorization required/i, "common.rpcErrors.providerAuthRequired"],
];

/** i18n key for a failed RPC. Known database messages get their own text; the rest fall back to the generic one. */
export function rpcErrorKey(error: unknown): string {
  const message =
    error && typeof error === "object" && "message" in error
      ? String((error as { message?: unknown }).message ?? "")
      : String(error ?? "");
  for (const [pattern, key] of KNOWN_MESSAGES) if (pattern.test(message)) return key;
  return "common.somethingWentWrong";
}

/**
 * Interpolation values for a known RPC message, e.g. the allowed range in
 * "ELDER_CARE_COMPANION_PRICE_OUT_OF_RANGE: min=100 max=200". Pass them to t()
 * together with rpcErrorKey(error).
 */
export function rpcErrorParams(error: unknown): Record<string, string> {
  const message =
    error && typeof error === "object" && "message" in error
      ? String((error as { message?: unknown }).message ?? "")
      : String(error ?? "");
  const range = /ELDER_CARE_(?:COMPANION|TYPE)_PRICE_OUT_OF_RANGE: min=([\d.]+) max=([\d.]+)/.exec(message);
  return range ? { min: range[1]!, max: range[2]! } : {};
}
