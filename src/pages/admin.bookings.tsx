import { AdminEmptyState } from "@/components/admin/AdminEmptyState";
import { AdminFilterPills } from "@/components/admin/AdminFilterPills";
import { AdminPage } from "@/components/admin/AdminPage";
import { AdminLink as Link } from "@/components/admin/AdminNavigation";
import { AdminBabysittingDetails } from "@/components/admin/AdminBabysittingDetails";
import { memberAgeTranslation } from "@/lib/familyMemberAge";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { useUrlBackedText } from "@/lib/admin/useUrlBackedText";
import {
  bookingStatusFromSearch,
  searchForBookingStatus,
  type AdminBookingsSearch,
} from "@/lib/admin/adminBookingsSearch";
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
import { AdminBookingNotesSection } from "@/components/admin/AdminBookingNotesSection";
import type { BookingElderEmbed } from "@/lib/booking/elderBookingEmbed";
import { AdminElderVisitReport } from "@/components/admin/AdminElderVisitReport";
import { homeCategoryDbSlug, visibleHomeDoors, type HomeCategoryId } from "@/lib/catalog/homeCategories";
import { currentLang } from "@/lib/i18n";
import {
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
import {
  OpsList,
  OpsPager,
  OpsSelect,
  OpsSkeleton,
  OpsToolbar,
  opsButton,
  opsDanger,
  opsInput,
  opsPrimary,
} from "@/components/admin/ops/OpsKit";
import { useOpsBookingTabCounts } from "@/components/admin/ops/opsCounts";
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
    <div className="space-y-1 rounded-[18px] bg-surface p-4 text-[14px]">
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
      <p className="text-[13px] text-muted-foreground">
        {t("admin.bookings.noRescheduleHistory")}
      </p>
    );

  return (
    <div className="space-y-2 rounded-[18px] bg-surface p-4">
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
        <div className="space-y-2 rounded-xl bg-surface-2 p-3">
          <p className="text-[13px] font-bold">{t("admin.bookings.adminIntervene")}</p>
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t("admin.provider.reasonRequired")}
            aria-label={t("admin.provider.reasonRequired")}
            className={opsInput}
          />
          <div className="flex gap-2">
            <button
              disabled={!reason.trim() || resolve.isPending}
              onClick={() => setConfirmAccept(true)}
              className={opsPrimary}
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
              className={opsDanger}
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
  if (status === "captured") return "ok" as const;
  if (status === "rejected" || status === "failed") return "problem" as const;
  return "waiting" as const;
}

/** Everything about one booking, shown under its row. */
function BookingDetail({ b }: { b: any }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-3">
      {b.status === "cancelled" && isProviderNoResponseCancellation(b) && (
        <p className="text-[13px] font-semibold text-muted-foreground">
          {t("bookingDetail.expiredReason")}
        </p>
      )}
      {b.status === "cancelled" && b.cancellation && (
        <AdminCancellationDetails cancellation={b.cancellation} />
      )}
      {b.family_member && <FamilyMemberSnapshot member={b.family_member} />}
      <AdminBookingNotesSection
        booking={{
          notes: b.notes,
          service: b.service,
          elder_care_details: (b as { elder_care_details?: unknown }).elder_care_details,
          caregiver_gender_preference: (b as { caregiver_gender_preference?: string | null })
            .caregiver_gender_preference,
          elder: (b as { elder?: BookingElderEmbed | null }).elder,
        }}
      />
      {b.service?.category?.slug === "elderly-care" ? (
        <AdminElderVisitReport bookingId={b.id} />
      ) : null}
      {b.service?.category?.slug === "babysitting" ? (
        <AdminBabysittingDetails
          details={(b as { babysitting_details?: unknown }).babysitting_details}
          childCount={(b as { child_count?: number | null }).child_count}
          children={(b as { children?: Parameters<typeof AdminBabysittingDetails>[0]["children"] }).children}
          supervisionMode={(b as { supervision_mode?: string | null }).supervision_mode}
        />
      ) : null}
      <AdminBookingMoneyCard
        bookingId={b.id}
        customerId={b.customer_id}
        customerName={b.customer?.full_name}
      />
      <AdminBookingLifecyclePanel booking={b} />
      <AdminOnlineSessionTimeline
        bookingId={b.id}
        serviceMode={b.service_mode}
        sessionOutcome={(b as { online_session_outcome?: string | null }).online_session_outcome}
        participantMinutes={
          (b as { online_participant_minutes?: number | null }).online_participant_minutes
        }
      />
      <AdminBookingReadContext bookingId={b.id} status={b.status} />
      <LessonReportSection bookingId={b.id} bookingStatus={String(b.status)} />
      <AdminRescheduleHistory bookingId={b.id} customerId={b.customer_id} />
    </div>
  );
}

function FamilyMemberSnapshot({ member }: { member: any }) {
  const { t } = useTranslation();
  const rows: Array<[string, React.ReactNode]> = [
    [
      "admin.bookings.for",
      `${member.full_name} (${
        member.relationship === "other"
          ? member.relationship_other || t("admin.bookings.other")
          : t(`familyMembers.relationships.${member.relationship}`, {
              defaultValue: t("admin.bookings.other"),
            })
      })`,
    ],
  ];
  if (member.date_of_birth) {
    const age = memberAgeTranslation(member.date_of_birth);
    rows.push(["memberAge.label", t(age.key, { count: age.count })]);
  }
  if (member.phone) rows.push(["admin.bookings.phone", <bdi dir="ltr">{member.phone}</bdi>]);
  if (member.allergies) rows.push(["admin.bookings.allergies", member.allergies]);
  if (member.medical_notes) rows.push(["admin.bookings.medicalNotes", member.medical_notes]);
  if (member.access_notes) rows.push(["admin.bookings.accessNotes", member.access_notes]);
  if (member.emergency_contact_name) {
    rows.push([
      "admin.bookings.emergencyContact",
      <>
        {member.emergency_contact_name}{" "}
        {member.emergency_contact_phone && <bdi dir="ltr">({member.emergency_contact_phone})</bdi>}
      </>,
    ]);
  }
  return (
    <div className="space-y-1 rounded-[18px] bg-surface p-4 text-[14px]">
      <p className="text-[13px] font-bold text-muted-foreground">
        {t("admin.bookings.familyMemberSnapshot")}
      </p>
      {rows.map(([key, value]) => (
        <p key={key}>
          <span className="text-muted-foreground">{t(key)}:</span> {value}
        </p>
      ))}
    </div>
  );
}

export function AdminBookings({ search }: { search: AdminBookingsSearch }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  // Every filter is read from the URL, so opening a booking from global search or
  // clicking «الحجوزات» in the sidebar while the page is open updates the list.
  const setSearch = (patch: Partial<AdminBookingsSearch>) =>
    void navigate({
      to: "/admin/bookings",
      search: ((prev: AdminBookingsSearch) => ({ ...prev, ...patch })) as never,
      replace: true,
    });
  const status = bookingStatusFromSearch(search);
  const setStatus = (next: string) => setSearch(searchForBookingStatus(next));
  const categoriesQ = useAdminCategories();
  const doorSlugs = visibleHomeDoors((categoriesQ.data ?? []).map((row) => row.slug));
  const categorySlug: HomeCategoryId | "" = doorSlugs.includes(search.category as HomeCategoryId)
    ? (search.category as HomeCategoryId)
    : "";
  const setCategorySlug = (next: HomeCategoryId | "") => setSearch({ category: next || undefined });
  const day: AdminBookingDay | "" = search.day ?? "";
  const setDay = (next: AdminBookingDay | "") => setSearch({ day: next || undefined });
  const dayField: AdminBookingDayField = search.dayField ?? "start_at";
  const range = useMemo(
    () => (day ? { field: dayField, ...adminBookingDayRange(day) } : undefined),
    [day, dayField],
  );
  const debouncedQuery = search.booking ?? "";
  const [query, setQuery] = useUrlBackedText(debouncedQuery, (value) =>
    setSearch({ booking: value || undefined }),
  );
  const [page, setPage] = useState(0);
  useEffect(() => {
    setPage(0);
  }, [debouncedQuery, status, day, categorySlug]);
  const pinnedId = /^[0-9a-f-]{36}$/i.test(search.booking ?? "") ? search.booking : undefined;
  const pinnedQ = useAdminBookingById(pinnedId);
  const [expanded, setExpanded] = useState<string | null>(pinnedId ?? null);
  // A booking opened from global search while the list is open unfolds too.
  useEffect(() => {
    if (pinnedId) setExpanded(pinnedId);
  }, [pinnedId]);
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
  const countsQ = useOpsBookingTabCounts(ACTIVE_NOW_STATUSES);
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

  const extraFilter = elderVisitFilter
    ? t("admin.ops.elderVisitFilter")
    : problemKind
      ? t(`adminHome.problem.${problemKind}`)
      : null;
  const statusSelect = STATUS_FILTERS.some((s) => s.key === status) ? status : "";
  const activeFilters = [statusSelect, categorySlug, day].filter(Boolean).length;

  return (
    <AdminPage>
      <AdminOnlineSessionReviewQueue />

      <AdminFilterPills
        value={status}
        onChange={setStatus}
        options={[
          ...QUICK_FILTERS.map((f) => ({
            value: f.key as string,
            label: t(f.labelKey),
            count: countsQ.data?.[f.key],
          })),
          {
            value: "lifecycle_attention",
            label: t("admin.bookings.quick.attention"),
            count: attentionQ.data?.length,
          },
        ]}
      />
      <OpsToolbar
        search={query}
        onSearch={setQuery}
        placeholder={t("adminOps.search")}
        activeFilters={activeFilters}
        filters={
          <>
            <OpsSelect label={t("admin.bookings.statusSelect")} value={statusSelect} onChange={setStatus}>
              <option value="">{t("admin.bookings.allStatuses")}</option>
              {STATUS_FILTERS.map((s) => (
                <option key={s.key} value={s.key}>
                  {t(s.labelKey)}
                </option>
              ))}
            </OpsSelect>
            {doorSlugs.length > 0 ? (
              <OpsSelect
                label={t("admin.ops.category")}
                value={categorySlug}
                onChange={(value) => setCategorySlug(value as HomeCategoryId | "")}
              >
                <option value="">{t("admin.providers.filterAllDoors")}</option>
                {doorSlugs.map((slug) => (
                  <option key={slug} value={slug}>
                    {categoryName(slug)}
                  </option>
                ))}
              </OpsSelect>
            ) : null}
            <OpsSelect
              label={t("admin.bookings.dayLabel")}
              value={day}
              onChange={(value) => setDay(value as AdminBookingDay | "")}
            >
              {(["", ...ADMIN_BOOKING_DAYS] as const).map((d) => (
                <option key={d || "all"} value={d}>
                  {t(`admin.bookings.day.${d || "all"}`)}
                </option>
              ))}
            </OpsSelect>
          </>
        }
      />
      {extraFilter ? (
        <div className="flex flex-wrap items-center gap-2">
          <AdminStatusBadge tone="waiting">{extraFilter}</AdminStatusBadge>
          <button type="button" className={opsButton} onClick={() => setStatus("")}>
            {t("admin.ops.clearFilter")}
          </button>
        </div>
      ) : null}

      {q.isLoading ? (
        <OpsSkeleton />
      ) : q.isError ? (
        <AdminQueryError
          message={t("admin.bookings.loadError")}
          error={q.error}
          onRetry={() => q.refetch()}
        />
      ) : rows.length === 0 ? (
        <AdminEmptyState title={t("admin.bookings.noResults")} />
      ) : (
        <>
          {bookingsQ.data?.searchTruncated ? (
            <p className="text-[13px] font-semibold text-amber-700">
              {t("admin.bookings.searchTooMany")}
            </p>
          ) : null}
          <OpsList
            label={t("admin.ops.bookingsList")}
            rows={rows}
            rowKey={(b: any) => b.id}
            columns={[
              {
                key: "parties",
                header: t("admin.ops.parties"),
                cell: (b: any) => (
                  <div className="flex min-w-0 flex-col items-start">
                    <Link
                      to={"/admin/customer/$id" as const}
                      params={{ id: b.customer_id }}
                      className="inline-flex min-h-8 items-center font-bold text-brand-text hover:underline"
                    >
                      {b.customer?.full_name || t("admin.bookings.customer")}
                    </Link>
                    <Link
                      to={"/admin/provider/$id" as const}
                      params={{ id: b.provider?.id }}
                      className="inline-flex min-h-8 items-center text-brand-text hover:underline"
                    >
                      {b.provider?.profile?.full_name || t("admin.bookings.provider")}
                    </Link>
                  </div>
                ),
              },
              {
                key: "service",
                header: t("adminOps.booking"),
                cell: (b: any) => (
                  <div>
                    <bdi dir="ltr" className="font-mono font-bold">
                      {bookingCode(b.id)}
                    </bdi>
                    <p className="text-[13px] text-muted-foreground">
                      {i18n.language.startsWith("ar") ? b.service?.name_ar : b.service?.name_en}
                    </p>
                  </div>
                ),
              },
              {
                key: "when",
                header: t("admin.ops.timeAndAmount"),
                cell: (b: any) => (
                  <div>
                    <p>{operationDate(b.start_at, i18n.language)}</p>
                    <p className="font-bold tabular-nums">{formatEGP(bookingAmountDue(b))}</p>
                  </div>
                ),
              },
              {
                key: "status",
                header: t("admin.ops.status"),
                cell: (b: any) => {
                  const payment = latestPayment(b.payments);
                  const noResponse = isProviderNoResponseCancellation(b);
                  return (
                    <div className="flex flex-col items-start gap-1">
                      <AdminStatusBadge status={b.status}>
                        {t(`adminOps.status.${b.status}`, { defaultValue: t("adminOps.unknown") })}
                      </AdminStatusBadge>
                      <AdminStatusBadge tone={paymentTone(payment?.status)}>
                        {payment
                          ? paymentStatusLabel(payment.status, t)
                          : t("admin.bookings.noPayment")}
                      </AdminStatusBadge>
                      {noResponse && (b.payments ?? []).some((p: any) => isExpiredCapturedPayment(p)) ? (
                        <AdminStatusBadge tone="problem" className="!whitespace-normal">
                          {t("admin.bookings.expiredCaptured")}
                        </AdminStatusBadge>
                      ) : noResponse ? (
                        <AdminStatusBadge tone="neutral" className="!whitespace-normal">
                          {t("admin.bookings.expiredNoResponse")}
                        </AdminStatusBadge>
                      ) : null}
                    </div>
                  );
                },
              },
            ]}
            actions={(b: any) => (
              <>
                <button
                  type="button"
                  aria-expanded={expanded === b.id}
                  onClick={() => setExpanded(expanded === b.id ? null : b.id)}
                  className={opsButton}
                >
                  {expanded === b.id ? t("adminOps.hide") : t("adminOps.details")}
                </button>
                {(b.status === "disputed" || b.status === "no_show") && (
                  <Link
                    className={opsButton}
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
                  <button type="button" onClick={() => setCancelId(b.id)} className={opsDanger}>
                    {t("adminOps.cancel")}
                  </button>
                )}
              </>
            )}
            detail={(b: any) => (expanded === b.id ? <BookingDetail b={b} /> : null)}
          />
          <OpsPager
            page={page}
            pageSize={ADMIN_BOOKINGS_PAGE_SIZE}
            total={bookingTotal}
            onPage={setPage}
          />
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
    </AdminPage>
  );
}

export function AdminBookingsRoute() {
  const search = routeApi.useSearch();
  return <AdminBookings search={search} />;
}
