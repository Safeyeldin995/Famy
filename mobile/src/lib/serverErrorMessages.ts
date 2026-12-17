/**
 * Maps known server error messages (raised in English by Postgres RPCs and
 * RLS) to translation keys, so the app never shows a raw English string.
 * Unknown errors fall back to `common.somethingWentWrong`.
 */

type Rule = { match: RegExp; key: string };

const PROVIDER_PAYMENT_RULES: Rule[] = [
  { match: /until the booking is completed/i, key: "payment.errors.notCompleted" },
  { match: /permission denied|row-level security|not allowed|admin only/i, key: "payment.errors.notAllowed" },
];

function errorText(error: unknown): string {
  if (!error || typeof error !== "object") return "";
  const parts: string[] = [];
  for (const field of ["message", "details", "hint", "code"] as const) {
    const value = (error as Record<string, unknown>)[field];
    if (typeof value === "string" && value.trim()) parts.push(value);
  }
  return parts.join(" ");
}

function keyFor(error: unknown, rules: Rule[], notAllowedKey: string): string {
  const text = errorText(error);
  for (const rule of rules) if (text && rule.match.test(text)) return rule.key;
  if (error && typeof error === "object" && (error as { code?: unknown }).code === "42501") {
    return notAllowedKey;
  }
  return "common.somethingWentWrong";
}

/** Reschedule errors use the shared mapping (same keys on web and app). */
export { rescheduleErrorKey } from "@shared/rpcErrorMessage";

export function providerPaymentErrorKey(error: unknown): string {
  return keyFor(error, PROVIDER_PAYMENT_RULES, "payment.errors.notAllowed");
}
