import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { AdminLink as Link } from "@/components/admin/AdminNavigation";
import { AdminQueryError } from "@/components/admin/AdminQueryError";
import { AdminReasonSheet } from "@/components/admin/AdminReasonSheet";
import { AdminConfirmModal } from "@/components/admin/AdminConfirmModal";
import { adminDate } from "@/components/admin/adminPresentation";
import { adminControl, bookingCode } from "@/components/admin/operations";
import {
  type AdminGuaranteeReview,
  useAdminClearGuaranteeTutorFlag,
  useAdminDecideFirstLessonGuarantee,
  useAdminGuaranteeReview,
} from "@/lib/db/launch-offers-queries";
import { adminMoneyErrorKey } from "@/lib/offers/adminMoneyErrors";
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
              <FlaggedTutor key={f.provider_id} tutor={f} num={num} />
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
  const [approving, setApproving] = useState(false);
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
          setApproving(false);
        },
        onError: (error) => {
          setApproving(false);
          toast.error(t(adminMoneyErrorKey((error as { message?: string } | null)?.message)));
        },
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
          onClick={() => setApproving(true)}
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
      <AdminConfirmModal
        open={approving}
        title={t("firstLessonGuarantee.review.approve")}
        body={t("firstLessonGuarantee.review.approveConfirm", { amount: egp(claim.amount) })}
        confirmLabel={t("firstLessonGuarantee.review.approve")}
        busy={decide.isPending}
        onCancel={() => setApproving(false)}
        onConfirm={() => run(true, null)}
      />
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

function FlaggedTutor({
  tutor,
  num,
}: {
  tutor: AdminGuaranteeReview["flagged_tutors"][number];
  num: (n: number) => string;
}) {
  const { t } = useTranslation();
  const clear = useAdminClearGuaranteeTutorFlag();
  const [clearing, setClearing] = useState(false);
  return (
    <li className="grid gap-2 rounded-xl border bg-surface p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to="/admin/provider/$id"
          params={{ id: tutor.provider_id }}
          className="focus-ring font-semibold text-brand-text underline"
        >
          {tutor.provider_name ?? "—"}
        </Link>
        <span className="text-sm text-muted-foreground">
          {t("firstLessonGuarantee.review.flaggedLine", {
            claims: num(tutor.claims),
            first: num(tutor.first_lessons),
          })}
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={clear.isPending}
          onClick={() => setClearing(true)}
          className={adminControl}
        >
          {t("firstLessonGuarantee.review.clearFlag")}
        </button>
      </div>
      {clearing ? (
        <AdminReasonSheet
          title={t("firstLessonGuarantee.review.clearFlag")}
          description={tutor.provider_name ?? ""}
          fieldLabel={t("firstLessonGuarantee.review.clearFlagNote")}
          busy={clear.isPending}
          onClose={() => setClearing(false)}
          onConfirm={(note) =>
            clear.mutate(
              { providerId: tutor.provider_id, note },
              {
                onSuccess: () => {
                  toast.success(t("firstLessonGuarantee.review.flagCleared"));
                  setClearing(false);
                },
                onError: (error) =>
                  toast.error(t(adminMoneyErrorKey((error as { message?: string } | null)?.message))),
              },
            )
          }
        />
      ) : null}
    </li>
  );
}
