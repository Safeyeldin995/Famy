import { readFailed } from "@/lib/query/readPolicy";
import { AdminQueryError } from "@/components/admin/AdminQueryError";
import { adminErrorText } from "@/lib/admin/adminErrorText";
import { AdminLink as Link } from "@/components/admin/AdminNavigation";
import {
  onlineSessionReviewReasonText,
  useAdminOnlineSessionReviews,
} from "@/lib/db/admin-online-session-queries";
import { useResolveOnlineSessionReview } from "@/lib/db/admin-online-lesson-queries";
import { useTranslation } from "react-i18next";
import { operationDate } from "@/components/admin/operations";
import { bookingCode } from "@/components/admin/operations";
import { toast } from "sonner";
import { useEffect } from "react";
import { opsButton, opsPrimary } from "@/components/admin/ops/OpsKit";

export function AdminOnlineSessionReviewQueue() {
  const { t, i18n } = useTranslation();
  const q = useAdminOnlineSessionReviews("open");
  const resolve = useResolveOnlineSessionReview();

  const hasRows = !!q.data?.length;
  // The home card links here with #online-session-reviews; the box only exists
  // once the reviews load, so scroll then (#786).
  useEffect(() => {
    if (!hasRows || typeof window === "undefined") return;
    if (window.location.hash !== "#online-session-reviews") return;
    document.getElementById("online-session-reviews")?.scrollIntoView({ block: "start" });
  }, [hasRows]);

  if (readFailed(q)) {
    return (
      <AdminQueryError
        compact
        message={`${t("admin.bookings.onlineSessionReviewQueue")}: ${t("common.errorTitle")}`}
        onRetry={() => void q.refetch()}
      />
    );
  }
  if (q.isLoading || !hasRows || !q.data) return null;

  return (
    <div
      id="online-session-reviews"
      className="scroll-mt-24 space-y-3 rounded-[18px] bg-surface p-4"
    >
      <p className="text-[17px] font-bold">{t("admin.bookings.onlineSessionReviewQueue")}</p>
      <ul className="divide-y divide-border/60 text-[14px]">
        {q.data.map((row) => (
          <li key={row.id} data-testid="admin-review-row" className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className="text-muted-foreground">{onlineSessionReviewReasonText(t, row)}</span>
            <Link
              to="/admin/bookings"
              search={{ booking: row.booking_id }}
              className="font-mono text-brand-text hover:underline"
            >
              <bdi dir="ltr">{bookingCode(row.booking_id)}</bdi>
            </Link>
            <span className="text-muted-foreground">
              {operationDate(row.created_at, i18n.language)}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                className={opsPrimary}
                disabled={resolve.isPending}
                onClick={() =>
                  resolve.mutate(
                    { id: row.id, status: "resolved" },
                    {
                      onSuccess: () => toast.success(t("admin.onlineLessonIssues.closed")),
                      onError: (e: any) => toast.error(adminErrorText(t, e, t("common.error"))),
                    },
                  )
                }
              >
                {t("admin.onlineLessonIssues.closeReview")}
              </button>
              <button
                type="button"
                className={opsButton}
                disabled={resolve.isPending}
                onClick={() =>
                  resolve.mutate(
                    { id: row.id, status: "dismissed" },
                    {
                      onSuccess: () => toast.success(t("admin.onlineLessonIssues.closed")),
                      onError: (e: any) => toast.error(adminErrorText(t, e, t("common.error"))),
                    },
                  )
                }
              >
                {t("admin.onlineLessonIssues.dismiss")}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
