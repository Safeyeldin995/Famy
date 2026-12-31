import { formatDateTime } from "@/lib/format";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { ArrowRight, CalendarClock, Check, X, RefreshCw } from "lucide-react";
import { Card, ReasonDialog } from "@/components/famio/ui";
import { BookingWhen } from "@/components/booking/BookingWhen";
import "@/components/booking/customerBooking.css";
import {
  useAvailableSlots,
  useNearestBookableDayAfter,
  useSlotDayEmptyReason,
  useBookingSchedulingSettings,
  useCancelRescheduleRequest,
  useRequestReschedule,
  useRescheduleRequests,
  useRespondReschedule,
} from "@/lib/db/queries";
import { currentLang } from "@/lib/i18n";
import { cairoYmd } from "@/lib/online/onlineWebCairoTime";
import { cairoPickerToday } from "@/lib/booking/bookingDayWindow";
import { timeChoiceLabel } from "@/lib/provider/scheduleDate";
import type { PackageService } from "@/lib/pricing/servicePackages";
import {
  cairoHourMinute,
  cairoSlotStart,
  canRescheduleBooking,
  checkRescheduleStart,
  rescheduleCounterTimes,
  rescheduleOfferedSlots,
  rescheduleNoticePolicy,
  rescheduleProposal,
  rescheduleSlotRule,
} from "@/lib/booking/rescheduleModel";
import { rescheduleErrorKey } from "@/lib/rpcErrorMessage";

type PickedSlot = { label: string; start: Date; end: Date };

/**
 * Reschedule block. Times are Cairo wall times whatever the device time zone (D6).
 * The customer picks one of the provider's free slots, like when booking; the provider
 * proposes another time from a fixed list of Cairo times. Rules: @/lib/booking/rescheduleModel.
 */
export function RescheduleSection({
  bookingId,
  viewer,
  customerId,
  status,
  currentStart,
  currentEnd,
  providerId,
  serviceId,
  addressId,
  serviceMode,
  service,
  compact = false,
  onlineModificationClosed = false,
}: {
  bookingId: string;
  viewer: "customer" | "provider";
  customerId: string;
  status: string;
  currentStart: string;
  currentEnd: string;
  providerId?: string | null;
  serviceId?: string | null;
  addressId?: string | null;
  serviceMode?: string | null;
  /** The booked service row: pricing_model / duration_min / fixed_start_time (fixed packages). */
  service?: PackageService | null;
  compact?: boolean;
  /** Online only: cancel/reschedule are closed after start or when both have joined. */
  onlineModificationClosed?: boolean;
}) {
  const { t } = useTranslation();
  const lang = currentLang();
  const locale = lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB";
  const reqQ = useRescheduleRequests(bookingId);
  const requestReschedule = useRequestReschedule();
  const respond = useRespondReschedule();
  const cancelReq = useCancelRescheduleRequest();

  // Offer exactly what booking this service would offer (length, fixed start, mode).
  const rule = rescheduleSlotRule({
    startAt: currentStart,
    endAt: currentEnd,
    serviceMode,
    service,
  });
  const { sessionMs, online } = rule;
  const slotSource = viewer === "customer" && !!providerId;
  // A confirmed booking needs only the provider's notice; a pending one keeps the creation floor.
  const noticePolicy = rescheduleNoticePolicy(status);
  const slotOpts = {
    serviceId: serviceId ?? null,
    addressId: online ? null : (addressId ?? null),
    serviceMode: rule.serviceMode,
  };
  const [showRequestForm, setShowRequestForm] = useState(false);
  const [pickDay, setPickDay] = useState<Date>(() => cairoPickerToday());
  const [pickSlot, setPickSlot] = useState<PickedSlot | null>(null);
  const [reason, setReason] = useState("");
  // This booking's settings, even if the provider no longer passes today's marketplace checks.
  const bookingSettings = useBookingSchedulingSettings(
    slotSource && showRequestForm ? bookingId : undefined,
  );
  const freeSlots = useAvailableSlots(
    slotSource && showRequestForm ? providerId! : undefined,
    pickDay,
    rule.slotMinutes,
    {
      ...slotOpts,
      cairoTime: true,
      fixedStartTime: rule.fixedStartTime,
      rescheduleBookingId: bookingId,
      noticePolicy,
    },
  );
  const choices = rescheduleOfferedSlots(freeSlots.data ?? [], currentStart, rule.service);
  const slotLoadOpts = useMemo(
    () => ({
      ...slotOpts,
      cairoTime: true as const,
      fixedStartTime: rule.fixedStartTime,
      rescheduleBookingId: bookingId,
      noticePolicy,
    }),
    [slotOpts, rule.fixedStartTime, bookingId, noticePolicy],
  );
  const slotDayEmptyQ = useSlotDayEmptyReason(
    slotSource && showRequestForm ? providerId : undefined,
    pickDay,
    rule.slotMinutes,
    slotLoadOpts,
    rule.service,
    showRequestForm &&
      !freeSlots.isLoading &&
      !freeSlots.isFetching &&
      !freeSlots.isError &&
      choices.length === 0,
  );
  const nearestBookableQ = useNearestBookableDayAfter(
    slotSource && showRequestForm ? providerId : undefined,
    pickDay,
    rule.slotMinutes,
    slotLoadOpts,
    bookingSettings.data?.max_advance_days,
    rule.service,
    showRequestForm &&
      !freeSlots.isLoading &&
      !freeSlots.isFetching &&
      choices.length === 0 &&
      !!slotDayEmptyQ.reason &&
      slotDayEmptyQ.reason.kind !== "has_slots",
  );
  const requestOk =
    checkRescheduleStart(pickSlot?.start, {
      currentStartAt: currentStart,
      sessionMs,
      freeSlots: choices,
    }) === "ok";

  const [counterOpen, setCounterOpen] = useState(false);
  const [counterDate, setCounterDate] = useState(() => cairoYmd(new Date(currentStart)));
  const [counterTime, setCounterTime] = useState(() => cairoHourMinute(new Date(currentStart)));
  const [counterReason, setCounterReason] = useState("");
  const counter = rescheduleProposal(cairoSlotStart(counterDate, counterTime), sessionMs);

  const [rejectOpen, setRejectOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);

  const reschedulable = canRescheduleBooking({ status, serviceMode, onlineModificationClosed });
  const rows = reqQ.data ?? [];
  const open = rows.find((r: any) => r.status === "pending");
  const requestedByCustomer = open ? open.requested_by === customerId : false;
  const awaitingMe = open
    ? viewer === "customer"
      ? !requestedByCustomer
      : requestedByCustomer
    : false;
  const isMine = open ? !awaitingMe : false;
  const respondClosed =
    onlineModificationClosed && serviceMode === "online" && status === "confirmed";

  if (!reschedulable && rows.length === 0) return null;
  if (compact && viewer === "provider" && !open && rows.length === 0) {
    return (
      <p className="text-pro-12 text-muted-foreground">
        {t("reschedule.title", "Rescheduling")}:{" "}
        {t("reschedule.noneOpen", "No open reschedule request.")}
      </p>
    );
  }

  const submitRequest = () => {
    const proposal = requestOk ? rescheduleProposal(pickSlot?.start, sessionMs) : null;
    if (!proposal) return;
    requestReschedule.mutate(
      {
        bookingId,
        proposedStart: proposal.start,
        proposedEnd: proposal.end,
        reason: reason || undefined,
      },
      {
        onSuccess: () => {
          setShowRequestForm(false);
          setPickSlot(null);
          setReason("");
          toast.success(t("reschedule.requested", "Reschedule requested"));
        },
        onError: (e: any) => toast.error(t(rescheduleErrorKey(e))),
      },
    );
  };

  const submitAccept = () => {
    if (!open) return;
    respond.mutate(
      { requestId: open.id, bookingId, action: "accept" },
      {
        onSuccess: () => toast.success(t("reschedule.accepted", "Reschedule accepted")),
        onError: (e: any) => toast.error(t(rescheduleErrorKey(e))),
      },
    );
  };

  const submitReject = (r: string) => {
    if (!open) return;
    respond.mutate(
      { requestId: open.id, bookingId, action: "reject", reason: r },
      {
        onSuccess: () => {
          setRejectOpen(false);
          toast.success(t("reschedule.declined", "Reschedule declined"));
        },
        onError: (e: any) => toast.error(t(rescheduleErrorKey(e))),
      },
    );
  };

  const submitCounter = () => {
    if (!open || !counter) return;
    respond.mutate(
      {
        requestId: open.id,
        bookingId,
        action: "counter",
        reason: counterReason || undefined,
        counterStart: counter.start,
        counterEnd: counter.end,
      },
      {
        onSuccess: () => {
          setCounterOpen(false);
          setCounterReason("");
          toast.success(t("reschedule.counterSent", "Alternative time proposed"));
        },
        onError: (e: any) => toast.error(t(rescheduleErrorKey(e))),
      },
    );
  };

  const submitCancel = () => {
    if (!open) return;
    cancelReq.mutate(
      { requestId: open.id, bookingId },
      {
        onSuccess: () => {
          setCancelOpen(false);
          toast.success(t("reschedule.withdrawn", "Request withdrawn"));
        },
        onError: (e: any) => toast.error(t(rescheduleErrorKey(e))),
      },
    );
  };

  const fmt = (iso: string) => formatDateTime(new Date(iso), lang, "Africa/Cairo");

  return (
    <Card className="mt-4 p-5">
      <div className="mb-3 flex items-center gap-2 text-pro-12 font-extrabold uppercase tracking-wider text-muted-foreground">
        <CalendarClock className="h-3.5 w-3.5" /> {t("reschedule.title", "Rescheduling")}
      </div>

      {open ? (
        <div className="rounded-2xl bg-surface-2 p-3">
          <div className="text-sm font-bold">{t("reschedule.proposedTime", "Proposed time")}</div>
          <div className="mt-0.5 text-sm">
            {fmt(open.proposed_start_at)} — {fmt(open.proposed_end_at)}
          </div>
          {open.request_reason && (
            <div className="mt-1 text-xs text-muted-foreground">{open.request_reason}</div>
          )}

          {awaitingMe ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {!respondClosed ? (
                <button
                  onClick={submitAccept}
                  disabled={respond.isPending}
                  className="inline-flex items-center gap-1.5 rounded-full bg-brand px-3.5 py-2 text-xs font-extrabold text-brand-foreground disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" /> {t("reschedule.accept", "Accept")}
                </button>
              ) : null}
              <button
                onClick={() => setRejectOpen(true)}
                disabled={respond.isPending}
                className="inline-flex items-center gap-1.5 rounded-full bg-brand/8 px-3.5 py-2 text-xs font-extrabold text-brand-text disabled:opacity-50"
              >
                <X className="h-3.5 w-3.5" /> {t("reschedule.reject", "Decline")}
              </button>
              {viewer === "provider" && !respondClosed ? (
                <button
                  onClick={() => setCounterOpen((v) => !v)}
                  disabled={respond.isPending}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-surface px-3 py-2 text-xs font-bold shadow-soft disabled:opacity-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" />{" "}
                  {t("reschedule.proposeOther", "Propose another time")}
                </button>
              ) : null}
            </div>
          ) : (
            <div className="mt-3 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-muted-foreground">
                {t("reschedule.waiting", "Waiting for a response…")}
              </span>
              {isMine && (
                <button
                  onClick={() => setCancelOpen(true)}
                  className="text-xs font-bold text-brand-text"
                >
                  {t("reschedule.withdraw", "Withdraw")}
                </button>
              )}
            </div>
          )}

          {counterOpen && viewer === "provider" && !respondClosed && (
            <div className="mt-3 space-y-2 border-t border-border pt-3">
              <div className="flex gap-2">
                <input
                  type="date"
                  aria-label={t("reschedule.proposedTime", "Proposed time")}
                  value={counterDate}
                  min={cairoYmd(new Date())}
                  onChange={(e) => setCounterDate(e.target.value)}
                  className="h-10 flex-1 rounded-xl border border-border bg-surface px-2 text-sm"
                />
                <select
                  aria-label={t("pro.schedule.start")}
                  value={counterTime}
                  onChange={(e) => setCounterTime(e.target.value)}
                  className="h-10 flex-1 rounded-xl border border-border bg-surface px-2 text-sm"
                >
                  {rescheduleCounterTimes(counterTime, rule.service).map((value) => (
                    <option key={value} value={value}>
                      {timeChoiceLabel(value, lang)}
                    </option>
                  ))}
                </select>
              </div>
              <input
                value={counterReason}
                onChange={(e) => setCounterReason(e.target.value)}
                placeholder={t("reschedule.reasonOptional", "Reason (optional)")}
                className="h-10 w-full rounded-xl border border-border bg-surface px-2 text-sm"
              />
              <button
                onClick={submitCounter}
                disabled={respond.isPending || !counter}
                className="h-10 w-full rounded-full bg-brand text-sm font-extrabold text-brand-foreground disabled:opacity-50"
              >
                {respond.isPending
                  ? t("common.saving")
                  : t("reschedule.sendProposal", "Send proposal")}
              </button>
            </div>
          )}
        </div>
      ) : reschedulable ? (
        showRequestForm ? (
          <div className="space-y-2">
            <div className="text-sm font-bold">
              {t("reschedule.pickNewTime", "Pick a new time")}
            </div>
            {slotSource ? (
              <BookingWhen
                providerId={providerId!}
                serviceId={serviceId ?? ""}
                addressId={online ? null : (addressId ?? null)}
                service={rule.service}
                durationMinutes={rule.slotMinutes}
                maxAdvanceDays={bookingSettings.data?.max_advance_days}
                cairoTime
                serviceMode={rule.serviceMode}
                rescheduleBookingId={bookingId}
                noticePolicy={noticePolicy}
                locale={locale}
                date={pickDay}
                time={pickSlot?.label ?? null}
                slots={choices}
                loading={freeSlots.isLoading || freeSlots.isFetching}
                error={freeSlots.isError}
                onRetry={() => void freeSlots.refetch()}
                slotEmptyReason={slotDayEmptyQ.reason}
                nearestBookableDay={nearestBookableQ.data ?? null}
                nearestDayLoading={nearestBookableQ.isFetching}
                onOpenNearestDay={
                  nearestBookableQ.data
                    ? () => {
                        setPickDay(nearestBookableQ.data!);
                        setPickSlot(null);
                      }
                    : undefined
                }
                onDateChange={(day) => {
                  setPickDay(day);
                  setPickSlot(null);
                }}
                onTimeChange={(slot) => setPickSlot(slot)}
              />
            ) : null}
            {pickSlot ? (
              <p className="text-xs font-semibold" data-testid="reschedule-picked">
                {formatDateTime(pickSlot.start, lang, "Africa/Cairo")}
              </p>
            ) : null}
            <p className="text-xs text-muted-foreground">
              {t("reschedule.needsApproval", "The provider must approve it")}
            </p>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t("reschedule.reasonOptional", "Reason (optional)")}
              className="h-10 w-full rounded-xl border border-border bg-surface px-2 text-sm"
            />
            <div className="flex gap-2">
              <button
                onClick={submitRequest}
                disabled={requestReschedule.isPending || !requestOk}
                className="h-10 flex-1 rounded-full bg-brand text-sm font-extrabold text-brand-foreground disabled:opacity-50"
              >
                {requestReschedule.isPending
                  ? t("common.saving")
                  : t("reschedule.sendRequest", "Send request")}
              </button>
              <button
                onClick={() => setShowRequestForm(false)}
                className="h-10 rounded-xl border border-border px-4 text-sm font-bold"
              >
                {t("common.cancel")}
              </button>
            </div>
          </div>
        ) : viewer === "customer" ? (
          <button
            onClick={() => setShowRequestForm(true)}
            className="text-sm font-extrabold text-brand-text"
          >
            {t("reschedule.requestButton", "Request a different time")}
          </button>
        ) : (
          <p className="text-xs text-muted-foreground">
            {t("reschedule.noneOpen", "No open reschedule request.")}
          </p>
        )
      ) : null}

      {rows.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-pro-12 font-bold text-muted-foreground">
            {t("reschedule.history", "History")}
          </summary>
          <ul className="mt-2 space-y-1.5">
            {rows.map((r: any) => (
              <li key={r.id} className="text-pro-12 text-muted-foreground">
                {r.requested_by === customerId
                  ? t("reschedule.byCustomer", "Customer")
                  : t("reschedule.byProvider", "Provider")}
                <ArrowRight
                  className="mx-0.5 inline h-3 w-3 align-text-bottom rtl-flip"
                  aria-hidden
                />
                {fmt(r.proposed_start_at)} — {fmt(r.proposed_end_at)} ·{" "}
                {String(t(`reschedule.status.${r.status}`, { defaultValue: r.status }))}
              </li>
            ))}
          </ul>
        </details>
      )}

      <ReasonDialog
        open={rejectOpen}
        title={t("reschedule.rejectTitle", "Decline this time?")}
        reasonPlaceholder={t("reschedule.rejectReasonPlaceholder", "Let them know why")}
        confirmLabel={t("reschedule.reject", "Decline")}
        cancelLabel={t("common.cancel")}
        confirmVariant="coral"
        requireReason
        pending={respond.isPending}
        onCancel={() => setRejectOpen(false)}
        onConfirm={submitReject}
      />
      <ReasonDialog
        open={cancelOpen}
        title={t("reschedule.withdrawTitle", "Withdraw this request?")}
        confirmLabel={t("reschedule.withdraw", "Withdraw")}
        cancelLabel={t("common.cancel")}
        confirmVariant="coral"
        requireReason={false}
        pending={cancelReq.isPending}
        onCancel={() => setCancelOpen(false)}
        onConfirm={submitCancel}
      />
    </Card>
  );
}
