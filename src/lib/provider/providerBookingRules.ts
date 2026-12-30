import type { MyProvider } from "@/lib/provider/myProviderSelect";

export type ProviderBookingRules = {
  buffer_minutes: number;
  min_notice_hours: number;
  max_advance_days: number;
};

export type ProviderBookingRulesForm = {
  buffer_minutes: string;
  min_notice_hours: string;
  max_advance_days: string;
};

export const EMPTY_PROVIDER_BOOKING_RULES_FORM: ProviderBookingRulesForm = {
  buffer_minutes: "",
  min_notice_hours: "",
  max_advance_days: "",
};

type BookingRuleKey = keyof ProviderBookingRules;

const BOOKING_RULE_KEYS: readonly BookingRuleKey[] = [
  "buffer_minutes",
  "min_notice_hours",
  "max_advance_days",
];

export function readProviderBookingRules(
  provider:
    Pick<MyProvider, "buffer_minutes" | "min_notice_hours" | "max_advance_days"> | null | undefined,
): ProviderBookingRules | null {
  if (!provider) return null;
  const { buffer_minutes, min_notice_hours, max_advance_days } = provider;
  if (
    typeof buffer_minutes !== "number" ||
    typeof min_notice_hours !== "number" ||
    typeof max_advance_days !== "number"
  ) {
    return null;
  }
  return { buffer_minutes, min_notice_hours, max_advance_days };
}

export function providerBookingRulesToForm(rules: ProviderBookingRules): ProviderBookingRulesForm {
  return {
    buffer_minutes: String(rules.buffer_minutes),
    min_notice_hours: String(rules.min_notice_hours),
    max_advance_days: String(rules.max_advance_days),
  };
}

export function readProviderBookingRulesForm(
  provider: Parameters<typeof readProviderBookingRules>[0],
): ProviderBookingRulesForm | null {
  const rules = readProviderBookingRules(provider);
  return rules ? providerBookingRulesToForm(rules) : null;
}

function clampRuleValue(key: BookingRuleKey, parsed: number): number {
  if (key === "max_advance_days") return Math.max(1, parsed || 1);
  return Math.max(0, parsed || 0);
}

export function providerBookingRulesPatch(
  baseline: ProviderBookingRulesForm,
  current: ProviderBookingRulesForm,
): Partial<ProviderBookingRules> | null {
  const patch: Partial<ProviderBookingRules> = {};
  let changed = false;
  for (const key of BOOKING_RULE_KEYS) {
    if (current[key] === baseline[key]) continue;
    const parsed = Number.parseInt(current[key], 10);
    patch[key] = clampRuleValue(key, Number.isFinite(parsed) ? parsed : 0);
    changed = true;
  }
  return changed ? patch : null;
}

export function providerBookingRulesNumericPatch(
  baseline: ProviderBookingRules,
  next: ProviderBookingRules,
): Partial<ProviderBookingRules> | null {
  const patch: Partial<ProviderBookingRules> = {};
  let changed = false;
  for (const key of BOOKING_RULE_KEYS) {
    if (next[key] === baseline[key]) continue;
    patch[key] = next[key];
    changed = true;
  }
  return changed ? patch : null;
}
