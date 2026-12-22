import type { TFunction } from "i18next";
import type { AdminReviewSection } from "@/lib/db/admin-section-reviews";
import type { ItemDecision } from "./ReviewItem";

export type ReviewDocument = {
  id: string;
  type: string;
  status: string;
  storage_path?: string | null;
  rejected_reason?: string | null;
  created_at?: string | null;
};

/** A decidable item as the decision panel sees it. */
export type DecisionItem = {
  kind: "document" | "service" | "teaching" | "certificate";
  name: string;
  decision: ItemDecision;
  reason?: string | null;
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
 * Certificates are information, not a condition of approval (the approve-all
 * RPC never decides them), so they are the only items left out of the gate.
 */
export function allRequiredAccepted(items: DecisionItem[]): boolean {
  return items.every((item) => item.kind === "certificate" || item.decision === "approved");
}

const SECTION_BY_KIND: Record<DecisionItem["kind"], AdminReviewSection> = {
  document: "identity_documents",
  service: "services_prices",
  teaching: "teaching_groups",
  // There is no credentials section; the basics step is where the provider lands.
  certificate: "personal_details",
};

/**
 * What «اطلب تعديل» sends to admin_review_provider_section: the section of the
 * first rejected item (it decides which step the provider's app highlights) and
 * one public reason listing every rejected item.
 */
export function changeRequest(items: DecisionItem[], note: string, separator: string) {
  const rejected = items.filter((item) => item.decision === "rejected");
  const lines = rejected.map((item) => (item.reason ? `${item.name}: ${item.reason}` : item.name));
  if (note.trim()) lines.push(note.trim());
  return {
    section: rejected[0] ? SECTION_BY_KIND[rejected[0].kind] : null,
    reason: lines.join(separator),
  };
}
