import { reviewErrorKey } from "@/lib/chat/abuseFilter";
import { readFailed } from "@/lib/query/readPolicy";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { PrimaryButton, SecondaryButton } from "@/components/famio/ui";
import { StarRatingInput } from "@/components/famio/StarRatingInput";
import { useBookingReview, useSubmitReview } from "@/lib/db/queries";
import { v5Card } from "@/lib/web/v5Classes";

/**
 * The customer rates a completed online lesson (same review row as /booking/<id> for home
 * visits). If the existing review cannot be loaded, it shows an error with a retry instead of
 * an empty form, so a customer who already rated is never offered a second rating.
 */
export function OnlineLessonRatingCard({ bookingId, providerId }: { bookingId: string; providerId: string }) {
  const { t } = useTranslation();
  const reviewQ = useBookingReview(bookingId);
  const submit = useSubmitReview();
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  if (reviewQ.isLoading) return null;
  if (readFailed(reviewQ)) {
    return (
      <section className={`p-4 ${v5Card}`} data-testid="lesson-rating">
        <p role="alert" className="text-pro-13 font-semibold text-destructive">
          {t("bookingDetail.reviewLoadFailed")}
        </p>
        <SecondaryButton className="mt-3" onClick={() => void reviewQ.refetch()}>
          {t("common.retry")}
        </SecondaryButton>
      </section>
    );
  }
  const existing = reviewQ.data as { rating: number; comment: string | null } | null | undefined;
  return (
    <section className={`p-4 ${v5Card}`} data-testid="lesson-rating">
      {existing ? (
        <>
          <StarRatingInput label={t("bookingDetail.yourRating")} value={existing.rating} readOnly />
          {existing.comment ? (
            <p className="mt-3 rounded-2xl bg-surface-2 p-3 text-pro-13 text-muted-foreground">
              {existing.comment}
            </p>
          ) : null}
          <p className="mt-3 text-pro-13 font-semibold text-success">{t("bookingDetail.reviewSubmitted")}</p>
        </>
      ) : (
        <>
          <StarRatingInput label={t("bookingDetail.yourRating")} value={rating} onChange={setRating} />
          <textarea
            rows={3}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder={t("bookingDetail.reviewPlaceholder")}
            className="mt-3 w-full resize-none rounded-2xl bg-surface-2 p-3 text-pro-14 outline-none"
          />
          <PrimaryButton
            className="mt-3"
            disabled={rating === 0 || submit.isPending}
            onClick={() =>
              submit.mutate(
                { bookingId, providerId, rating, comment },
                { onError: (e) => toast.error(t(reviewErrorKey(e, "bookingDetail.reviewFailed"))) },
              )
            }
          >
            {t("bookingDetail.submitReview")}
          </PrimaryButton>
        </>
      )}
    </section>
  );
}
