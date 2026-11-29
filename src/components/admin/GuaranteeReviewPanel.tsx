import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { AdminLink as Link } from "@/components/admin/AdminNavigation";
import { AdminQueryError } from "@/components/admin/AdminQueryError";
import { AdminReasonSheet } from "@/components/admin/AdminReasonSheet";
import { adminDate } from "@/components/admin/adminPresentation";
import { adminControl, bookingCode } from "@/components/admin/operations";
import {
  type AdminGuaranteeReview,
  useAdminDecideFirstLessonGuarantee,
  useAdminGuaranteeReview,
} from "@/lib/db/launch-offers-queries";
import { formatEGP } from "@/lib/format/egp";

/**
 * #599: first-lesson guarantee requests over a tutor's instant limit wait here,
 * with the tutors whose claims are too many for their first lessons. The home
 * «مشاكل» card counts exactly these two lists.
 */
export function GuaranteeReviewPanel() {
  const { t, i18n } = useTranslation();
  const q = useAdminGuaranteeReview();
  const egp = (n: number) => formatEGP(n, undefined, i18n.language);
  const num = (n: number) => n.toLocaleString("en-US");

  if (q.isLoading) return <p>{t("adminOps.loading")}</p>;
  if (q.isError) {
    return (
      <AdminQueryError
        message={t("firstLessonGuarantee.review.loadError")}
        error={q.error}
        onRetry={() => q.refetch()}
      />
    );
  }
  const data = q.data as AdminGuaranteeReview;
  return (
    <div className="grid gap-6">
      <section className="grid gap-3" aria-labelledby="guarantee-pending-title">
        <h2 id="guarantee-pending-title" className="text-base font-bold">
          {t("firstLessonGuarantee.review.pendingTitle")}
        </h2>
        {data.pending.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t("firstLessonGuarantee.review.noPending")}
          </p>
        ) : (
          <ul className="grid gap-3 lg:grid-cols-2">
            {data.pending.map((c) => (
              <PendingClaim key={c.id} claim={c} egp={egp} num={num} language={i18n.language} />
            ))}
          </ul>
        )}
      </section>
      <section className="grid gap-3" aria-labelledby="guarantee-flagged-title">
        <h2 id="guarantee-flagged-title" className="text-base font-bold">
          {t("firstLessonGuarantee.review.flaggedTitle")}
        </h2>
        {data.flagged_tutors.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t("firstLessonGuarantee.review.noFlagged")}
          </p>
        ) : (
          <ul className="grid gap-2">
            {data.flagged_tutors.map((f) => (
              <li
                key={f.provider_id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-surface p-3"
              >
                <span className="font-semibold">{f.provider_name ?? "—"}</span>
                <span className="text-sm text-muted-foreground">
                  {t("firstLessonGuarantee.review.flaggedLine", {
                    claims: num(f.claims),
                    first: num(f.first_lessons),
                  })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function PendingClaim({
  claim,
  egp,
  num,
  language,
}: {
  claim: AdminGuaranteeReview["pending"][number];
  egp: (n: number) => string;
  num: (n: number) => string;
  language: string;
}) {
  const { t } = useTranslation();
  const decide = useAdminDecideFirstLessonGuarantee();
  const key = useRef(crypto.randomUUID());
  const [rejecting, setRejecting] = useState(false);
  const run = (approve: boolean, note: string | null) =>
    decide.mutate(
      { claimId: claim.id, approve, note, idempotencyKey: key.current },
      {
        onSuccess: () => {
          toast.success(
            approve
              ? t("firstLessonGuarantee.review.approved")
              : t("firstLessonGuarantee.review.rejected"),
          );
          setRejecting(false);
        },
        onError: () => toast.error(t("firstLessonGuarantee.errors.generic")),
      },
    );
  return (
    <li className="grid gap-2 rounded-xl border bg-surface p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-bold">{egp(claim.amount)}</span>
        <span className="text-xs text-muted-foreground">
          {adminDate(claim.created_at, language)}
        </span>
      </div>
      <p className="text-sm">
        {claim.customer_name ?? "—"} · {claim.provider_name ?? "—"}
      </p>
      <p className="text-xs text-muted-foreground">
        {t("firstLessonGuarantee.review.tutorClaims", {
          count: claim.tutor_claims_30d,
          n: num(claim.tutor_claims_30d),
        })}
      </p>
      {claim.feedback ? (
        <p className="text-xs text-muted-foreground">
          {t("firstLessonGuarantee.admin.feedback")}: {claim.feedback}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={decide.isPending}
          onClick={() => run(true, null)}
          className="focus-ring min-h-11 rounded-xl bg-brand px-3 text-sm font-bold text-brand-foreground disabled:opacity-50"
        >
          {t("firstLessonGuarantee.review.approve")}
        </button>
        <button
          type="button"
          disabled={decide.isPending}
          onClick={() => setRejecting(true)}
          className={adminControl}
        >
          {t("firstLessonGuarantee.review.reject")}
        </button>
        <Link to="/admin/bookings" search={{ booking: claim.booking_id }} className={adminControl}>
          {t("firstLessonGuarantee.review.openBooking")}{" "}
          <bdi dir="ltr">{bookingCode(claim.booking_id)}</bdi>
        </Link>
      </div>
      {rejecting ? (
        <AdminReasonSheet
          title={t("firstLessonGuarantee.review.reject")}
          description={egp(claim.amount)}
          fieldLabel={t("firstLessonGuarantee.review.rejectNote")}
          busy={decide.isPending}
          onClose={() => setRejecting(false)}
          onConfirm={(reason) => run(false, reason)}
        />
      ) : null}
    </li>
  );
}
