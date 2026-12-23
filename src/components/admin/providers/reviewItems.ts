import type { TFunction } from "i18next";
import type { AdminReviewSection } from "@/lib/db/admin-section-reviews";
import type { ItemDecision } from "./ReviewItem";
import { rejectedThisRound } from "@/lib/provider/changesHomeModel";

export type ReviewDocument = {
  id: string;
  type: string;
  status: string;
  storage_path?: string | null;
  rejected_reason?: string | null;
  created_at?: string | null;
  reviewed_at?: string | null;
};

/** A decidable item as the decision panel sees it. */
export type DecisionItem = {
  kind: "document" | "service" | "teaching" | "certificate";
  name: string;
  decision: ItemDecision;
  reason?: string | null;
  /** When the admin last decided the row (its reviewed_at); see unsentRejections. */
  decidedAt?: string | null;
};

const DOCUMENT_ORDER = ["profile_photo", "id_card_front", "id_card_back", "id_card"];

export function sortDocuments(documents: ReviewDocument[]): ReviewDocument[] {
  const rank = (type: string) => {
    const index = DOCUMENT_ORDER.indexOf(type);
    return index === -1 ? DOCUMENT_ORDER.length : index;
  };
  return [...documents].sort((a, b) => rank(a.type) - rank(b.type) || a.type.localeCompare(b.type));
}

export function documentName(t: TFunction, document: { type: string }): string {
  return document.type === "national_id"
    ? String(t("adminReview.nationalId"))
    : String(
        t("admin.provider.approvalReview.documentTypes." + document.type, t("adminOps.unknown")),
      );
}

/**
 * «اعتماد الطلب» (Product Owner decision, December 2026: partial approval).
 *
 * The items open approval when nothing is left undecided and at least one
 * service is accepted. A rejected service, teaching group or optional document
 * does not block: approve-all only approves pending rows, so rejected ones stay
 * rejected and services among them are never offered to customers.
 * Certificates are information, not a condition of approval (approve-all never
 * decides them), so they are left out.
 * The caller adds deriveAdminApprovalDecision().canApprove: the profile is
 * complete and both identity documents exist and are not rejected (with no
 * pending item left, they are accepted).
 */
export function itemsAllowApproval(items: DecisionItem[]): boolean {
  const decided = items.filter((item) => item.kind !== "certificate");
  return (
    decided.every((item) => item.decision !== "pending") &&
    decided.some((item) => item.kind === "service" && item.decision === "approved")
  );
}

/**
 * Rejections the provider has not heard about yet: items rejected in this
 * review round, that is after the provider's latest submission
 * (`roundStart`). Only «اطلب تعديل» tells the provider about them. An item
 * still rejected from an earlier round was already in that round's change
 * request, and provider_submit_onboarding keeps it rejected, so it does not
 * count. Certificates are notified at once and never count.
 */
export function unsentRejections(
  items: DecisionItem[],
  roundStart: string | null | undefined,
): DecisionItem[] {
  return items.filter(
    (item) =>
      item.kind !== "certificate" && rejectedThisRound(item.decision, item.decidedAt, roundStart),
  );
}

/** What approval leaves out: every rejected item but certificates, listed in the confirm. */
export function excludedFromApproval(items: DecisionItem[]): DecisionItem[] {
  return items.filter((item) => item.kind !== "certificate" && item.decision === "rejected");
}

const SECTION_BY_KIND: Record<DecisionItem["kind"], AdminReviewSection> = {
  document: "identity_documents",
  service: "services_prices",
  teaching: "teaching_groups",
  // There is no credentials section; the basics step is where the provider lands.
  certificate: "personal_details",
};

/** The order the provider fixes things in: identity first, then services, then subjects. */
const KIND_ORDER: DecisionItem["kind"][] = ["document", "service", "teaching", "certificate"];

/**
 * What «اطلب تعديل» sends to admin_review_provider_section: every section that
 * has a rejected item (identity first), one public reason listing every
 * rejected item, and `section`, the first of them. The RPC records that one as
 * review_reason_code; the provider apps highlight the other sections from the
 * rejected rows themselves (rejectedReviewSections in changesHomeModel).
 */
export function changeRequest(items: DecisionItem[], note: string, separator: string) {
  const rejected = items.filter((item) => item.decision === "rejected");
  const lines = rejected.map((item) => (item.reason ? `${item.name}: ${item.reason}` : item.name));
  if (note.trim()) lines.push(note.trim());
  const sections = KIND_ORDER.filter((kind) => rejected.some((item) => item.kind === kind)).map(
    (kind) => SECTION_BY_KIND[kind],
  );
  const unique = [...new Set(sections)];
  return {
    section: unique[0] ?? null,
    sections: unique,
    reason: lines.join(separator),
  };
}
