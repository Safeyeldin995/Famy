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
import { getRouteApi } from "@tanstack/react-router";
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
import { Search, Paperclip } from "lucide-react";
import {
  adminControl,
  adminScreen,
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

const SUPPORT_STATUSES = ["open", "pending", "resolved", "closed"];
const CASE_STATUSES = ["open", "info_requested", "resolved", "rejected"];

function statusTone(status: string) {
  if (status === "resolved" || status === "closed") return "bg-mint/20 text-success";
  if (status === "rejected") return "bg-muted text-muted-foreground";
  return "bg-amber-100 text-amber-700";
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
          className="focus-ring flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs font-semibold text-brand-text"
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
    <div className="mt-3 space-y-3 border-t border-border pt-3 text-xs">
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
        className="focus-ring rounded-lg border border-border px-3 py-1.5 text-xs font-bold disabled:opacity-50"
      >
        {row.assigned_admin_id
          ? t("admin.cases.assigned")
          : assign.isPending
            ? t("admin.cases.assigning")
            : t("admin.cases.assignToMe")}
      </button>

      <div className="space-y-2 rounded-xl border border-border/60 bg-surface-2 p-3">
        <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
          {t("admin.cases.resolutionAudited")}
        </p>
        <AdminPicker
          value={status}
          onChange={(e) => setStatus(e.target.value as TicketStatus)}
          className="focus-ring h-9 w-full rounded-lg border border-border bg-surface px-2 text-xs"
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
          className="w-full resize-none rounded-lg border border-border bg-surface p-2 text-xs"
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
          className="focus-ring rounded-lg bg-brand px-3 py-1.5 text-xs font-bold text-brand-foreground disabled:opacity-50"
        >
          {update.isPending ? t("admin.cancellationReasons.saving") : t("common.save")}
        </button>
      </div>
    </div>
  );
}

type CloseKind = "resolved" | "rejected";

/** The last check before a case closes: names the chosen outcome and its money effect. */
function CaseCloseConfirm({
  kind,
  outcome,
  amount,
  busy,
  onConfirm,
  onCancel,
}: {
  kind: CloseKind | null;
  outcome: "" | "completed" | "cancelled";
  amount: number | null | undefined;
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
      body={
        <div className="space-y-1">
          <p className="font-bold text-foreground">{outcomeText}</p>
          {typeof amount === "number" && (
            <p>{t("admin.cases.closeBookingAmount", { amount: formatEGP(amount) })}</p>
          )}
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
    <div className="mt-3 space-y-3 border-t border-border pt-3 text-xs">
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
        <div className="space-y-2 rounded-xl border border-coral/30 bg-coral/5 p-3">
          <p className="text-xs font-bold text-brand-text">{t("admin.cases.resolutionNotesRequired")}</p>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            placeholder={t("admin.cases.adminNotes")}
            aria-label={t("admin.cases.adminNotes")}
            className="w-full resize-none rounded-lg border border-border bg-surface p-2 text-xs"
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
                className="focus-ring h-9 w-full rounded-lg border border-border bg-surface px-2 text-xs"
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
              className="focus-ring rounded-lg border border-border px-3 py-1.5 text-xs font-bold text-muted-foreground disabled:opacity-50"
            >
              {t("admin.cases.requestInfo")}
            </button>
            <button
              disabled={closeBlocked}
              onClick={() => setConfirmClose("resolved")}
              className="focus-ring rounded-lg bg-brand px-3 py-1.5 text-xs font-bold text-brand-foreground disabled:opacity-50"
            >
              {t("admin.cases.resolve")}
            </button>
            <button
              disabled={closeBlocked}
              onClick={() => setConfirmClose("rejected")}
              className="focus-ring rounded-lg border border-coral px-3 py-1.5 text-xs font-bold text-brand-text disabled:opacity-50"
            >
              {t("admin.providers.reject")}
            </button>
          </div>
          <CaseCloseConfirm
            kind={confirmClose}
            outcome={outcomeRequired ? bookingOutcome : ""}
            amount={row.booking?.price_total}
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
    <div className="mt-3 space-y-3 border-t border-border pt-3 text-xs">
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
        <div className="space-y-2 rounded-xl border border-coral/30 bg-coral/5 p-3">
          <p className="text-xs font-bold text-brand-text">{t("admin.cases.resolutionNotesRequired")}</p>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            placeholder={t("admin.cases.adminNotes")}
            aria-label={t("admin.cases.adminNotes")}
            className="w-full resize-none rounded-lg border border-border bg-surface p-2 text-xs"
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
                className="focus-ring h-9 w-full rounded-lg border border-border bg-surface px-2 text-xs"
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
              className="focus-ring rounded-lg border border-border px-3 py-1.5 text-xs font-bold text-muted-foreground disabled:opacity-50"
            >
              {t("admin.cases.requestInfo")}
            </button>
            <button
              disabled={closeBlocked}
              onClick={() => setConfirmClose("resolved")}
              className="focus-ring rounded-lg bg-brand px-3 py-1.5 text-xs font-bold text-brand-foreground disabled:opacity-50"
            >
              {t("admin.cases.resolve")}
            </button>
            <button
              disabled={closeBlocked}
              onClick={() => setConfirmClose("rejected")}
              className="focus-ring rounded-lg border border-coral px-3 py-1.5 text-xs font-bold text-brand-text disabled:opacity-50"
            >
              {t("admin.providers.reject")}
            </button>
          </div>
          <CaseCloseConfirm
            kind={confirmClose}
            outcome={outcomeRequired ? bookingOutcome : ""}
            amount={row.booking?.price_total}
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

function CaseRow({
  tab,
  row,
  isOpen,
  onToggle,
}: {
  tab: Tab;
  row: any;
  isOpen: boolean;
  onToggle: () => void;
}) {
  const { t, i18n } = useTranslation();
  const title =
    tab === "support"
      ? row.subject
      : tab === "disputes"
        ? t("admin.cases.disputeTitle")
        : t("admin.cases.noShowTitle");
  return (
    <li className="px-5 py-4" data-testid="admin-row">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="break-words text-sm font-bold">{title}</p>
          <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <span
              className={
                isOpenCase(row.status) && caseAgeDays(row.created_at) >= 3
                  ? "rounded-md bg-destructive/10 px-1.5 py-0.5 font-bold text-destructive"
                  : undefined
              }
            >
              <AdminRelativeTime value={row.created_at} />
            </span>
            <span>· {adminDate(row.created_at, i18n.language, false)}</span>
          </p>
          <BookingContext row={row} />
          <p className="mt-2 break-words text-sm">{row.reason || row.description}</p>
        </div>
        <span className={`rounded-full px-2 py-1 text-xs font-bold ${statusTone(row.status)}`}>
          {t(`adminOps.status.${row.status}`, { defaultValue: t("adminOps.unknown") })}
        </span>
      </div>
      <button
        onClick={onToggle}
        className="focus-ring mt-2 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-muted-foreground"
      >
        {isOpen ? t("admin.cases.hideDetails") : t("admin.cases.viewDetails")}
      </button>
      {isOpen && (
        <div className="mt-4 space-y-3">
          {row.booking_id && (
            <AdminBookingReadContext bookingId={row.booking_id} status={row.booking?.status} />
          )}
          {tab === "support" ? (
            <SupportTicketDetail row={row} />
          ) : tab === "disputes" ? (
            <DisputeDetail row={row} />
          ) : (
            <NoShowDetail row={row} />
          )}
        </div>
      )}
    </li>
  );
}

export function AdminCases({
  search,
}: {
  search: { tab?: string; status?: string; booking?: string };
}) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<Tab | "all">((search.tab as Tab) ?? "all");
  const [status, setStatus] = useState(search.status ?? CASE_STATUS_FILTER_OPEN);
  const [query, setQuery] = useState(search.booking ?? "");
  const [expanded, setExpanded] = useState<string | null>(null);

  const ticketsQ = useAdminSupportTickets();
  const disputesQ = useAdminDisputes();
  const noShowQ = useAdminNoShowReports();

  const rows = mergeCases(ticketsQ.data ?? [], disputesQ.data ?? [], noShowQ.data ?? []).filter(
    (item) =>
      (tab === "all" || item.kind === tab) &&
      matchesCaseStatusFilter(status, item.row.status),
  );
  const isLoading = ticketsQ.isLoading || disputesQ.isLoading || noShowQ.isLoading;
  const isError = ticketsQ.isError || disputesQ.isError || noShowQ.isError;
  const activeError =
    tab === "support" ? ticketsQ.error : tab === "disputes" ? disputesQ.error : noShowQ.error;
  const retryActive = () => {
    void ticketsQ.refetch();
    void disputesQ.refetch();
    void noShowQ.refetch();
  };

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter(({ row: r }) => {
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
    });
  }, [rows, query]);

  const statusOptions = [...new Set([...SUPPORT_STATUSES, ...CASE_STATUSES])];

  return (
    <div className={adminScreen}>

      <div className="flex flex-wrap gap-2">
        {[
          { key: "all" as const, labelKey: "adminOps.all" },
          { key: "support" as Tab, labelKey: "admin.cases.tabSupport" },
          { key: "disputes" as Tab, labelKey: "admin.cases.tabDisputes" },
          { key: "no_shows" as Tab, labelKey: "admin.cases.tabNoShows" },
        ].map((tOpt) => (
          <button
            key={tOpt.key}
            onClick={() => {
              setTab(tOpt.key);
              setStatus(CASE_STATUS_FILTER_OPEN);
              setExpanded(null);
            }}
            className={`focus-ring rounded-full px-3 py-1.5 text-xs font-bold ${tab === tOpt.key ? "bg-brand text-brand-foreground" : "bg-muted text-muted-foreground"}`}
          >
            {t(tOpt.labelKey)}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex h-10 min-w-[260px] flex-1 items-center gap-2 rounded-xl border border-border bg-surface px-3">
          <Search className="h-4 w-4 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("adminOps.search")}
            aria-label={t("adminOps.search")}
            className="w-full bg-transparent text-sm outline-none"
          />
        </div>
        <AdminPicker
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="focus-ring h-10 rounded-xl border border-border bg-surface px-3 text-sm"
        >
          <option value={CASE_STATUS_FILTER_OPEN}>{t("admin.cases.openStatuses")}</option>
          <option value="">{t("admin.bookings.allStatuses")}</option>
          {statusOptions.map((s) => (
            <option key={s} value={s}>
              {t(`adminOps.status.${s}`)}
            </option>
          ))}
        </AdminPicker>
      </div>

      {isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-20 animate-pulse rounded-2xl bg-muted" />
          ))}
        </div>
      ) : isError ? (
        <AdminQueryError
          message={t("admin.cases.loadError")}
          error={activeError}
          onRetry={retryActive}
        />
      ) : filtered.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("admin.cases.noResults")}</p>
      ) : (
        <ul className="divide-y divide-border/60 rounded-2xl border border-border/60 bg-surface shadow-sm">
          {filtered.map(({ row, kind }) => (
            <CaseRow
              key={`${kind}:${row.id}`}
              tab={kind as Tab}
              row={row}
              isOpen={expanded === `${kind}:${row.id}`}
              onToggle={() =>
                setExpanded(expanded === `${kind}:${row.id}` ? null : `${kind}:${row.id}`)
              }
            />
          ))}
        </ul>
      )}
    </div>
  );
}

export function AdminCasesRoute() {
  const search = routeApi.useSearch();
  return <AdminCases search={search} />;
}
