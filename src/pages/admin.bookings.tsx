import { AdminLink as Link } from "@/components/admin/AdminNavigation";
import { AdminBabysittingDetails } from "@/components/admin/AdminBabysittingDetails";
import { memberAgeTranslation } from "@/lib/familyMemberAge";
import { getRouteApi } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { paymentStatusLabel } from "@/lib/settlement/moneyText";
import {
  useAdminBookingById,
  ADMIN_BOOKINGS_PAGE_SIZE,
  useAdminBookings,
  useAdminCategories,
  useAdminElderVisitNeedsDoctorBookingIds,
  useAdminResolveReschedule,
} from "@/lib/db/admin-queries";
import { AdminConfirmModal } from "@/components/admin/AdminConfirmModal";
import { adminErrorText } from "@/lib/admin/adminErrorText";
import { AdminElderCareDetails } from "@/components/admin/AdminElderCareDetails";
import { AdminElderVisitReport } from "@/components/admin/AdminElderVisitReport";
import { homeCategoryDbSlug, visibleHomeDoors, type HomeCategoryId } from "@/lib/catalog/homeCategories";
import { currentLang } from "@/lib/i18n";
import {
  adminControl,
  adminScreen,
  bookingCode,
  canCancelBooking,
  operationDate,
} from "@/components/admin/operations";
import { AdminBookingReadContext } from "@/components/admin/AdminBookingReadContext";
import { AdminOnlineSessionTimeline } from "@/components/admin/AdminOnlineSessionTimeline";
import { AdminOnlineSessionReviewQueue } from "@/components/admin/AdminOnlineSessionReviewQueue";
import { AdminBookingLifecyclePanel } from "@/components/admin/AdminBookingLifecyclePanel";
import { AdminBookingMoneyCard } from "@/components/admin/AdminBookingMoneyCard";
import { LessonReportSection } from "@/components/lessonReports/LessonReportSection";
import { useLifecycleAttentionBookingIds } from "@/lib/db/admin-queries";
import {
  ADMIN_PROBLEM_BOOKING_KINDS,
  type AdminProblemBookingKind,
  useAdminProblemBookingIds,
} from "@/lib/db/admin-wallet-ops-queries";
import { useRescheduleRequests } from "@/lib/db/queries";
import { useCancelBooking } from "@/lib/db/cancellation-queries";
import { CancelBookingDialog } from "@/components/famio/ui";
import { formatEGP } from "@/lib/utils";
import {
  isExpiredCapturedPayment,
  isProviderNoResponseCancellation,
} from "@/lib/booking/pending-expiry";
import { Search } from "lucide-react";
import { AdminQueryError } from "@/components/admin/AdminQueryError";
import { bookingAmountDue } from "@/lib/payments/amountDue";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import {
  ADMIN_BOOKING_DAYS,
  adminBookingDayRange,
  type AdminBookingDay,
  type AdminBookingDayField,
} from "@/lib/admin/adminDayRange";


const routeApi = getRouteApi("/admin/bookings");
function AdminCancellationDetails({ cancellation }: { cancellation: any }) {
  const { t, i18n } = useTranslation();
  return (
    <div className="mt-3 space-y-1 rounded-xl border border-border/60 bg-surface p-3 text-xs">
      <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
        {t("admin.bookings.cancellationDetails")}
      </p>
      <p>
        <span className="text-muted-foreground">{t("admin.bookings.reason")}:</span>{" "}
        {i18n.language.startsWith("ar") ? cancellation.reason_name_ar : cancellation.reason_name_en}
      </p>
      {cancellation.note && (
        <p>
          <span className="text-muted-foreground">{t("admin.bookings.note")}:</span>{" "}
          {cancellation.note}
        </p>
      )}
      <p>
        <span className="text-muted-foreground">{t("admin.bookings.cancelledBy")}:</span>{" "}
        {t(`adminOps.roles.${cancellation.cancelled_by_role}`, {
          defaultValue: t("adminOps.unknown"),
        })}
      </p>
      <p>
        <span className="text-muted-foreground">{t("admin.bookings.at")}:</span>{" "}
        {operationDate(cancellation.cancelled_at, i18n.language)}
      </p>
    </div>
  );
}

function AdminRescheduleHistory({
  bookingId,
  customerId,
}: {
  bookingId: string;
  customerId: string;
}) {
  const { t, i18n } = useTranslation();
  const reqQ = useRescheduleRequests(bookingId);
  const resolve = useAdminResolveReschedule();
  const [reason, setReason] = useState("");
  const [confirmAccept, setConfirmAccept] = useState(false);
  const rows = reqQ.data ?? [];
  const open = rows.find((r: any) => r.status === "pending");

  if (rows.length === 0)
    return (
      <p className="mt-3 text-xs text-muted-foreground">
        {t("admin.bookings.noRescheduleHistory")}
      </p>
    );

  return (
    <div className="mt-3 space-y-2 border-t border-border pt-3">
      <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
        {t("admin.bookings.rescheduleHistory")}
      </p>
      <ul className="space-y-1">
        {rows.map((r: any) => (
          <li key={r.id} className="text-xs text-muted-foreground">
            {t("admin.bookings.rescheduleProposed", {
              who:
                r.requested_by === customerId
                  ? t("admin.bookings.customer")
                  : t("admin.bookings.provider"),
              date: operationDate(r.proposed_start_at, i18n.language),
              status: t(`adminOps.status.${r.status}`, { defaultValue: t("adminOps.unknown") }),
            })}
            {r.response_reason ? ` (${r.response_reason})` : ""}
          </li>
        ))}
      </ul>
      {open && (
        <div className="space-y-2 rounded-xl border border-coral/30 bg-coral/5 p-2">
          <p className="text-xs font-bold text-brand-text">{t("admin.bookings.adminIntervene")}</p>
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t("admin.provider.reasonRequired")}
            aria-label={t("admin.provider.reasonRequired")}
            className="focus-ring h-9 w-full rounded-lg border border-border bg-surface px-2 text-xs"
          />
          <div className="flex gap-2">
            <button
              disabled={!reason.trim() || resolve.isPending}
              onClick={() => setConfirmAccept(true)}
              className="focus-ring rounded-lg bg-brand px-3 py-1.5 text-xs font-bold text-brand-foreground disabled:opacity-50"
            >
              {t("admin.bookings.forceAccept")}
            </button>
            <button
              disabled={!reason.trim() || resolve.isPending}
              onClick={() =>
                resolve.mutate(
                  { requestId: open.id, bookingId, action: "reject", reason },
                  {
                    onSuccess: () => {
                      setReason("");
                      toast.success(t("admin.bookings.rescheduleRejected"));
                    },
                    onError: (error) =>
                      toast.error(adminErrorText(t, error, t("admin.bookings.rescheduleError"))),
                  },
                )
              }
              className="focus-ring rounded-lg border border-coral px-3 py-1.5 text-xs font-bold text-brand-text disabled:opacity-50"
            >
              {t("admin.bookings.forceReject")}
            </button>
          </div>
          <AdminConfirmModal
            open={confirmAccept}
            title={t("admin.bookings.forceAcceptTitle")}
            body={t("admin.bookings.forceAcceptBody", {
              date: operationDate(open.proposed_start_at, i18n.language),
            })}
            confirmLabel={t("admin.bookings.forceAccept")}
            busy={resolve.isPending}
            onCancel={() => setConfirmAccept(false)}
            onConfirm={() =>
              resolve.mutate(
                { requestId: open.id, bookingId, action: "accept", reason },
                {
                  onSuccess: () => {
                    setConfirmAccept(false);
                    setReason("");
                    toast.success(t("admin.bookings.rescheduleAccepted"));
                  },
                  onError: (error) => {
                    setConfirmAccept(false);
                    toast.error(adminErrorText(t, error, t("admin.bookings.rescheduleError")));
                  },
                },
              )
            }
          />
        </div>
      )}
    </div>
  );
}

/** The four everyday filters, one row that scrolls on a phone (#772). */
const QUICK_FILTERS = [
  { key: "", labelKey: "adminOps.all" },
  { key: "problems", labelKey: "admin.bookings.quick.problems" },
  { key: "pending", labelKey: "admin.bookings.quick.pending" },
  { key: "active_now", labelKey: "admin.bookings.quick.activeNow" },
] as const;

/** Statuses that mean the lesson or visit is happening right now. */
const ACTIVE_NOW_STATUSES = ["on_the_way", "arrived", "arrival_confirmed", "in_progress"];

// Booking statuses used in admin filters, including in-home visit states.
const STATUS_FILTERS = [
  { key: "disputed", labelKey: "adminOps.status.disputed" },
  { key: "pending", labelKey: "admin.bookings.status.pending" },
  { key: "confirmed", labelKey: "admin.bookings.status.confirmed" },
  { key: "on_the_way", labelKey: "adminOps.status.on_the_way" },
  { key: "arrived", labelKey: "adminOps.status.arrived" },
  { key: "arrival_confirmed", labelKey: "adminOps.status.arrival_confirmed" },
  { key: "in_progress", labelKey: "admin.bookings.status.inProgress" },
  { key: "completion_requested", labelKey: "admin.bookings.status.completionRequested" },
  { key: "completed", labelKey: "admin.bookings.status.completed" },
  { key: "cancelled", labelKey: "admin.bookings.status.cancelled" },
  { key: "no_show", labelKey: "admin.bookings.status.noShow" },
] as const;

function latestPayment(payments: any[] | null | undefined) {
  if (!payments || payments.length === 0) return null;
  return [...payments].sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at))[0];
}

function paymentTone(status: string | undefined) {
  if (!status) return "bg-amber-100 text-amber-800";
  if (status === "captured") return "bg-mint/20 text-success";
  if (status === "rejected" || status === "failed") return "bg-coral/10 text-brand-text";
  return "bg-amber-100 text-amber-700";
}

export function AdminBookings({
  search,
}: {
  search: {
    status?: string;
    statuses?: string;
    booking?: string;
    filter?: string;
    day?: AdminBookingDay;
    dayField?: AdminBookingDayField;
  };
}) {
  const { t, i18n } = useTranslation();
  const [status, setStatus] = useState<string>(
    search.filter
      ? search.filter
      : search.statuses
        ? "problems"
        : (search.status ?? ""),
  );
  const [categorySlug, setCategorySlug] = useState<HomeCategoryId | "">("");
  const categoriesQ = useAdminCategories();
  const doorSlugs = visibleHomeDoors((categoriesQ.data ?? []).map((row) => row.slug));
  const [day, setDay] = useState<AdminBookingDay | "">(search.day ?? "");
  const dayField: AdminBookingDayField = search.dayField ?? "start_at";
  const range = useMemo(
    () => (day ? { field: dayField, ...adminBookingDayRange(day) } : undefined),
    [day, dayField],
  );
  const [query, setQuery] = useState(search.booking ?? "");
  const [debouncedQuery, setDebouncedQuery] = useState(query);
  const [page, setPage] = useState(0);
  useEffect(() => {
    const id = window.setTimeout(() => setDebouncedQuery(query), 300);
    return () => window.clearTimeout(id);
  }, [query]);
  useEffect(() => {
    setPage(0);
  }, [debouncedQuery, status, day, categorySlug]);
  const pinnedId = /^[0-9a-f-]{36}$/i.test(search.booking ?? "") ? search.booking : undefined;
  const pinnedQ = useAdminBookingById(pinnedId);
  const [expanded, setExpanded] = useState<string | null>(pinnedId ?? null);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const attention = status === "lifecycle_attention";
  const attentionQ = useLifecycleAttentionBookingIds();
  // A home «مشاكل» card: the same list the card counts.
  const problemKind = ADMIN_PROBLEM_BOOKING_KINDS.includes(status as AdminProblemBookingKind)
    ? (status as AdminProblemBookingKind)
    : null;
  const problemQ = useAdminProblemBookingIds(problemKind);
  const elderVisitQ = useAdminElderVisitNeedsDoctorBookingIds();
  const elderVisitFilter = status === "elder_visit_needs_doctor";
  const idsQ = elderVisitFilter
    ? elderVisitQ
    : attention
      ? attentionQ
      : problemKind
        ? problemQ
        : null;
  // Work queues are not booking statuses: load those bookings by id.
  const bookingsQ = useAdminBookings(
    idsQ
      ? { ids: idsQ.data ?? [] }
      : status === "problems"
        ? ["disputed", "no_show"]
        : status === "active_now"
          ? ACTIVE_NOW_STATUSES
          : status || undefined,
    {
      enabled: !idsQ || idsQ.isSuccess,
      range,
      // «حصص النهارده» on the home page leaves cancelled bookings out.
      excludeCancelled: !!range && range.field === "start_at" && !status,
      search: debouncedQuery,
      categorySlug,
      page,
    },
  );
  const q = idsQ && !idsQ.isSuccess ? idsQ : bookingsQ;
  const cancelBooking = useCancelBooking();
  const bookingItems = bookingsQ.data?.items;
  const bookingTotal = bookingsQ.data?.total ?? 0;
  const cancelTarget = (bookingItems ?? []).find((b: any) => b.id === cancelId) as any;

  const rows = useMemo(() => {
    const all = (bookingItems ?? []) as any[];
    const pinned = pinnedQ.data as any;
    return pinned && !all.some((b) => b.id === pinned.id) ? [pinned, ...all] : all;
  }, [bookingItems, pinnedQ.data]);

  const categoryName = (slug: HomeCategoryId) => {
    const row = (categoriesQ.data ?? []).find((c) => c.slug === homeCategoryDbSlug(slug));
    const lang = currentLang();
    if (!row) return slug;
    return lang === "ar" ? row.name_ar || row.name_en : row.name_en || row.name_ar;
  };

  return (
    <div className={adminScreen}>

      <AdminOnlineSessionReviewQueue />

      {elderVisitFilter ? (
        <p className="rounded-xl border border-coral/30 bg-coral/5 px-3 py-2 text-sm font-semibold text-brand-text">
          {t("admin.bookings.elderVisitNeedsDoctorBanner")}
        </p>
      ) : null}
      {doorSlugs.length > 0 ? (
        <div className="flex flex-wrap gap-1 rounded-xl border border-border bg-surface p-1">
          <button
            type="button"
            onClick={() => setCategorySlug("")}
            className={`focus-ring min-h-11 rounded-lg px-3 py-2 text-xs font-bold ${categorySlug === "" ? "bg-brand text-brand-foreground" : "text-muted-foreground"}`}
          >
            {t("admin.providers.filterAllDoors")}
          </button>
          {doorSlugs.map((slug) => (
            <button
              key={slug}
              type="button"
              onClick={() => setCategorySlug(slug)}
              className={`focus-ring min-h-11 rounded-lg px-3 py-2 text-xs font-bold ${categorySlug === slug ? "bg-brand text-brand-foreground" : "text-muted-foreground"}`}
            >
              {categoryName(slug)}
            </button>
          ))}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex h-11 min-w-0 flex-1 basis-60 items-center gap-2 rounded-xl border border-border bg-surface px-3">
          <Search className="h-4 w-4 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("adminOps.search")}
            aria-label={t("adminOps.search")}
            className="w-full bg-transparent text-sm outline-none"
          />
        </div>
        <select
          value={STATUS_FILTERS.some((s) => s.key === status) ? status : ""}
          onChange={(e) => setStatus(e.target.value)}
          aria-label={t("admin.bookings.statusSelect")}
          className={`${adminControl} bg-surface`}
        >
          <option value="">{t("admin.bookings.statusSelect")}</option>
          {STATUS_FILTERS.map((s) => (
            <option key={s.key} value={s.key}>
              {t(s.labelKey)}
            </option>
          ))}
        </select>
      </div>
      <div
        className="-mx-4 flex gap-2 overflow-x-auto px-4 sm:-mx-6 sm:px-6"
        role="group"
        aria-label={t("admin.bookings.dayLabel")}
      >
        {(["", ...ADMIN_BOOKING_DAYS] as const).map((d) => (
          <button
            key={d || "all"}
            type="button"
            aria-pressed={day === d}
            onClick={() => setDay(d)}
            className={`${adminControl} shrink-0 whitespace-nowrap ${day === d ? "bg-brand text-brand-foreground" : "bg-surface"}`}
          >
            {t(`admin.bookings.day.${d || "all"}`)}
          </button>
        ))}
      </div>
      <div
        className="-mx-4 flex gap-2 overflow-x-auto px-4 sm:-mx-6 sm:px-6"
        role="group"
        aria-label={t("admin.bookings.allStatuses")}
      >
        {[
          ...QUICK_FILTERS,
          { key: "lifecycle_attention", labelKey: "admin.bookings.quick.attention" },
          ...(problemKind ? [{ key: problemKind, labelKey: `adminHome.problem.${problemKind}` }] : []),
        ].map((s) => (
          <button
            key={s.key}
            type="button"
            aria-pressed={status === s.key}
            onClick={() => setStatus(s.key)}
            className={`${adminControl} shrink-0 whitespace-nowrap ${status === s.key ? "bg-brand text-brand-foreground" : "bg-surface"}`}
          >
            {t(s.labelKey)}
          </button>
        ))}
      </div>

      {q.isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-20 animate-pulse rounded-2xl bg-muted" />
          ))}
        </div>
      ) : q.isError ? (
        <AdminQueryError
          message={t("admin.bookings.loadError")}
          error={q.error}
          onRetry={() => q.refetch()}
        />
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("admin.bookings.noResults")}</p>
      ) : (
        <>
        {bookingsQ.data?.searchTruncated ? (
          <p className="text-xs font-semibold text-amber-700">
            {t("admin.bookings.searchTooMany")}
          </p>
        ) : null}
        <ul className="divide-y divide-border/60 rounded-2xl border border-border/60 bg-surface shadow-sm">
          {rows.map((b: any) => {
            const payment = latestPayment(b.payments);
            const isOpen = expanded === b.id;
            return (
              <li key={b.id} className="px-5 py-4" data-testid="admin-row">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-x-1 text-sm font-bold">
                      <Link
                        to={"/admin/customer/$id" as const}
                        params={{ id: b.customer_id }}
                        className="inline-flex min-h-11 items-center text-brand-text hover:underline"
                      >
                        {b.customer?.full_name || t("admin.bookings.customer")}
                      </Link>
                      <span className="text-muted-foreground">{t("admin.bookings.with")}</span>
                      <Link
                        to={"/admin/provider/$id" as const}
                        params={{ id: b.provider?.id }}
                        className="inline-flex min-h-11 items-center text-brand-text hover:underline"
                      >
                        {b.provider?.profile?.full_name || t("admin.bookings.provider")}
                      </Link>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {operationDate(b.start_at, i18n.language)} · {formatEGP(bookingAmountDue(b))}
                    </p>
                    <p className="text-sm">
                      {i18n.language.startsWith("ar") ? b.service?.name_ar : b.service?.name_en}
                    </p>
                    <bdi dir="ltr" className="font-mono text-xs text-muted-foreground">
                      {bookingCode(b.id)}
                    </bdi>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <AdminStatusBadge status={b.status}>
                      {t(`adminOps.status.${b.status}`, { defaultValue: t("adminOps.unknown") })}
                    </AdminStatusBadge>
                    <span
                      className={`rounded-md px-2 py-0.5 text-xs font-bold ${paymentTone(payment?.status)}`}
                    >
                      {payment
                        ? paymentStatusLabel(payment.status, t)
                        : t("admin.bookings.noPayment")}
                    </span>
                    {isProviderNoResponseCancellation(b) &&
                    (b.payments ?? []).some((p: any) => isExpiredCapturedPayment(p)) ? (
                      <span className="rounded-full bg-coral/10 px-2 py-0.5 text-xs font-bold uppercase text-brand-text">
                        {t("admin.bookings.expiredCaptured")}
                      </span>
                    ) : isProviderNoResponseCancellation(b) ? (
                      <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-bold uppercase">
                        {t("admin.bookings.expiredNoResponse")}
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {(b.status === "disputed" || b.status === "no_show") && (
                    <Link
                      className={adminControl}
                      to={"/admin/cases" as const}
                      search={{
                        tab: b.status === "disputed" ? "disputes" : "no_shows",
                        booking: b.id,
                      }}
                    >
                      {t(b.status === "disputed" ? "adminOps.dispute" : "adminOps.noShow")}
                    </Link>
                  )}
                  {canCancelBooking(b.status) && (
                    <button
                      onClick={() => setCancelId(b.id)}
                      className="focus-ring rounded-lg border border-coral px-3 py-1.5 text-xs font-bold text-brand-text"
                    >
                      {t("adminOps.cancel")}
                    </button>
                  )}
                  <button
                    onClick={() => setExpanded(isOpen ? null : b.id)}
                    className="focus-ring rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-muted-foreground"
                  >
                    {isOpen ? t("adminOps.hide") : t("adminOps.details")}
                  </button>
                </div>

                {b.status === "cancelled" && isProviderNoResponseCancellation(b) && (
                  <p className="mt-2 text-xs font-semibold text-muted-foreground">
                    {t("bookingDetail.expiredReason")}
                  </p>
                )}
                {b.status === "cancelled" && b.cancellation && (
                  <AdminCancellationDetails cancellation={b.cancellation} />
                )}

                {isOpen && (
                  <div className="mt-3">
                    {b.family_member && (
                      <div className="mb-3 space-y-1 rounded-xl border border-border/60 bg-surface p-3 text-xs">
                        <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                          {t("admin.bookings.familyMemberSnapshot")}
                        </p>
                        <p>
                          <span className="text-muted-foreground">{t("admin.bookings.for")}:</span>{" "}
                          {b.family_member.full_name} (
                          {b.family_member.relationship === "other"
                            ? b.family_member.relationship_other || t("admin.bookings.other")
                            : t(`familyMembers.relationships.${b.family_member.relationship}`, {
                                defaultValue: t("admin.bookings.other"),
                              })}
                          )
                        </p>
                        {b.family_member.date_of_birth && (
                          <p>
                            <span className="text-muted-foreground">{t("memberAge.label")}:</span>{" "}
                            {t(memberAgeTranslation(b.family_member.date_of_birth).key, {
                              count: memberAgeTranslation(b.family_member.date_of_birth).count,
                            })}
                          </p>
                        )}
                        {b.family_member.phone && (
                          <p>
                            <span className="text-muted-foreground">
                              {t("admin.bookings.phone")}:
                            </span>{" "}
                            <span dir="ltr">{b.family_member.phone}</span>
                          </p>
                        )}
                        {b.family_member.allergies && (
                          <p>
                            <span className="text-muted-foreground">
                              {t("admin.bookings.allergies")}:
                            </span>{" "}
                            {b.family_member.allergies}
                          </p>
                        )}
                        {b.family_member.medical_notes && (
                          <p>
                            <span className="text-muted-foreground">
                              {t("admin.bookings.medicalNotes")}:
                            </span>{" "}
                            {b.family_member.medical_notes}
                          </p>
                        )}
                        {b.family_member.access_notes && (
                          <p>
                            <span className="text-muted-foreground">
                              {t("admin.bookings.accessNotes")}:
                            </span>{" "}
                            {b.family_member.access_notes}
                          </p>
                        )}
                        {b.family_member.emergency_contact_name && (
                          <p>
                            <span className="text-muted-foreground">
                              {t("admin.bookings.emergencyContact")}:
                            </span>{" "}
                            {b.family_member.emergency_contact_name}{" "}
                            {b.family_member.emergency_contact_phone && (
                              <span dir="ltr">({b.family_member.emergency_contact_phone})</span>
                            )}
                          </p>
                        )}
                      </div>
                    )}
                    <AdminElderCareDetails
                      details={(b as { elder_care_details?: unknown }).elder_care_details}
                      caregiverGenderPreference={
                        (b as { caregiver_gender_preference?: string | null }).caregiver_gender_preference
                      }
                      elder={
                        (b as { elder?: Parameters<typeof AdminElderCareDetails>[0]["elder"] }).elder
                      }
                      bookingNotes={b.notes}
                    />
                    {b.service?.category?.slug === "elderly-care" ? (
                      <AdminElderVisitReport bookingId={b.id} />
                    ) : null}
                    <AdminBabysittingDetails
                      details={(b as { babysitting_details?: unknown }).babysitting_details}
                      childCount={(b as { child_count?: number | null }).child_count}
                      children={
                        (
                          b as {
                            children?: Parameters<typeof AdminBabysittingDetails>[0]["children"];
                          }
                        ).children
                      }
                    />
                    <AdminBookingMoneyCard bookingId={b.id} customerId={b.customer_id} />
                    <AdminBookingLifecyclePanel booking={b} />
                    <AdminOnlineSessionTimeline
                      bookingId={b.id}
                      serviceMode={b.service_mode}
                      sessionOutcome={
                        (b as { online_session_outcome?: string | null }).online_session_outcome
                      }
                      participantMinutes={
                        (b as { online_participant_minutes?: number | null })
                          .online_participant_minutes
                      }
                    />
                    <AdminBookingReadContext bookingId={b.id} status={b.status} />
                    <LessonReportSection bookingId={b.id} bookingStatus={String(b.status)} />
                    <AdminRescheduleHistory bookingId={b.id} customerId={b.customer_id} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {bookingTotal > ADMIN_BOOKINGS_PAGE_SIZE ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              {t("admin.auditLog.pageOf", {
                page: page + 1,
                totalPages: Math.max(1, Math.ceil(bookingTotal / ADMIN_BOOKINGS_PAGE_SIZE)),
                total: bookingTotal,
              })}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                className={adminControl}
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                {t("admin.auditLog.prev")}
              </button>
              <button
                type="button"
                className={adminControl}
                disabled={(page + 1) * ADMIN_BOOKINGS_PAGE_SIZE >= bookingTotal}
                onClick={() => setPage((p) => p + 1)}
              >
                {t("admin.auditLog.next")}
              </button>
            </div>
          </div>
        ) : null}
        </>
      )}

      <CancelBookingDialog
        open={!!cancelId}
        actorType="admin"
        bookingStatus={cancelTarget?.status}
        title={t("admin.bookings.cancelDialogTitle")}
        body={t("admin.bookings.cancelDialogBody")}
        reasonLabel={t("admin.bookings.reason")}
        notePlaceholder={t("admin.bookings.addNote")}
        confirmLabel={t("admin.bookings.cancelBooking")}
        cancelLabel={t("admin.bookings.keepBooking")}
        pending={cancelBooking.isPending}
        onCancel={() => setCancelId(null)}
        onConfirm={(reasonId, note) =>
          cancelBooking.mutate(
            { bookingId: cancelId!, reasonId, note },
            {
              onSuccess: () => {
                setCancelId(null);
                toast.success(t("admin.bookings.cancelSuccess"));
              },
              onError: () => toast.error(t("adminOps.actionError")),
            },
          )
        }
      />
    </div>
  );
}

export function AdminBookingsRoute() {
  const search = routeApi.useSearch();
  return <AdminBookings search={search} />;
}
