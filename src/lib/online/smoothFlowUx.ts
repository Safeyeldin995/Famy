import { cancellationPolicyForMode } from "@/lib/customerWallet/cancellationPolicy";
import { cancellationHoursParams } from "@/lib/i18n/arabicHours";
import { formatEGP } from "@/lib/format";

/** Product PO v1: request → confirm → pay → join on web (parity with mobile smooth flow). */
export const ONLINE_LESSON_FLOW_STEPS = ["request", "confirm", "pay", "join"] as const;

export type OnlineLessonFlowStep = (typeof ONLINE_LESSON_FLOW_STEPS)[number];

/** Checkout applies wallet balance before card (one-tap when card saved). */
export const ONLINE_WEB_WALLET_FIRST_CHECKOUT = true;

export function onlineCancellationPolicyForWeb() {
  return cancellationPolicyForMode(null, "online");
}

type PolicySlice = { free_cancel_hours: number; fee_value: number; fee_mode: string };
type Translate = (key: string, values?: Record<string, unknown>) => string;

/**
 * The online cancellation sentence for a policy (#720): from i18n, for a
 * percent fee, a fixed fee or no fee, with no hard-coded copy.
 */
export function onlineCancelPolicySummary(slice: PolicySlice, t: Translate): string {
  const hours = Number(slice.free_cancel_hours) || 0;
  const fee = Number(slice.fee_value) || 0;
  const hoursParams = cancellationHoursParams(hours);
  if (fee <= 0) return t("onlineWeb.cancelPolicy.summaryFree");
  if (slice.fee_mode === "percent") {
    return t("onlineWeb.cancelPolicy.summaryPercent", { ...hoursParams, percent: fee });
  }
  return t("onlineWeb.cancelPolicy.summaryFixed", { ...hoursParams, fee: formatEGP(fee) });
}

/** The default online policy, for screens that render before the setting loads. */
export function onlineWebCancelPolicySummary(t: Translate): string {
  return onlineCancelPolicySummary(onlineCancellationPolicyForWeb(), t);
}
