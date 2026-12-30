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
  [/ELDER_CARE_NURSE_ONLY_SERVICE/, "common.rpcErrors.elderCareNurseOnlyService"],
  [/ELDER_CARE_OPEN_NURSING_BOOKINGS/, "common.rpcErrors.elderCareOpenNursingBookings"],
  [/Provider authorization required/i, "common.rpcErrors.providerAuthRequired"],
  [/RESCHEDULE_SLOT_OUT_OF_HOURS/, "reschedule.errors.slotOutOfHours"],
  [/RESCHEDULE_SLOT_BUSY/, "reschedule.errors.slotBusy"],
  [/RESCHEDULE_SLOT_UNAVAILABLE/, "reschedule.errors.slotTaken"],
  [/ONLINE_LESSON_MODIFICATION_CLOSED/, "common.rpcErrors.onlineLessonModificationClosed"],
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
  const range = /ELDER_CARE_(?:COMPANION|TYPE)_PRICE_OUT_OF_RANGE: min=([\d.]+) max=([\d.]+)/.exec(
    message,
  );
  return range ? { min: range[1]!, max: range[2]! } : {};
}

/**
 * Reschedule errors (request_reschedule / respond_reschedule), shared by web and app.
 * The server prefixes slot refusals with a stable code (RESCHEDULE_SLOT_*); the
 * older English texts are still matched for safety.
 */
const RESCHEDULE_RULES: Array<[RegExp, string]> = [
  [/ONLINE_LESSON_MODIFICATION_CLOSED/, "common.rpcErrors.onlineLessonModificationClosed"],
  [/RESCHEDULE_SLOT_OUT_OF_HOURS/, "reschedule.errors.slotOutOfHours"],
  [/RESCHEDULE_SLOT_BUSY/, "reschedule.errors.slotBusy"],
  [/RESCHEDULE_SLOT_UNAVAILABLE/, "reschedule.errors.slotTaken"],
  [/no longer open|already been resolved|cannot be cancelled/i, "reschedule.errors.notOpen"],
  [/same session length/i, "reschedule.errors.sameLength"],
  [/can no longer be rescheduled/i, "reschedule.errors.notReschedulable"],
  [/reason is required/i, "reschedule.errors.reasonRequired"],
  [
    /too close to another booking|unavailable during this time|unavailable on this date|outside the provider|does not meet the provider|too far in the future|span past midnight|SLOT_UNAVAILABLE|exclusion constraint/i,
    "reschedule.errors.slotTaken",
  ],
  [/invalid proposed time|valid counter-proposed time/i, "reschedule.errors.invalidTime"],
  [
    /only the (customer|provider)|not found|permission denied|row-level security/i,
    "reschedule.errors.notAllowed",
  ],
];

function errorText(error: unknown): string {
  if (!error || typeof error !== "object") return String(error ?? "");
  const parts: string[] = [];
  for (const field of ["message", "details", "hint", "code"] as const) {
    const value = (error as Record<string, unknown>)[field];
    if (typeof value === "string" && value.trim()) parts.push(value);
  }
  return parts.join(" ");
}

/** i18n key for a failed reschedule RPC. */
export function rescheduleErrorKey(error: unknown): string {
  const text = errorText(error);
  for (const [pattern, key] of RESCHEDULE_RULES) if (text && pattern.test(text)) return key;
  if (error && typeof error === "object" && (error as { code?: unknown }).code === "42501") {
    return "reschedule.errors.notAllowed";
  }
  return "common.somethingWentWrong";
}
