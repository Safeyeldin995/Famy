import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { operationDate } from "./operations";
import { useAdminSetBookingSessionTimes, useAdminSetBookingStatus } from "@/lib/db/admin-queries";
import { AdminConfirmModal } from "./AdminConfirmModal";
import { adminErrorText } from "@/lib/admin/adminErrorText";
import { cairoDateTimeInputValue, cairoInputToIso } from "@/lib/offers/launchOffers";
import type { Database } from "@/integrations/supabase/types";

type TargetStatus = Database["public"]["Enums"]["booking_status"];

const TARGET_STATUSES: TargetStatus[] = [
  "confirmed",
  "on_the_way",
  "arrived",
  "arrival_confirmed",
  "in_progress",
  "completion_requested",
  "completed",
  "cancelled",
];

/** Bookings in these states are closed: the status box is hidden. */
const CLOSED_STATUSES = ["completed", "cancelled", "disputed", "no_show"];

/** The next step after the current status, or the first one when the current is not in the list. */
function nextStatus(current: string): TargetStatus {
  const index = TARGET_STATUSES.indexOf(current as TargetStatus);
  if (index === -1) return TARGET_STATUSES[0];
  return TARGET_STATUSES[Math.min(index + 1, TARGET_STATUSES.length - 1)];
}

export function AdminBookingLifecyclePanel({
  booking,
}: {
  booking: {
    id: string;
    status: string;
    start_at: string;
    end_at: string;
    created_at: string;
    status_changed_at?: string | null;
    arrival_confirmed_at?: string | null;
    session_started_at?: string | null;
    session_ended_at?: string | null;
    completion_requested_at?: string | null;
    completed_at?: string | null;
    cancelled_at?: string | null;
  };
}) {
  const { t, i18n } = useTranslation();
  const setStatus = useAdminSetBookingStatus();
  const setTimes = useAdminSetBookingSessionTimes();
  const [targetStatus, setTargetStatus] = useState<TargetStatus>(nextStatus(booking.status));
  const [confirmStatus, setConfirmStatus] = useState(false);
  const [reason, setReason] = useState("");
  const [sessionTimesReason, setSessionTimesReason] = useState("");
  const showStatusBox = !CLOSED_STATUSES.includes(booking.status);
  const initialStarted = cairoDateTimeInputValue(booking.session_started_at);
  const initialEnded = cairoDateTimeInputValue(booking.session_ended_at);
  const initialArrival = cairoDateTimeInputValue(booking.arrival_confirmed_at);
  const [sessionStarted, setSessionStarted] = useState(initialStarted);
  const [sessionEnded, setSessionEnded] = useState(initialEnded);
  const [arrivalConfirmed, setArrivalConfirmed] = useState(initialArrival);
  // Only changed fields go to the server; the others stay null (unchanged).
  const changedIso = (value: string, initial: string) =>
    value && value !== initial ? cairoInputToIso(value) : null;
  const hadStoredStart = Boolean(initialStarted);
  const hadStoredEnd = Boolean(initialEnded);
  const hadStoredArrival = Boolean(initialArrival);
  const clearedStoredStart = hadStoredStart && !sessionStarted.trim();
  const clearedStoredEnd = hadStoredEnd && !sessionEnded.trim();
  const clearedStoredArrival = hadStoredArrival && !arrivalConfirmed.trim();
  const clearedStoredTime = clearedStoredStart || clearedStoredEnd || clearedStoredArrival;
  const startedIso = changedIso(sessionStarted, initialStarted);
  const endedIso = changedIso(sessionEnded, initialEnded);
  const arrivalIso = changedIso(arrivalConfirmed, initialArrival);
  const hasTimeChange = !!(startedIso || endedIso || arrivalIso);
  const canSaveTimes =
    sessionTimesReason.trim() && hasTimeChange && !clearedStoredTime && !setTimes.isPending;
  const statusLabel = (status: string) => t(`adminOps.status.${status}`, { defaultValue: status });

  const timeline = [
    { key: "created", at: booking.created_at },
    { key: "status", at: booking.status_changed_at },
    { key: "arrival_confirmed", at: booking.arrival_confirmed_at },
    { key: "session_started", at: booking.session_started_at },
    { key: "session_ended", at: booking.session_ended_at },
    { key: "completion_requested", at: booking.completion_requested_at },
    { key: "completed", at: booking.completed_at },
    { key: "cancelled", at: booking.cancelled_at },
  ].filter((row) => row.at);

  return (
    <div className="space-y-4 rounded-[18px] bg-surface p-4 text-[14px]">
      <div>
        <p className="text-[13px] font-bold uppercase tracking-wide text-muted-foreground">
          {t("admin.bookings.lifecycleTimeline")}
        </p>
        <ol className="mt-2 space-y-1">
          {timeline.map((row) => (
            <li key={row.key}>
              <span className="font-semibold">{t(`admin.bookings.lifecycle.${row.key}`)}: </span>
              {operationDate(row.at!, i18n.language)}
            </li>
          ))}
        </ol>
      </div>

      {showStatusBox && (
        <div className="space-y-2">
          <p className="font-bold">{t("admin.bookings.changeStatus")}</p>
          <select
            value={targetStatus}
            onChange={(e) => setTargetStatus(e.target.value as TargetStatus)}
            className="w-full rounded-lg border border-border bg-background px-2 py-2 text-sm"
          >
            {TARGET_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`adminOps.status.${s}`, { defaultValue: s })}
              </option>
            ))}
          </select>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t("admin.bookings.statusReasonPlaceholder")}
            className="min-h-[72px] w-full rounded-lg border border-border bg-background px-2 py-2 text-sm"
          />
          <button
            type="button"
            disabled={!reason.trim() || setStatus.isPending || targetStatus === booking.status}
            onClick={() => setConfirmStatus(true)}
            className="focus-ring rounded-lg bg-brand px-3 py-2 text-[13px] font-bold text-brand-foreground disabled:opacity-50"
          >
            {t("admin.bookings.applyStatus")}
          </button>
        </div>
      )}
      <AdminConfirmModal
        open={confirmStatus}
        title={t("admin.bookings.confirmStatusTitle")}
        body={t("admin.bookings.confirmStatusBody", {
          from: statusLabel(booking.status),
          to: statusLabel(targetStatus),
        })}
        confirmLabel={t("admin.bookings.applyStatus")}
        destructive={targetStatus === "cancelled"}
        busy={setStatus.isPending}
        onCancel={() => setConfirmStatus(false)}
        onConfirm={() =>
          setStatus.mutate(
            { bookingId: booking.id, status: targetStatus, reason: reason.trim() },
            {
              onSuccess: () => {
                setConfirmStatus(false);
                toast.success(t("admin.bookings.statusUpdated"));
                setReason("");
              },
              onError: (error) => {
                setConfirmStatus(false);
                toast.error(adminErrorText(t, error, t("adminOps.actionError")));
              },
            },
          )
        }
      />

      <div className="space-y-2">
        <p className="font-bold">{t("admin.bookings.sessionTimes")}</p>
        <label className="block">
          <span className="text-muted-foreground">{t("admin.bookings.sessionStarted")}</span>
          <input
            type="datetime-local"
            aria-label={t("admin.bookings.sessionStarted")}
            value={sessionStarted}
            onChange={(e) => setSessionStarted(e.target.value)}
            className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-1"
          />
          {clearedStoredStart ? (
            <p className="mt-1 text-xs text-destructive">
              {t("admin.bookings.sessionTimeRequired")}
            </p>
          ) : null}
        </label>
        <label className="block">
          <span className="text-muted-foreground">{t("admin.bookings.sessionEnded")}</span>
          <input
            type="datetime-local"
            aria-label={t("admin.bookings.sessionEnded")}
            value={sessionEnded}
            onChange={(e) => setSessionEnded(e.target.value)}
            className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-1"
          />
          {clearedStoredEnd ? (
            <p className="mt-1 text-xs text-destructive">
              {t("admin.bookings.sessionTimeRequired")}
            </p>
          ) : null}
        </label>
        <label className="block">
          <span className="text-muted-foreground">{t("admin.bookings.arrivalConfirmedAt")}</span>
          <input
            type="datetime-local"
            aria-label={t("admin.bookings.arrivalConfirmedAt")}
            value={arrivalConfirmed}
            onChange={(e) => setArrivalConfirmed(e.target.value)}
            className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-1"
          />
          {clearedStoredArrival ? (
            <p className="mt-1 text-xs text-destructive">
              {t("admin.bookings.sessionTimeRequired")}
            </p>
          ) : null}
        </label>
        <label className="block">
          <span className="font-semibold">{t("admin.bookings.sessionTimesReasonLabel")}</span>
          <textarea
            value={sessionTimesReason}
            onChange={(e) => setSessionTimesReason(e.target.value)}
            placeholder={t("admin.bookings.sessionTimesReasonPlaceholder")}
            className="mt-1 min-h-[72px] w-full rounded-lg border border-border bg-background px-2 py-2 text-sm"
          />
        </label>
        <button
          type="button"
          disabled={!canSaveTimes}
          onClick={() =>
            setTimes.mutate(
              {
                bookingId: booking.id,
                reason: sessionTimesReason.trim(),
                sessionStartedAt: startedIso,
                sessionEndedAt: endedIso,
                arrivalConfirmedAt: arrivalIso,
              },
              {
                onSuccess: () => {
                  toast.success(t("admin.bookings.sessionTimesUpdated"));
                  setSessionTimesReason("");
                },
                onError: (error) =>
                  toast.error(adminErrorText(t, error, t("adminOps.actionError"))),
              },
            )
          }
          className="focus-ring rounded-lg border border-border px-3 py-2 text-[13px] font-bold disabled:opacity-50"
        >
          {t("admin.bookings.saveSessionTimes")}
        </button>
      </div>
    </div>
  );
}
