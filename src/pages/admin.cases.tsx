import { AdminEmptyState } from "@/components/admin/AdminEmptyState";
import { AdminFilterPills } from "@/components/admin/AdminFilterPills";
import { AdminPage } from "@/components/admin/AdminPage";
import { AdminPicker } from "@/components/admin/AdminPicker";
import { AdminRelativeTime } from "@/components/admin/AdminRelativeTime";
import { adminDate } from "@/components/admin/adminPresentation";

/** Open cases older than three days get a red age (#782). */
function caseAgeDays(createdAt: string | null | undefined) {
  const at = createdAt ? Date.parse(createdAt) : NaN;
  return Number.isFinite(at) ? (Date.now() - at) / 86_400_000 : 0;
}

function isOpenCase(status: string | null | undefined) {
  return status !== "resolved" && status !== "closed" && status !== "cancelled";
}
import { AdminLink as Link } from "@/components/admin/AdminNavigation";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { useUrlBackedText } from "@/lib/admin/useUrlBackedText";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import {
  useAdminSupportTickets,
  useAdminUpdateSupportTicket,
  useAdminAssignSupportTicketToMe,
  useAdminDisputes,
  useAdminResolveDispute,
  useAdminNoShowReports,
  useAdminResolveNoShow,
  getSignedEvidenceUrl,
  type TicketStatus,
} from "@/lib/db/case-queries";
import { AdminQueryError } from "@/components/admin/AdminQueryError";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import {
  OpsList,
  OpsSelect,
  OpsSkeleton,
  OpsToolbar,
  opsButton,
  opsDanger,
  opsInput,
  opsPrimary,
} from "@/components/admin/ops/OpsKit";
import { Paperclip } from "lucide-react";
import {
  bookingCode,
  CASE_STATUS_FILTER_OPEN,
  matchesCaseStatusFilter,
  mergeCases,
  operationDate,
} from "@/components/admin/operations";
import { AdminBookingReadContext } from "@/components/admin/AdminBookingReadContext";
import { AdminConfirmModal } from "@/components/admin/AdminConfirmModal";
import { adminErrorText } from "@/lib/admin/adminErrorText";
import { formatEGP } from "@/lib/utils";
import { supportTicketNumberMatches } from "@/lib/support/generalTicket";


const routeApi = getRouteApi("/admin/cases");
type Tab = "support" | "disputes" | "no_shows";
const CASE_TABS: readonly Tab[] = ["support", "disputes", "no_shows"];

const SUPPORT_STATUSES = ["open", "pending", "resolved", "closed"];
const CASE_STATUSES = ["open", "info_requested", "resolved", "rejected"];

function statusTone(status: string) {
  if (status === "resolved" || status === "closed") return "ok" as const;
  if (status === "rejected") return "neutral" as const;
  return "waiting" as const;
}

async function openEvidence(path: string, t: (key: string) => string) {
  try {
    const url = await getSignedEvidenceUrl(path);
    window.open(url, "_blank", "noopener,noreferrer");
  } catch (e: any) {
    toast.error(t("adminOps.actionError"));
  }
}

function BookingContext({ row }: { row: any }) {
  const { t } = useTranslation();
  const booking = row.booking;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <bdi dir="ltr" className="font-mono">
        {row.booking_id ? bookingCode(row.booking_id) : t("helpC.noBooking")}
      </bdi>
      {!row.booking_id && (row.reporter?.full_name || row.reporter?.phone) && (
        <span className="inline-flex flex-wrap items-center gap-1">
          <span>{t("helpC.reporter")}:</span>
          {row.reporter?.full_name && <span className="font-bold text-foreground">{row.reporter.full_name}</span>}
          {row.reporter?.phone && (
            <bdi dir="ltr" className="font-mono">
              {row.reporter.phone}
            </bdi>
          )}
        </span>
      )}
      {booking?.status && (
        <span className="rounded-full bg-muted px-2 py-1 text-xs font-bold">
          {t(`adminOps.status.${booking.status}`, { defaultValue: t("adminOps.unknown") })}
        </span>
      )}
      {booking?.customer?.full_name && booking?.customer_id && (
        <Link
          to={"/admin/customer/$id" as const}
          params={{ id: booking.customer_id }}
          className="inline-flex min-h-11 items-center text-brand-text hover:underline"
        >
          {booking.customer.full_name}
        </Link>
      )}
      {booking?.provider?.profile?.full_name && booking?.provider?.id && (
        <>
          <span className="text-muted-foreground">{t("admin.bookings.with")}</span>
          <Link
            to={"/admin/provider/$id" as const}
            params={{ id: booking.provider.id }}
            className="inline-flex min-h-11 items-center text-brand-text hover:underline"
          >
            {booking.provider.profile.full_name}
          </Link>
        </>
      )}
    </div>
  );
}

function EvidenceLinks({ paths }: { paths: string[] | undefined }) {
  const { t } = useTranslation();
  if (!paths || paths.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {paths.map((p, i) => (
        <button
          key={p}
          onClick={() => openEvidence(p, t)}
          className={opsButton}
        >
          <Paperclip className="h-3 w-3" /> {t("admin.cases.evidence", { n: i + 1 })}
        </button>
      ))}
    </div>
  );
}

function SupportTicketDetail({ row }: { row: any }) {
  const { t } = useTranslation();
  const update = useAdminUpdateSupportTicket();
  const assign = useAdminAssignSupportTicketToMe();
  const [status, setStatus] = useState<TicketStatus>(row.status);
  const [notes, setNotes] = useState(row.resolution_notes ?? "");
  const resolutionRequiresNotes = status === "resolved" || status === "closed";

  return (
    <div className="space-y-3 text-[14px]">
      <BookingContext row={row} />
      <p>
        <span className="text-muted-foreground">{t("admin.cases.category")}:</span>{" "}
        {t(`adminOps.categories.${row.category}`, { defaultValue: t("adminOps.unknown") })}
      </p>
      <p>
        <span className="text-muted-foreground">{t("admin.cases.openedBy")}:</span>{" "}
        {t(`adminOps.roles.${row.opened_by_role}`, { defaultValue: t("adminOps.unknown") })}
      </p>
      <p className="whitespace-pre-wrap">{row.description}</p>
      <button
        disabled={assign.isPending || !!row.assigned_admin_id}
        onClick={() =>
          assign.mutate(row.id, {
            onSuccess: () => toast.success(t("admin.cases.assigned")),
            onError: (e: any) => toast.error(t("adminOps.actionError")),
          })
        }
        className={opsButton}
      >
        {row.assigned_admin_id
          ? t("admin.cases.assigned")
          : assign.isPending
            ? t("admin.cases.assigning")
            : t("admin.cases.assignToMe")}
      </button>

      <div className="space-y-2 rounded-xl bg-surface-2 p-3">
        <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
          {t("admin.cases.resolutionAudited")}
        </p>
        <AdminPicker
          value={status}
          onChange={(e) => setStatus(e.target.value as TicketStatus)}
          className={opsInput}
        >
          {SUPPORT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {t(`adminOps.status.${s}`)}
            </option>
          ))}
        </AdminPicker>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={2}
          placeholder={t("admin.cases.resolutionNotesPlaceholder")}
          aria-label={t("admin.cases.resolutionNotesPlaceholder")}
          className={`${opsInput} resize-none`}
        />
        <button
          disabled={update.isPending || (resolutionRequiresNotes && !notes.trim())}
          onClick={() =>
            update.mutate(
              { id: row.id, status, resolution_notes: notes.trim() || undefined },
              {
                onSuccess: () => toast.success(t("admin.cases.ticketUpdated")),
                onError: (e: any) => toast.error(t("adminOps.actionError")),
              },
            )
          }
          className={opsPrimary}
        >
          {update.isPending ? t("admin.cancellationReasons.saving") : t("common.save")}
        </button>
      </div>
    </div>
  );
}

type CloseKind = "resolved" | "rejected";

function caseNames(row: any) {
  return [row.booking?.customer?.full_name, row.booking?.provider?.profile?.full_name]
    .filter(Boolean)
    .join(" · ");
}

/** The last check before a case closes: names the chosen outcome and its money effect. */
function CaseCloseConfirm({
  kind,
  outcome,
  amount,
  names,
  busy,
  onConfirm,
  onCancel,
}: {
  kind: CloseKind | null;
  outcome: "" | "completed" | "cancelled";
  amount: number | null | undefined;
  names: string;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const outcomeText =
    outcome === "completed"
      ? t("admin.cases.closeMoneyCompleted")
      : outcome === "cancelled"
        ? t("admin.cases.closeMoneyCancelled")
        : t("admin.cases.closeMoneyNone");
  return (
    <AdminConfirmModal
      open={kind !== null}
      title={
        kind === "rejected"
          ? t("admin.cases.closeConfirmTitleRejected")
          : t("admin.cases.closeConfirmTitleResolved")
      }
      confirmLabel={
        kind === "rejected" ? t("admin.ops.confirmReject") : t("admin.ops.confirmResolve")
      }
      money={
        typeof amount === "number"
          ? { name: names || "—", amount: formatEGP(amount), result: outcomeText }
          : undefined
      }
      body={
        <div className="space-y-1">
          {typeof amount === "number" ? null : <p>{outcomeText}</p>}
          <p>{t("admin.cases.closeCannotUndo")}</p>
        </div>
      }
      destructive={outcome === "cancelled"}
      busy={busy}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}

function DisputeDetail({ row }: { row: any }) {
  const { t } = useTranslation();
  const resolve = useAdminResolveDispute();
  const [notes, setNotes] = useState(row.admin_notes ?? "");
  const [bookingOutcome, setBookingOutcome] = useState<"" | "completed" | "cancelled">("");
  const [confirmClose, setConfirmClose] = useState<CloseKind | null>(null);
  const closed = row.status === "resolved" || row.status === "rejected";
  // A disputed booking can only leave "disputed" through this resolution, so
  // Resolve and Reject must carry an outcome (the RPC enforces the same rule).
  const outcomeRequired = (row.booking?.status ?? "disputed") === "disputed";
  const closeBlocked = !notes.trim() || (outcomeRequired && !bookingOutcome) || resolve.isPending;

  return (
    <div className="space-y-3 text-[14px]">
      <BookingContext row={row} />
      <p>
        <span className="text-muted-foreground">{t("admin.cases.openedBy")}:</span>{" "}
        {t(`adminOps.roles.${row.opened_by_role}`, { defaultValue: t("adminOps.unknown") })} ·{" "}
        {t("admin.cases.previousStatus")}:{" "}
        {t(`adminOps.status.${row.previous_status}`, { defaultValue: t("adminOps.unknown") })}
      </p>
      <p>
        <span className="text-muted-foreground">{t("admin.bookings.reason")}:</span> {row.reason}
      </p>
      <p className="whitespace-pre-wrap">{row.description}</p>
      <EvidenceLinks paths={row.evidence_paths} />

      {closed ? (
        row.admin_notes && (
          <p className="rounded-xl bg-surface-2 p-3">
            <span className="text-muted-foreground">{t("admin.cases.adminNotes")}:</span>{" "}
            {row.admin_notes}
          </p>
        )
      ) : (
        <div className="space-y-2 rounded-xl bg-surface-2 p-3">
          <p className="text-[13px] font-bold">{t("admin.cases.resolutionNotesRequired")}</p>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            placeholder={t("admin.cases.adminNotes")}
            aria-label={t("admin.cases.adminNotes")}
            className={`${opsInput} resize-none`}
          />
          {outcomeRequired && (
            <div className="space-y-1">
              <p className="text-xs font-bold text-foreground">
                {t("admin.cases.disputeOutcomeLabel")}
              </p>
              <AdminPicker
                value={bookingOutcome}
                onChange={(e) =>
                  setBookingOutcome(e.target.value as "" | "completed" | "cancelled")
                }
                aria-label={t("admin.cases.disputeOutcomeLabel")}
                className={opsInput}
              >
                <option value="" disabled>
                  {t("admin.cases.disputeOutcomePlaceholder")}
                </option>
                <option value="completed">{t("admin.cases.disputeOutcomeCompleted")}</option>
                <option value="cancelled">{t("admin.cases.disputeOutcomeCancelled")}</option>
              </AdminPicker>
              {!bookingOutcome && (
                <p className="text-xs text-muted-foreground">
                  {t("admin.cases.disputeOutcomeRequired")}
                </p>
              )}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              disabled={resolve.isPending}
              onClick={() =>
                resolve.mutate(
                  { disputeId: row.id, status: "info_requested", adminNotes: notes.trim() || undefined },
                  {
                    onSuccess: () => toast.success(t("admin.cases.infoRequested")),
                    onError: (e: any) => toast.error(t("adminOps.actionError")),
                  },
                )
              }
              className={opsButton}
            >
              {t("admin.cases.requestInfo")}
            </button>
            <button
              disabled={closeBlocked}
              onClick={() => setConfirmClose("resolved")}
              className={opsPrimary}
            >
              {t("admin.cases.resolve")}
            </button>
            <button
              disabled={closeBlocked}
              onClick={() => setConfirmClose("rejected")}
              className={opsDanger}
            >
              {t("admin.providers.reject")}
            </button>
          </div>
          <CaseCloseConfirm
            kind={confirmClose}
            outcome={outcomeRequired ? bookingOutcome : ""}
            amount={row.booking?.price_total}
            names={caseNames(row)}
            busy={resolve.isPending}
            onCancel={() => setConfirmClose(null)}
            onConfirm={() =>
              confirmClose &&
              resolve.mutate(
                {
                  disputeId: row.id,
                  status: confirmClose,
                  adminNotes: notes.trim(),
                  bookingStatus: outcomeRequired ? bookingOutcome || undefined : undefined,
                },
                {
                  onSuccess: () => {
                    setConfirmClose(null);
                    toast.success(
                      confirmClose === "resolved"
                        ? t("admin.cases.disputeResolved")
                        : t("admin.cases.disputeRejected"),
                    );
                  },
                  onError: (e) => {
                    setConfirmClose(null);
                    toast.error(adminErrorText(t, e, t("adminOps.actionError")));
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

function NoShowDetail({ row }: { row: any }) {
  const { t } = useTranslation();
  const resolve = useAdminResolveNoShow();
  const [notes, setNotes] = useState(row.admin_notes ?? "");
  const [bookingOutcome, setBookingOutcome] = useState<"" | "completed" | "cancelled">("");
  const [confirmClose, setConfirmClose] = useState<CloseKind | null>(null);
  const closed = row.status === "resolved" || row.status === "rejected";
  // Resolve and Reject must carry an outcome while the booking is still in
  // no_show (the RPC enforces the same rule).
  const outcomeRequired = (row.booking?.status ?? "no_show") === "no_show";
  const closeBlocked = !notes.trim() || (outcomeRequired && !bookingOutcome) || resolve.isPending;

  return (
    <div className="space-y-3 text-[14px]">
      <BookingContext row={row} />
      <p>
        <span className="text-muted-foreground">{t("admin.cases.reportedBy")}:</span>{" "}
        {t(`adminOps.roles.${row.reporter_role}`, { defaultValue: t("adminOps.unknown") })} ·{" "}
        <span className="text-muted-foreground">{t("admin.cases.reportedParty")}:</span>{" "}
        {t(`adminOps.roles.${row.reported_party}`, { defaultValue: t("adminOps.unknown") })} ·{" "}
        {t("admin.cases.previousStatus")}:{" "}
        {t(`adminOps.status.${row.previous_status}`, { defaultValue: t("adminOps.unknown") })}
      </p>
      <p className="whitespace-pre-wrap">{row.reason}</p>
      <EvidenceLinks paths={row.evidence_paths} />

      {closed ? (
        row.admin_notes && (
          <p className="rounded-xl bg-surface-2 p-3">
            <span className="text-muted-foreground">{t("admin.cases.adminNotes")}:</span>{" "}
            {row.admin_notes}
          </p>
        )
      ) : (
        <div className="space-y-2 rounded-xl bg-surface-2 p-3">
          <p className="text-[13px] font-bold">{t("admin.cases.resolutionNotesRequired")}</p>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            placeholder={t("admin.cases.adminNotes")}
            aria-label={t("admin.cases.adminNotes")}
            className={`${opsInput} resize-none`}
          />
          {outcomeRequired && (
            <div className="space-y-1">
              <p className="text-xs font-bold text-foreground">
                {t("admin.cases.disputeOutcomeLabel")}
              </p>
              <AdminPicker
                value={bookingOutcome}
                onChange={(e) =>
                  setBookingOutcome(e.target.value as "" | "completed" | "cancelled")
                }
                aria-label={t("admin.cases.disputeOutcomeLabel")}
                className={opsInput}
              >
                <option value="" disabled>
                  {t("admin.cases.disputeOutcomePlaceholder")}
                </option>
                <option value="completed">{t("admin.cases.disputeOutcomeCompleted")}</option>
                <option value="cancelled">{t("admin.cases.disputeOutcomeCancelled")}</option>
              </AdminPicker>
              {!bookingOutcome && (
                <p className="text-xs text-muted-foreground">
                  {t("admin.cases.disputeOutcomeRequired")}
                </p>
              )}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              disabled={resolve.isPending}
              onClick={() =>
                resolve.mutate(
                  { reportId: row.id, status: "info_requested", adminNotes: notes.trim() || undefined },
                  {
                    onSuccess: () => toast.success(t("admin.cases.infoRequested")),
                    onError: (e: any) => toast.error(t("adminOps.actionError")),
                  },
                )
              }
              className={opsButton}
            >
              {t("admin.cases.requestInfo")}
            </button>
            <button
              disabled={closeBlocked}
              onClick={() => setConfirmClose("resolved")}
              className={opsPrimary}
            >
              {t("admin.cases.resolve")}
            </button>
            <button
              disabled={closeBlocked}
              onClick={() => setConfirmClose("rejected")}
              className={opsDanger}
            >
              {t("admin.providers.reject")}
            </button>
          </div>
          <CaseCloseConfirm
            kind={confirmClose}
            outcome={outcomeRequired ? bookingOutcome : ""}
            amount={row.booking?.price_total}
            names={caseNames(row)}
            busy={resolve.isPending}
            onCancel={() => setConfirmClose(null)}
            onConfirm={() =>
              confirmClose &&
              resolve.mutate(
                {
                  reportId: row.id,
                  status: confirmClose,
                  adminNotes: notes.trim(),
                  bookingStatus: outcomeRequired ? bookingOutcome || undefined : undefined,
                },
                {
                  onSuccess: () => {
                    setConfirmClose(null);
                    toast.success(
                      confirmClose === "resolved"
                        ? t("admin.cases.reportResolved")
                        : t("admin.cases.reportRejected"),
                    );
                  },
                  onError: (e) => {
                    setConfirmClose(null);
                    toast.error(adminErrorText(t, e, t("adminOps.actionError")));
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

function caseTitle(tab: Tab, row: any, t: (key: string) => string) {
  if (tab === "support") return row.subject as string;
  return tab === "disputes" ? t("admin.cases.disputeTitle") : t("admin.cases.noShowTitle");
}

function CaseDetail({ tab, row }: { tab: Tab; row: any }) {
  return (
    <div className="space-y-3">
      {row.booking_id && (
        <AdminBookingReadContext bookingId={row.booking_id} status={row.booking?.status} />
      )}
      <div className="rounded-[18px] bg-surface p-4">
        {tab === "support" ? (
          <SupportTicketDetail row={row} />
        ) : tab === "disputes" ? (
          <DisputeDetail row={row} />
        ) : (
          <NoShowDetail row={row} />
        )}
      </div>
    </div>
  );
}

type CaseItem = { kind: string; row: any };

export function AdminCases({
  search,
}: {
  search: { tab?: string; status?: string; booking?: string };
}) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  // Tab, status and search are read from the URL, so a link from global search or
  // a sidebar click while the page is open updates the list.
  const setSearch = (patch: { tab?: string; status?: string; booking?: string }) =>
    void navigate({
      to: "/admin/cases",
      search: ((prev: Record<string, unknown>) => ({ ...prev, ...patch })) as never,
      replace: true,
    });
  const tab: Tab | "all" = CASE_TABS.includes(search.tab as Tab) ? (search.tab as Tab) : "all";
  // No status in the URL means the open cases; "all" means every status.
  const status = search.status === "all" ? "" : (search.status ?? CASE_STATUS_FILTER_OPEN);
  const setStatus = (next: string) =>
    setSearch({
      status: next === CASE_STATUS_FILTER_OPEN ? undefined : next === "" ? "all" : next,
    });
  const [query, setQuery] = useUrlBackedText(search.booking ?? "", (value) =>
    setSearch({ booking: value || undefined }),
  );
  const [expanded, setExpanded] = useState<string | null>(null);

  const ticketsQ = useAdminSupportTickets();
  const disputesQ = useAdminDisputes();
  const noShowQ = useAdminNoShowReports();

  const isLoading = ticketsQ.isLoading || disputesQ.isLoading || noShowQ.isLoading;
  const isError = ticketsQ.isError || disputesQ.isError || noShowQ.isError;
  const activeError =
    tab === "support" ? ticketsQ.error : tab === "disputes" ? disputesQ.error : noShowQ.error;
  const retryActive = () => {
    void ticketsQ.refetch();
    void disputesQ.refetch();
    void noShowQ.refetch();
  };

  // Status and search apply to every tab, so each tab's count is the length of its list.
  const matching = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return mergeCases(ticketsQ.data ?? [], disputesQ.data ?? [], noShowQ.data ?? []).filter(
      ({ row: r }) => {
        if (!matchesCaseStatusFilter(status, r.status)) return false;
        if (!needle) return true;
        const id = String(r.id ?? "").toLowerCase();
        const bookingId = String(r.booking_id ?? "").toLowerCase();
        const customerName = String(r.booking?.customer?.full_name ?? "").toLowerCase();
        const providerName = String(r.booking?.provider?.profile?.full_name ?? "").toLowerCase();
        return (
          id.includes(needle) ||
          bookingId.includes(needle) ||
          bookingCode(r.booking_id).toLowerCase().includes(needle) ||
          supportTicketNumberMatches(needle, r.id ?? "") ||
          customerName.includes(needle) ||
          providerName.includes(needle)
        );
      },
    );
  }, [ticketsQ.data, disputesQ.data, noShowQ.data, status, query]);
  const filtered: CaseItem[] = matching.filter((item) => tab === "all" || item.kind === tab);

  const statusOptions = [...new Set([...SUPPORT_STATUSES, ...CASE_STATUSES])];
  const tabs = (
    [
      { key: "all", labelKey: "adminOps.all" },
      { key: "support", labelKey: "admin.cases.tabSupport" },
      { key: "disputes", labelKey: "admin.cases.tabDisputes" },
      { key: "no_shows", labelKey: "admin.cases.tabNoShows" },
    ] as const
  ).map((option) => ({
    value: option.key,
    label: t(option.labelKey),
    count: isLoading
      ? undefined
      : matching.filter((item) => option.key === "all" || item.kind === option.key).length,
  }));
  const itemKey = (item: CaseItem) => `${item.kind}:${item.row.id}`;

  return (
    <AdminPage>
      <AdminFilterPills
        value={tab}
        options={tabs}
        onChange={(key) => {
          setSearch({ tab: key === "all" ? undefined : key, status: undefined });
          setExpanded(null);
        }}
      />
      <OpsToolbar
        search={query}
        onSearch={setQuery}
        placeholder={t("adminOps.search")}
        activeFilters={status === CASE_STATUS_FILTER_OPEN ? 0 : 1}
        filters={
          <OpsSelect label={t("admin.ops.status")} value={status} onChange={setStatus}>
            <option value={CASE_STATUS_FILTER_OPEN}>{t("admin.cases.openStatuses")}</option>
            <option value="">{t("admin.bookings.allStatuses")}</option>
            {statusOptions.map((s) => (
              <option key={s} value={s}>
                {t(`adminOps.status.${s}`)}
              </option>
            ))}
          </OpsSelect>
        }
      />

      {isLoading ? (
        <OpsSkeleton />
      ) : isError ? (
        <AdminQueryError
          message={t("admin.cases.loadError")}
          error={activeError}
          onRetry={retryActive}
        />
      ) : filtered.length === 0 ? (
        <AdminEmptyState title={t("admin.cases.noResults")} />
      ) : (
        <OpsList
          label={t("admin.cases.title")}
          rows={filtered}
          rowKey={itemKey}
          columns={[
            {
              key: "case",
              header: t("admin.ops.case"),
              className: "max-w-[20rem]",
              cell: ({ kind, row }) => (
                <div className="min-w-0">
                  <p className="font-bold">{caseTitle(kind as Tab, row, t)}</p>
                  <p className="break-words text-[13px] text-muted-foreground">
                    {row.reason || row.description}
                  </p>
                </div>
              ),
            },
            {
              key: "booking",
              header: t("adminOps.booking"),
              cell: ({ row }) => <BookingContext row={row} />,
            },
            {
              key: "age",
              header: t("admin.ops.opened"),
              cell: ({ row }) => (
                <div className="text-[13px]">
                  <p
                    className={
                      isOpenCase(row.status) && caseAgeDays(row.created_at) >= 3
                        ? "font-bold text-destructive"
                        : "font-medium"
                    }
                  >
                    <AdminRelativeTime value={row.created_at} />
                  </p>
                  <p className="text-muted-foreground">
                    {adminDate(row.created_at, i18n.language, false)}
                  </p>
                </div>
              ),
            },
            {
              key: "status",
              header: t("admin.ops.status"),
              cell: ({ row }) => (
                <AdminStatusBadge tone={statusTone(row.status)}>
                  {t(`adminOps.status.${row.status}`, { defaultValue: t("adminOps.unknown") })}
                </AdminStatusBadge>
              ),
            },
          ]}
          actions={(item) => (
            <button
              type="button"
              aria-expanded={expanded === itemKey(item)}
              onClick={() => setExpanded(expanded === itemKey(item) ? null : itemKey(item))}
              className={opsButton}
            >
              {expanded === itemKey(item) ? t("admin.cases.hideDetails") : t("admin.cases.viewDetails")}
            </button>
          )}
          detail={(item) =>
            expanded === itemKey(item) ? <CaseDetail tab={item.kind as Tab} row={item.row} /> : null
          }
        />
      )}
    </AdminPage>
  );
}

export function AdminCasesRoute() {
  const search = routeApi.useSearch();
  return <AdminCases search={search} />;
}
