import { useEffect, useRef, useState } from "react";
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

function sessionTimeFields(booking: {
  session_started_at?: string | null;
  session_ended_at?: string | null;
  arrival_confirmed_at?: string | null;
}) {
  return {
    started: cairoDateTimeInputValue(booking.session_started_at),
    ended: cairoDateTimeInputValue(booking.session_ended_at),
    arrival: cairoDateTimeInputValue(booking.arrival_confirmed_at),
  };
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
  const openFields = sessionTimeFields(booking);
  const bookingIdRef = useRef(booking.id);
  const baselineRef = useRef(openFields);
  const dirtyRef = useRef({ started: false, ended: false, arrival: false });
  const [sessionStarted, setSessionStarted] = useState(openFields.started);
  const [sessionEnded, setSessionEnded] = useState(openFields.ended);
  const [arrivalConfirmed, setArrivalConfirmed] = useState(openFields.arrival);

  useEffect(() => {
    const fields = sessionTimeFields(booking);
    if (booking.id !== bookingIdRef.current) {
      bookingIdRef.current = booking.id;
      baselineRef.current = fields;
      dirtyRef.current = { started: false, ended: false, arrival: false };
      setSessionStarted(fields.started);
      setSessionEnded(fields.ended);
      setArrivalConfirmed(fields.arrival);
      return;
    }
    if (!dirtyRef.current.started) {
      baselineRef.current = { ...baselineRef.current, started: fields.started };
      setSessionStarted(fields.started);
    }
    if (!dirtyRef.current.ended) {
      baselineRef.current = { ...baselineRef.current, ended: fields.ended };
      setSessionEnded(fields.ended);
    }
    if (!dirtyRef.current.arrival) {
      baselineRef.current = { ...baselineRef.current, arrival: fields.arrival };
      setArrivalConfirmed(fields.arrival);
    }
  }, [booking]);

  const baseline = baselineRef.current;
  const changedIso = (value: string, baselineValue: string, dirty: boolean) =>
    dirty && value.trim() && value !== baselineValue ? cairoInputToIso(value) : null;
  const hadStoredStart = Boolean(baseline.started);
  const hadStoredEnd = Boolean(baseline.ended);
  const hadStoredArrival = Boolean(baseline.arrival);
  const clearedStoredStart = hadStoredStart && !sessionStarted.trim();
  const clearedStoredEnd = hadStoredEnd && !sessionEnded.trim();
  const clearedStoredArrival = hadStoredArrival && !arrivalConfirmed.trim();
  const clearedStoredTime = clearedStoredStart || clearedStoredEnd || clearedStoredArrival;
  const startedIso = changedIso(sessionStarted, baseline.started, dirtyRef.current.started);
  const endedIso = changedIso(sessionEnded, baseline.ended, dirtyRef.current.ended);
  const arrivalIso = changedIso(arrivalConfirmed, baseline.arrival, dirtyRef.current.arrival);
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
            onChange={(e) => {
              const value = e.target.value;
              setSessionStarted(value);
              dirtyRef.current.started = value !== baselineRef.current.started;
            }}
            disabled={setTimes.isPending}
            className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-1 disabled:opacity-50"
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
            onChange={(e) => {
              const value = e.target.value;
              setSessionEnded(value);
              dirtyRef.current.ended = value !== baselineRef.current.ended;
            }}
            disabled={setTimes.isPending}
            className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-1 disabled:opacity-50"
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
            onChange={(e) => {
              const value = e.target.value;
              setArrivalConfirmed(value);
              dirtyRef.current.arrival = value !== baselineRef.current.arrival;
            }}
            disabled={setTimes.isPending}
            className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-1 disabled:opacity-50"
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
                  baselineRef.current = {
                    started: sessionStarted,
                    ended: sessionEnded,
                    arrival: arrivalConfirmed,
                  };
                  dirtyRef.current = { started: false, ended: false, arrival: false };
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
