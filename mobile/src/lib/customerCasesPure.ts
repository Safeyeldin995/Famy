import { cancellationHoursParams } from "@shared/i18n/arabicHours";

/**
 * Pure rules for the customer "problem with this booking" sheet, mirroring the
 * database RPCs (report_no_show, open_booking_dispute, create_support_ticket).
 * The server remains the authority; these only decide which options to show.
 */

/** report_no_show accepts only these statuses (provider set off or arrived). */
export const NO_SHOW_ELIGIBLE_STATUSES = ["on_the_way", "arrived"] as const;

/** open_booking_dispute accepts only these statuses. */
export const DISPUTE_ELIGIBLE_STATUSES = [
  "on_the_way",
  "arrived",
  "arrival_confirmed",
  "in_progress",
  "completion_requested",
] as const;

const ACTIVE_CASE = new Set(["open", "info_requested"]);
const ACTIVE_TICKET = new Set(["open", "pending"]);

export type CaseLike = { status: string; category?: string | null };

export function hasActiveCase(rows: CaseLike[] | undefined | null): boolean {
  return (rows ?? []).some((r) => ACTIVE_CASE.has(r.status));
}

/**
 * True when an open/pending ticket exists. With a category, only tickets of that
 * category count (create_support_ticket rejects a second open ticket for the same
 * booking, user and category).
 */
export function hasActiveTicket(rows: CaseLike[] | undefined | null, category?: string): boolean {
  return (rows ?? []).some(
    (r) => ACTIVE_TICKET.has(r.status) && (category === undefined || r.category === category),
  );
}

/** Category the customer app uses for booking support tickets. */
export const BOOKING_SUPPORT_CATEGORY = "booking_issue";

/**
 * The provider's «العميل مش موجود» report on an in-person booking (#680). Same
 * rule as report_no_show: on the way or arrived, and no open report yet. It is
 * offered from the booking's start time, since nobody is late before then.
 */
export function providerCustomerNoShowOption(input: {
  bookingStatus: string | null | undefined;
  serviceMode: string | null | undefined;
  startAt: string | null | undefined;
  now: Date;
  noShowReports?: (CaseLike & { reported_party?: string | null })[] | null;
}): { canReport: boolean; reportOpen: boolean } {
  const inPerson = (input.serviceMode ?? "in_person") !== "online";
  // Any open report blocks a second one (the RPC refuses it); only a report about
  // the customer is the provider's own «بلاغك» line.
  const anyOpen = hasActiveCase(input.noShowReports);
  const reportOpen =
    inPerson &&
    hasActiveCase((input.noShowReports ?? []).filter((r) => r.reported_party === "customer"));
  const started =
    !!input.startAt &&
    Number.isFinite(+new Date(input.startAt)) &&
    input.now.getTime() >= +new Date(input.startAt);
  const canReport =
    inPerson &&
    started &&
    (NO_SHOW_ELIGIBLE_STATUSES as readonly string[]).includes(input.bookingStatus ?? "") &&
    !anyOpen;
  return { canReport, reportOpen };
}

export type ProblemOptions = {
  noShow: boolean;
  dispute: boolean;
  support: boolean;
};

/**
 * Which problem options a customer may use on an in-person booking right now.
 * Online lessons have their own in-call issue report, so they are excluded.
 */
export function customerProblemOptions(input: {
  bookingStatus: string | null | undefined;
  serviceMode: string | null | undefined;
  noShowReports?: CaseLike[] | null;
  disputes?: CaseLike[] | null;
  tickets?: CaseLike[] | null;
}): ProblemOptions {
  const status = input.bookingStatus ?? "";
  const inPerson = (input.serviceMode ?? "in_person") !== "online";
  return {
    noShow:
      inPerson &&
      (NO_SHOW_ELIGIBLE_STATUSES as readonly string[]).includes(status) &&
      !hasActiveCase(input.noShowReports),
    dispute:
      inPerson &&
      (DISPUTE_ELIGIBLE_STATUSES as readonly string[]).includes(status) &&
      !hasActiveCase(input.disputes),
    // A ticket can be opened on any booking the customer is part of, but only one
    // open booking_issue ticket at a time (the RPC rejects a second one).
    support: !hasActiveTicket(input.tickets, BOOKING_SUPPORT_CATEGORY),
  };
}

/** create_support_ticket and open_booking_dispute need at least 10 characters. */
export const CASE_MIN_DESCRIPTION = 10;

export function isCaseDescriptionValid(text: string): boolean {
  return text.trim().length >= CASE_MIN_DESCRIPTION;
}

export {
  walletCheckoutSplit,
  walletSplitView,
  type WalletSplitView,
} from "@shared/booking/walletCheckout";

export type CancellationPolicyRow = {
  fee_mode: "fixed" | "percent";
  fee_value: number;
  free_cancel_hours: number;
};

/** Normalises a cancellation_policy_for() row (same bounds as the database). */
export function normalizeCancellationPolicy(
  row: { fee_mode?: unknown; fee_value?: unknown; free_cancel_hours?: unknown } | null | undefined,
): CancellationPolicyRow | null {
  if (!row) return null;
  const mode = row.fee_mode === "percent" ? "percent" : "fixed";
  const fee = Number(row.fee_value);
  const hours = Number(row.free_cancel_hours);
  return {
    fee_mode: mode,
    fee_value:
      Number.isFinite(fee) && fee > 0 ? (mode === "percent" ? Math.min(fee, 100) : fee) : 0,
    free_cancel_hours: Number.isFinite(hours) && hours >= 0 ? hours : 2,
  };
}

/** i18n key + params for the one-line policy shown before the customer confirms. */
export function cancellationPolicyLine(
  policy: CancellationPolicyRow | null,
  formatMoney: (amount: number) => string,
): { key: string; params: Record<string, string | number> } | null {
  if (!policy) return null;
  if (policy.fee_value <= 0) return { key: "bookFlow.policyFree", params: {} };
  const fee =
    policy.fee_mode === "percent" ? `${policy.fee_value}%` : formatMoney(policy.fee_value);
  if (policy.free_cancel_hours <= 0) return { key: "bookFlow.policyFeeAlways", params: { fee } };
  const { hours, hoursBefore } = cancellationHoursParams(policy.free_cancel_hours);
  return {
    key: "bookFlow.policyFreeUntil",
    params: { hours, hoursBefore, fee },
  };
}

export type PolicyServiceMode = "in_person" | "online";

/**
 * Which cancellation-policy lines a provider profile shows. A chosen mode shows only
 * that mode; with no choice, every mode the provider offers (in person always, online
 * when the provider can teach online).
 */
export function policyModesToShow(
  chosen: PolicyServiceMode | null | undefined,
  offersOnline: boolean,
): PolicyServiceMode[] {
  if (chosen) return [chosen];
  return offersOnline ? ["in_person", "online"] : ["in_person"];
}
