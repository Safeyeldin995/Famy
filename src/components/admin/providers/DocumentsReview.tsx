import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { formatAdminActionErrorMessage } from "@/lib/admin/providerApprovalReview";
import { useReviewProviderDocument } from "@/lib/provider/onboarding-queries";
import { cairoDateOfInstant, cairoStartOfDayIso } from "@/lib/offers/launchOffers";
import { cairoDatePlusDays } from "@/lib/online/onlineWebCairoTime";
import { adminDate } from "@/components/admin/adminPresentation";
import { currentLang } from "@/lib/i18n";
import { ReviewCard, ReviewItem, type ItemDecision } from "./ReviewItem";
import { documentName, type ReviewDocument } from "./reviewItems";

export function documentDecision(status: string | null | undefined): ItemDecision {
  if (status === "approved") return "approved";
  return status === "rejected" ? "rejected" : "pending";
}

export function DocumentsReview({
  documents,
  canReview,
  openDocument,
}: {
  documents: ReviewDocument[];
  canReview: boolean;
  openDocument: (path: string) => void;
}) {
  const { t } = useTranslation();
  const review = useReviewProviderDocument();
  // Optional «valid until» date per document (YYYY-MM-DD, Cairo calendar day).
  const [expiry, setExpiry] = useState<Record<string, string>>({});
  const today = cairoDateOfInstant(new Date().toISOString());
  if (documents.length === 0) return null;
  return (
    <ReviewCard id="admin-provider-documents" title={t("adminReview.documents")}>
      <ul className="divide-y divide-border/60">
        {documents.map((document) => {
          const name = documentName(t, document);
          const chosen = expiry[document.id] ?? "";
          const status = String(
            t("admin.provider.documentStatus." + document.status, t("adminOps.unknown")),
          );
          const uploaded = document.created_at
            ? adminDate(document.created_at, currentLang(), false)
            : null;
          return (
            <ReviewItem
              key={document.id}
              id={document.id}
              title={name}
              meta={uploaded ? `${status} · ${uploaded}` : status}
              reason={document.rejected_reason}
              decision={documentDecision(document.status)}
              canDecide={canReview || document.status === "pending"}
              busy={review.isPending || (!!chosen && chosen < today)}
              onAccept={() =>
                review.mutate(
                  {
                    documentId: document.id,
                    status: "approved",
                    // Valid through the chosen day: expires when the next Cairo day starts.
                    expiresAt: chosen
                      ? (cairoStartOfDayIso(cairoDatePlusDays(chosen, 1)) ?? undefined)
                      : undefined,
                  },
                  {
                    onSuccess: () => toast.success(t("adminReview.documentApproved")),
                    onError: (error) => toast.error(formatAdminActionErrorMessage(t, error)),
                  },
                )
              }
              onReject={(reason, done) =>
                review.mutate(
                  { documentId: document.id, status: "rejected", reason },
                  {
                    onSuccess: () => {
                      done();
                      toast.success(t("adminReview.documentRejected"));
                    },
                    onError: (error) => toast.error(formatAdminActionErrorMessage(t, error)),
                  },
                )
              }
              actions={
                <button
                  type="button"
                  disabled={!document.storage_path}
                  aria-label={t("adminReview.viewItem", { name })}
                  onClick={() => document.storage_path && openDocument(document.storage_path)}
                  className="focus-ring min-h-11 min-w-11 rounded-lg px-2 text-[13px] font-bold text-brand-text disabled:opacity-50"
                >
                  {t("adminReview.view")}
                </button>
              }
            >
              {document.status === "pending" ? (
                <details className="mt-1">
                  <summary className="min-h-11 cursor-pointer py-3 text-[13px] font-semibold text-muted-foreground">
                    {t("adminReview.documentExpiryLabel")}
                  </summary>
                  <input
                    type="date"
                    dir="ltr"
                    aria-label={t("adminReview.documentExpiryLabel")}
                    min={today}
                    value={chosen}
                    onChange={(event) =>
                      setExpiry((current) => ({ ...current, [document.id]: event.target.value }))
                    }
                    className="min-h-11 rounded-xl border border-border bg-surface px-3 text-[13px]"
                  />
                  <p className="mt-1 text-[13px] text-muted-foreground">
                    {t("adminReview.documentExpiryHint")}
                  </p>
                </details>
              ) : null}
            </ReviewItem>
          );
        })}
      </ul>
    </ReviewCard>
  );
}
