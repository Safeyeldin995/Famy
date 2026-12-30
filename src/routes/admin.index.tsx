import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { AdminQueryState } from "@/components/admin";
import { AdminWorkQueue } from "@/components/admin/AdminWorkQueue";
import { AdminFinanceHomeStrip } from "@/components/admin/AdminFinanceHomeStrip";
import { AdminLink as Link } from "@/components/admin/AdminNavigation";
import { AdminQueryError } from "@/components/admin/AdminQueryError";
import { useAdminWorkQueueCounts } from "@/lib/db/admin-queries";
import { usePendingCertificateQueue } from "@/lib/db/admin-provider-queues";
import { useAdminStudentParentFlagCount } from "@/lib/db/student-parent-link-queries";
import type { AdminWorkQueueExtra } from "@/components/admin/AdminWorkQueue";
import {
  type AdminOpsProblems,
  useAdminOpsProblems,
  useAdminOpsToday,
} from "@/lib/db/admin-wallet-ops-queries";
import { formatEGP } from "@/lib/format/egp";
import { hasAnswer, readFailed } from "@/lib/query/readPolicy";

export const Route = createFileRoute("/admin/")({ component: AdminHome });

// Each card opens the exact list it counts (same SQL condition, #551).
const PROBLEM_LINKS: Record<
  keyof AdminOpsProblems,
  { route: string; search?: Record<string, string>; hash?: string }
> = {
  paymob_flags: { route: "/admin/payments", search: { tab: "paymob" } },
  attendance_failed: { route: "/admin/bookings", search: { filter: "attendance_failed" } },
  stuck_active: { route: "/admin/bookings", search: { filter: "stuck_active" } },
  stuck_pending: { route: "/admin/bookings", search: { filter: "stuck_pending" } },
  push_failures: {
    route: "/admin/notifications",
    search: { tab: "log", status: "failures", days: "7" },
  },
  app_errors: { route: "/admin/monitoring", hash: "recent-errors" },
  guarantee_review: { route: "/admin/payments", search: { tab: "guarantee" } },
};

function AdminHome() {
  const { t, i18n } = useTranslation();
  const queue = useAdminWorkQueueCounts();
  // The certificates card opens «شهادات للمراجعة», which leaves out applications in
  // review (counted in the application cards): it shows that list's length.
  const certificates = usePendingCertificateQueue();
  const parentFlags = useAdminStudentParentFlagCount();
  const supplementaryCountsLoading =
    (certificates.isLoading && !hasAnswer(certificates)) ||
    (parentFlags.isLoading && !hasAnswer(parentFlags));
  const supplementaryCountsUnknown = readFailed(certificates) || readFailed(parentFlags);
  const supplementarySettled = !supplementaryCountsLoading;
  const allCountsLoaded =
    Boolean(queue.data) &&
    !queue.isLoading &&
    !queue.isError &&
    supplementarySettled &&
    !supplementaryCountsUnknown;
  const workQueueCounts = queue.data
    ? {
        ...queue.data,
        pending_certificates: hasAnswer(certificates)
          ? (certificates.data?.length ?? 0)
          : queue.data.pending_certificates,
      }
    : null;
  const parentExtra: AdminWorkQueueExtra[] = hasAnswer(parentFlags)
    ? [
        {
          key: "student-parent-flags",
          label: t("adminHome.extra.studentParentFlags"),
          count: parentFlags.data ?? 0,
          route: "/admin/student-links",
        },
      ]
    : [];
  const today = useAdminOpsToday();
  const problems = useAdminOpsProblems();
  const egp = (n: number) => formatEGP(n, undefined, i18n.language);
  const dateLabel = new Intl.DateTimeFormat(
    i18n.language.startsWith("ar") ? "ar-EG-u-nu-latn" : "en-GB",
    {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone: "Africa/Cairo",
    },
  ).format(new Date());

  // Each number opens the list it counts (#767).
  const stats: Array<{
    key: string;
    value: string;
    route: string;
    search?: Record<string, string>;
  }> = today.data
    ? [
        {
          key: "lessons",
          value: today.data.lessons_today.toLocaleString("en-US"),
          route: "/admin/bookings",
          search: { day: "today" },
        },
        {
          key: "requests",
          value: today.data.requests_today.toLocaleString("en-US"),
          route: "/admin/bookings",
          search: { day: "today", dayField: "created_at" },
        },
        {
          key: "completed",
          value: today.data.completed_today.toLocaleString("en-US"),
          route: "/admin/bookings",
          search: { day: "today", dayField: "status_changed_at", status: "completed" },
        },
        {
          key: "cancelled",
          value: today.data.cancelled_today.toLocaleString("en-US"),
          route: "/admin/bookings",
          search: { day: "today", dayField: "status_changed_at", status: "cancelled" },
        },
        { key: "paid", value: egp(today.data.paid_today), route: "/admin/payments" },
        { key: "commission", value: egp(today.data.commission_today), route: "/admin/reports" },
      ]
    : [];

  const openProblems = problems.data
    ? (Object.keys(PROBLEM_LINKS) as (keyof AdminOpsProblems)[]).filter((k) => problems.data[k] > 0)
    : [];

  return (
    <div className="space-y-6 px-4 py-5 sm:px-6">
      <p className="text-sm font-semibold text-muted-foreground">{dateLabel}</p>

      {today.isError ? (
        <AdminQueryError
          compact
          message={t("adminHome.loadError")}
          error={today.error}
          onRetry={() => today.refetch()}
        />
      ) : (
        <section
          aria-label={t("adminHome.title")}
          className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6"
        >
          {today.isLoading
            ? Array.from({ length: 6 }, (_, i) => (
                <div
                  key={i}
                  className="h-[4.5rem] animate-pulse rounded-2xl border border-border bg-surface"
                />
              ))
            : stats.map((s) => (
                <Link
                  key={s.key}
                  to={s.route as never}
                  search={s.search as never}
                  className="focus-ring block rounded-2xl border border-border bg-surface px-4 py-3 shadow-sm hover:border-brand"
                >
                  <span className="block text-xs text-muted-foreground">
                    {t(`adminHome.today.${s.key}`)}
                  </span>
                  <span className="mt-1 block whitespace-nowrap text-lg font-extrabold tabular-nums">
                    {s.value}
                  </span>
                </Link>
              ))}
        </section>
      )}

      <AdminQueryState
        isLoading={queue.isLoading}
        isError={queue.isError}
        error={queue.error}
        onRetry={() => queue.refetch()}
        errorMessage={t("adminHome.loadError")}
        skeletonCount={6}
      >
        {() => (
          <div className="space-y-3">
            {parentFlags.isError ? (
              <AdminQueryError
                compact
                message={t("adminHome.loadError")}
                error={parentFlags.error}
                onRetry={() => void parentFlags.refetch()}
              />
            ) : null}
            {certificates.isError ? (
              <AdminQueryError
                compact
                message={t("adminHome.loadError")}
                error={certificates.error}
                onRetry={() => void certificates.refetch()}
              />
            ) : null}
            {workQueueCounts ? (
              <AdminWorkQueue
                counts={workQueueCounts}
                extra={parentExtra}
                allCountsLoaded={allCountsLoaded}
                supplementaryCountsLoading={supplementaryCountsLoading}
                supplementaryCountsUnknown={supplementaryCountsUnknown}
              />
            ) : null}
          </div>
        )}
      </AdminQueryState>

      <section aria-label={t("adminHome.problems")} className="space-y-3">
        <h2 className="text-base font-extrabold">{t("adminHome.problems")}</h2>
        {problems.isError ? (
          <AdminQueryError
            compact
            message={t("adminHome.loadError")}
            error={problems.error}
            onRetry={() => problems.refetch()}
          />
        ) : problems.isLoading ? (
          <p className="text-xs text-muted-foreground">{t("common.loading")}</p>
        ) : openProblems.length === 0 ? (
          <p className="rounded-2xl border border-border bg-surface p-4 text-sm font-semibold text-success">
            {t("adminHome.noProblems")}
          </p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {openProblems.map((k) => (
              <li key={k}>
                <Link
                  to={PROBLEM_LINKS[k].route as never}
                  search={PROBLEM_LINKS[k].search as never}
                  hash={PROBLEM_LINKS[k].hash}
                  className="focus-ring block rounded-2xl border border-coral/40 bg-coral/5 px-4 py-3 hover:border-coral"
                >
                  <span className="flex items-center justify-between gap-3">
                    <span className="text-sm font-bold">{t(`adminHome.problem.${k}`)}</span>
                    <span className="text-lg font-extrabold tabular-nums text-brand-text">
                      {problems.data![k].toLocaleString("en-US")}
                    </span>
                  </span>
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {t(`adminHome.problemDo.${k}`)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <AdminFinanceHomeStrip />
    </div>
  );
}
